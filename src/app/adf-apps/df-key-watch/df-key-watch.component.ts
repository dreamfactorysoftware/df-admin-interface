import { NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Input,
  OnChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Subscription, finalize, map, of, switchMap } from 'rxjs';
import {
  AlertChannel,
  DfAlertChannelsService,
  KeyAlerts,
  OFFERED,
  bestChannel,
  lateSince,
  mailLink,
  missingBasics,
  watching,
} from 'src/app/adf-alerts/df-alert-channels.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';

const nameOf = ({ type, target, name }: AlertChannel) =>
  type === 'email' ? target : name;

/**
 * "Tell me if somebody tries it": one press where a channel exists, an e-mail
 * address where there is none. Draws nothing on a server that cannot tell.
 */
@Component({
  selector: 'df-key-watch',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    NgTemplateOutlet,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    RouterLink,
    TranslocoPipe,
  ],
  templateUrl: './df-key-watch.component.html',
  styleUrls: ['./df-key-watch.component.scss'],
})
export class DfKeyWatchComponent implements OnChanges {
  @Input({ required: true }) key!: { id: number; name: string };
  /** The key works, but one it had before does not. */
  @Input() replaced = false;

  private service = inject(DfAlertChannelsService);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private reading = new Subscription();

  readonly alerts = signal<KeyAlerts | null>(null);
  readonly asking = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  /** The address was used here for the first time. */
  readonly tested = signal<boolean | null>(null);
  /** An alert was made here, so there is one to go on from. */
  private readonly began = signal(false);
  readonly added = signal(false);
  /** Offered, not filled in: not every account has a mailbox. */
  readonly mine = inject(DfUserDataService).userData?.email ?? '';
  email = '';

  readonly watched = computed(() => {
    const alerts = this.alerts();
    const channel = alerts && watching(alerts, this.key.id);
    return (
      channel && {
        to: nameOf(channel),
        failed: channel.last_ok === false,
        untested: channel.last_ok === null,
        late: !!lateSince(alerts.checkedAt),
      }
    );
  });
  /** What else nobody would be told, and the channel that could. */
  readonly also = computed(() => {
    const alerts = this.alerts();
    const channel = this.channel();
    if (!alerts || !channel || !this.began() || !this.watched()) return null;
    const events = missingBasics(alerts.channels, alerts.rules, OFFERED);
    if (!events.length) return null;
    const words = events.map(event =>
      this.transloco.translate<string>(
        `apps.watch.also.${event.replace('.', '_')}`
      )
    );
    const what = new Intl.ListFormat(this.transloco.getActiveLang(), {
      type: 'disjunction',
    }).format(words);
    return { channelId: channel.id, events, what };
  });
  readonly channel = computed(() => bestChannel(this.alerts()?.channels ?? []));
  readonly to = computed(() => {
    const channel = this.channel();
    return channel ? nameOf(channel) : '';
  });
  readonly mailReady = computed(() => !!this.alerts()?.mail?.ready);
  readonly link = computed(() => mailLink(this.alerts()?.mail));

  ngOnChanges(): void {
    this.tested.set(null);
    this.asking.set(false);
    this.began.set(false);
    this.added.set(false);
    this.read();
  }

  private read(): void {
    this.reading.unsubscribe();
    this.reading = this.service
      .forKeys()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(alerts => this.alerts.set(alerts));
  }

  tell(): void {
    const channel = this.channel();
    this.error.set('');
    if (channel) {
      this.save(channel.id);
      return;
    }
    this.asking.set(true);
    this.focus('input, .mail a');
  }

  stopAsking(): void {
    this.asking.set(false);
    this.error.set('');
    this.focus('[data-testid="key-watch"]');
  }

  private focus(what: string): void {
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>(what)?.focus()
    );
  }

  saveEmail(valid: boolean | null): void {
    if (!valid) {
      this.error.set('apps.watch.wrong');
      return;
    }
    this.save(null);
  }

  private save(channelId: number | null): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const rules = this.alerts()?.rules ?? [];
    (channelId === null
      ? this.service.createEmail(this.email.trim(), this.alerts()?.server)
      : of(channelId)
    )
      .pipe(
        switchMap(id =>
          this.service
            .watchKey(this.key, id, rules)
            .pipe(
              switchMap(() =>
                channelId === null
                  ? this.service.test(id).pipe(map(({ ok }) => ok))
                  : of(null)
              )
            )
        ),
        finalize(() => {
          this.busy.set(false);
          this.read();
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: ok => {
          this.tested.set(ok);
          this.asking.set(false);
          this.began.set(true);
        },
        error: err => this.error.set(normalizeError(err).message),
      });
  }

  alsoTell({ channelId, events }: { channelId: number; events: string[] }) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.service
      .addReady(channelId, events, this.alerts()?.rules)
      .pipe(
        finalize(() => {
          this.busy.set(false);
          this.read();
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: () => this.added.set(true),
        error: err => this.error.set(normalizeError(err).message),
      });
  }
}

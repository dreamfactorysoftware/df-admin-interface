import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  EMPTY,
  Subject,
  catchError,
  finalize,
  switchMap,
  take,
  tap,
} from 'rxjs';

import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { ROLE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { ownCalls } from 'src/app/shared/live/own-calls';
import { AppType } from 'src/app/shared/types/apps';
import { ROUTES } from 'src/app/shared/types/routes';
import {
  formatRelativeTime,
  parseDfDate,
} from 'src/app/shared/utilities/access-usage';
import { DfKeyControlService } from '../key-control/df-key-control.service';
import { isOwnRefusal, keyState } from '../key-control/key-state';
import { DfKeyRefusalComponent } from './df-key-refusal.component';

/** A call this page made with the key, to show what it gets. */
interface Check {
  status: number | null;
  time: string;
}

/**
 * How a key is doing, in words, with the one button that stops or starts it.
 * Stopping and starting are proved by a real call with the key.
 */
@Component({
  selector: 'df-key-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    MatButtonModule,
    RouterLink,
    TranslocoPipe,
    DfKeyRefusalComponent,
  ],
  templateUrl: './df-key-state.component.html',
  styleUrls: ['./df-key-state.component.scss'],
})
export class DfKeyStateComponent implements OnChanges {
  @Input({ required: true }) app!: AppType;
  /** A GET its role allows, below /api/v2. */
  @Input() sample: string | null = null;
  /** The key or its role was changed on the server. */
  @Output() changed = new EventEmitter<void>();

  readonly rolesRoute = ['/', ROUTES.API_CONNECTIONS, ROUTES.ROLE_BASED_ACCESS];
  readonly caller = signal<Caller | null>(null);
  readonly callers = signal<Caller[]>([]);
  readonly busy = signal(false);
  readonly check = signal<Check | 'sending' | null>(null);
  private shown = signal<AppType | null>(null);

  private service = inject(DfCallersService);
  private control = inject(DfKeyControlService);
  private roles = inject(ROLE_SERVICE_TOKEN);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);
  private read = new Subject<boolean>();

  readonly state = computed(() => {
    const app = this.shown();
    const caller = this.caller();
    if (!app) return null;
    return keyState(
      {
        active: app.isActive,
        roleId: app.roleId ?? null,
        roleActive: app.roleByRoleId?.isActive !== false,
        usageKnown: !!caller?.usageKnown,
        lastUsedAt: caller?.lastUsedAt ?? null,
        lastDeniedAt: caller?.lastDeniedAt ?? null,
        changedAt: parseDfDate(app.lastModifiedDate),
        roleChangedAt: parseDfDate(app.roleByRoleId?.lastModifiedDate),
        ownRefusalAt: ownCalls(app.id, caller?.lastDeniedAt).refusedAt,
      },
      Date.now()
    );
  });

  readonly checkLine = computed(() => {
    const check = this.check();
    if (!check) return null;
    if (check === 'sending')
      return { key: 'sending', light: 'warn', params: {} };
    const { status, time } = check;
    const params = { status, time };
    if (status === null) return { key: 'noAnswer', light: 'warn', params };
    const stopped = this.shown()?.isActive === false;
    if (status === 401 || status === 403) {
      return { key: 'refused', light: stopped ? 'idle' : 'open', params };
    }
    if (stopped) return { key: 'stillWorks', light: 'open', params };
    return status < 400
      ? { key: 'answered', light: 'ok', params }
      : { key: 'arrived', light: 'warn', params };
  });

  /** Answered calls these pages made with the key; Activity counts them. */
  readonly ownCount = computed(() => {
    this.caller();
    this.check();
    return ownCalls(this.app.id).counted;
  });

  /** The refusals this page caused are no news. */
  readonly refusedAt = computed(() => {
    const at = this.caller()?.lastDeniedAt ?? null;
    this.check();
    const own = ownCalls(this.app.id, at).refusedAt;
    return at && own && isOwnRefusal(at, own) ? null : at;
  });

  constructor() {
    this.read
      .pipe(
        switchMap(fresh =>
          this.service.all(fresh).pipe(
            tap(callers => this.callers.set(callers)),
            switchMap(() => this.service.watch(this.app.id)),
            catchError(() => EMPTY)
          )
        ),
        takeUntilDestroyed()
      )
      .subscribe(caller => this.caller.set(caller));
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['app']) return;
    this.shown.set(this.app);
    this.read.next(!changes['app'].firstChange);
  }

  ago(date: Date): string {
    return formatRelativeTime(
      date,
      Date.now(),
      this.transloco.getActiveLang() || 'en'
    );
  }

  toggle(): void {
    if (this.busy()) return;
    const { app } = this;
    const stop = app.isActive;
    (stop ? this.control.stop(app) : this.control.start(app))
      .pipe(
        tap(() => this.busy.set(true)),
        take(1),
        finalize(() => this.busy.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: () => {
          this.shown.set({
            ...app,
            isActive: !stop,
            // Until the page has read the key again.
            lastModifiedDate: new Date().toISOString(),
          });
          // Every key is let in to its sample; without one nothing is proved.
          if (stop || this.sample) this.send(this.sample);
          this.changed.emit();
        },
        // The interceptor has said what went wrong.
        error: () => undefined,
      });
  }

  /** One call with the key, as an app makes it. */
  async send(path: string | null): Promise<void> {
    this.check.set('sending');
    const status = await this.control.call(this.app, path);
    this.check.set({
      status,
      time: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }),
    });
  }

  startRole(): void {
    if (!this.app.roleId || this.busy()) return;
    this.busy.set(true);
    this.roles
      .patch(
        this.app.roleId,
        { isActive: true },
        { snackbarSuccess: 'apps.state.roleStarted' }
      )
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => {
          if (this.sample) this.send(this.sample);
          this.changed.emit();
        },
        error: () => undefined,
      });
  }

  onFixed(path: string | null): void {
    if (path) this.send(path);
    this.changed.emit();
  }
}

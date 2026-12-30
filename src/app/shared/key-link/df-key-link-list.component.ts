import { NgFor, NgIf } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Subject, catchError, filter, merge, of, switchMap } from 'rxjs';
import { inText } from '../calls/when';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { parseDfDate } from '../utilities/access-usage';
import { normalizeError } from '../utilities/app-error';
import { DfKeyLinksService, KeyLink } from './df-key-links.service';

const LIGHTS: Record<KeyLink['state'], string> = {
  open: 'warn',
  opened: 'ok',
  expired: 'idle',
  ended: 'idle',
  key_changed: 'idle',
};

/** The links that were made for a key, and what became of them. Nothing where
 *  there are none. */
@Component({
  selector: 'df-key-link-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, TranslocoPipe],
  template: `
    <section *ngIf="links().length" class="df-section" data-testid="key-links">
      <h2>{{ 'keyLink.list' | transloco }}</h2>
      <ul class="df-list">
        <li *ngFor="let link of links(); trackBy: trackById">
          <span role="status"
            ><ng-container *ngIf="link.forWhom as name"
              >{{ 'keyLink.for' | transloco: { name } }}
            </ng-container>
            {{ words(link)
            }}<i
              class="df-square"
              aria-hidden="true"
              [attr.data-st]="lights[link.state]"></i
          ></span>
          <button
            *ngIf="link.state === 'open'"
            type="button"
            class="act"
            data-testid="key-link-end"
            [disabled]="ending() === link.id"
            (click)="end(link)">
            {{ 'keyLink.end' | transloco }}
          </button>
          <button
            *ngIf="canReplace(link)"
            type="button"
            class="act"
            data-testid="key-link-wrong-person"
            (click)="replace.emit()">
            {{ 'keyLink.wrongPerson' | transloco }}
          </button>
        </li>
      </ul>
    </section>
  `,
  styles: [
    `
      li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-word) var(--df-gap-item);
        min-height: var(--df-row);
      }
      li > span {
        flex: 1 1 240px;
        min-width: 0;
        padding-block: var(--df-gap-control);
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfKeyLinkListComponent implements OnChanges {
  @Input({ required: true }) keyId!: number;
  /** Another number reads them again. */
  @Input() version = 0;
  @Input() replaceable = true;
  /** Links from before that led to a key that has gone. */
  @Input() replacedAt: Date | null = null;
  /** Somebody else has the key now. */
  @Output() replace = new EventEmitter<void>();

  /** The newest one, whenever they were read. */
  @Output() newest = new EventEmitter<KeyLink | null>();

  private service = inject(DfKeyLinksService);
  private transloco = inject(TranslocoService);
  private snackbar = inject(DfSnackbarService);
  private destroyRef = inject(DestroyRef);
  private read = new Subject<void>();

  readonly lights = LIGHTS;
  readonly links = signal<KeyLink[]>([]);
  readonly ending = signal<number | null>(null);
  trackById = (_: number, { id }: KeyLink) => id;

  constructor() {
    merge(
      this.read,
      this.service.changed$.pipe(filter(keyId => keyId === this.keyId))
    )
      .pipe(
        switchMap(() =>
          this.service.known()
            ? this.service.list(this.keyId).pipe(catchError(() => of([])))
            : of([])
        ),
        takeUntilDestroyed()
      )
      .subscribe(links => this.show(links));
  }

  private show(links: KeyLink[]): void {
    this.links.set(links);
    this.newest.emit(links[0] ?? null);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['keyId'] || changes['version']) this.read.next();
  }

  canReplace({ state, madeAt }: KeyLink): boolean {
    const made = parseDfDate(madeAt);
    const { replacedAt } = this;
    return (
      state === 'opened' &&
      this.replaceable &&
      !(replacedAt && made && made < replacedAt)
    );
  }

  /** Whoever got the link opens it while this page is in the background. */
  @HostListener('window:focus')
  reread(): void {
    if (this.links().some(({ state }) => state === 'open')) this.read.next();
  }

  words(link: KeyLink): string {
    const time = (text: string | null) => {
      const at = parseDfDate(text);
      return at ? inText(at) : '';
    };
    return this.transloco.translate(`keyLink.state.${link.state}`, {
      by: link.madeBy ?? this.transloco.translate('keyLink.someone'),
      made: time(link.madeAt),
      until: time(link.expiresAt),
      opened: time(link.openedAt),
      ended: time(link.endedAt),
    });
  }

  end({ id }: KeyLink): void {
    this.ending.set(id);
    this.service
      .end(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: now => {
          this.ending.set(null);
          this.show(
            this.links().map(link =>
              link.id === id ? { ...link, ...now } : link
            )
          );
        },
        error: (err: HttpErrorResponse) => {
          this.ending.set(null);
          this.snackbar.openError(normalizeError(err));
        },
      });
  }
}

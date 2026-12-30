import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { map, startWith, switchMap } from 'rxjs';
import {
  DfKeyCallsService,
  KeyCalls,
  deniedIn,
  KEY_CALL_DAYS,
  onlyTested,
  weekOf,
} from 'src/app/adf-apps/df-manage-apps/key-calls.service';
import { KeyState, callerState } from 'src/app/adf-apps/key-control/key-state';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { countText } from 'src/app/shared/calls/call-counts';
import { inText } from 'src/app/shared/calls/when';
import { ROUTES } from 'src/app/shared/types/routes';
import {
  TranslatableText,
  formatRelativeTime,
} from 'src/app/shared/utilities/access-usage';

const WEEK_MS = KEY_CALL_DAYS * 864e5;

interface KeyLine {
  id: number;
  name: string;
  active: boolean;
  state: KeyState;
  usage: TranslatableText | null;
}

/** The keys that call with a role, and the way to make another. */
@Component({
  selector: 'df-role-keys',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, MatButtonModule, RouterLink, TranslocoPipe],
  template: `
    <ul class="df-list" *ngIf="keys()?.length" data-testid="role-keys">
      <li *ngFor="let key of keys(); trackBy: trackById">
        <a class="df-link df-name" [routerLink]="[link, key.id]">{{
          key.name
        }}</a>
        <span class="usage">
          <ng-container *ngIf="!key.active">{{
            'roles.keys.stopped' | transloco
          }}</ng-container>
          <ng-container *ngIf="key.state.word === 'refused'"
            >{{ 'roles.keys.refused' | transloco
            }}<i
              class="df-square"
              aria-hidden="true"
              [attr.data-st]="key.state.light"></i
            >&ngsp;</ng-container
          >
          <ng-container *ngIf="key.active && key.usage as usage">{{
            usage.key | transloco: usage.params
          }}</ng-container
          ><ng-container *ngIf="key.state.refused as n"
            >{{ 'roles.keys.some' | transloco: { n }
            }}<i
              class="df-square"
              aria-hidden="true"
              [attr.data-st]="key.state.light"></i
          ></ng-container>
        </span>
      </li>
    </ul>
    <p *ngIf="keys()?.length === 0">{{ 'roles.keys.none' | transloco }}</p>
    <p *ngIf="failed()">{{ 'roles.keys.failed' | transloco }}</p>
    <a
      *ngIf="offer"
      mat-stroked-button
      data-testid="role-give-key"
      [routerLink]="[link, 'create']"
      [queryParams]="{ role: roleId }"
      >{{ 'roles.keys.give' | transloco }}</a
    >
  `,
  styles: [
    `
      li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-word) var(--df-gap-item);
        min-height: var(--df-row);
        padding-block: var(--df-gap-control);
        box-sizing: border-box;
      }
      /* The column of the names, as in the list of what the role reaches. */
      a:not(.mat-mdc-button-base) {
        flex: 0 1 auto;
        min-width: min(220px, 100%);
        overflow-wrap: anywhere;
      }
      .usage,
      p {
        color: var(--df-text-2);
      }
      p {
        margin: 0;
      }
      .mat-mdc-button-base {
        margin-top: var(--df-gap-item);
      }
    `,
  ],
})
export class DfRoleKeysComponent implements OnInit {
  @Input({ required: true }) roleId!: number;
  /** Off where the page already asks for the first key. */
  @Input() offer = true;

  readonly link = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`;
  /** Null until they are read. */
  readonly keys = signal<KeyLine[] | null>(null);
  readonly failed = signal(false);

  private callers = inject(DfCallersService);
  private keyCalls = inject(DfKeyCallsService);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);

  trackById = (_: number, key: KeyLine) => key.id;

  ngOnInit(): void {
    this.callers
      .all()
      .pipe(
        switchMap(callers =>
          this.keyCalls.read().pipe(
            startWith(undefined),
            map(log => ({ callers, log }))
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: ({ callers, log }) =>
          this.keys.set(
            callers
              .filter(caller => caller.roleId === this.roleId)
              .map(caller => ({
                id: caller.keyId,
                name: caller.name,
                active: caller.active,
                // Not yet known is not orange.
                state: callerState(
                  {
                    ...caller,
                    lastDeniedAt: deniedIn(
                      log,
                      caller.keyId,
                      caller.lastDeniedAt
                    ),
                  },
                  log === null ? null : !!log?.look.has(caller.keyId),
                  Date.now(),
                  onlyTested(log, caller.keyId, caller.lastUsedAt),
                  weekOf(log, caller.keyId)
                ),
                usage: this.usageOf(caller, log),
              }))
          ),
        error: () => this.failed.set(true),
      });
  }

  /** Undefined while the log is read: no number until it is the one the other
   *  pages show. Null where the server keeps no log. */
  private usageOf(
    caller: Caller,
    log: KeyCalls | null | undefined
  ): TranslatableText | null {
    if (log === undefined) return null;
    if (log === null) return this.olderUsageOf(caller);
    const { keyId, lastUsedAt: before } = caller;
    if (onlyTested(log, keyId, before)) return { key: 'roles.keys.tested' };
    const last =
      log.last.get(keyId) ?? (before && before < log.from ? before : null);
    const calls = log.counts.get(keyId)?.calls ?? 0;
    if (!last && !calls) {
      return caller.usageKnown && !before
        ? { key: 'roles.keys.waiting' }
        : { key: 'roles.keys.noneSince', params: { date: log.known } };
    }
    const t = (key: string, params = {}) =>
      this.transloco.translate(`roles.keys.${key}`, params);
    const what = !calls
      ? t('no')
      : calls === 1 && !log.atLeast
        ? t('one')
        : t('many', { count: countText(calls, log.atLeast) });
    // A key that is younger than the days that are counted: since it was made.
    const { createdAt: made } = caller;
    const fresh = made && Date.now() - made.getTime() < WEEK_MS ? made : null;
    // Answered calls can be older than the day from which all are known.
    const from = !calls
      ? log.since && log.known
      : fresh && log.from <= fresh
        ? inText(fresh)
        : log.begins;
    const when: TranslatableText = from
      ? { key: 'roles.keys.since', params: { what, date: from } }
      : { key: 'roles.keys.week', params: { what } };
    return last
      ? {
          key: 'roles.keys.last',
          params: {
            calls: this.transloco.translate(when.key, when.params),
            ago: inText(last),
          },
        }
      : when;
  }

  private olderUsageOf(caller: Caller): TranslatableText | null {
    if (!caller.usageKnown) return null;
    if (!caller.lastUsedAt) return { key: 'roles.keys.waiting' };
    const ago = this.ago(caller.lastUsedAt);
    return caller.calls === null
      ? { key: 'roles.keys.used', params: { ago } }
      : { key: 'roles.keys.calls', params: { ago, count: caller.calls } };
  }

  private ago(date: Date): string {
    return formatRelativeTime(
      date,
      Date.now(),
      this.transloco.getActiveLang() || 'en'
    );
  }
}

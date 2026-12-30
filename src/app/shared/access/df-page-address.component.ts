import { HttpClient } from '@angular/common/http';
import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  EMPTY,
  Observable,
  catchError,
  exhaustMap,
  filter,
  map,
  takeWhile,
  timer,
} from 'rxjs';
import {
  addressesIn,
  toOrigins,
} from 'src/app/adf-config/df-cors/cors-address';
import { corsTest } from 'src/app/adf-config/df-cors/cors-test';
import type { Call } from '../calls/calls.types';
import { DfCallsService } from '../calls/df-calls.service';
import { BASE_URL, URLS } from '../constants/urls';
import type { CorsConfigData } from '../types/config';
import { ROUTES } from '../types/routes';
import { silent } from '../utilities/http-contexts';
import { answerRows } from './answers';
import { DfStatusCodesService } from './df-status-codes.service';

const ANY = '*';
const EVERY_CALL = 'api/*';
const POLL_MS = 3000;
/** The call may be one of several since then. */
const LOOKED_AT = 20;

/** An entry with which a page can sign in and read. */
function works(entry: CorsConfigData): boolean {
  const test = corsTest(entry);
  return !!test && test.path === BASE_URL && test.takesKeys && !test.missing;
}

/**
 * Lets a web page call from its own address, beside the code for that page,
 * and says when its first call has come.
 */
@Component({
  selector: 'df-page-address',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    RouterLink,
    TranslocoPipe,
  ],
  template: `
    <a *ngIf="state() === 'unread'" [routerLink]="cors" (click)="left.emit()">{{
      'giveAccess.page.entries' | transloco
    }}</a>
    <ng-container *ngIf="entries()">
      <div *ngIf="!everyPage()" class="df-field-row">
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>{{ 'giveAccess.page.label' | transloco }}</mat-label>
          <input
            #typed
            matInput
            type="url"
            autocomplete="off"
            [placeholder]="
              local ? 'http://localhost:3000' : 'https://app.example.com'
            "
            data-testid="page-address"
            [attr.aria-invalid]="state() === 'wrong' || null"
            (input)="state.set(null)"
            (keydown.enter)="$event.preventDefault(); allow(typed.value)" />
          <mat-hint
            [attr.role]="state() ? 'status' : null"
            [class.bad]="state() === 'wrong' || state() === 'failed'"
            >{{
              'giveAccess.page.' + (state() ?? 'hint') | transloco
            }}</mat-hint
          >
        </mat-form-field>
        <button
          mat-stroked-button
          type="button"
          data-testid="page-allow"
          [attr.aria-disabled]="state() === 'saving' || null"
          (click)="allow(typed.value)">
          {{ 'giveAccess.page.allow' | transloco }}
        </button>
      </div>
      <p *ngIf="allowed().length" class="line" data-testid="page-allowed">
        <span role="status">
          {{
            (everyPage() ? 'giveAccess.page.every' : 'giveAccess.page.may')
              | transloco: { pages: allowed().join(', ') }
          }}
          <ng-container *ngIf="call() as first; else waits">{{
            'giveAccess.page.came'
              | transloco
                : {
                    name: first.caller,
                    what:
                      first.verb + ' ' + first.service + '/' + first.resource,
                    status: first.status,
                  }
          }}</ng-container>
          <ng-template #waits
            ><ng-container *ngIf="watching()">{{
              'giveAccess.page.waits' | transloco
            }}</ng-container></ng-template
          >
          <ng-container *ngIf="meaning() as key">{{
            key | transloco
          }}</ng-container
          ><i class="df-square" aria-hidden="true" [attr.data-st]="light()"></i>
        </span>
        <a [routerLink]="cors" (click)="left.emit()">{{
          'giveAccess.page.entries' | transloco
        }}</a>
      </p>
    </ng-container>
  `,
  styles: [
    `
      :host {
        display: grid;
        gap: var(--df-gap-item);
      }
      .bad {
        color: var(--df-danger);
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        gap: var(--df-gap-word) var(--df-gap-item);
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfPageAddressComponent implements OnInit, OnChanges {
  /** The API that the page reads. */
  @Input() service: string | null = null;
  /** The key in the page; null where a person signs in there. */
  @Input() keyId: number | null = null;
  /** Somebody tries it on their own computer first. */
  @Input() local = false;
  /** A link leads away from here. */
  @Output() left = new EventEmitter<void>();

  private http = inject(HttpClient);
  private calls = inject(DfCallsService);
  private codes = inject(DfStatusCodesService);
  private destroyRef = inject(DestroyRef);

  readonly cors = ['/', ROUTES.SYSTEM_SETTINGS, ROUTES.CONFIG, ROUTES.CORS];
  /** Null until they are read. */
  readonly entries = signal<CorsConfigData[] | null>(null);
  readonly state = signal<
    'saving' | 'wrong' | 'failed' | 'here' | 'unread' | null
  >(null);
  readonly allowed = computed(() => [
    ...new Set(
      (this.entries() ?? [])
        .filter(works)
        .flatMap(({ origin }) => addressesIn(origin))
    ),
  ]);
  readonly everyPage = computed(() => this.allowed().includes(ANY));
  /** The server lists calls, so one can be waited for. */
  readonly watching = signal(false);
  readonly call = signal<Call | null>(null);
  readonly light = computed(() => {
    const call = this.call();
    if (!call) return 'idle';
    return call.status < 400 ? 'ok' : 'open';
  });
  /** What a refusal means, as in the other texts. */
  readonly meaning = computed(() => {
    const status = this.call()?.status ?? 0;
    const row = answerRows(true, this.codes.active()).find(
      ([code]) => code === status
    );
    return row ? `giveAccess.codes.${row[1]}` : null;
  });

  /** The call of one way is not that of the other. */
  ngOnChanges(): void {
    this.call.set(null);
  }

  ngOnInit(): void {
    this.http
      .get<{ resource?: CorsConfigData[] }>(URLS.SYSTEM_CORS, {
        context: silent(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: res => {
          this.entries.set(res?.resource ?? []);
          this.watch();
        },
        error: () => this.state.set('unread'),
      });
  }

  allow(text: string): void {
    const entries = this.entries();
    if (!entries || this.state() === 'saving') return;
    const [origin, ...more] = addressesIn(toOrigins(text));
    if (!origin || more.length || !/^https?:\/\/./.test(origin)) {
      this.state.set('wrong');
      return;
    }
    if (origin === window.location.origin) {
      this.state.set('here');
      return;
    }
    if (this.allowed().includes(origin)) {
      this.state.set(null);
      return;
    }
    this.state.set('saving');
    this.save(entries, origin).subscribe({
      next: saved => {
        this.entries.set([
          ...entries.filter(({ id }) => id !== saved.id),
          saved,
        ]);
        this.state.set(null);
      },
      error: () => this.state.set('failed'),
    });
  }

  /** The server uses one entry for each path, so a page joins the one that is
   *  there. */
  private save(
    entries: CorsConfigData[],
    origin: string
  ): Observable<CorsConfigData> {
    const context = silent();
    const there = entries.find(works);
    if (there) {
      const next = { ...there, origin: `${there.origin},${origin}` };
      return this.http
        .put(`${URLS.SYSTEM_CORS}/${there.id}`, next, { context })
        .pipe(map(() => next));
    }
    const entry = {
      path: EVERY_CALL,
      description: '',
      origin,
      header: ANY,
      exposedHeader: '',
      maxAge: 0,
      method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      supportsCredentials: false,
      enabled: true,
    };
    return this.http
      .post<{
        resource: Array<Partial<CorsConfigData>>;
      }>(
        URLS.SYSTEM_CORS,
        { resource: [entry] },
        { params: { fields: '*' }, context }
      )
      .pipe(
        map(({ resource }) => ({ ...entry, ...resource[0] }) as CorsConfigData)
      );
  }

  private watch(): void {
    const since = new Date();
    timer(0, POLL_MS)
      .pipe(
        filter(() => !document.hidden && this.allowed().length > 0),
        exhaustMap(() =>
          this.calls
            .calls({
              since,
              console: false,
              limit: LOOKED_AT,
              ...(this.service && { service: this.service }),
              ...(this.keyId !== null && { appId: this.keyId }),
            })
            .pipe(catchError(() => EMPTY))
        ),
        takeWhile(page => !!page),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(page => {
        this.watching.set(true);
        const found = (page?.rows ?? []).filter(
          call => this.keyId !== null || (call.userId !== null && !!call.appId)
        );
        // The first one counts until one is answered.
        const best =
          found.find(({ status }) => status < 400) ?? found[found.length - 1];
        if (best && (this.call()?.status ?? 999) >= 400) this.call.set(best);
      });
  }
}

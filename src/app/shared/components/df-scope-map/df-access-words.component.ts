import { NgFor, NgIf } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  Subject,
  catchError,
  forkJoin,
  from,
  map,
  mergeMap,
  of,
  switchMap,
  tap,
  toArray,
} from 'rxjs';
import { AccessRow } from '../../access/access-rule';
import { describeAccess } from '../../access/access-words';
import { URLS } from '../../constants/urls';
import { TranslatableText } from '../../utilities/access-usage';
import { silent } from '../../utilities/http-contexts';
import { ApiRecord, DfApiLookupService, tablesIn } from './api-lookup.service';

export interface ApiWords {
  /** Null for the row that stands for every API. */
  name: string | null;
  label: string;
  words: TranslatableText;
  tables: string[];
}

export interface RoleAccess {
  rows: AccessRow[];
  apis: ApiWords[];
}

/** More APIs than this are said without counting their tables. */
const MOST_COUNTED = 12;

/** What a role can do, one line for each API: "Reads 4 of 8 tables". */
@Component({
  selector: 'df-access-words',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, TranslocoPipe],
  template: `
    <ul class="df-list" *ngIf="lines().length">
      <li *ngFor="let line of lines(); trackBy: trackByName">
        <span class="name">{{
          line.name === null ? ('scopeMap.everyApi' | transloco) : line.label
        }}</span>
        <span>{{ line.words.key | transloco: line.words.params }}</span>
      </li>
    </ul>
    <p *ngIf="state() === 'empty'">{{ 'scopeMap.emptyTitle' | transloco }}</p>
    <p *ngIf="state() === 'failed'">{{ 'scopeMap.failed' | transloco }}</p>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      li {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 16px;
        padding: 12px 16px;
      }
      .name {
        flex: 0 1 220px;
        overflow-wrap: anywhere;
      }
      li span:last-child,
      p {
        color: var(--df-text-2);
      }
      p {
        margin: 0;
      }
    `,
  ],
})
export class DfAccessWordsComponent implements OnChanges {
  @Input({ required: true }) roleId!: number;
  /** Another number reads the role again. */
  @Input() version = 0;
  @Output() loaded = new EventEmitter<RoleAccess>();

  readonly lines = signal<ApiWords[]>([]);
  readonly state = signal<'loading' | 'ready' | 'empty' | 'failed'>('loading');

  private http = inject(HttpClient);
  private lookup = inject(DfApiLookupService);
  private asked = new Subject<number>();

  trackByName = (_: number, line: ApiWords) => line.name;

  constructor() {
    this.asked
      .pipe(
        switchMap(id =>
          forkJoin({
            role: this.http.get<{
              roleServiceAccessByRoleId?: RoleRecordRow[];
            }>(`${URLS.ROLES}/${id}`, {
              params: { related: 'role_service_access_by_role_id' },
              context: silent(),
            }),
            apis: this.lookup.apis(),
          }).pipe(
            switchMap(({ role, apis }) =>
              this.describe(role.roleServiceAccessByRoleId ?? [], apis)
            ),
            catchError(() => of(null))
          )
        ),
        takeUntilDestroyed(inject(DestroyRef))
      )
      .subscribe(access => {
        this.lines.set(access?.apis ?? []);
        this.state.set(
          !access ? 'failed' : access.apis.length ? 'ready' : 'empty'
        );
        if (access) this.loaded.emit(access);
      });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['roleId']) {
      this.lines.set([]);
      this.state.set('loading');
    }
    this.asked.next(this.roleId);
  }

  private describe(records: RoleRecordRow[], apis: ApiRecord[]) {
    const byId = new Map(apis.map(api => [api.id, api]));
    const rows: AccessRow[] = records.map(row => ({
      service: row.serviceId
        ? (byId.get(row.serviceId)?.name ?? `#${row.serviceId}`)
        : null,
      component: row.component,
      verbMask: row.verbMask,
      requestorMask: row.requestorMask,
    }));
    const named = apis.filter(api => rows.some(r => r.service === api.name));
    const tables = new Map<string, string[]>();
    const counted = named
      .slice(0, MOST_COUNTED)
      // The email service answers no GET without a resource.
      .filter(({ name }) => name !== 'email');
    return from(counted).pipe(
      mergeMap(
        ({ name }) =>
          this.lookup.paths(name).pipe(
            tap(paths => tables.set(name, tablesIn(paths))),
            catchError(() => of([]))
          ),
        4
      ),
      // One result, also when there is nothing to count.
      toArray(),
      map((): RoleAccess => {
        const line = (name: string | null, label: string): ApiWords => ({
          name,
          label,
          tables: tables.get(name ?? '') ?? [],
          // No API can have this name, so only rows for every API answer.
          words: describeAccess(
            rows,
            name ?? '\u0000',
            tables.get(name ?? '') ?? []
          ),
        });
        return {
          rows,
          apis: [
            ...named.map(api => line(api.name, api.label || api.name)),
            ...(rows.some(row => row.service === null) ? [line(null, '')] : []),
          ],
        };
      })
    );
  }
}

interface RoleRecordRow {
  serviceId: number | null;
  component: string | null;
  verbMask: number;
  requestorMask: number;
}

import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  OnChanges,
  OnInit,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { Params, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  debounceTime,
  forkJoin,
  map,
  of,
  switchMap,
  takeWhile,
  timer,
} from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { DfSchemaContractsService } from 'src/app/adf-schema-contracts/services/df-schema-contracts.service';
import { ServiceSummary } from 'src/app/adf-schema-contracts/types';
import { groupCounts } from 'src/app/adf-data-masking/column-state';
import { DfRealValuesService } from 'src/app/shared/access/df-real-values.service';
import {
  newKeysMasked,
  stateLink,
  stateOfAll,
  valuesSaid,
} from 'src/app/shared/access/values-state';
import { Caller } from 'src/app/shared/access/access.types';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { columnCount, laterCount } from 'src/app/shared/record/column-count';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { columnsToCount, maskingFact } from 'src/app/shared/setup/masking-fact';
import {
  Light,
  LimitRecord,
  MaskingFacts,
  describeLimit,
  limitOn,
  personalData,
} from './hub.logic';

type GuardId = 'personalData' | 'limit' | 'contract';
interface Guard {
  id: GuardId;
  light: Light;
  text: TranslatableText;
  /** What the text does not cover. */
  but?: TranslatableText;
  /** Sentences of their own after both. */
  also?: string;
  action: string;
  /** What goes into the words of the action. */
  params?: TranslatableText['params'];
  link?: string;
  query?: Params;
}

const SCAN_POLL_MS = 1000;
/** A scan of a big database goes on without this page. */
const SCAN_POLLS = 120;
/** A new database is scanned by the server itself, a moment after it is made. */
const FIRST_SCAN_MS = [2000, 5000, 10000];

/** What protects an API. A row shows only when this instance offers it. */
@Component({
  selector: 'df-api-protection',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, MatButtonModule, RouterLink, TranslocoPipe],
  template: `
    <section class="df-section" *ngIf="guards().length">
      <h2>{{ 'services.hub.protection' | transloco }}</h2>
      <ul class="df-list">
        <li
          *ngFor="let guard of guards(); trackBy: trackGuard"
          class="guard"
          [attr.data-testid]="'guard-' + guard.id"
          [attr.data-state]="guard.light">
          <span class="name">{{
            'services.hub.guard.' + guard.id | transloco
          }}</span>
          <span class="quiet" role="status"
            >{{ guard.text.key | transloco: guard.text.params
            }}<ng-container *ngIf="guard.but as but"
              >, {{ but.key | transloco: but.params }}</ng-container
            ><ng-container *ngIf="guard.also as also">. {{ also }}</ng-container
            ><i
              *ngIf="guard.light === 'open' || guard.light === 'warn'"
              class="df-square"
              aria-hidden="true"
              [attr.data-st]="guard.light"></i
          ></span>
          <ng-container *ngIf="guard.link; else scanButton">
            <a
              *ngIf="guard.light === 'open'; else plain"
              mat-stroked-button
              class="action"
              [routerLink]="guard.link"
              [queryParams]="guard.query"
              >{{ guard.action | transloco: guard.params }}</a
            >
            <ng-template #plain>
              <a
                mat-button
                class="action"
                [routerLink]="guard.link"
                [queryParams]="guard.query"
                >{{ guard.action | transloco: guard.params }}</a
              >
            </ng-template>
          </ng-container>
          <ng-template #scanButton>
            <button
              mat-stroked-button
              type="button"
              class="action"
              data-testid="guard-scan"
              [attr.aria-disabled]="scanning() || null"
              (click)="scan()">
              {{ guard.action | transloco }}
            </button>
          </ng-template>
        </li>
      </ul>
    </section>
  `,
  styleUrls: ['./df-api-rows.scss'],
})
export class DfApiProtectionComponent implements OnChanges, OnInit {
  private maskingApi = inject(DfDataMaskingApiService);
  private realValues = inject(DfRealValuesService);
  private contracts = inject(DfSchemaContractsService);
  private snackbar = inject(DfSnackbarService);
  private setup = inject(DfSetupService);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);

  private callers$ = signal<Caller[]>([]);
  private tables$ = signal<string[]>([]);
  private limits$ = signal<LimitRecord[] | null>(null);

  @Input({ required: true }) service!: { id: number; name: string };
  @Input() isDatabase = false;
  @Input() set callers(value: Caller[] | null) {
    this.callers$.set(value ?? []);
  }
  /** All that the API has, scanned or not. */
  @Input() set tables(value: string[] | null) {
    this.tables$.set(value ?? []);
  }
  @Input() set limits(value: LimitRecord[] | null) {
    this.limits$.set(value);
  }

  /** null until known, and where the instance does not offer it. */
  private masking = signal<MaskingFacts | null>(null);
  private contract = signal<ServiceSummary | null>(null);
  readonly scanning = signal(false);
  private looks = 0;

  readonly guards = computed<Guard[]>(() =>
    [this.dataGuard(), this.limitGuard(), this.contractGuard()].filter(
      (guard): guard is Guard => !!guard
    )
  );

  trackGuard = (_: number, guard: Guard) => guard.id;

  /** Raise it when access or a scan may have changed what is masked. */
  @Input() version = 0;

  ngOnChanges({ version }: SimpleChanges): void {
    if (version && !version.firstChange) this.lookAgain();
  }

  private lookAgain(): void {
    if (!this.isDatabase || this.scanning()) return;
    this.readMasking().subscribe(facts => {
      this.masking.set(facts);
      if (!facts || facts.scannedAt || facts.scanError) return;
      const wait = FIRST_SCAN_MS[this.looks++];
      if (!wait) return;
      timer(wait)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.lookAgain());
    });
  }

  ngOnInit(): void {
    if (!this.isDatabase) return;
    this.lookAgain();
    this.realValues.changes$
      .pipe(debounceTime(150), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.lookAgain());
    this.contracts
      .getServiceSummary(this.service.name)
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(summary => this.contract.set(summary));
  }

  scan(): void {
    if (this.scanning()) return;
    this.scanning.set(true);
    this.maskingApi
      .scan(this.service.name)
      .pipe(
        switchMap(() => timer(SCAN_POLL_MS, SCAN_POLL_MS)),
        switchMap(poll =>
          this.maskingApi.overview(true).pipe(
            map(({ scan }) => scan.status === 'idle' || poll >= SCAN_POLLS),
            catchError(() => of(poll >= SCAN_POLLS))
          )
        ),
        takeWhile(done => !done, true),
        switchMap(done => (done ? this.readMasking() : of(undefined))),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: facts => {
          if (facts === undefined) return;
          this.scanning.set(false);
          if (facts) this.masking.set(facts);
        },
        error: error => {
          this.scanning.set(false);
          this.snackbar.openError(normalizeError(error));
        },
      });
  }

  private readMasking(): Observable<MaskingFacts | null> {
    return forkJoin([
      this.realValues.read(true),
      this.maskingApi.tables(silent()),
    ]).pipe(
      switchMap(([values, services]) => {
        const found = services.find(s => s.service === this.service.name);
        if (!found || !values) return of(null);
        return columnsToCount([found], this.maskingApi, found.service).pipe(
          map(columns => {
            const fact = maskingFact([found], values, columns);
            return {
              values: fact.values,
              review: fact.services[found.service].review,
              ...(columns && { undecided: groupCounts(columns).review }),
              scannedAt: found.scannedAt ?? null,
              scanError: found.scanError ?? null,
              tables: found.tables ?? [],
            };
          })
        );
      }),
      catchError(() => of(null)),
      takeUntilDestroyed(this.destroyRef)
    );
  }

  private dataGuard(): Guard | null {
    const facts = this.masking();
    if (!facts) return null;
    const scan = {
      id: 'personalData' as const,
      light: 'idle' as const,
      action: 'services.hub.data.scan',
    };
    if (this.scanning()) {
      return { ...scan, text: { key: 'services.hub.data.scanning' } };
    }
    const data = personalData(facts, this.service.name);
    const { state } = data;
    if (['notScanned', 'failed', 'empty'].includes(state)) {
      return { ...scan, text: { key: `services.hub.data.${state}` } };
    }
    const seen = new Set(facts.tables.map(({ name }) => name));
    const tables = this.tables$();
    const scanned = tables.filter(name => seen.has(name)).length;
    const but =
      scanned < tables.length
        ? {
            key: 'services.hub.data.partly',
            params: { scanned, tables: tables.length },
          }
        : undefined;
    const link = {
      link: '/api-security/data-masking',
      query: { service: this.service.name },
    };
    if (state === 'none') {
      return {
        ...scan,
        text: { key: 'services.hub.data.none' },
        but,
        action: 'services.hub.data.again',
      };
    }
    // The same number and words as on every page that counts them.
    const { said, review } = data;
    const { check } = stateOfAll(facts.values, this.service.name);
    const later = (facts.undecided ?? review) - check.length;
    const count = (columnCount(said, check.length) ??
      laterCount(later)) as TranslatableText;
    const confirm = {
      ...(check.length && {
        query: stateLink('check', this.service.name).query,
      }),
      action: check.length
        ? `services.hub.data.confirm${check.length === 1 ? 'One' : ''}`
        : 'services.hub.open',
      params: { review: check.length },
    };
    const rest = said || check.length ? laterCount(later) : null;
    const also = [
      valuesSaid(
        facts.values,
        (key, params) => this.transloco.translate(key, params),
        this.service.name
      ),
      rest && `${this.transloco.translate(rest.key, rest.params)}.`,
    ]
      .filter(Boolean)
      .join(' ');
    if (state !== 'open') {
      return {
        ...scan,
        ...link,
        ...confirm,
        // The rest of the tables has to be looked at first.
        ...(but && { link: undefined, action: scan.action }),
        light:
          !but &&
          state === 'masked' &&
          newKeysMasked(facts.values, this.service.name)
            ? 'ok'
            : 'idle',
        text: count,
        also,
        but,
      };
    }
    // Real values that somebody chose are no fault, and not masked either.
    const chosen =
      this.setup.state()?.rows.find(({ id }) => id === this.service.id)
        ?.personal?.undecided === 0;
    return {
      ...scan,
      ...link,
      light: chosen ? 'idle' : 'open',
      text: count,
      also,
      but,
      ...(chosen
        ? confirm
        : {
            // Data masking opens with just these columns.
            query: stateLink('real', this.service.name).query,
            action: 'services.hub.data.review',
          }),
    };
  }

  private limitGuard(): Guard | null {
    const limits = this.limits$();
    if (!limits) return null;
    const { id } = this.service;
    const list = '/api-security/rate-limiting';
    const forAll = limitOn(limits, id);
    if (forAll) {
      return {
        id: 'limit',
        light: 'ok',
        text: describeLimit(forAll),
        action: 'services.hub.change',
        link: `${list}/${forAll.id}`,
      };
    }
    // A key whose role is off cannot call, here as in the list of APIs.
    const active = this.callers$().filter(
      caller => caller.active && caller.roleActive
    );
    const limited = active.filter(caller => limitOn(limits, id, caller.roleId));
    const one = limited.length === 1 && active.length === 1;
    if (limited.length) {
      const limit = limitOn(limits, id, limited[0].roleId) as LimitRecord;
      return {
        id: 'limit',
        light: limited.length === active.length ? 'ok' : 'idle',
        text: one
          ? describeLimit(limit)
          : {
              key: 'services.hub.limit.some',
              params: { limited: limited.length, keys: active.length },
            },
        action: one ? 'services.hub.change' : 'services.hub.open',
        link: one ? `${list}/${limit.id}` : list,
        // The list opens with just these.
        ...(!one && {
          query: {
            only: [
              ...new Set(
                limited.map(({ roleId }) => limitOn(limits, id, roleId)?.id)
              ),
            ].join(','),
          },
        }),
      };
    }
    return {
      id: 'limit',
      light: 'idle',
      text: { key: 'services.hub.limit.none' },
      action: 'services.hub.limit.add',
      link: `${list}/create`,
      query: { service: id },
    };
  }

  private contractGuard(): Guard | null {
    const summary = this.contract();
    if (!summary) return null;
    const watched = summary.snapshotCounts?.active ?? 0;
    const changed = summary.drift?.tablesWithDrift ?? 0;
    const base = {
      id: 'contract' as const,
      link: '/admin-settings/schema-contracts',
      action: 'services.hub.open',
    };
    if (!watched) {
      return {
        ...base,
        light: 'idle',
        text: { key: 'services.hub.contract.off' },
        action: 'services.hub.contract.start',
      };
    }
    return changed
      ? {
          ...base,
          light: 'warn',
          text: {
            key: `services.hub.contract.changed.${changed === 1 ? 'one' : 'many'}`,
            params: { changed },
          },
          action: 'services.hub.contract.review',
        }
      : {
          ...base,
          light: 'ok',
          text: {
            key: `services.hub.contract.same.${watched === 1 ? 'one' : 'many'}`,
            params: { watched },
          },
        };
  }
}

import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { Params, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  Observable,
  catchError,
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
import { Caller } from 'src/app/shared/access/access.types';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { silent } from 'src/app/shared/utilities/http-contexts';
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
  action: string;
  link?: string;
  query?: Params;
}

const SCAN_POLL_MS = 1000;
/** A scan of a big database goes on without this page. */
const SCAN_POLLS = 120;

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
          <span class="port" [attr.data-st]="guard.light" aria-hidden="true"
            ><i class="lk"></i><i class="ac"></i
          ></span>
          <span class="name">{{
            'services.hub.guard.' + guard.id | transloco
          }}</span>
          <span class="quiet" role="status">{{
            guard.text.key | transloco: guard.text.params
          }}</span>
          <ng-container *ngIf="guard.link; else scanButton">
            <a
              *ngIf="guard.light === 'open'; else plain"
              mat-stroked-button
              class="action"
              [routerLink]="guard.link"
              [queryParams]="guard.query"
              >{{ guard.action | transloco: guard.text.params }}</a
            >
            <ng-template #plain>
              <a
                mat-button
                class="action"
                [routerLink]="guard.link"
                [queryParams]="guard.query"
                >{{ guard.action | transloco: guard.text.params }}</a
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
export class DfApiProtectionComponent implements OnInit {
  private maskingApi = inject(DfDataMaskingApiService);
  private contracts = inject(DfSchemaContractsService);
  private snackbar = inject(DfSnackbarService);
  private destroyRef = inject(DestroyRef);

  private callers$ = signal<Caller[]>([]);
  private limits$ = signal<LimitRecord[] | null>(null);

  @Input({ required: true }) service!: { id: number; name: string };
  @Input() isDatabase = false;
  @Input() set callers(value: Caller[] | null) {
    this.callers$.set(value ?? []);
  }
  @Input() set limits(value: LimitRecord[] | null) {
    this.limits$.set(value);
  }

  /** null until known, and where the instance does not offer it. */
  private masking = signal<MaskingFacts | null>(null);
  private contract = signal<ServiceSummary | null>(null);
  readonly scanning = signal(false);

  readonly guards = computed<Guard[]>(() =>
    [this.dataGuard(), this.limitGuard(), this.contractGuard()].filter(
      (guard): guard is Guard => !!guard
    )
  );

  trackGuard = (_: number, guard: Guard) => guard.id;

  ngOnInit(): void {
    if (!this.isDatabase) return;
    this.readMasking().subscribe(facts => this.masking.set(facts));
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
      this.maskingApi.overview(true),
      this.maskingApi.tables(silent()),
    ]).pipe(
      map(([{ mode }, services]) => {
        const found = services.find(s => s.service === this.service.name);
        return found
          ? {
              mode,
              scannedAt: found.scannedAt ?? null,
              scanError: found.scanError ?? null,
              tables: found.tables ?? [],
            }
          : null;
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
    const { state, columns, readers } = personalData(
      facts,
      this.callers$(),
      this.service.name
    );
    if (state === 'notScanned' || state === 'failed') {
      return { ...scan, text: { key: `services.hub.data.${state}` } };
    }
    const link = {
      link: '/api-security/data-masking',
      query: { service: this.service.name },
    };
    if (state === 'none') {
      return {
        ...scan,
        text: { key: 'services.hub.data.none' },
        action: 'services.hub.data.again',
      };
    }
    const many = columns === 1 ? 'one' : 'many';
    if (state === 'masked') {
      return {
        ...scan,
        ...link,
        light: 'ok',
        text: { key: `services.hub.data.masked.${many}`, params: { columns } },
        action: 'services.hub.open',
      };
    }
    const more = readers.length - 1;
    const who = more > 0 ? (more > 1 ? 'keys' : 'two') : 'key';
    return {
      ...scan,
      ...link,
      light: readers.length ? 'open' : 'idle',
      text: {
        key: `services.hub.data.${readers.length ? who : 'open'}.${many}`,
        params: {
          columns,
          name: readers[0] ?? '',
          other: readers[1] ?? '',
          keys: readers.length,
        },
      },
      action: 'services.hub.data.review',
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
    const active = this.callers$().filter(caller => caller.active);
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

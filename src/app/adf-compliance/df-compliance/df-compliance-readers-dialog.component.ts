import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { Params } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Observable, Subject, catchError, map, of, switchMap } from 'rxjs';
import { DfValuesChoiceComponent } from 'src/app/shared/access/df-values-choice.component';
import {
  ValuesCaller,
  ValuesRequest,
  inRow,
} from 'src/app/shared/access/real-values';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfReadPeriodComponent } from 'src/app/shared/record/df-read-period.component';
import { ReadPeriod } from 'src/app/shared/record/read-period';
import { DfRehearsalComponent } from 'src/app/shared/rehearsal/df-rehearsal.component';
import { DfRehearsalService } from 'src/app/shared/rehearsal/df-rehearsal.service';
import type {
  Rehearsal,
  RehearsalRequest,
} from 'src/app/shared/rehearsal/rehearsal.types';
import { watchedAfter } from 'src/app/shared/rehearsal/watched-after';
import {
  FindingReader,
  FindingReaders,
  FindingTable,
  ReadersChoice,
} from '../finding-readers';
import { CheckAfter, DfCheckAfterComponent } from '../df-check-after.component';
import { logLink } from '../log-link';
import { askedTwice } from '../report-parts';

const NOT_KNOWN: ChecksAfter = { passes: null, open: null };

/** Tables spelled out per reader. */
const TABLES_NAMED = 2;

export interface ReadersDialogData {
  title: string;
  adminsOnly: boolean;
  /** The server shows what happens to each of them. */
  rehearses?: boolean;
  read: () => Observable<FindingReaders>;
  /** What the checks say after a change; missing where the server only knows
   *  it for everybody masked. */
  after?: (change: ValuesRequest) => Observable<ChecksAfter>;
  /** Everybody who gets real values today; null: not known. */
  real?: ValuesCaller[] | null;
  /** New keys get real values today. */
  keysReal?: boolean;
  /** Undecided columns go out as stored, so "nobody" would say too much. */
  undecided?: boolean;
}

export interface ChecksAfter {
  /** What this check still says; null: it passes; missing: not known. */
  open?: string | null;
  /** Checks that pass then, by title; null: not all of them are known. */
  passes: string[] | null;
}

/**
 * Everybody a check names, in one list: masked or real for each, with what
 * they read. Closes with one request for all of them.
 */
@Component({
  selector: 'df-compliance-readers-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    NgFor,
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfValuesChoiceComponent,
    DfSkeletonComponent,
    DfReadPeriodComponent,
    DfRehearsalComponent,
    DfCheckAfterComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <div mat-dialog-content>
      <df-skeleton *ngIf="state() === 'reading'"></df-skeleton>
      <p *ngIf="state() === 'failed'" role="alert">
        {{ 'compliance.readersDialog.failed' | transloco
        }}<i class="df-square no" aria-hidden="true"></i>
        <button type="button" class="act" (click)="load()">
          {{ 'compliance.report.again' | transloco }}
        </button>
      </p>
      <ng-container *ngIf="choice() as c">
        <p role="status" data-testid="cp-readers-affected">
          {{
            'compliance.readersDialog.' +
              (c.affected.length ? 'affects' : 'affectsNone')
              | transloco: { names: rowOf(c.affected) }
          }}
          {{ 'giveAccess.preview.undo' | transloco }}
        </p>
        <ul class="df-list">
          <li
            *ngFor="let r of c.found.readers; trackBy: trackReader"
            [attr.data-testid]="'cp-reader-' + r.kind + '-' + r.id">
            <div class="who">
              <span class="df-name">{{ r.name }}</span>
              <small *ngIf="!c.follows(r) && r.people.length">{{
                r.people.join(', ')
              }}</small>
              <ng-container *ngIf="!data.rehearses && !c.follows(r)">
                <small
                  *ngFor="let t of r.tables.slice(0, most)"
                  class="df-name">
                  {{ t.service }}.{{ t.table }}: {{ t.columns.join(', ') }}
                </small>
                <small *ngIf="r.tables.length > most">{{
                  'compliance.readersDialog.moreTables'
                    | transloco: { count: r.tables.length - most }
                }}</small>
                <small>
                  <df-read-period
                    [period]="calls.get(r)!.period"
                    [knownLink]="calls.get(r)!.known"
                    [notKnownLink]="calls.get(r)!.notKnown"
                    target="_blank"></df-read-period>
                </small>
                <small *ngIf="c.also(r) as also" [hidden]="!also.length">{{
                  'giveAccess.values.shares'
                    | transloco: { names: also.join(', ') }
                }}</small>
              </ng-container>
            </div>
            <span *ngIf="c.follows(r); else choose" class="follows">{{
              'compliance.readersDialog.follows'
                | transloco: { name: c.through(r)?.name }
            }}</span>
            <ng-template #choose>
              <df-values-choice
                [value]="c.valueOf(r)"
                [label]="r.name"
                (valueChange)="c.set(r, $event); chosen()"></df-values-choice>
            </ng-template>
          </li>
          <li *ngIf="c.asksNewKeys" data-testid="cp-reader-new-keys">
            <div class="who">
              <span>{{ 'dataMasking.callers.newKeys' | transloco }}</span>
              <small>{{
                'compliance.readersDialog.newKeys' | transloco
              }}</small>
            </div>
            <df-values-choice
              [value]="c.newKeys"
              [label]="'dataMasking.callers.newKeys' | transloco"
              (valueChange)="c.newKeys = $event; chosen()"></df-values-choice>
          </li>
        </ul>
        <df-rehearsal
          *ngIf="data.rehearses"
          [change]="change()"
          (rehearsed)="answer = $event"></df-rehearsal>
      </ng-container>
    </div>
    <ng-container *ngIf="choice() as c">
      <p class="after" data-testid="cp-still-open" role="status">
        <df-check-after [after]="afterwards()"></df-check-after>
        <ng-container *ngIf="stillOpen() as open">
          {{ 'compliance.readersDialog.open' | transloco: { open } }}
        </ng-container>
      </p>
    </ng-container>
    <div mat-dialog-actions>
      <button
        mat-flat-button
        color="primary"
        type="button"
        [disabled]="!choice()?.request"
        (click)="save()"
        data-testid="cp-readers-save">
        {{ 'giveAccess.preview.mask' | transloco }}
      </button>
      <button
        mat-button
        type="button"
        [mat-dialog-close]="null"
        data-testid="cp-readers-cancel">
        {{ 'compliance.cancel' | transloco }}
      </button>
    </div>
  `,
  styles: [
    `
      @use '../../shared/components/df-dialog-surface' as *;
      @include df-dialog-surface;

      .df-list {
        margin: var(--df-gap-item) 0;
      }

      li {
        align-items: start;
        display: flex;
        flex-wrap: wrap;
        gap: var(--df-gap-control) var(--df-gap-item);
        justify-content: space-between;
        padding-block: var(--df-gap-control);
      }

      .who {
        display: grid;
        flex: 1 1 280px;
        gap: var(--df-gap-word);
        min-width: 0;
        overflow-wrap: anywhere;
        /* The name stands on the line of the buttons beside it. */
        padding-top: var(--df-gap-control);
      }

      small,
      .follows {
        color: var(--df-text-2);
        font: var(--df-type-note);
      }

      p {
        margin: 0;
      }

      /* Stays in view while the list scrolls. */
      .after {
        border-top: 1px solid var(--df-border);
        padding: var(--df-inset) var(--df-gap-block) 0;
      }

      .after:empty {
        display: none;
      }
    `,
  ],
})
export class DfComplianceReadersDialogComponent {
  readonly data = inject<ReadersDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(
    MatDialogRef<DfComplianceReadersDialogComponent, ValuesRequest | null>
  );
  readonly most = TABLES_NAMED;
  readonly state = signal<'reading' | 'failed' | 'read'>('reading');
  readonly choice = signal<ReadersChoice | null>(null);
  readonly change = signal<RehearsalRequest | null>(null);
  answer: Rehearsal | null = null;
  private readonly transloco = inject(TranslocoService);
  private readonly rehearsal = inject(DfRehearsalService);
  /** How often each of them read, and the addresses of those calls. */
  readonly calls = new Map<
    FindingReader,
    { period: ReadPeriod; known: Params | null; notKnown: Params | null }
  >();

  constructor() {
    this.after$
      .pipe(
        switchMap((change): Observable<ChecksAfter> => {
          const choice = this.choice();
          // What was said is about another choice.
          this.checks.set(NOT_KNOWN);
          if (!change || !choice) return of(NOT_KNOWN);
          // Without an answer for this change, only the one for everybody
          // masked is known.
          const some = choice.left.length || choice.keysLeft;
          const known = {
            passes: null,
            open: some ? null : choice.found.stillOpen,
          };
          return (
            this.data.after?.(change).pipe(
              map(said =>
                said.open === undefined ? { ...said, ...known } : said
              ),
              catchError(() => of(known))
            ) ?? of(known)
          );
        }),
        takeUntilDestroyed()
      )
      .subscribe(said => this.checks.set(said));
    this.load();
  }

  load(): void {
    this.state.set('reading');
    askedTwice(this.data.read).subscribe(found => {
      this.state.set(found ? 'read' : 'failed');
      if (!found) return;
      for (const reader of found.readers) {
        const { reads, notKnown } = reader;
        const { since, days } = found;
        this.calls.set(reader, {
          period: { reads, notKnown, since, days },
          known: this.link(reader, 'filter'),
          notKnown: this.link(reader, 'notKnownFilter'),
        });
      }
      this.choice.set(new ReadersChoice(found, this.data.adminsOnly));
      this.chosen();
    });
  }

  chosen(): void {
    const callers = this.choice()?.request;
    this.change.set(callers ? { callers } : null);
    this.left.set(this.leftOver());
    const choice = this.choice();
    this.keys.set(!!choice && this.keysLeft(choice));
    this.after$.next(callers ?? null);
  }

  /** What the checks say after exactly this change. */
  private readonly checks = signal<ChecksAfter>(NOT_KNOWN);
  readonly stillOpen = computed(() => this.checks().open ?? null);
  private readonly left = signal<string[] | null>(null);
  private readonly keys = signal(false);
  readonly afterwards = computed(
    (): CheckAfter => ({
      passes: this.checks().passes,
      left: this.left(),
      newKeys: this.keys(),
    })
  );
  private readonly after$ = new Subject<ValuesRequest | null>();

  readonly rowOf = inRow;

  /** Asked here, or as they are where this check is not about them. */
  private keysLeft(choice: ReadersChoice): boolean {
    return choice.asksNewKeys ? choice.keysLeft : !!this.data.keysReal;
  }

  /** Everybody who gets real values afterwards, also those whom this check is
   *  not about. Null: nobody, as far as this list goes. */
  private leftOver(): string[] | null {
    const choice = this.choice();
    if (!choice) return null;
    const { real, undecided } = this.data;
    const names = [
      ...choice.stays.map(({ name, withoutReason }) =>
        withoutReason === 0
          ? this.transloco.translate('compliance.after.withReason', { name })
          : name
      ),
      ...choice.besides(real ?? []),
    ];
    return names.length || this.keysLeft(choice) || (real && !undecided)
      ? [...new Set(names)]
      : null;
  }

  /** A number is a link only where one list has exactly its calls. */
  private link(
    { tables }: FindingReader,
    of: 'filter' | 'notKnownFilter'
  ): Params | null {
    const found = tables.filter((t: FindingTable) => t[of]);
    return found.length === 1 ? logLink(found[0][of]!) : null;
  }

  save(): void {
    const request = this.choice()?.request;
    if (!request) return;
    const watch = watchedAfter(this.rehearsal, this.answer);
    this.ref.close({ ...request, ...(watch && { watch }) });
  }

  trackReader = (_: number, { kind, id }: FindingReader) => kind + id;
}

import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  OnChanges,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { finalize, map } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfValuesDialog } from 'src/app/shared/access/df-values-dialog';
import type { ValuesDialogData } from 'src/app/shared/access/df-values-dialog.component';
import {
  DfRealValuesService,
  Previous,
  RealValues,
  Values,
  ValuesCaller,
  ValuesChanged,
} from 'src/app/shared/access/df-real-values.service';
import { DfCallerValuesComponent } from 'src/app/shared/access/df-caller-values.component';
import { DfValuesChoiceComponent } from 'src/app/shared/access/df-values-choice.component';
import { DfRehearsalSinceComponent } from 'src/app/shared/rehearsal/df-rehearsal-since.component';
import type { Watched } from 'src/app/shared/rehearsal/rehearsal.types';
import {
  newKeysBut,
  sideOf,
  stateOf,
} from 'src/app/shared/access/values-state';
import { DfCallerStateComponent } from 'src/app/shared/access/df-caller-state.component';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { MaskedColumn } from '../data-masking.types';
import { DfMaskedValueComponent } from '../df-masked-value/df-masked-value.component';
import { relTime } from '../dm-time';
import { CallerColumn, CallerRow, callerRows } from './dm-callers.logic';

/** Who gets real values: everybody who reads personal data, each with the
 *  switch, and what new keys get. */ import { wayOf } from 'src/app/shared/access/what-arrives';

@Component({
  selector: 'df-dm-callers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    TranslocoPipe,
    DfCallerStateComponent,
    DfCallerValuesComponent,
    DfMaskedValueComponent,
    DfRehearsalSinceComponent,
    DfValuesChoiceComponent,
  ],
  templateUrl: './df-dm-callers.component.html',
  styleUrls: ['./df-dm-callers.component.scss'],
})
export class DfDmCallersComponent implements OnChanges {
  @Input({ required: true }) values!: RealValues;
  /** Every column, for what comes instead of a real value. */
  @Input() columns: MaskedColumn[] = [];
  /** Only those that can read this API, with what they get of it. */
  @Input() service: string | null = null;

  private realValues = inject(DfRealValuesService);
  private destroyRef = inject(DestroyRef);
  private dialog = inject(DfValuesDialog);
  private readonly madeAt = toSignal(
    inject(DfCallersService).live$.pipe(
      map(
        keys => new Map(keys?.map(({ keyId, createdAt }) => [keyId, createdAt]))
      )
    ),
    { initialValue: new Map<number, Date | null | undefined>() }
  );

  reading: CallerRow[] = [];
  quiet: CallerRow[] = [];
  open = new Set<string>();
  readonly ago = relTime;
  readonly wrong = signal('');
  readonly previous = signal<Previous | null>(null);
  readonly undone = signal(false);
  readonly watched = signal<Watched | null>(null);
  /** The row that was changed last, or 'defaults'. */
  readonly at = signal('defaults');
  readonly saving = signal(false);

  ngOnChanges(): void {
    const known = new Map(this.columns.map(c => [c.id, c]));
    const { service } = this;
    const all = this.values.callers;
    ({ reading: this.reading, quiet: this.quiet } = callerRows(
      service ? all.filter(c => stateOf(c, service).state !== 'none') : all,
      known,
      service ?? undefined
    ));
  }

  toggle({ id }: CallerRow): void {
    if (!this.open.delete(id)) this.open.add(id);
  }

  readonly newKeysBut = newKeysBut;

  /** AI signed in as an administrator gets real values as well. */
  get both(): boolean {
    return this.values.callers.some(
      caller => caller.kind === 'agent_as_admin' && sideOf(caller) === 'real'
    );
  }

  gives({ caller }: CallerRow): boolean {
    return caller.active && !caller.fixed && sideOf(caller) === 'real';
  }

  askDefaults(defaults: 'newKeys' | 'both', to: Values): void {
    this.ask({ defaults, to }, 'defaults');
  }

  /** Administrators keep what they get. */
  maskAi({ caller }: CallerRow, row: CallerRow): void {
    this.ask({ caller, to: 'masked' }, row.id);
  }

  private ask(asked: ValuesDialogData, at: string): void {
    if (this.saving()) return;
    this.dialog
      .open(asked)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(request => {
        if (!request) return;
        const { changes = [], ...more } = request;
        this.at.set(at);
        this.save(this.realValues.set(changes, more));
      });
  }

  /** Changes nothing, and nobody is asked again. */
  keepReal(): void {
    this.at.set('defaults');
    this.save(this.realValues.set([], { defaultsAnswered: true }), false);
  }

  /** Not what an older key with the same number read. */
  lastRead({ kind, id, lastReadAt }: ValuesCaller): string | null {
    const key = /(?:^|:key:)(\d+)$/.exec(kind === 'person' ? '' : id)?.[1];
    const made = key && this.madeAt().get(+key);
    return lastReadAt && made && new Date(lastReadAt) < made
      ? null
      : lastReadAt;
  }

  undo(): void {
    const previous = this.previous();
    if (previous) this.save(this.realValues.takeBack(previous), false, true);
  }

  private save(
    change: ReturnType<DfRealValuesService['set']>,
    offerUndo = true,
    takesBack = false
  ): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.wrong.set('');
    change
      .pipe(
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: ({ previous, watched }: ValuesChanged) => {
          this.previous.set(offerUndo ? previous : null);
          this.undone.set(takesBack);
          this.watched.set(watched ?? null);
        },
        error: error => this.wrong.set(normalizeError(error).message),
      });
  }

  trackRow = (_: number, { id }: CallerRow) => id;
  readonly wayOf = wayOf;
  trackColumn = (_: number, { id }: CallerColumn) => id;
}

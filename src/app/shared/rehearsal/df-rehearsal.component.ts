import { Clipboard } from '@angular/cdk/clipboard';
import { NgFor, NgIf, SlicePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import {
  TranslocoPipe,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
import { Subject, catchError, map, of, startWith, switchMap } from 'rxjs';
import { apartIn } from '../access/column-picks';
import type { Decisions } from '../access/df-personal-columns.service';
import type { Decided, RecordColumn } from '../access/one-record';
import { columnId } from '../access/real-values';
import { DfStatusCodesService } from '../access/df-status-codes.service';
import { DfRecordComponent, Picked } from './df-record.component';
import { DfRehearsalService } from './df-rehearsal.service';
import { RecordRow, Sample, byTable, rowOf } from './record-rows';
import {
  LIGHT,
  Program,
  Said,
  asToday,
  breaksOf,
  conclusionOf,
  isRisk,
  programsOf,
} from './rehearsal.logic';
import type {
  RecordedKind,
  Rehearsal,
  RehearsalRequest,
  RehearsedCaller,
  RehearsedColumn,
} from './rehearsal.types';
import { tellOwner } from './tell-owner';

/** What can be chosen in the answers, and what that needs to know. */
export interface Editing {
  /** Program -> all columns it can be chosen for, as they come now. The others
   *  only show what changes. */
  columns: ReadonlyMap<string, { name: string; columns: RehearsedColumn[] }>;
  scan: ReadonlyMap<string, RecordColumn>;
  alsoMasked: ReadonlyMap<string, string>;
  /** Single values can be chosen, not only their form. */
  picks: boolean;
  forms: boolean;
  /** This person may not give real values. */
  locked: boolean;
  decide: Decisions | null;
  /** Keys that name the same record, to say where they no longer match. */
  linked?: Map<string, string[]>;
  /** It is about one column, so its value is all there is to see. */
  oneColumn?: boolean;
}

export interface ProgramPick extends Picked {
  program: string;
}

interface Table {
  id: string;
  service: string;
  table: string;
  path: string;
  rows: RecordRow[];
  rest: string[];
}
interface Block extends Program {
  light: string;
  /** Between its name and the verdict, where that is no verb. */
  colon: string;
  tables: Table[];
  editable: boolean;
  /** Asked about, and nothing is chosen yet. */
  quiet: boolean;
  /** One of several: only its verdict, until somebody asks for the rest. */
  folds: boolean;
  /** What it can no longer do, in one line below its name. */
  breaks: string;
  /** What it could no longer do, where no record tells whether it does it. */
  risks: Said[];
  /** There is more to say than its first sentence. */
  more: boolean;
}

const COLON = /^(many\.)?notKnown/;
/** The key itself ends, and every call with it. */
const WHOLE = ['stops', 'stopsWithKey'];
/** Longer lists of kinds of calls are cut. */
const MOST_KINDS = 12;
const NOBODY: Rehearsal = { callers: [], more: 0, unchanged: [] };
const NOTHING: ReadonlyMap<string, string> = new Map();

/**
 * A change, rehearsed: every program it concerns, whether that goes on as
 * today, and its own answer now and then. One source for all changes: give it
 * the change, and it asks the server.
 */
@Component({
  selector: 'df-rehearsal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    SlicePipe,
    MatButtonModule,
    TranslocoPipe,
    DfRecordComponent,
  ],
  providers: [provideTranslocoScope('rehearsal')],
  templateUrl: './df-rehearsal.component.html',
  styleUrls: ['./df-rehearsal.component.scss'],
})
export class DfRehearsalComponent implements OnChanges {
  /** Null: nothing is chosen yet. */
  @Input({ required: true }) change: RehearsalRequest | null = null;
  /** What the lists alone say: shown while the calls are looked at, and where a
   *  server cannot look. Without it nothing is shown there. */
  @Input() plan: Rehearsal | null = null;
  @Input() editing: Editing | null = null;
  /** API -> its name for people. */
  @Input() labels: ReadonlyMap<string, string> = new Map();
  @Output() pick = new EventEmitter<ProgramPick>();
  /** A column whose key is to match the others of its record again. */
  @Output() mend = new EventEmitter<string>();
  @Output() decided = new EventEmitter<Decided>();
  /** The answer of the server; null while there is none. */
  @Output() rehearsed = new EventEmitter<Rehearsal | null>();

  private service = inject(DfRehearsalService);
  private answers = inject(DfStatusCodesService).answers;
  private transloco = inject(TranslocoService);
  private clipboard = inject(Clipboard);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly words = toSignal(
    this.transloco.selectTranslate('same', {}, 'rehearsal')
  );
  readonly state = signal<'looking' | 'ready' | 'failed'>('ready');
  private readonly answer = signal<Rehearsal | null>(null);
  private readonly given = signal<{
    plan: Rehearsal | null;
    editing: Editing | null;
    asked: boolean;
  }>({ plan: null, editing: null, asked: false });
  private readonly samples = signal<ReadonlyMap<string, Sample | null>>(
    new Map()
  );
  private asking = new Set<string>();
  private ask$ = new Subject<RehearsalRequest | null>();
  private last = '';

  readonly telling = signal<{ id: string; text: string } | null>(null);
  readonly copied = signal<'yes' | 'failed' | null>(null);
  readonly empty: ReadonlyMap<string, string> = new Map();
  readonly looking = signal('');
  private readonly opened = signal<ReadonlySet<string>>(new Set());

  private readonly shown = computed((): Rehearsal | null => {
    const { plan, asked } = this.given();
    if (!asked) return plan;
    return (this.state() === 'ready' && this.answer()) || plan;
  });
  readonly none = computed(() => {
    const shown = this.shown();
    return (
      this.given().asked &&
      this.state() === 'ready' &&
      !!this.answer() &&
      !shown?.callers.length
    );
  });
  readonly today = computed(() => {
    const answer = this.state() === 'ready' ? this.answer() : null;
    return asToday(
      answer?.unchanged ?? [],
      !!answer?.callers.some(({ columns }) => columns.length)
    );
  });
  readonly more = computed(() => this.shown()?.more ?? 0);

  readonly blocks = computed((): Block[] => {
    const { editing } = this.given();
    const samples = this.samples();
    const shown = this.shown() ?? NOBODY;
    const programs = programsOf(shown);
    // Whoever is asked about has a block, also before anything is chosen.
    const quiet = new Set<string>();
    for (const [id, { name, columns }] of editing?.columns ?? []) {
      if (programs.some(p => p.id === id) || !columns.length) continue;
      quiet.add(id);
      programs.push(unchangedProgram(id, name));
    }
    return programs.map((found, i) => {
      const breaks = quiet.has(found.id) ? '' : this.breaksWords(found.caller);
      const risks = breaks ? [] : found.notes.filter(isRisk);
      const program = {
        ...found,
        notes: found.notes.filter(note => !risks.includes(note)),
      };
      const editable = !!editing?.columns.has(program.id);
      const all = new Map(
        (editing?.columns.get(program.id)?.columns ?? []).map(c => [
          columnId(c),
          c,
        ])
      );
      program.caller.columns.forEach(c => {
        const known = all.get(columnId(c));
        // What it came as is known better where it is masked already.
        all.set(columnId(c), known ? { ...c, now: known.now } : c);
      });
      const apart =
        editable && editing?.linked
          ? apartIn(
              new Map(
                [...all].map(([id, { then }]) => [
                  id,
                  then.values === 'masked' ? then.format : null,
                ])
              ),
              editing.linked
            )
          : NOTHING;
      return {
        ...program,
        light: LIGHT[program.state],
        colon: COLON.test(program.verdict.key) ? ':' : '',
        editable,
        quiet: quiet.has(program.id),
        folds:
          i > 0 &&
          !editable &&
          (program.notes.length > 1 ||
            (!program.like && program.caller.columns.length > 0)),
        breaks,
        risks,
        more: program.notes.length > 1,
        tables:
          program.like && !editable
            ? []
            : byTable([...all.values()]).map(
                ({ id, service, table, columns }) =>
                  this.tableOf(
                    id,
                    service,
                    table,
                    columns,
                    samples.get(id) ?? null,
                    apart
                  )
              ),
      };
    });
  });
  /** "service_date is no longer a date, look-ups by denial_code find nothing.
   *  37 of 113 known calls change." */
  private breaksWords(caller: RehearsedCaller): string {
    const words = breaksOf(caller).map(({ key, params }) => ({
      calls: key.startsWith('breaks.calls'),
      text: this.transloco.translate<string>(`rehearsal.${key}`, params),
    }));
    const of = (calls: boolean) =>
      words.filter(one => one.calls === calls).map(({ text }) => text);
    const [first, second] = [of(false).join(', '), of(true).join(' ')];
    return first && `${first}.${second && ` ${second}`}`;
  }
  readonly single = computed(() => this.blocks().length === 1);
  /** What is true for all apps at once, before anything about one caller. */
  readonly conclusion = computed(() => {
    const answer = this.state() === 'ready' ? this.answer() : null;
    return answer && conclusionOf(answer);
  });
  /** Everything about the callers below a conclusion. */
  readonly detailed = signal(false);
  /** Below a conclusion one record is enough, until somebody asks. */
  readonly listed = computed(() => {
    const all = this.blocks();
    return this.conclusion() && !this.detailed()
      ? all.filter((block, i) => !i || block.editable)
      : all;
  });

  constructor() {
    this.ask$
      .pipe(
        switchMap(change =>
          change
            ? this.service.rehearse(change).pipe(
                map(answer => ({ state: 'ready' as const, answer })),
                startWith({ state: 'looking' as const, answer: null }),
                catchError(() => of({ state: 'failed' as const, answer: null }))
              )
            : of({ state: 'ready' as const, answer: null })
        ),
        takeUntilDestroyed()
      )
      .subscribe(({ state, answer }) => {
        if (state !== 'looking') this.answer.set(answer);
        this.state.set(state);
        this.rehearsed.emit(answer);
        this.readFirst();
      });
  }

  ngOnChanges({ change }: SimpleChanges): void {
    this.given.set({
      plan: this.plan,
      editing: this.editing,
      asked: !!this.change,
    });
    const id = JSON.stringify(this.change);
    if (change && id !== this.last) {
      this.last = id;
      this.detailed.set(false);
      this.telling.set(null);
      // Its answer changes the page around, which is being drawn just now.
      void Promise.resolve().then(() => this.ask$.next(this.change));
    }
    this.readFirst();
  }

  isOpen = ({ id }: Block): boolean => this.opened().has(id);
  /** Its record: the first one is there without asking. */
  showsRecord = (block: Block): boolean => !block.folds || this.isOpen(block);
  /** Its name stands above it. */
  isHeaded = ({ quiet, editable }: Block): boolean =>
    !(this.single() && quiet) && !(this.isSaid() && !editable);
  /** Its verdict follows from the sentence above all of them. */
  isSaid = (): boolean => !!this.conclusion() && !this.detailed();

  toggle(block: Block): void {
    const open = !this.isOpen(block);
    this.opened.update(all => {
      const next = new Set(all);
      if (open) next.add(block.id);
      else next.delete(block.id);
      return next;
    });
    if (open && block.tables[0]) this.read(block.tables[0]);
  }

  again(): void {
    this.ask$.next(this.change);
  }

  private tableOf(
    id: string,
    service: string,
    table: string,
    columns: RehearsedColumn[],
    sample: Sample | null,
    apart: ReadonlyMap<string, string>
  ): Table {
    const { editing } = this.given();
    const rows = columns.map(column => ({
      ...rowOf(column, editing?.scan.get(columnId(column)), sample),
      apart: apart.get(columnId(column)),
    }));
    // A date is what programs stumble over most often. The order does not
    // follow the choice, so that nothing moves below the pointer.
    rows.sort((a, b) => Number(!!b.isDate) - Number(!!a.isDate));
    const named = new Set(rows.map(({ name }) => name.toLowerCase()));
    return {
      id,
      service,
      table,
      path: `GET ${service}/_table/${table}`,
      rows,
      rest: Object.keys(sample?.row ?? {}).filter(
        name => !named.has(name.toLowerCase())
      ),
    };
  }

  /** Only what is on screen is read from the database behind the API. */
  private readFirst(): void {
    const first = this.blocks().find(({ tables }) => tables.length)?.tables[0];
    if (first) this.read(first);
  }

  read({ id, service, table, rows }: Table): void {
    if (this.asking.has(id)) return;
    this.asking.add(id);
    this.service
      .sample(
        service,
        table,
        rows.map(({ name }) => name)
      )
      .subscribe(sample =>
        this.samples.update(all => new Map(all).set(id, sample))
      );
  }

  /** Somebody else runs it and has to know. */
  canTell = ({ state, caller }: Program): boolean =>
    this.state() !== 'looking' &&
    caller.kind !== 'admins' &&
    ['stops', 'other', 'unknown'].includes(state);

  tell(program: Program): void {
    this.copied.set(null);
    if (this.telling()?.id === program.id) {
      this.telling.set(null);
      return;
    }
    const text = tellOwner(
      program,
      service => this.labels.get(service) || service,
      (key, params) => this.transloco.translate(`rehearsal.${key}`, params)
    );
    this.telling.set({ id: program.id, text });
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>('textarea')?.focus()
    );
  }

  copy(text: string): void {
    this.copied.set(this.clipboard.copy(text) ? 'yes' : 'failed');
  }

  /** Only some of its calls are refused, so which ones is what matters. */
  partly = ({ state, verdict }: Program): boolean =>
    state === 'stops' && !WHOLE.includes(verdict.key);

  kindsOf = ({ caller, state }: Program): RecordedKind[] =>
    caller.recorded
      .filter(({ status }) => state !== 'stops' || status === 'changes')
      .slice(0, MOST_KINDS);

  /** What such a call is answered then; empty where that is not told. */
  statusOf({ codes }: RecordedKind): string {
    if (codes.includes('key_stopped')) return `${this.answers().stopped}`;
    if (codes.includes('not_allowed')) return `${this.answers().notAllowed}`;
    return '';
  }

  wordsOf = ({ service, part, table, byId }: RecordedKind): string =>
    [service, part, table, byId ? '…' : ''].filter(Boolean).join('/');

  trackBreaking = (_: number, { program }: { program: { id: string } }) =>
    program.id;
  trackId = (_: number, { id }: { id: string }): string => id;
  trackName = (_: number, { name }: { name: string }): string => name;
  trackIndex = (index: number): number => index;
  trackSaid = (index: number, { key }: Said): string => `${index}${key}`;
}

/** Somebody who is asked about and for whom nothing is chosen yet. */
function unchangedProgram(id: string, name: string): Program {
  const at = id.indexOf('|');
  return {
    id,
    name,
    state: 'same',
    verdict: { key: id.startsWith('admins|') ? 'many.same' : 'same' },
    notes: [],
    like: null,
    caller: {
      kind: id.slice(0, at) as Program['caller']['kind'],
      id: id.slice(at + 1),
      name,
      roleId: null,
      verdict: 'same',
      kinds: null,
      calls: null,
      callsBy: null,
      callsFrom: null,
      why: [],
      notKnown: [],
      columns: [],
      writes: [],
      limit: null,
      recorded: [],
    },
  };
}

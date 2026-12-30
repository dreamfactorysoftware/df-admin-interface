import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Clipboard } from '@angular/cdk/clipboard';
import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostBinding,
  Input,
  OnChanges,
  OnDestroy,
  QueryList,
  SimpleChanges,
  ViewChildren,
  inject,
  signal,
} from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { Subscription, map, switchMap } from 'rxjs';
import { McpPaidService } from 'src/app/adf-mcp/mcp-paid.service';
import {
  SemanticKind,
  SemanticParam,
  SemanticRequest,
  SemanticRunResult,
  SemanticRunTarget,
  Translate,
  numberText,
  requestUrl,
  serverMessage,
  stableStringify,
} from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';

interface RunColumn {
  label: string;
  /** A calculated value: right aligned and locale formatted. */
  aggregate: boolean;
}

interface RunView {
  request: SemanticRequest;
  /** The whole result in one line, beside the button. */
  single: { text: string; unit: string } | null;
  table: { columns: RunColumn[]; rows: Array<Array<string | null>> } | null;
  /** How much of the result the table shows; empty when it shows all of it. */
  part: string;
  /** What Data Masking kept out of the result, a line each. */
  notes: string[];
  /** The result in words, for screen readers. */
  spoken: string;
}

/** Rows the table shows; the copied request returns the rest. */
const SHOWN_ROWS = 5;
/** Longest cell text put in the page. */
const CELL_CHARS = 300;

/**
 * Values typed for params, kept as long as the page (its route) they were
 * typed on: the same param of another entry, or of the same entry on the other
 * side of the page, starts with them.
 */
const TYPED = new WeakMap<object, Map<string, string>>();

/**
 * df-semantic-run: runs a metric, query or term and shows what comes back, in
 * place. The server only builds the request; it is sent as an ordinary read of
 * the signed-in user, so what shows is what that user may see.
 */
@Component({
  selector: 'df-semantic-run',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-semantic-run.component.html',
  styleUrls: ['./df-semantic-run.component.scss'],
  imports: [
    NgFor,
    NgIf,
    MatCheckboxModule,
    MatProgressBarModule,
    TranslocoPipe,
  ],
})
export class DfSemanticRunComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) service = '';
  /** null = there is nothing valid to run yet (the button is disabled). */
  @Input({ required: true }) target: SemanticRunTarget | null = null;
  /** The kind of entry behind an `{id}` target; a definition carries its own. */
  @Input() kind: SemanticKind | null = null;
  /** Values the agent would supply; asked for before the first run. */
  @Input() params: SemanticParam[] = [];
  @Input() unit = '';
  /** What the entry is called, for the name of the button. */
  @Input() name = '';

  @ViewChildren('param') private inputs!: QueryList<
    ElementRef<HTMLInputElement>
  >;

  readonly asking = signal(false);
  readonly running = signal(false);
  /** Reading this database can cost money: asked before the first run. */
  readonly costs = signal(false);
  readonly knowsCost = signal(false);
  readonly error = signal('');
  readonly view = signal<RunView | null>(null);
  readonly copied = signal(false);

  /** Beside the text while it is a button or one value; below it once it needs room. */
  @HostBinding('class.run-wide') get wide(): boolean {
    const view = this.view();
    return (
      this.asking() ||
      this.costs() ||
      !!this.error() ||
      !!view?.table ||
      !!view?.notes.length
    );
  }

  /** What the inputs start with. Not live: typing must not be written back. */
  initial: Record<string, string> = {};

  private api = inject(SemanticCatalogApiService);
  private transloco = inject(TranslocoService);
  private announcer = inject(LiveAnnouncer);
  private clipboard = inject(Clipboard);
  private cdr = inject(ChangeDetectorRef);
  private paid = inject(McpPaidService);
  private address = inject(DfServerAddressService);
  private page: object = inject(ActivatedRoute, { optional: true }) ?? this;
  private sub?: Subscription;
  private gate?: Subscription;
  private inputKey = '';

  private readonly t: Translate = (key, params) =>
    this.transloco.translate(`semanticCatalog.${key}`, params);

  ngOnChanges(changes: SimpleChanges): void {
    // A definition is compared by value, an editor may build an equal one on
    // every change detection. An id says nothing about what is behind it: a new
    // `{id}` object means the entry was saved or loaded again.
    const saved = !!changes['target'] && !!this.target && 'id' in this.target;
    const key = stableStringify([this.service, this.target, this.params]);
    if (key === this.inputKey && !saved) return;
    this.inputKey = key;
    this.reset();
    this.prefill();
  }

  ngOnDestroy(): void {
    this.gate?.unsubscribe();
    this.sub?.unsubscribe();
  }

  /** The first press asks for the params, when there are any. */
  press() {
    if (!this.target) return;
    if (this.params?.length && !this.asking()) {
      this.prefill();
      this.asking.set(true);
      this.cdr.detectChanges();
      this.inputs.first?.nativeElement.focus();
      return;
    }
    this.run();
  }

  onEnter(event: Event) {
    // Enter that only confirms a composed character (Japanese, Chinese).
    if ((event as KeyboardEvent).isComposing) return;
    // It runs the entry; it must not also submit the editor around it.
    event.preventDefault();
    event.stopPropagation();
    this.run();
  }

  /** A changed value: the result on screen no longer answers it. */
  onInput(param: SemanticParam, input: HTMLInputElement) {
    this.typed().set(this.typedKey(param), valueOf(input));
    this.reset();
  }

  inputType(param: SemanticParam): string {
    switch (param.type) {
      case 'integer':
      case 'number':
        return 'number';
      case 'date':
        return 'date';
      case 'boolean':
        return 'checkbox';
      default:
        return 'text';
    }
  }

  byName = (_: number, param: SemanticParam) => `${param.name} ${param.type}`;

  copy(view: RunView) {
    const url = requestUrl(view.request, this.address.origin());
    if (!this.clipboard.copy(url)) return;
    this.copied.set(true);
    void this.announcer.announce(this.t('run.copied'));
  }

  private run() {
    if (!this.target) return;
    this.sub?.unsubscribe();
    this.gate?.unsubscribe();
    // Which databases cost money may still be on its way.
    this.gate = this.paid.asksFirstBy(this.service).subscribe(asks => {
      if (asks) {
        if (!this.costs() || !this.knowsCost()) {
          this.costs.set(true);
          return;
        }
        this.paid.agree([{ name: this.service }]);
      }
      this.costs.set(false);
      this.send();
    });
  }

  private send() {
    const target = this.target;
    if (!target) return;
    const inputs = this.inputs.map(i => i.nativeElement);
    // The browser marks and focuses the first empty or malformed one.
    if (!inputs.every(i => i.reportValidity())) return;
    const values = Object.fromEntries(inputs.map(i => [i.name, valueOf(i)]));

    this.address.load().subscribe();
    this.error.set('');
    this.copied.set(false);
    this.running.set(true);
    this.sub = this.api
      .request(this.service, target, values)
      .pipe(
        switchMap(request =>
          this.api.run(request).pipe(map(r => this.toView(request, r)))
        )
      )
      .subscribe({
        next: view => {
          this.running.set(false);
          this.view.set(view);
          void this.announcer.announce(view.spoken);
        },
        error: err => {
          this.running.set(false);
          this.view.set(null);
          this.error.set(serverMessage(err, this.t));
          void this.announcer.announce(this.error());
        },
      });
  }

  private reset() {
    this.gate?.unsubscribe();
    this.sub?.unsubscribe();
    this.running.set(false);
    this.error.set('');
    this.view.set(null);
    this.copied.set(false);
  }

  private prefill() {
    const typed = this.typed();
    this.initial = Object.fromEntries(
      (this.params ?? []).map(p => [p.name, typed.get(this.typedKey(p)) ?? ''])
    );
  }

  private typed(): Map<string, string> {
    let typed = TYPED.get(this.page);
    if (!typed) TYPED.set(this.page, (typed = new Map()));
    return typed;
  }

  private typedKey(param: SemanticParam) {
    return JSON.stringify([this.service, param.name, param.type]);
  }

  /** A term answers with how many rows it means, a query with the rows. */
  private isTerm(): boolean {
    const target = this.target;
    return (target && 'kind' in target ? target.kind : this.kind) === 'term';
  }

  private toView(request: SemanticRequest, result: SemanticRunResult): RunView {
    const calculated = (request.columns ?? []).filter(c => c.aggregate);
    const missing = calculated.filter(c => notCalculated(c, result.rows));
    // Without any of its calculations a metric is a plain read of rows.
    const shown =
      missing.length && missing.length === calculated.length
        ? { single: null, table: null, part: '', spoken: '' }
        : this.show(request, result);
    const notes = [
      ...missing.map(({ label }) => this.t('run.notCalculated', { label })),
      ...this.maskingLine(result.masking),
    ];
    return {
      request,
      ...shown,
      notes,
      spoken: [shown.spoken, ...notes].filter(Boolean).join('. '),
    };
  }

  /** What was left out of the request, in the words of the Data Explorer. */
  private maskingLine(note: SemanticRunResult['masking']): string[] {
    if (!note) return [];
    const parts: string[] = [];
    if (note.filter) {
      parts.push(
        note.filter.length
          ? this.t('run.maskedFilter', { columns: note.filter.join(', ') })
          : this.t('run.maskedFilterAll')
      );
    }
    if (note.sort) {
      parts.push(this.t('run.maskedSort', { columns: note.sort.join(', ') }));
    }
    if (note.more) parts.push(this.t('run.maskedMore', { count: note.more }));
    return [parts.join(' · ')];
  }

  /** The result as one value or as a table. */
  private show(
    request: SemanticRequest,
    { rows, count }: SemanticRunResult
  ): Pick<RunView, 'single' | 'table' | 'part' | 'spoken'> {
    const locale = this.transloco.getActiveLang() || 'en';
    const single = (text: string, unit = '') => ({
      single: { text, unit },
      table: null,
      part: '',
      spoken: unit ? `${text} ${unit}` : text,
    });
    const rowsUnit = (n: number) => this.t(n === 1 ? 'run.row' : 'run.rows');

    // Fewer rows than asked for is all of them; otherwise only a count tells.
    const full = rows.length >= Number(request.query['limit'] ?? Infinity);
    const total = count ?? (full ? null : rows.length);
    if (!rows.length && !total) return single(this.t('run.none'));

    if (this.isTerm()) {
      return total === null
        ? single(`${numberText(rows.length, locale)}+`, rowsUnit(rows.length))
        : single(numberText(total, locale)!, rowsUnit(total));
    }

    const named = request.columns;
    if (named?.length === 1 && named[0].aggregate && rows.length === 1) {
      const value = Object.values(rows[0])[0];
      return isNothing(value)
        ? single(this.t('run.empty'))
        : single(numberText(value, locale) ?? cellText(value)!, this.unit);
    }

    const shown = rows.slice(0, SHOWN_ROWS);
    const keys = [...new Set(shown.flatMap(row => Object.keys(row)))];
    // Without keys labels go by position, which only holds while the row has
    // exactly those columns (and JavaScript moves keys that are whole numbers
    // to the front).
    const byPosition =
      named?.length === keys.length &&
      !keys.some(k => /^\d+$/.test(k)) &&
      !named.some(c => c.key);
    const columns: RunColumn[] = keys.map((key, i) => {
      const column = byPosition ? named[i] : named?.find(c => isKey(c, key));
      return {
        label: column?.label ?? key,
        aggregate: column?.aggregate ?? false,
      };
    });
    const calculated = columns.filter(c => c.aggregate);
    if (this.unit && calculated.length === 1) {
      calculated[0].label += ` (${this.unit})`;
    }
    const part =
      total === null
        ? this.t('run.first', { shown: shown.length })
        : total > shown.length
          ? this.t('run.firstOf', {
              shown: shown.length,
              count: numberText(total, locale),
            })
          : '';
    return {
      single: null,
      table: {
        columns,
        rows: shown.map(row =>
          keys.map((key, i) =>
            columns[i].aggregate
              ? (numberText(row[key], locale) ?? cellText(row[key]))
              : cellText(row[key])
          )
        ),
      },
      part,
      spoken: part || `${shown.length} ${rowsUnit(shown.length)}`,
    };
  }
}

type NamedColumn = NonNullable<SemanticRequest['columns']>[number];

/** Databases differ in the case they give the name of a calculation. */
function isKey(column: NamedColumn, key: string): boolean {
  return column.key?.toLowerCase() === key.toLowerCase();
}

/** Data Masking drops a calculation on a masked column from the request. */
function notCalculated(column: NamedColumn, rows: SemanticRunResult['rows']) {
  return (
    !!column.key &&
    rows.some(row => !Object.keys(row).some(key => isKey(column, key)))
  );
}

function isNothing(value: unknown): value is null | undefined {
  return value === null || value === undefined;
}

/** A value as the table shows it; null stays null, to look unlike ''. */
function cellText(value: unknown): string | null {
  if (isNothing(value)) return null;
  const text = typeof value === 'object' ? JSON.stringify(value) : `${value}`;
  return text.length > CELL_CHARS ? `${text.slice(0, CELL_CHARS)}…` : text;
}

/** Params travel as text: the server reads them by their declared type. */
function valueOf(input: HTMLInputElement): string {
  return input.type === 'checkbox' ? String(input.checked) : input.value.trim();
}

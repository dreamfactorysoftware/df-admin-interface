import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DoCheck,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import { COMMA, ENTER } from '@angular/cdk/keycodes';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipInputEvent, MatChipsModule } from '@angular/material/chips';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  PARAM_TYPES,
  SemanticParam,
  filterPlaceholders,
} from './semantic-catalog';
import {
  FilterCondition,
  FilterJoin,
  FilterOp,
  ValueKind,
  blankCondition,
  conditionProblem,
  fitsKind,
  isListOp,
  isNullOp,
  operatorsFor,
  paramColumns,
  paramNameFor,
  paramTypeFor,
  parseFilter,
  toParamName,
  valueKind,
  writeFilter,
} from './semantic-filter';
import { DfSemanticTablePickerComponent } from './df-semantic-table-picker.component';

/** The control a fixed value is typed in. */
export type ValueInput = 'text' | 'decimal' | 'date' | 'boolean';

/**
 * Columns hold text, but a date or true/false is picked. A stored value the
 * control could not show (a date with a time, 1 for true) stays in a text box.
 */
export function valueInput(kind: ValueKind, value: string): ValueInput {
  switch (kind) {
    case 'date':
      return !value || /^\d{4}-\d{2}-\d{2}$/.test(value) ? 'date' : 'text';
    case 'boolean':
      return !value || value === 'true' || value === 'false'
        ? 'boolean'
        : 'text';
    case 'integer':
    case 'number':
      return 'decimal';
    default:
      return 'text';
  }
}

/** A value a column is known to hold, and what it stands for. */
export interface KnownValue {
  value: string;
  name: string;
}

/** Operators that read differently for a date. */
const DATE_OPS: FilterOp[] = ['=', '>', '>=', '<', '<='];
/** With a time of day, a date means its midnight: only these two still read true. */
const DATETIME_OPS: FilterOp[] = ['>=', '<'];

interface Row extends FilterCondition {
  id: number;
  /** Its param still has the name it was given here, so that name follows. */
  autoName: boolean;
  /** The name as typed; the param has it in a form that can be stored. */
  nameText: string;
  /** The param as it was when someone started to type another name. */
  renaming?: SemanticParam;
  kind: ValueKind;
  input: ValueInput;
  columnError: string;
  valueError: string;
  invalid: ErrorStateMatcher;
}

/**
 * df-semantic-conditions: a DreamFactory filter as rows of column, operator
 * and value, all joined by the same and / or. A value is either fixed or a
 * {param} the agent fills in. A filter that rows cannot express (or an admin
 * who prefers it) uses the text itself, where each {placeholder} is a param.
 *
 * The filter only changes on an edit, and then only the edited row is written
 * anew: opening one never rewrites it.
 */
@Component({
  selector: 'df-semantic-conditions',
  standalone: true,
  templateUrl: './df-semantic-conditions.component.html',
  styleUrls: ['./df-semantic-conditions.component.scss'],
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatCheckboxModule,
    MatChipsModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatTooltipModule,
    TranslocoPipe,
    DfSemanticTablePickerComponent,
  ],
})
export class DfSemanticConditionsComponent implements OnChanges, DoCheck {
  @Input() filter = '';
  @Output() filterChange = new EventEmitter<string>();
  /** null = nobody fills anything in, every value is fixed. */
  @Input() params: SemanticParam[] | null = null;
  @Output() paramsChange = new EventEmitter<SemanticParam[]>();
  /** Column names; empty when unknown (free text). */
  @Input() columns: string[] = [];
  /** DreamFactory column types, where known. */
  @Input() types: Record<string, string> = {};
  /** What the schema says about a column, where it says anything. */
  @Input() descriptions: Record<string, string> = {};
  /** Values to suggest, by column. */
  @Input() values: Record<string, KnownValue[]> = {};
  /** There has to be a condition, so it starts with one to fill in. */
  @Input() required = false;
  /**
   * Whether the filter says everything on screen. A row with a column and no
   * value yet is not in the filter.
   */
  @Output() completeChange = new EventEmitter<boolean>();

  readonly separatorKeys = [ENTER, COMMA];
  readonly paramTypes = PARAM_TYPES;
  readonly joins: FilterJoin[] = ['and', 'or'];
  readonly isListOp = isListOp;
  readonly isNullOp = isNullOp;

  rows: Row[] = [];
  join: FilterJoin = 'and';
  asText = false;
  /** The text on screen could be rows as well. */
  fitsRows = true;

  /** The filter as last read or written here; any other value is news. */
  private seen: string | null = null;
  private complete = true;
  private checked = false;
  private nextId = 0;
  /** Every param seen, so retyping a name brings its type back. */
  private known = new Map<string, SemanticParam>();

  constructor(
    private host: ElementRef<HTMLElement>,
    private transloco: TranslocoService
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['params']) {
      this.params?.forEach(p => this.known.set(p.name, p));
    }
    if (this.filter !== this.seen) {
      this.load();
    } else if (changes['types']) {
      this.rows.forEach(r => this.setKind(r));
    }
  }

  ngDoCheck(): void {
    this.mark();
  }

  private mark() {
    for (const r of this.rows) {
      const { column, value } = this.problems(r);
      r.columnError = this.checked ? column : '';
      r.valueError = this.checked ? value : '';
    }
  }

  private load() {
    this.seen = this.filter;
    const parsed = parseFilter(this.filter);
    this.asText =
      !parsed || (!this.params && parsed.conditions.some(this.asks));
    this.fitsRows = !this.asText;
    this.join = parsed?.join ?? 'and';
    this.rows = this.asText ? [] : parsed!.conditions.map(c => this.row(c));
    if (!this.asText) this.keepOne();
  }

  private row(c: FilterCondition = blankCondition()): Row {
    const row: Row = {
      ...c,
      id: this.nextId++,
      autoName: false,
      nameText: c.param ?? '',
      kind: 'unknown',
      input: 'text',
      columnError: '',
      valueError: '',
      invalid: { isErrorState: () => !!row.valueError },
    };
    this.setKind(row);
    return row;
  }

  private keepOne() {
    if (this.required && !this.rows.length) this.rows = [this.row()];
  }

  private kindOf = (column: string): ValueKind => valueKind(this.types[column]);

  private setKind(r: Row) {
    r.kind = this.kindOf(r.column);
    r.input = valueInput(r.kind, r.value);
  }

  // ----- what is on screen, and whether it is enough -----

  /** Whether an agent fills in this value. */
  readonly asks = (r: FilterCondition): boolean =>
    r.param !== null && !isNullOp(r.op) && !isListOp(r.op);

  byId = (_: number, r: Row) => r.id;
  byName = (_: number, p: SemanticParam) => p.name;

  operators(r: Row): FilterOp[] {
    return operatorsFor(r.kind, r.op);
  }

  /** Several rows, several Remove buttons: each says which one it means. */
  removeLabel(r: Row): string {
    const key = r.column ? 'editor.remove' : 'conditions.remove';
    const label = this.transloco.translate(`semanticCatalog.${key}`);
    return r.column ? `${label} ${r.column}` : label;
  }

  opKey(r: Row, op: FilterOp): string {
    const day = /^date$/i.test(this.types[r.column] ?? '');
    return r.kind === 'date' && (day ? DATE_OPS : DATETIME_OPS).includes(op)
      ? `dateOps.${op}`
      : `ops.${op}`;
  }

  /** Known values that match what is typed; all of them once it is one. */
  suggestions(r: Row): KnownValue[] {
    const all = this.values[r.column] ?? [];
    const q = r.value.trim().toLowerCase();
    return !q || all.some(v => v.value.toLowerCase() === q)
      ? all
      : all.filter(
          v =>
            v.value.toLowerCase().startsWith(q) ||
            v.name.toLowerCase().includes(q)
        );
  }

  param(name: string | null): SemanticParam {
    return this.known.get(name ?? '') ?? { name: name ?? '', type: 'string' };
  }

  private isBlank(r: Row): boolean {
    return !r.column && !r.value && !r.values.length && r.param === null;
  }

  private problems(r: Row): { column: string; value: string } {
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate(`semanticCatalog.validation.${key}`, params);
    const none = { column: '', value: '' };
    if (r.source !== undefined) return none;
    if (this.isBlank(r) && !(this.required && this.rows.length === 1)) {
      return none;
    }
    const column = r.column ? '' : t('column');
    if (isNullOp(r.op) || this.asks(r)) return { column, value: '' };
    const values = isListOp(r.op) ? r.values : [r.value];
    if (!values.length || values.includes('')) {
      return { column, value: t('mapValue') };
    }
    if (!values.every(v => fitsKind(v, r.kind))) {
      return { column, value: t(r.kind) };
    }
    const text = column ? null : conditionProblem(this.plain(r), r.kind);
    return {
      column,
      value: text === null ? '' : t('notHere', { text }),
    };
  }

  /** The row as written: what the operator does not use is left out. */
  private plain(r: Row): FilterCondition {
    const { column, op, value, values, source } = r;
    return {
      column,
      op,
      value,
      values,
      source,
      param: this.asks(r) ? r.param : null,
    };
  }

  private isReady(r: Row): boolean {
    const { column, value } = this.problems(r);
    return !this.isBlank(r) && !column && !value;
  }

  get textError(): string {
    return this.checked && !this.isComplete()
      ? this.transloco.translate('semanticCatalog.validation.mapValue')
      : '';
  }

  readonly textInvalid: ErrorStateMatcher = {
    isErrorState: () => !!this.textError,
  };

  /** Show what is missing, if anything. The parent asks before it saves. */
  check(): boolean {
    this.checked = true;
    this.mark();
    return this.isComplete();
  }

  private isComplete(): boolean {
    return this.asText
      ? !this.required || !!this.filter.trim()
      : !this.rows.some(r => {
          const { column, value } = this.problems(r);
          return column || value;
        });
  }

  // ----- edits -----

  edit(r: Row, change: Partial<FilterCondition>) {
    Object.assign(r, change);
    delete r.source;
    this.write();
  }

  setColumn(r: Row, column: string) {
    r.column = column;
    this.setKind(r);
    if (!operatorsFor(r.kind, '=').includes(r.op)) {
      Object.assign(r, { op: '=', value: '', values: [] });
    }
    // Keep a value only if the new column could hold it.
    const picked = r.kind === 'date' || r.kind === 'boolean';
    if (!fitsKind(r.value, r.kind) || (picked && r.input === 'text')) {
      r.value = '';
    }
    this.setKind(r);
    this.edit(r, this.autoParam(r, { type: paramTypeFor(r.kind) }));
  }

  setOp(r: Row, op: FilterOp) {
    const change: Partial<FilterCondition> = {};
    if (isListOp(op) && !isListOp(r.op)) {
      Object.assign(change, { values: r.value ? [r.value] : [], value: '' });
    } else if (!isListOp(op) && isListOp(r.op)) {
      Object.assign(change, { value: r.values[0] ?? '', values: [] });
    }
    r.op = op;
    this.edit(r, { ...change, ...this.autoParam(r) });
  }

  addValue(r: Row, event: MatChipInputEvent) {
    const typed = (event.value ?? '')
      .split(',')
      .map(v => v.trim())
      .filter(v => v && !r.values.includes(v));
    event.chipInput?.clear();
    if (typed.length) {
      this.edit(r, { values: [...r.values, ...new Set(typed)] });
    }
  }

  removeValue(r: Row, value: string) {
    this.edit(r, { values: r.values.filter(v => v !== value) });
  }

  ask(r: Row, on: boolean) {
    r.autoName = on;
    if (on) r.param = null;
    this.edit(r, on ? this.autoParam(r) : { param: null });
  }

  /** Names in use by the other rows. */
  private taken(r: Row): string[] {
    return this.rows
      .filter(o => o !== r && this.asks(o))
      .map(o => o.param as string);
  }

  /**
   * The param of a row whose name nobody chose: the name fits its column and
   * operator, and takes the rest along. Nothing for any other row.
   */
  private autoParam(
    r: Row,
    change: Partial<SemanticParam> = {}
  ): Partial<FilterCondition> {
    if (!r.autoName || isNullOp(r.op) || isListOp(r.op)) return {};
    const name = paramNameFor(r.column, r.op, r.kind, this.taken(r));
    if (r.param === null) this.know(name, r.kind);
    else this.known.set(name, { ...this.param(r.param), ...change, name });
    r.nameText = name;
    return { param: name };
  }

  private know(name: string, kind: ValueKind) {
    if (this.known.has(name)) return;
    this.known.set(name, { type: paramTypeFor(kind), description: '', name });
  }

  /** On every key, so whatever shows the name follows it. */
  rename(r: Row, text: string) {
    const from = (r.renaming ??= this.param(r.param));
    const name = toParamName(text) || from.name;
    if (name === r.param) return;
    r.autoName = false;
    // Another row's param keeps what is known about it.
    if (!this.taken(r).includes(name)) this.known.set(name, { ...from, name });
    this.edit(r, { param: name });
  }

  /** The name as it is stored, once it is typed. */
  renamed(r: Row, input: HTMLInputElement) {
    r.renaming = undefined;
    input.value = r.nameText = r.param as string;
  }

  editParam(name: string | null, change: Partial<SemanticParam>) {
    this.known.set(name as string, { ...this.param(name), ...change });
    this.writeParams();
  }

  setJoin(join: FilterJoin) {
    this.join = join;
    this.write();
  }

  add() {
    this.rows.push(this.row());
    this.focus('.cond:last-child input');
  }

  remove(i: number) {
    this.rows.splice(i, 1);
    this.keepOne();
    this.write();
    this.focus('[data-testid="semantic-conditions-add"]');
  }

  setText(text: string) {
    this.fitsRows = parseFilter(text) !== null;
    this.emit(text);
  }

  /** Rows and text show the same filter, so switching changes nothing. */
  toggleText() {
    if (this.asText) {
      this.load();
    } else {
      this.asText = true;
      this.focus('textarea');
    }
    this.emitComplete();
  }

  // ----- out -----

  private write() {
    this.emit(
      writeFilter(
        {
          join: this.join,
          conditions: this.rows
            .filter(r => this.isReady(r))
            .map(r => this.plain(r)),
        },
        this.kindOf
      )
    );
  }

  private emit(filter: string) {
    this.seen = this.filter = filter;
    this.filterChange.emit(filter);
    this.writeParams();
    this.emitComplete();
  }

  /** The params the filter uses: those it had, in their order, then new ones. */
  private writeParams() {
    if (!this.params) return;
    const used = filterPlaceholders(this.filter);
    const had = this.params.map(p => p.name).filter(n => used.includes(n));
    const columns = this.asText ? paramColumns(this.filter) : {};
    this.params = [...new Set([...had, ...used])].map(name => {
      this.know(name, this.kindOf(columns[name] ?? ''));
      return this.param(name);
    });
    this.paramsChange.emit(this.params);
  }

  private emitComplete() {
    const complete = this.isComplete();
    if (complete === this.complete) return;
    this.complete = complete;
    this.completeChange.emit(complete);
  }

  private focus(selector: string) {
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus()
    );
  }
}

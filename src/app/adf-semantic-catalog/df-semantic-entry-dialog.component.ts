import {
  NgFor,
  NgIf,
  NgSwitch,
  NgSwitchCase,
  NgTemplateOutlet,
} from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  DoCheck,
  ElementRef,
  Inject,
  OnDestroy,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren,
  ViewContainerRef,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { COMMA, ENTER, ESCAPE, hasModifierKey } from '@angular/cdk/keycodes';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipInputEvent, MatChipsModule } from '@angular/material/chips';
import { ErrorStateMatcher } from '@angular/material/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  Subscription,
  catchError,
  filter as rxFilter,
  merge,
  of,
} from 'rxjs';
import {
  AGGREGATE_FUNCTIONS,
  MappedValue,
  MetricAggregate,
  NOTE_SEVERITIES,
  NoteSeverity,
  NoteTarget,
  SemanticDefinition,
  SemanticEntry,
  SemanticKind,
  SemanticParam,
  SemanticRunTarget,
  Translate,
  cleanDefinition,
  mappedValue,
  serverMessage,
  stableStringify,
  validateDefinition,
} from './semantic-catalog';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { McpPaidService } from 'src/app/adf-mcp/mcp-paid.service';
import { personalColumns } from 'src/app/adf-data-explorer/table-readers';
import {
  ColumnValues,
  SchemaTableInfo,
  SemanticCatalogApiService,
} from './semantic-catalog-api.service';
import {
  SortBy,
  ValueKind,
  canSortBy,
  fitsKind,
  parseOrder,
  valueKind,
  writeOrder,
} from './semantic-filter';
import { confirmSemantic } from './df-semantic-confirm-dialog.component';
import {
  DfSemanticConditionsComponent,
  KnownValue,
  ValueInput,
  valueInput,
} from './df-semantic-conditions.component';
import { DfSemanticRunComponent } from './df-semantic-run.component';
import { DfSemanticTablePickerComponent } from './df-semantic-table-picker.component';

export interface SemanticEntryDialogData {
  service: string;
  kind: SemanticKind;
  entry?: SemanticEntry;
  /** A new term is about this column. */
  target?: NoteTarget;
  /** null when the table list could not be loaded. */
  tables: string[] | null;
  /** The catalog's entries, if at hand: their terms name known values. */
  terms?: SemanticEntry[];
}

interface FoundValues {
  state: 'no' | 'covered' | 'costs' | 'many' | 'empty' | 'list';
  values: ColumnValues['values'];
}

const NOT_LOOKED: FoundValues = { state: 'no', values: [] };

type MapMode = 'any' | 'value' | 'filter';

/** Longest name the server stores. */
const NAME_MAX = 128;
/** A note is named after how it starts; a list row shows about this much. */
const NOTE_NAME_MAX = 60;

/** One object each, as they are inputs of the pickers. */
const NOTHING: Record<string, string> = {};
const NO_VALUES: Record<string, KnownValue[]> = {};

/** A name from a sentence, cut between words. */
export function nameFrom(text: string, max: number): string {
  const s = text.trim().replace(/\s+/g, ' ');
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1).replace(/\s+\S*$/, '');
  return (cut.length > max ? s.slice(0, max) : cut).replace(/[\s,;:]+$/, '');
}

/**
 * df-semantic-entry-dialog: create or edit one semantic catalog entry.
 *
 * One sheet per kind (term, metric, query, note) that reads like the thing it
 * defines, with table and column pickers fed by the service's _schema. What can
 * be checked here is shown next to its field; anything else (unknown column,
 * duplicate name) comes back as a 400 shown above the actions.
 *
 * Saving stores a draft; "Save and approve" then approves it. An approved entry
 * is saved and stays approved, or moves to the drafts. When only the approval is
 * refused the dialog stays open on the stored draft. However it is closed, it
 * returns what it stored, and nothing when it stored nothing.
 */
@Component({
  selector: 'df-semantic-entry-dialog',
  standalone: true,
  templateUrl: './df-semantic-entry-dialog.component.html',
  styleUrls: ['./df-semantic-entry-dialog.component.scss'],
  // Either the sheet or the whole dialog scrolls; open lists follow both.
  hostDirectives: [CdkScrollable],
  imports: [
    NgFor,
    NgIf,
    NgSwitch,
    NgSwitchCase,
    NgTemplateOutlet,
    CdkScrollable,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatChipsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    TranslocoPipe,
    DfSemanticConditionsComponent,
    DfSemanticRunComponent,
    DfSemanticTablePickerComponent,
  ],
})
export class DfSemanticEntryDialogComponent
  implements OnInit, DoCheck, OnDestroy
{
  readonly functions = AGGREGATE_FUNCTIONS;
  readonly severities = NOTE_SEVERITIES;
  readonly nameMax = NAME_MAX;
  /** A question can hold a comma, a synonym cannot. */
  readonly enterOnly = [ENTER];
  readonly enterOrComma = [ENTER, COMMA];

  kind: SemanticKind;
  /** The stored entry: the one opened, then whatever the last save returned. */
  entry: SemanticEntry | null = null;

  name = '';
  /** Until someone types a name, it follows the question or the note. */
  nameTyped = false;
  description = '';

  // term
  meaning = '';
  synonyms: string[] = [];
  mapTable = '';
  mapField = '';
  mapMode: MapMode = 'any';
  mapValue = '';
  mapInput: ValueInput = 'text';
  /** The stored value, so an untouched one goes back with its type. */
  private storedValue: MappedValue | undefined;
  /** The stored mapping has a value and a filter: show and keep both. */
  mapBoth = false;

  // metric + query
  table = '';
  params: SemanticParam[] = [];
  examples: string[] = [];

  // metric + query + term
  filter = '';
  /** A condition on screen is not in the filter yet. */
  filterComplete = true;

  /** term + note: shown to every role, not only to roles that read every table. */
  serviceWide = false;

  // note
  text = '';
  severity: NoteSeverity = 'warning';
  targets: NoteTarget[] = [];

  // metric
  aggregates: MetricAggregate[] = [];
  groupBy: string[] = [];
  unit = '';

  // query
  question = '';
  fields: string[] = [];
  order = '';
  /** null = the order says more than columns and directions: edited as text. */
  sorts: SortBy[] | null = [];
  limit: number | null = null;
  related: string[] = [];
  private storedRelated = '';

  optionsOpen = false;

  tables: string[] = [];
  private tableInfo: Record<string, SchemaTableInfo | null | undefined> = {};
  private terms?: SemanticEntry[];
  private loadingTerms?: Subscription;

  /** What has to be fixed, by field; filled once a save was tried. */
  errors: Record<string, string> = {};
  private tried = false;
  /** Shown above the actions: whatever has no field of its own. */
  problem = '';
  saving = false;
  /** What opened, or was last stored, for the unsaved-changes check. */
  private openedForm = '';
  private openedDefinition = '';
  private changedByDialog = false;
  private confirming = false;
  private matchers: Record<string, ErrorStateMatcher> = {};
  private runKey = '';
  private runTarget: SemanticRunTarget | null = null;

  @ViewChild(DfSemanticConditionsComponent)
  private conditions?: DfSemanticConditionsComponent;
  @ViewChildren(DfSemanticTablePickerComponent)
  private pickers!: QueryList<DfSemanticTablePickerComponent>;

  /** Keys under semanticCatalog, for the helpers that build messages. */
  readonly t: Translate = (key, params) =>
    this.transloco.translate(`semanticCatalog.${key}`, params);

  private readers = inject(TableReadersService);

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: SemanticEntryDialogData,
    private dialogRef: MatDialogRef<
      DfSemanticEntryDialogComponent,
      SemanticEntry
    >,
    private api: SemanticCatalogApiService,
    private transloco: TranslocoService,
    private dialog: MatDialog,
    private viewContainerRef: ViewContainerRef,
    private host: ElementRef<HTMLElement>
  ) {
    // Escape and the backdrop ask before they discard something typed.
    this.dialogRef.disableClose = true;
    merge(
      this.dialogRef.backdropClick(),
      this.dialogRef
        .keydownEvents()
        .pipe(rxFilter(e => e.keyCode === ESCAPE && !hasModifierKey(e)))
    ).subscribe(() => this.dismiss());
  }

  ngOnInit(): void {
    this.kind = this.data.entry?.kind ?? this.data.kind;
    this.tables = [...(this.data.tables ?? [])];
    this.terms = this.data.terms;
    this.entry = this.data.entry ?? null;
    this.starLabels = { '*': this.t('editor.rows') };
    if (this.entry) this.load(this.entry);
    else this.start();
    this.remember();
  }

  ngOnDestroy(): void {
    this.loadingTerms?.unsubscribe();
  }

  ngDoCheck(): void {
    // Once shown, an error goes away as soon as it is fixed.
    if (this.tried) this.errors = this.findErrors();
  }

  /** One empty row of whatever the kind is made of. */
  private start() {
    const { target } = this.data;
    if (this.kind === 'term' && target) {
      this.name = (target.field || target.table).replace(/_/g, ' ');
      this.mapTable = target.table;
      this.mapField = target.field ?? '';
      this.loadTable(target.table);
    }
    if (this.kind === 'metric') this.addAggregate();
    if (this.kind === 'query') this.addSort();
    if (this.kind === 'note') this.addTarget();
  }

  private load(e: SemanticEntry): void {
    this.name = e.name;
    this.nameTyped = true;
    this.description = e.description ?? '';
    if (e.status === 'stale') this.problem = e.stale_reason ?? '';
    const d = e.definition ?? {};
    this.serviceWide = d.service_wide === true;
    if (this.kind === 'term') this.loadTerm(d);
    else if (this.kind === 'note') this.loadNote(d);
    else this.loadRequest(d);
    this.optionsOpen ||=
      this.kind === 'note' ||
      !!this.description ||
      !!this.unit ||
      this.examples.length > 0 ||
      this.related.length > 0 ||
      this.aggregates.some(a => a.alias);
  }

  private loadTerm(d: any) {
    this.meaning = d.meaning ?? '';
    this.synonyms = [...(d.synonyms ?? [])];
    const map = d.maps_to;
    if (!map?.table) return;
    this.mapTable = map.table;
    this.mapField = map.field ?? '';
    this.storedValue = map.value;
    const hasValue = this.storedValue !== undefined;
    this.mapValue = hasValue ? String(this.storedValue) : '';
    this.filter = map.filter ?? '';
    this.mapBoth = hasValue && !!this.filter;
    this.mapMode = hasValue ? 'value' : this.filter ? 'filter' : 'any';
    this.loadTable(this.mapTable);
  }

  private loadNote(d: any) {
    this.text = d.text ?? '';
    this.severity = d.severity === 'info' ? 'info' : 'warning';
    this.targets = (d.applies_to ?? []).map((t: NoteTarget) => ({
      table: t.table,
      field: t.field ?? '',
    }));
    this.targets.forEach(t => this.loadTable(t.table));
    if (!this.targets.length) this.addTarget();
  }

  /** A metric or a query: both are requests on one table. */
  private loadRequest(d: any) {
    this.table = d.table ?? '';
    this.examples = [...(d.examples ?? [])];
    this.filter = d.filter ?? '';
    this.params = (d.params ?? []).map((p: SemanticParam) => ({
      name: p.name,
      type: p.type,
      description: p.description ?? '',
    }));
    if (this.kind === 'metric') {
      this.aggregates = (d.aggregates ?? []).map((a: MetricAggregate) => ({
        ...a,
        alias: a.alias ?? '',
      }));
      this.groupBy = [...(d.group_by ?? [])];
      this.unit = d.unit ?? '';
    } else {
      this.question = d.question ?? '';
      this.fields = [...(d.fields ?? [])];
      this.order = d.order ?? '';
      this.sorts = parseOrder(this.order);
      if (this.sorts && !this.sorts.length) this.addSort();
      this.limit = d.limit ?? null;
      this.storedRelated = d.related ?? '';
      this.related = this.relatedNames(this.storedRelated);
      this.optionsOpen = this.name !== nameFrom(this.question, NAME_MAX);
    }
    this.loadTable(this.table);
  }

  private relatedNames(related: string): string[] {
    return related
      .split(',')
      .map(s => s.trim())
      .filter(s => !!s);
  }

  // ----- leaving -----

  private formSnapshot(): string {
    return stableStringify([
      this.nameTyped ? this.name : '',
      this.description,
      this.rawDefinition(),
      this.filterComplete,
    ]);
  }

  private remember() {
    this.openedForm = this.formSnapshot();
    this.openedDefinition = stableStringify(this.rawDefinition());
  }

  /** Leaves without saving, and asks first when something would be lost. */
  dismiss() {
    if (this.saving || this.confirming) return;
    const from = document.activeElement as HTMLElement | null;
    // A half-typed synonym becomes a chip when its input loses focus.
    from?.blur();
    if (this.formSnapshot() === this.openedForm) {
      this.close();
      return;
    }
    this.confirming = true;
    confirmSemantic(
      this.dialog,
      this.viewContainerRef,
      {
        title: this.t('discard.title'),
        confirm: this.t('discard.confirm'),
        cancel: this.t('discard.keep'),
        danger: true,
      },
      from
    ).subscribe(ok => {
      this.confirming = false;
      if (ok) this.close();
    });
  }

  /** Returns what was stored, if anything was. */
  private close() {
    this.dialogRef.close(
      this.changedByDialog && this.entry ? this.entry : undefined
    );
  }

  // ----- schema pickers -----

  private loadTable(table: string) {
    if (!table || table in this.tableInfo) return;
    // Offer a stored table the schema no longer lists; with no list at all
    // the picker stays free text.
    if (this.tables.length && !this.tables.includes(table)) {
      this.tables = [...this.tables, table];
    }
    this.tableInfo[table] = undefined;
    if (this.kind !== 'note') this.loadTerms();
    this.api.table(this.data.service, table).subscribe(info => {
      this.tableInfo[table] = info;
      if (this.kind === 'term') this.setMapInput();
    });
  }

  /** Only suggestions come from them, so a failure just leaves those out. */
  private loadTerms() {
    if (this.terms || this.loadingTerms) return;
    this.loadingTerms = this.api
      .list(this.data.service)
      .pipe(catchError(() => of([])))
      .subscribe(entries => (this.terms = entries));
  }

  private valueCache?: {
    table: string;
    terms: SemanticEntry[];
    values: Record<string, KnownValue[]>;
  };

  /** The values of a table's columns that a term gives a meaning. */
  knownValues(table: string): Record<string, KnownValue[]> {
    const terms = this.terms;
    if (!table || !terms) return NO_VALUES;
    const cached = this.valueCache;
    if (cached?.table === table && cached.terms === terms) {
      return cached.values;
    }
    const values: Record<string, KnownValue[]> = {};
    for (const { kind, status, name, definition } of terms) {
      const map = definition?.maps_to;
      if (kind !== 'term' || status === 'stale' || map?.table !== table) {
        continue;
      }
      const value = String(map.value ?? '');
      if (map.field && value) (values[map.field] ??= []).push({ value, name });
    }
    this.valueCache = { table, terms, values };
    return values;
  }

  private fieldCache = new Map<string, string[]>();

  /**
   * Column names to offer: the known ones, then selected ones the schema no
   * longer has. Empty (so free text) when the columns are not known. The same
   * array is returned for the same question, as it is an input of the pickers.
   */
  fieldOptions(table: string, selected: string[] = []): string[] {
    const known = this.tableInfo[table]?.fields ?? [];
    if (!known.length) return known;
    const gone = selected.filter(s => s && !known.includes(s));
    if (!gone.length) return known;
    const key = JSON.stringify([table, gone]);
    let out = this.fieldCache.get(key);
    if (!out) this.fieldCache.set(key, (out = [...known, ...gone]));
    return out;
  }

  /** Columns are known, so they can be picked from a list. */
  hasFields(table: string): boolean {
    return !!this.tableInfo[table]?.fields.length;
  }

  /** Its columns are on their way, so the control for them must not change. */
  isReading(table: string): boolean {
    return table in this.tableInfo && this.tableInfo[table] === undefined;
  }

  typesOf(table: string): Record<string, string> {
    return this.tableInfo[table]?.types ?? NOTHING;
  }

  descriptionsOf(table: string): Record<string, string> {
    return this.tableInfo[table]?.descriptions ?? NOTHING;
  }

  relatedOptions(): string[] {
    const known = this.tableInfo[this.table]?.related ?? [];
    return [...known, ...this.related.filter(r => !known.includes(r))];
  }

  /** Keep the order columns were picked in: it is the order agents get. */
  readonly inPickedOrder = () => 0;

  onTableChange(table: string) {
    this.table = table;
    this.loadTable(table);
    this.aggregates = this.aggregates.map(a => ({
      ...a,
      field: a.field === '*' ? '*' : '',
    }));
    this.groupBy = [];
    this.fields = [];
    this.related = [];
    if (this.sorts) {
      this.sorts = [];
      this.addSort();
      this.writeSorts();
    }
  }

  // ----- term: where it is found -----

  onMapTableChange(table: string) {
    this.mapTable = table;
    this.loadTable(table);
    this.onMapFieldChange('');
    if (!table) this.mapMode = 'any';
  }

  onMapFieldChange(field: string) {
    this.mapField = field;
    // The stored value's type belonged to the column it was stored for.
    this.storedValue = undefined;
    if (!field && this.mapMode === 'value') {
      this.mapMode = this.mapBoth ? 'filter' : 'any';
    }
    this.setMapInput();
  }

  /** What the chosen column holds: the codes a meaning is written for. */
  found: FoundValues = NOT_LOOKED;
  private foundFor = '';

  private lookAtValues() {
    const { mapTable: table, mapField: field } = this;
    const id = JSON.stringify([table, field]);
    if (this.kind !== 'term' || id === this.foundFor) return;
    this.found = NOT_LOOKED;
    this.foundFor = '';
    if (!field || !this.tableInfo[table]) return;
    this.foundFor = id;
    this.readers.personal(this.data.service).subscribe(scan => {
      if (this.foundFor !== id) return;
      const personal = personalColumns(scan, table, [field]).some(
        c => c.name === field
      );
      this.paid.asksFirstBy(this.data.service).subscribe(asks => {
        if (this.foundFor !== id) return;
        this.knowsCost = false;
        if (asks) {
          this.found = { state: 'costs', values: [] };
        } else if (personal) this.found = { state: 'covered', values: [] };
        else this.showValues();
        this.changes.markForCheck();
      });
    });
  }

  knowsCost = false;
  private paid = inject(McpPaidService);
  private changes = inject(ChangeDetectorRef);

  /** Values of a database that costs money are read after a yes to that. */
  showPaidValues() {
    if (!this.knowsCost) return;
    this.paid.agree([{ name: this.data.service }]);
    this.showValues();
  }

  /** Values of a personal column are read only when somebody asks. */
  showValues() {
    const id = this.foundFor;
    this.found = NOT_LOOKED;
    this.api
      .values(this.data.service, this.mapTable, this.mapField)
      .subscribe(read => {
        if (this.foundFor !== id || !read) return;
        this.found = {
          state: read.more ? 'many' : read.values.length ? 'list' : 'empty',
          values: read.values,
        };
      });
  }

  pickValue(value: string) {
    this.setMapMode('value');
    this.storedValue = undefined;
    this.mapValue = value;
    this.setMapInput();
  }

  readonly trackValue = (_: number, v: { value: string }) => v.value;

  setMapMode(mode: MapMode) {
    this.mapMode = mode;
    this.filterComplete = true;
  }

  private get mapKind(): ValueKind {
    return valueKind(this.typesOf(this.mapTable)[this.mapField]);
  }

  private setMapInput() {
    this.lookAtValues();
    this.mapInput = valueInput(this.mapKind, this.mapValue);
  }

  get showMapFilter(): boolean {
    return (
      this.mapMode === 'filter' || (this.mapMode === 'value' && this.mapBoth)
    );
  }

  /** A value typed here gets the type its column has. */
  private typedMapValue(): MappedValue {
    if (this.storedValue !== undefined) {
      return mappedValue(this.storedValue, this.mapValue);
    }
    const s = this.mapValue.trim();
    const kind = this.mapKind;
    if (kind === 'boolean' && (s === 'true' || s === 'false')) {
      return s === 'true';
    }
    const numeric = kind === 'integer' || kind === 'number';
    return numeric && String(Number(s)) === s ? Number(s) : s;
  }

  // ----- note: what it is about -----

  addTarget() {
    this.targets.push({ table: '', field: '' });
  }

  removeTarget(i: number) {
    this.targets.splice(i, 1);
    if (!this.targets.length) this.addTarget();
  }

  onTargetTableChange(t: NoteTarget, table: string) {
    t.table = table;
    t.field = '';
    this.loadTable(table);
  }

  /** A term or a note without a table to tell who may see it. */
  private get noTable(): boolean {
    if (this.kind === 'term') return !this.mapTable;
    return this.kind === 'note' && !this.targets.some(t => t.table);
  }

  /** Only when no table tells who may see it, or when it is already on. */
  get showServiceWide(): boolean {
    return this.serviceWide || this.noTable;
  }

  // ----- name, synonyms, examples -----

  onNameChange(name: string) {
    this.name = name;
    this.nameTyped = !!name.trim();
  }

  onQuestionChange(question: string) {
    this.question = question;
    if (!this.nameTyped) this.name = nameFrom(question, NAME_MAX);
  }

  onTextChange(text: string) {
    this.text = text;
    if (this.nameTyped) return;
    const sentence = /^.*?[.!?](?=\s|$)/s.exec(text.trim())?.[0] ?? text;
    this.name = nameFrom(sentence, NOTE_NAME_MAX).replace(/\.$/, '');
  }

  addChip(list: string[], event: MatChipInputEvent) {
    const v = (event.value ?? '').trim();
    if (v && !list.includes(v)) list.push(v);
    event.chipInput?.clear();
  }

  removeChip(list: string[], value: string) {
    const i = list.indexOf(value);
    if (i >= 0) list.splice(i, 1);
  }

  /** Several Remove buttons in one group: each says which row it means. */
  removeLabel(what: string | undefined): string {
    const label = this.t('editor.remove');
    return what ? `${label} ${what}` : label;
  }

  // ----- metric: calculations -----

  addAggregate() {
    this.aggregates.push({ function: 'COUNT', field: '*', alias: '' });
  }

  removeAggregate(i: number) {
    this.aggregates.splice(i, 1);
  }

  onFunctionChange(a: MetricAggregate, fn: string) {
    a.function = fn;
    if (fn !== 'COUNT' && a.field === '*') a.field = '';
  }

  /** Columns picked from the list, in place: the caller's array stays the one. */
  pickColumns(list: string[], picked: string[]) {
    list.splice(0, list.length, ...picked);
  }

  /** `*` reads as "rows". */
  starLabels: Record<string, string> = {};
  private starCache = new WeakMap<string[], string[]>();

  /** What can be calculated: for a count, the rows themselves come first. */
  aggregateFieldOptions(a: MetricAggregate): string[] {
    const fields = this.fieldOptions(this.table, [
      a.field === '*' ? '' : a.field,
    ]);
    if (a.function !== 'COUNT') return fields;
    let out = this.starCache.get(fields);
    if (!out) this.starCache.set(fields, (out = ['*', ...fields]));
    return out;
  }

  /** "Count of rows", to tell the names of several calculations apart. */
  calculation(a: MetricAggregate): string {
    const field = a.field === '*' ? this.t('editor.rows') : a.field;
    return `${this.t('editor.functions.' + a.function)} ${this.t('editor.of')} ${field}`;
  }

  // ----- query: order -----

  addSort() {
    this.sorts = [...(this.sorts ?? []), { column: '', desc: false }];
  }

  removeSort(i: number) {
    this.sorts = (this.sorts ?? []).filter((_, n) => n !== i);
    this.writeSorts();
  }

  writeSorts() {
    this.order = writeOrder(this.sorts ?? []);
  }

  private sortCache = new WeakMap<string[], string[]>();

  sortOptions(column: string): string[] {
    const fields = this.fieldOptions(this.table, [column]);
    let out = this.sortCache.get(fields);
    if (!out) this.sortCache.set(fields, (out = fields.filter(canSortBy)));
    return out;
  }

  // ----- definition -----

  private rawDefinition(): any {
    if (this.kind === 'term') {
      return {
        meaning: this.meaning,
        synonyms: this.synonyms,
        maps_to: this.mapTable
          ? {
              table: this.mapTable,
              field: this.mapField,
              value:
                this.mapMode === 'value' ? this.typedMapValue() : undefined,
              filter: this.showMapFilter ? this.filter : '',
            }
          : undefined,
        service_wide: this.serviceWide,
      };
    }
    if (this.kind === 'note') {
      return {
        text: this.text,
        severity: this.severity,
        applies_to: this.targets.filter(t => t.table),
        service_wide: this.serviceWide,
      };
    }
    if (this.kind === 'metric') {
      return {
        table: this.table,
        aggregates: this.aggregates,
        filter: this.filter,
        group_by: this.groupBy,
        unit: this.unit,
        params: this.params,
        examples: this.examples,
      };
    }
    const same =
      this.relatedNames(this.storedRelated).join() === this.related.join();
    return {
      question: this.question,
      table: this.table,
      fields: this.fields,
      filter: this.filter,
      order: this.order,
      limit: this.limit,
      related: same ? this.storedRelated : this.related.join(','),
      params: this.params,
      examples: this.examples,
    };
  }

  /** As it is stored. A filter or order nobody edited goes back unchanged. */
  private definition(): SemanticDefinition {
    const raw = this.rawDefinition();
    const clean: any = cleanDefinition(this.kind, raw);
    const stored = this.entry?.definition;
    const keep = (from: any, to: any, now: any, key: string) => {
      if (from?.[key] && from[key] === now?.[key] && to) to[key] = from[key];
    };
    keep(stored, clean, raw, 'filter');
    keep(stored, clean, raw, 'order');
    keep(stored?.maps_to, clean.maps_to, raw.maps_to, 'filter');
    return clean;
  }

  // ----- checks -----

  /** Marks a field as wrong while `errors` has something for it. */
  invalid(field: string): ErrorStateMatcher {
    return (this.matchers[field] ??= {
      isErrorState: () => !!this.errors[field],
    });
  }

  /** What is missing in the definition, by field. */
  private definitionErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    const need = (ok: unknown, field: string, key: string) => {
      if (!ok) out[field] = this.t(`validation.${key}`);
    };
    if (this.kind === 'term') {
      need(this.meaning.trim(), 'meaning', 'meaning');
      if (this.mapTable && this.mapMode === 'value') {
        need(this.mapField, 'mapField', 'mapValueField');
        // An empty text is a value too, when it is the one stored.
        need(
          this.mapValue.trim() || this.storedValue === '',
          'mapValue',
          'mapValue'
        );
        if (!out['mapValue'] && this.mapValue !== String(this.storedValue)) {
          need(fitsKind(this.mapValue, this.mapKind), 'mapValue', this.mapKind);
        }
      }
      return out;
    }
    if (this.kind === 'note') {
      need(this.text.trim(), 'text', 'text');
      return out;
    }
    need(this.table.trim(), 'table', 'table');
    if (this.kind === 'metric') {
      this.aggregates.forEach((a, i) => need(a.field, `agg${i}`, 'column'));
      return out;
    }
    need(this.question.trim(), 'question', 'question');
    const n = this.limit;
    need(
      n === null || (Number.isInteger(n) && n >= 1 && n <= 1000),
      'limit',
      'limit'
    );
    return out;
  }

  private findErrors(): Record<string, string> {
    const errors = this.definitionErrors();
    // Without a table only roles that read every table get it. One stored that
    // way can stay so.
    if (
      this.noTable &&
      !this.serviceWide &&
      !(
        this.entry &&
        stableStringify(this.rawDefinition()) === this.openedDefinition
      )
    ) {
      errors['reach'] = this.t('validation.reach');
    }
    if (!this.name.trim()) errors['name'] = this.t('validation.name');
    return errors;
  }

  /** Every condition on screen is whole and in the filter. */
  private get filterReady(): boolean {
    if (this.kind === 'term') {
      if (!this.mapTable || !this.showMapFilter) return true;
      if (this.mapMode === 'filter' && !this.filter.trim()) return false;
      return this.filterComplete;
    }
    return this.kind === 'note' || this.filterComplete;
  }

  /** Whether this kind of entry answers with rows or numbers at all. */
  get canRun(): boolean {
    return (
      this.kind === 'metric' ||
      this.kind === 'query' ||
      (this.kind === 'term' && !!this.mapTable && this.mapMode !== 'any')
    );
  }

  /** What Run runs: the definition on screen, or null until it is whole. */
  get run(): SemanticRunTarget | null {
    const ready =
      this.canRun &&
      this.filterReady &&
      !Object.keys(this.definitionErrors()).length;
    const definition = ready ? this.definition() : null;
    // The same object for the same definition, as it is an input.
    const key = definition ? stableStringify(definition) : '';
    if (key !== this.runKey) {
      this.runKey = key;
      this.runTarget = definition ? { kind: this.kind, definition } : null;
    }
    return this.runTarget;
  }

  // ----- save -----

  /** Agents have it, so saving it must not take it away from them. */
  get isApproved(): boolean {
    return this.entry?.status === 'approved';
  }

  /** Store it, then make it approved or a draft if it is not that already. */
  save(approve: boolean) {
    if (this.saving) return;
    this.problem = '';
    this.tried = true;
    this.errors = this.findErrors();
    const whole = this.conditions?.check() ?? true;
    if (Object.keys(this.errors).length || !whole) {
      // Their name sits under More options.
      if (
        (this.kind === 'note' || this.kind === 'query') &&
        this.errors['name']
      ) {
        this.optionsOpen = true;
      }
      this.focusFirstError();
      return;
    }
    const definition = this.definition();
    const [other] = validateDefinition(
      this.kind,
      definition,
      this.name,
      this.t
    );
    if (other) {
      this.problem = other;
      return;
    }

    const from = document.activeElement as HTMLElement | null;
    this.saving = true;
    this.store(definition).subscribe({
      next: saved => {
        if (saved !== this.entry) {
          this.entry = saved;
          this.changedByDialog = true;
        }
        this.nameTyped = true;
        this.remember();
        if (approve !== (saved.status === 'approved')) {
          this.move(saved, approve, from);
        } else {
          this.close();
        }
      },
      error: err => {
        // One entry was sent, so its position in the request says nothing.
        this.refused(
          serverMessage(err, this.t).replace(
            /^resource\[0\](?: \(.*?\))?: /,
            ''
          ),
          from
        );
      },
    });
  }

  /** Create it, or send what changed; nothing when nothing did. */
  private store(definition: SemanticDefinition): Observable<SemanticEntry> {
    const name = this.name.trim();
    const description = this.description.trim();
    const e = this.entry;
    if (!e) {
      return this.api.create(this.data.service, {
        kind: this.kind,
        name,
        ...(description ? { description } : {}),
        definition,
      });
    }
    const patch: Parameters<SemanticCatalogApiService['update']>[2] = {};
    if (name !== e.name.trim()) patch.name = name;
    if (description !== (e.description ?? '').trim()) {
      patch.description = description;
    }
    if (
      stableStringify(this.rawDefinition()) !== this.openedDefinition &&
      stableStringify(definition) !== stableStringify(e.definition)
    ) {
      patch.definition = definition;
    }
    return Object.keys(patch).length
      ? this.api.update(this.data.service, e.id, patch)
      : of(e);
  }

  private move(
    saved: SemanticEntry,
    approve: boolean,
    from: HTMLElement | null
  ) {
    const { service } = this.data;
    const request = approve
      ? this.api.approve(service, saved.id)
      : this.api.unapprove(service, saved.id);
    request.subscribe({
      next: moved => this.dialogRef.close(moved),
      error: err => {
        const reason = serverMessage(err, this.t);
        if (!approve) {
          this.refused(reason, from);
          return;
        }
        const prefix = `Cannot approve '${saved.name}': `;
        this.refused(
          `${this.t('editor.approveFailed')} ${
            reason.startsWith(prefix) ? reason.slice(prefix.length) : reason
          }`,
          from
        );
      },
    });
  }

  private refused(problem: string, from: HTMLElement | null) {
    this.saving = false;
    this.problem = problem;
    // The button that was pressed was disabled meanwhile, which drops focus.
    setTimeout(() => from?.focus());
  }

  private focusFirstError() {
    setTimeout(() => {
      this.host.nativeElement
        .querySelector<HTMLElement>(
          '.mat-form-field-invalid :is(input, textarea, mat-select)'
        )
        ?.focus();
      // The list that opens with the focus would cover what is wrong.
      this.pickers.forEach(p => p.list?.closePanel());
    });
  }

  /** After a row was added or removed: the last control with the first of these. */
  focusLast(...testIds: string[]) {
    setTimeout(() => {
      for (const id of testIds) {
        const found = this.host.nativeElement.querySelectorAll<HTMLElement>(
          `[data-testid="${id}"]`
        );
        if (found.length) return found[found.length - 1].focus();
      }
    });
  }

  trackByIndex(i: number) {
    return i;
  }
}

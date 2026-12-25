import { NgFor, NgIf } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';
import { TABLE_PICKER_LIMIT, filterTables } from './semantic-catalog';

/**
 * df-semantic-table-picker: pick one table, or one column, by typing part of
 * its name.
 *
 * A mat-select rendered one option per name, which on a 1,000-table database
 * meant 1,000 DOM nodes per picker. This renders at most TABLE_PICKER_LIMIT
 * matches, only while it has the focus, and says how many more there are.
 *
 * The value only changes when an option is chosen (or, on blur, when the
 * text is exactly a name), so the editor does not reset dependent fields or
 * fetch `_schema/<partial>` on every keystroke. When the names could not be
 * loaded (`tables` empty), it takes free text instead.
 */
@Component({
  selector: 'df-semantic-table-picker',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    FormsModule,
    MatAutocompleteModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  template: `
    <mat-form-field
      appearance="outline"
      subscriptSizing="dynamic"
      class="sem-table-picker">
      <input
        matInput
        type="text"
        autocomplete="off"
        spellcheck="false"
        [id]="inputId"
        [class.sem-table-picker__name]="!labels[value]"
        [attr.aria-label]="label"
        [attr.data-testid]="testId"
        [name]="name"
        [placeholder]="placeholder || label"
        [required]="required"
        [errorStateMatcher]="invalid"
        [ngModel]="query"
        (ngModelChange)="onQuery($event)"
        (focus)="onFocus()"
        (blur)="commit(); focused = false"
        (keydown.enter)="commit()"
        [matAutocomplete]="auto"
        [matAutocompleteDisabled]="!tables.length" />
      <span
        *ngIf="tables.length"
        matSuffix
        class="sem-table-picker__arrow"
        aria-hidden="true"
        (click)="list?.openPanel()"></span>
      <mat-autocomplete
        #auto="matAutocomplete"
        [displayWith]="shown"
        (optionSelected)="onSelected($event)">
        <ng-container *ngIf="focused">
          <!-- mousedown keeps focus in the input, so blur does not commit the
               typed text before the option click lands. -->
          <mat-option
            *ngFor="let t of matches"
            [value]="t"
            (mousedown)="$event.preventDefault()"
            ><span [class.sem-table-picker__name]="!labels[t]">{{
              shown(t)
            }}</span
            ><span class="sem-table-picker__about" *ngIf="descriptions[t]">{{
              descriptions[t]
            }}</span></mat-option
          >
          <mat-option
            *ngIf="hidden > 0"
            disabled
            data-testid="semantic-table-picker-more">
            {{ 'semanticCatalog.picker.more' | transloco: { count: hidden } }}
          </mat-option>
          <mat-option *ngIf="!matches.length" disabled>
            {{ 'semanticCatalog.picker.none' | transloco: { query: query } }}
          </mat-option>
        </ng-container>
      </mat-autocomplete>
      <mat-error *ngIf="error">{{ error }}</mat-error>
    </mat-form-field>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .sem-table-picker {
        width: 100%;
      }
      /* The same triangle as in a mat-select. */
      .sem-table-picker__arrow {
        display: block;
        padding: 16px 16px 16px 8px;
      }
      .sem-table-picker__arrow::before {
        display: block;
        width: 10px;
        height: 5px;
        background: var(--mat-select-enabled-arrow-color);
        clip-path: polygon(0 0, 100% 0, 50% 100%);
        content: '';
      }
      .sem-table-picker__name:not(:placeholder-shown) {
        font-family: var(--df-font-mono);
      }
      .sem-table-picker__about {
        display: -webkit-box;
        overflow: hidden;
        color: var(--df-text-2);
        font-size: var(--df-font-size-xs);
        line-height: var(--df-lh-base);
        overflow-wrap: anywhere;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 3;
      }
    `,
  ],
})
export class DfSemanticTablePickerComponent implements OnChanges {
  private static count = 0;

  /** Known names; empty when they could not be loaded (free text). */
  @Input() tables: string[] = [];
  @Input() value = '';
  /** What it picks, for screen readers; also shown while it is empty. */
  @Input() label = '';
  @Input() placeholder = '';
  /** Names shown as a word instead, like `*` as "rows". */
  @Input() labels: Record<string, string> = {};
  /** What is known about a name, shown under it in the list. */
  @Input() descriptions: Record<string, string> = {};
  @Input() name = 'table';
  @Input() inputId = `sem-picker-${DfSemanticTablePickerComponent.count++}`;
  @Input() required = false;
  /** Shown under the field, which it marks as wrong. */
  @Input() error = '';
  @Input() testId = 'semantic-table-picker';
  @Input() limit = TABLE_PICKER_LIMIT;
  @Output() valueChange = new EventEmitter<string>();

  @ViewChild(MatAutocompleteTrigger) list?: MatAutocompleteTrigger;

  readonly invalid: ErrorStateMatcher = { isErrorState: () => !!this.error };
  readonly shown = (name: string): string => this.labels[name] ?? name ?? '';

  query = '';
  matches: string[] = [];
  hidden = 0;
  focused = false;

  ngOnChanges(changes: SimpleChanges): void {
    // While someone types, a list that arrives must not take the text away.
    if (changes['value'] || (changes['labels'] && !this.focused)) {
      this.query = this.shown(this.value);
    }
    this.refilter();
    // The list opens with the focus; names that load later open it then.
    if (this.focused && changes['tables']?.previousValue?.length === 0) {
      setTimeout(() => this.focused && this.list?.openPanel());
    }
  }

  onFocus() {
    this.focused = true;
    this.refilter();
  }

  onQuery(q: string) {
    this.query = q ?? '';
    this.refilter();
  }

  onSelected(event: MatAutocompleteSelectedEvent) {
    this.set(event.option.value);
  }

  /**
   * Blur or Enter: keep the text if it is a name (any case), take it as is
   * when the names are unknown, and otherwise go back to the last value.
   */
  commit() {
    const q = this.query.trim();
    if (q === this.shown(this.value)) return;
    if (!q) {
      this.set('');
      return;
    }
    if (!this.tables.length) {
      this.set(q);
      return;
    }
    const same = (a: string) => a.toLowerCase() === q.toLowerCase();
    const hit =
      this.tables.find(t => t === q) ??
      this.tables.find(t => same(t) || same(this.shown(t)));
    if (hit !== undefined) this.set(hit);
    else this.onQuery(this.shown(this.value));
  }

  private set(v: string) {
    this.query = this.shown(v);
    if (v !== (this.value ?? '')) {
      this.value = v;
      this.valueChange.emit(v);
    }
    this.refilter();
  }

  private refilter() {
    // A committed value lists everything again, so the panel is a browser
    // (first page) rather than one exact match.
    const q = this.query === this.shown(this.value) ? '' : this.query;
    const names = this.tables ?? [];
    const { matches, hidden } = filterTables(
      names.filter(t => !this.labels[t]),
      q,
      this.limit
    );
    const words = names.filter(t =>
      this.labels[t]?.toLowerCase().includes(q.trim().toLowerCase())
    );
    this.matches = [...words, ...matches];
    this.hidden = hidden;
  }
}

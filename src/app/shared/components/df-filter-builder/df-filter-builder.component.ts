import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule } from '@ngneat/transloco';

/** How a chosen operator consumes its value slot. */
type OperatorArity = 'binary' | 'list' | 'unary';

interface FilterOperator {
  /** Emitted verbatim into the compiled filter (DreamFactory SQL-like syntax). */
  value: string;
  /** i18n label key under `filterBuilder.op`. */
  labelKey: string;
  arity: OperatorArity;
  /** Wraps the value with SQL wildcards before quoting (contains / starts / ends). */
  wrap?: 'both' | 'start' | 'end';
}

/** One visual-builder row. */
interface FilterCondition {
  field: string;
  operator: string;
  value: string;
}

const NUMERIC = /^-?\d+(\.\d+)?$/;
const BOOLEAN = /^(true|false)$/i;

/**
 * Builds a DreamFactory `?filter=` string from field, operator and value rows
 * joined by one AND/OR. Without `fields` the field is a text input.
 */
@Component({
  selector: 'df-filter-builder',
  standalone: true,
  templateUrl: './df-filter-builder.component.html',
  styleUrls: ['./df-filter-builder.component.scss'],
  imports: [
    NgFor,
    NgIf,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    TranslocoModule,
  ],
})
export class DfFilterBuilderComponent {
  /** Column names from the introspected table schema. Empty = free-text field. */
  @Input() fields: string[] = [];

  /** The compiled filter, on every edit. */
  @Output() filterChange = new EventEmitter<string>();

  conjunction: 'and' | 'or' = 'and';
  conditions: FilterCondition[] = [this.blankCondition()];

  readonly operators: FilterOperator[] = [
    { value: '=', labelKey: 'eq', arity: 'binary' },
    { value: '!=', labelKey: 'neq', arity: 'binary' },
    { value: '>', labelKey: 'gt', arity: 'binary' },
    { value: '>=', labelKey: 'gte', arity: 'binary' },
    { value: '<', labelKey: 'lt', arity: 'binary' },
    { value: '<=', labelKey: 'lte', arity: 'binary' },
    { value: 'like', labelKey: 'like', arity: 'binary' },
    { value: 'contains', labelKey: 'contains', arity: 'binary', wrap: 'both' },
    {
      value: 'starts with',
      labelKey: 'startsWith',
      arity: 'binary',
      wrap: 'start',
    },
    { value: 'ends with', labelKey: 'endsWith', arity: 'binary', wrap: 'end' },
    { value: 'in', labelKey: 'in', arity: 'list' },
    { value: 'not in', labelKey: 'notIn', arity: 'list' },
    { value: 'is null', labelKey: 'isNull', arity: 'unary' },
    { value: 'is not null', labelKey: 'isNotNull', arity: 'unary' },
  ];

  arityOf(operator: string): OperatorArity {
    return this.operators.find(o => o.value === operator)?.arity ?? 'binary';
  }

  addCondition(): void {
    this.conditions.push(this.blankCondition());
  }

  removeCondition(index: number): void {
    this.conditions.splice(index, 1);
    if (!this.conditions.length) {
      this.conditions.push(this.blankCondition());
    }
    this.emit();
  }

  private blankCondition(): FilterCondition {
    return { field: '', operator: '=', value: '' };
  }

  compile(): string {
    const parts = this.conditions
      .map(c => this.compileCondition(c))
      .filter((s): s is string => s !== null);
    if (!parts.length) {
      return '';
    }
    return parts.join(this.conjunction === 'or' ? ' or ' : ' and ');
  }

  private compileCondition(c: FilterCondition): string | null {
    const field = c.field?.trim();
    if (!field || !c.operator) {
      return null;
    }
    const meta = this.operators.find(o => o.value === c.operator);
    const op = c.operator;

    if (meta?.arity === 'unary') {
      return `(${field} ${op})`;
    }

    const raw = (c.value ?? '').trim();
    if (!raw) {
      return null;
    }

    if (meta?.arity === 'list') {
      const items = raw
        .split(',')
        .map(v => v.trim())
        .filter(v => v.length)
        .map(v => this.quote(v))
        .join(', ');
      return items ? `(${field} ${op} (${items}))` : null;
    }

    if (meta?.wrap) {
      const wrapped =
        meta.wrap === 'both'
          ? `%${raw}%`
          : meta.wrap === 'start'
            ? `${raw}%`
            : `%${raw}`;
      // contains / starts with / ends with are LIKE sugar in the emitted string.
      return `(${field} like ${this.quote(wrapped)})`;
    }

    return `(${field} ${op} ${this.quote(raw)})`;
  }

  /** Quotes a value unless it is a number or boolean. A quote in the value is
   *  doubled, as SQL wants it. */
  private quote(value: string): string {
    if (NUMERIC.test(value) || BOOLEAN.test(value)) {
      return value;
    }
    return `'${value.replace(/'/g, "''")}'`;
  }

  emit(): void {
    this.filterChange.emit(this.compile());
  }

  trackByIndex(index: number): number {
    return index;
  }
}

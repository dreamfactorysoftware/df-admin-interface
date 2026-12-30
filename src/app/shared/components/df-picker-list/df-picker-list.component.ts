import { NgFor, NgIf } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Observable, Subject, Subscription, of } from 'rxjs';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  switchMap,
  tap,
} from 'rxjs/operators';

export type PickerId = number | string;

export interface PickerItem {
  id: PickerId;
  label: string;
  /** The API name, when `label` is a display label that others may share. */
  code?: string;
  /** Shown as the row's tooltip. */
  hint?: string;
  /** Extra text the search also matches. */
  keywords?: string;
}

/**
 * Pick any number of records from a list that stays the same size however many
 * there are: it scrolls inside a fixed height, renders `pageSize` rows at a
 * time, and gets a search box once it is long. When the host could only load
 * part of the collection (`truncated`), the search also asks the server.
 *
 * `single` lists take one answer: round marks and radio semantics, and arrow
 * keys move between the rows.
 *
 * Rows that were selected when the list was loaded or searched come first;
 * toggling a row never moves it.
 */
@Component({
  selector: 'df-picker-list',
  standalone: true,
  imports: [NgFor, NgIf, FormsModule, MatIconModule, TranslocoPipe],
  template: `
    <div class="picker" [attr.data-testid]="testId">
      <label
        *ngIf="searchable"
        class="picker__search"
        [attr.data-testid]="testId + '-search'">
        <mat-icon svgIcon="search"></mat-icon>
        <input
          type="search"
          autocomplete="off"
          [ngModel]="query"
          (ngModelChange)="onQuery($event)"
          [placeholder]="placeholder"
          [attr.aria-label]="placeholder" />
        <button
          *ngIf="query"
          type="button"
          class="picker__clear"
          [attr.aria-label]="'pickerList.clear' | transloco"
          (click)="onQuery('')">
          <mat-icon svgIcon="close"></mat-icon>
        </button>
      </label>

      <p
        *ngIf="status"
        class="picker__status"
        [attr.data-testid]="testId + '-status'">
        {{ status }}
      </p>

      <div *ngIf="loading" class="picker__muted">
        {{ 'pickerList.loading' | transloco: { noun: things } }}
      </div>

      <ul
        *ngIf="!loading && visible.length > 0"
        class="picker__list"
        [class.picker__list--bounded]="searchable"
        [attr.role]="single ? 'radiogroup' : null"
        [attr.aria-label]="single ? things : null"
        [attr.data-testid]="testId + '-list'">
        <li
          *ngFor="let it of visible; let i = index; trackBy: trackById"
          [attr.role]="single ? 'presentation' : null">
          <button
            type="button"
            class="picker__chip"
            [attr.role]="single ? 'radio' : null"
            [attr.aria-checked]="single ? isSelected(it.id) : null"
            [attr.aria-pressed]="single ? null : isSelected(it.id)"
            [attr.tabindex]="single && i !== tabStop ? -1 : null"
            [attr.title]="it.hint || null"
            [attr.data-testid]="testId + '-item'"
            [attr.data-id]="it.id"
            (keydown)="onArrow($event)"
            (click)="toggle.emit(it.id)">
            <span
              class="picker__box"
              [class.picker__box--round]="single"
              aria-hidden="true">
              <mat-icon
                *ngIf="!single && isSelected(it.id)"
                svgIcon="check"></mat-icon>
            </span>
            <span class="picker__label df-name">{{ it.label }}</span>
            <code *ngIf="it.code" class="picker__code">{{ it.code }}</code>
          </button>
          <button
            *ngIf="itemAction"
            type="button"
            class="picker__link"
            [attr.aria-label]="itemAction + ': ' + it.label"
            (click)="itemActionClick.emit(it)">
            {{ itemAction }}
          </button>
        </li>
        <li *ngIf="hiddenCount > 0" class="picker__more">
          <button
            type="button"
            class="picker__more-btn"
            [attr.data-testid]="testId + '-more'"
            (click)="showMore()">
            {{ 'pickerList.more' | transloco: { n: nextPage } }}
          </button>
        </li>
      </ul>

      <p
        *ngIf="!loading && query && visible.length === 0"
        class="picker__muted"
        [attr.data-testid]="testId + '-nomatch'">
        {{
          (searching ? 'pickerList.searching' : 'pickerList.noMatch')
            | transloco: { noun: things, query }
        }}
      </p>
    </div>
  `,
  styles: [
    `
      @use '../../../../styles/screens' as *;

      .picker {
        display: grid;
        gap: var(--df-gap-control);
        min-width: 0;
      }
      .picker__search {
        display: flex;
        align-items: center;
        gap: var(--df-gap-control);
        max-width: var(--df-field-l);
        height: var(--df-control);
        padding: 0 var(--df-inset);
        box-sizing: border-box;
        border: 1px solid var(--df-border-strong);
        border-radius: var(--df-radius-sm);
        background: var(--df-field);
        cursor: text;
      }
      .picker__search:focus-within {
        border-color: var(--df-text);
        box-shadow: inset 0 0 0 1px var(--df-text);
      }
      .mat-icon {
        flex: none;
        width: 16px;
        height: 16px;
      }
      .picker__search .mat-icon {
        color: var(--df-text-2);
      }
      input {
        flex: 1;
        min-width: 0;
        padding: 0;
        border: 0;
        outline: none;
        background: none;
        color: inherit;
        font: inherit;
      }
      input::placeholder {
        color: var(--df-text-faint);
      }
      input::-webkit-search-cancel-button {
        display: none;
      }
      button {
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .picker__clear {
        display: inline-flex;
        padding: var(--df-gap-word);
      }
      .picker__status,
      .picker__muted {
        margin: 0;
        color: var(--df-text-2);
        font: var(--df-type-note);
      }

      /* One surface of toggle rows, as many columns as fit. */
      .picker__list {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        gap: 0 var(--df-gap-item);
        margin: 0;
        padding: 0;
        list-style: none;
        border-block: 1px solid var(--df-border);
      }
      /* Keeps the page the same height at 10 or 1,000 records. */
      .picker__list--bounded {
        max-height: calc(var(--df-scroll) / 2);
        overflow-y: auto;
        overscroll-behavior: contain;
      }
      li {
        display: flex;
        align-items: center;
        gap: var(--df-gap-control);
        min-width: 0;
      }
      .picker__chip {
        flex: 1;
        display: flex;
        align-items: center;
        gap: var(--df-gap-control);
        min-width: 0;
        min-height: var(--df-control);
        padding: 0;
        text-align: left;
      }
      .picker__chip:hover {
        background: var(--df-hover);
      }
      .picker__chip:focus-visible {
        outline-offset: -2px;
      }
      .picker__box {
        flex: none;
        display: grid;
        place-items: center;
        width: 16px;
        height: 16px;
        box-sizing: border-box;
        border: 1px solid var(--df-border-strong);
        border-radius: var(--df-radius-sm);
        background: var(--df-field);
      }
      .picker__box .mat-icon {
        width: 12px;
        height: 12px;
      }
      .picker__chip[aria-pressed='true'] .picker__box {
        border-color: var(--df-text);
        background: var(--df-accent);
        color: var(--df-accent-contrast);
      }
      .picker__box--round {
        border-radius: 50%;
      }
      .picker__chip[aria-checked='true'] .picker__box {
        /* design: the dot of a chosen answer */
        border: 5px solid var(--df-text);
      }
      .picker__label {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .picker__code {
        flex: 0 1 auto;
        min-width: 0;
        margin-left: auto;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--df-text-2);
      }
      .picker__link {
        flex: none;
        padding-right: var(--df-gap-control);
        color: var(--df-text-2);
        font: var(--df-type-note);
        text-decoration: underline;
        text-underline-offset: 3px;
      }
      .picker__more {
        grid-column: 1 / -1;
      }
      .picker__more-btn {
        min-height: var(--df-control);
        padding: 0;
        color: var(--df-text-2);
        text-decoration: underline;
        text-underline-offset: 3px;
      }
      @include touch {
        .picker__link {
          min-width: var(--df-control-word);
          line-height: var(--df-control-word);
        }
        .picker__clear {
          padding: var(--df-inset);
          margin-right: calc(-1 * var(--df-inset));
        }
      }
    `,
  ],
})
export class DfPickerListComponent implements OnInit, OnChanges, OnDestroy {
  /** Everything the host managed to load, already filtered to what may be picked. */
  @Input({ required: true }) items: PickerItem[] = [];
  /** Ids currently picked. The host owns the selection; `toggle` asks it to change. */
  @Input() selected: PickerId[] = [];
  /** One answer instead of any number. */
  @Input() single = false;
  @Input() loading = false;
  /** Plural noun for copy, translated: "roles", "data services". */
  @Input() noun = '';
  /** True when the host could only load part of the collection. The status
   *  line says so and a query is also sent to `remoteSearch`. */
  @Input() truncated = false;
  /** Server-side search used while `truncated`; returns matching items. */
  @Input() remoteSearch?: (query: string) => Observable<PickerItem[]>;
  /** Rows rendered per page; "Show N more" adds another page. */
  @Input() pageSize = 60;
  /** Lists at or under this size render without a search box. */
  @Input() searchThreshold = 12;
  /** Optional second button after each row, such as "Reach" for a role. */
  @Input() itemAction = '';
  @Input() testId = 'picker';

  @Output() toggle = new EventEmitter<PickerId>();
  @Output() itemActionClick = new EventEmitter<PickerItem>();

  private transloco = inject(TranslocoService);

  query = '';
  searching = false;
  visible: PickerItem[] = [];
  hiddenCount = 0;

  private shown = 0;
  private pinned = new Set<PickerId>();
  private remote: PickerItem[] | null = null;
  private matches: PickerItem[] = [];
  private query$ = new Subject<string>();
  private sub?: Subscription;

  ngOnInit(): void {
    this.sub = this.query$
      .pipe(
        debounceTime(200),
        distinctUntilChanged(),
        switchMap(q => {
          const useRemote = this.truncated && !!this.remoteSearch && !!q.trim();
          if (!useRemote) {
            return of(null as PickerItem[] | null);
          }
          this.searching = true;
          return this.remoteSearch!(q.trim()).pipe(
            catchError(() => of([] as PickerItem[]))
          );
        }),
        tap(() => (this.searching = false))
      )
      .subscribe(remote => {
        this.remote = remote;
        this.recompute();
      });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['items'] || changes['pageSize']) {
      this.pin();
      this.shown = this.pageSize;
    }
    this.recompute();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get searchable(): boolean {
    return this.truncated || this.items.length > this.searchThreshold;
  }

  get placeholder(): string {
    return this.say('search');
  }

  get things(): string {
    return this.noun || this.transloco.translate('pickerList.items');
  }

  get nextPage(): number {
    return Math.min(this.hiddenCount, this.pageSize);
  }

  /** One short line about what the list is not showing; empty when it shows everything. */
  get status(): string {
    if (this.loading) return '';
    if (this.query) {
      if (this.searching) return this.say('searching');
      if (this.matches.length === 0) return '';
      return this.say('match', { n: this.matches.length });
    }
    if (this.truncated) {
      return this.say('truncated', { n: this.items.length });
    }
    if (this.hiddenCount > 0) {
      return this.say('shown', {
        visible: this.visible.length,
        n: this.items.length,
      });
    }
    return '';
  }

  private say(key: string, params: Record<string, unknown> = {}): string {
    return this.transloco.translate(`pickerList.${key}`, {
      noun: this.things,
      ...params,
    });
  }

  isSelected(id: PickerId): boolean {
    return this.selected.includes(id);
  }

  /** The one row Tab stops at in a `single` list. */
  get tabStop(): number {
    return Math.max(
      0,
      this.visible.findIndex(it => this.isSelected(it.id))
    );
  }

  /** Arrow keys choose the next row, as in any group of radio buttons. */
  onArrow(event: KeyboardEvent): void {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[
      event.key
    ];
    if (!this.single || !step) return;
    const row = event.currentTarget as HTMLButtonElement;
    const rows = Array.from(
      row
        .closest('ul')
        ?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []
    );
    const at = rows.indexOf(row);
    event.preventDefault();
    const next = rows[(at + step + rows.length) % rows.length];
    next.focus();
    next.click();
  }

  onQuery(q: string): void {
    this.query = q ?? '';
    this.shown = this.pageSize;
    this.pin();
    this.remote = null;
    this.recompute();
    this.query$.next(this.query);
  }

  showMore(): void {
    this.shown += this.pageSize;
    this.recompute();
  }

  trackById(_: number, it: PickerItem): PickerId {
    return it.id;
  }

  /** Snapshot the selection so selected rows lead the list without moving on toggle. */
  private pin(): void {
    this.pinned = new Set(this.selected);
  }

  private recompute(): void {
    const q = this.query.trim().toLowerCase();
    const source = this.remote ?? this.items;
    const filtered = q
      ? source.filter(
          it =>
            it.label.toLowerCase().includes(q) ||
            (it.code ?? '').toLowerCase().includes(q) ||
            (it.keywords ?? '').toLowerCase().includes(q)
        )
      : source;
    const lead = filtered.filter(it => this.pinned.has(it.id));
    const rest = filtered.filter(it => !this.pinned.has(it.id));
    this.matches = [...lead, ...rest];
    this.visible = this.matches.slice(0, this.shown);
    this.hiddenCount = this.matches.length - this.visible.length;
  }
}

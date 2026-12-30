import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfStatusMeaningComponent } from '../access/df-status-meaning.component';
import { costsPerUse } from '../rules/charged';
import { DfMarkComponent } from '../rules/df-mark.component';
import { DfRulesService } from '../rules/df-rules.service';
import { sayOf } from '../rules/say';
import {
  Place,
  isSensitive,
  placesOf,
  sensitiveFirst,
  writesOf,
} from './places';
import { isRefused, tryChange, tryTable } from './tries';

/** Names of tables in one line. */
const MOST_NAMED = 3;

const idOf = (api: string, table: string) => `${api}/${table}`;

/** What is tried with a table. */
type Act = 'read' | 'change';
interface Refusal {
  api: string;
  table: string;
  act: Act;
  /** 0: no answer at all. */
  status: number;
}

/**
 * Any table that a key may not read or not change, asked for with the key, to
 * see that the server refuses it. Those with sensitive columns stand first.
 * Nothing is tried that would be let in, and never a database that can cost
 * money.
 */
@Component({
  selector: 'df-try-forbidden',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    TranslocoPipe,
    DfMarkComponent,
    DfStatusMeaningComponent,
  ],
  template: `
    <div *ngIf="places().length; else none" class="df-field-row">
      <label class="df-field"
        >{{ 'liveData.forbidden.table' | transloco }}
        <select
          #box
          data-testid="forbidden-table"
          (change)="chosen.set(box.value)">
          <ng-container *ngFor="let group of groups(); trackBy: byLabel">
            <optgroup [label]="group.label | transloco">
              <option
                *ngFor="let one of group.places; trackBy: byPlace"
                [value]="keyOf(one)"
                [selected]="keyOf(one) === keyOf(place()!)">
                {{ nameOf(one) }}
              </option>
            </optgroup>
          </ng-container>
        </select></label
      >
      <button
        *ngFor="let act of acts(); trackBy: byAct"
        mat-stroked-button
        type="button"
        [attr.data-testid]="
          act === 'read' ? 'forbidden-try' : 'forbidden-change'
        "
        [attr.aria-disabled]="busy() || null"
        (click)="tryIt(act)">
        {{ 'liveData.forbidden.try.' + act | transloco }}
      </button>
    </div>
    <ng-template #none>
      <p class="quiet" data-testid="forbidden-none">
        {{
          (paid() ? 'liveData.forbidden.paid' : 'liveData.forbidden.none')
            | transloco
        }}
      </p>
    </ng-template>
    <p *ngIf="mayChange() as names" class="quiet" data-testid="forbidden-may">
      {{ 'liveData.forbidden.mayChange' | transloco: { names } }}
    </p>
    <ul
      *ngIf="tried().length"
      class="df-list"
      role="status"
      data-testid="forbidden-tried">
      <li *ngFor="let one of tried(); trackBy: byTried">
        <span class="df-name">{{ one.table }}</span
        >{{ ': '
        }}{{
          'liveData.forbidden.' +
            one.act +
            (refuses(one) ? '.refused' : one.status ? '.answered' : '.silent')
            | transloco: { status: one.status }
        }}<df-mark
          *ngIf="!refuses(one)"
          tone="no"
          [word]="'liveData.forbidden.wrong' | transloco"></df-mark>
      </li>
    </ul>
    <df-status-meaning
      *ngIf="refusedWith() as status"
      [status]="status"></df-status-meaning>
  `,
  styles: [
    `
      :host {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--df-gap-item);
        width: 100%;
        max-width: var(--df-measure);
        /* A word beside a field asks this column for its room. */
        container-type: inline-size;
      }
      .df-field {
        flex: 1 1 240px;
        max-width: var(--df-field-l);
      }
      .df-list li {
        overflow-wrap: anywhere;
      }
      .quiet {
        margin: 0;
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfTryForbiddenComponent {
  private rules = inject(DfRulesService);
  private destroyRef = inject(DestroyRef);
  private transloco = inject(TranslocoService);
  private texts = toSignal(this.transloco.events$);

  @Input({ required: true }) set keyId(id: number) {
    this.id.set(id);
    this.tried.set([]);
  }
  @Input({ required: true }) apiKey = '';

  private id = signal(0);
  readonly chosen = signal('');
  readonly busy = signal(false);
  /** The newest first. */
  readonly tried = signal<readonly Refusal[]>([]);

  /** What it reads, without what can cost money. */
  private found = computed(() => {
    const book = this.rules.book();
    if (!book || !this.id()) return null;
    const who = `key:${this.id()}`;
    const { reads, not, elsewhere } = placesOf(book, who);
    const all = [...not, ...elsewhere, ...reads];
    const free = (one: Place) => !costsPerUse(one.api);
    const may = new Set(writesOf(book, who, all).may);
    return {
      book,
      not: sensitiveFirst(book, [...not, ...elsewhere].filter(free)),
      only: reads.filter(one => free(one) && !may.has(one)),
      may: all.filter(one => may.has(one)),
      paid: all.some(one => !free(one) && !may.has(one)),
    };
  });
  /** Where something is refused: what it may not read, then what it only
   *  reads. */
  readonly places = computed<Place[]>(() => {
    const { not, only } = this.found() ?? { not: [], only: [] };
    return [...not, ...only];
  });
  readonly groups = computed(() => {
    const found = this.found();
    if (!found) return [];
    const { book, not, only } = found;
    return [
      {
        label: 'liveData.forbidden.sensitive',
        places: not.filter(one => isSensitive(book, one)),
      },
      {
        label: 'liveData.forbidden.others',
        places: not.filter(one => !isSensitive(book, one)),
      },
      { label: 'liveData.forbidden.readOnly', places: only },
    ].filter(({ places }) => places.length);
  });
  /** Nothing else is refused than what can cost money. */
  readonly paid = computed(() => !!this.found()?.paid);
  /** Stays on what was tried last. */
  readonly place = computed(() => {
    const places = this.places();
    return (
      places.find(one => this.keyOf(one) === this.chosen()) ?? places[0] ?? null
    );
  });
  /** What the server has to refuse with this table. */
  readonly acts = computed<Act[]>(() => {
    const [place, found] = [this.place(), this.found()];
    if (!place || !found) return [];
    return [
      ...(found.not.includes(place) ? (['read'] as const) : []),
      ...(found.may.includes(place) ? [] : (['change'] as const)),
    ];
  });
  /** Changing these would be let in, so nobody tries it. */
  readonly mayChange = computed(() => {
    const names = (this.found()?.may ?? []).map(this.nameOf);
    const more = names.length - MOST_NAMED;
    this.texts();
    const say = sayOf(this.transloco);
    return names.length
      ? say.list([
          ...names.slice(0, MOST_NAMED),
          ...(more > 0 ? [say.text('rules.more', { n: more })] : []),
        ])
      : '';
  });
  /** The number that needs a word, said once for all of them. */
  readonly refusedWith = computed(
    () => this.tried().find(one => this.refuses(one))?.status ?? 0
  );
  private several = computed(
    () => new Set(this.places().map(({ api }) => api.name)).size > 1
  );

  tryIt(act: Act): void {
    const place = this.place();
    if (!place || this.busy()) return;
    const { api, table } = place;
    const key = { id: this.id(), value: this.apiKey };
    this.busy.set(true);
    this.chosen.set(this.keyOf(place));
    (act === 'read'
      ? tryTable(key, api.name, table, false)
      : tryChange(key, api.name, table)
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ status }) => {
        const result = { api: api.name, table, act, status };
        this.busy.set(false);
        this.tried.update(all => [
          result,
          ...all.filter(
            one => this.byTried(0, one) !== this.byTried(0, result)
          ),
        ]);
      });
  }

  nameOf = ({ api, table }: Place): string =>
    this.several() ? `${table}, ${api.label}` : table;
  keyOf = ({ api, table }: Place): string => idOf(api.name, table);
  refuses = ({ status }: Refusal): boolean => isRefused(status);
  byAct = (_: number, act: Act) => act;
  byLabel = (_: number, { label }: { label: string }) => label;
  byPlace = (_: number, place: Place) => this.keyOf(place);
  byTried = (_: number, one: Refusal) =>
    `${one.act} ${idOf(one.api, one.table)}`;
}

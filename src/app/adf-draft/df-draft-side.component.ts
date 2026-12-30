import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfPeopleService } from 'src/app/shared/rules/people.service';
import { toSignal } from '@angular/core/rxjs-interop';
import { gets, placeOf, roleRef } from './draft-model';
import { DraftStore } from './draft.store';

/** So many columns are named beside their number. */
const NAMED = 6;

/** A place in the table of the draft. */
export interface Cell {
  ref: number;
  api: string;
  table: string;
}

/** What is still open in a draft: each with the one thing that settles it. */
@Component({
  selector: 'df-draft-side',
  standalone: true,
  imports: [NgFor, NgIf, MatButtonModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-draft-side.component.html',
  styleUrls: ['./draft.scss'],
  styles: [
    `
      :host {
        display: grid;
        align-content: start;
        gap: var(--df-gap-section);
      }
      section {
        display: grid;
        justify-items: start;
        gap: var(--df-gap-control);
      }
      .df-field,
      .two {
        width: 100%;
      }
      .two {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: var(--df-gap-item);
      }
    `,
  ],
})
export class DfDraftSideComponent {
  readonly store = inject(DraftStore);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private people = inject(DfPeopleService);

  /** Its columns are chosen in the table. */
  @Output() choose = new EventEmitter<Cell>();

  readonly canName = this.people.available;
  readonly known = toSignal(this.people.live$, { initialValue: null });
  /** Somebody else is asked what the columns are. */
  readonly asking = signal(false);

  /** New rows that are refused, by whom and where. */
  readonly blocked = computed(() =>
    (this.store.check()?.data?.blocks ?? []).flatMap(
      ({ role, service, table, columns }) => {
        const caller = this.store.callers().find(one => roleRef(one) === role);
        return caller
          ? [
              {
                ref: caller.ref,
                who: caller.name,
                api: service,
                table,
                columns,
              },
            ]
          : [];
      }
    )
  );

  /** For whom columns are held back, and in which table first. */
  readonly open = computed(() => {
    const found = new Map<
      number,
      { ref: number; who: string; api: string; table: string }
    >();
    for (const { ref, api, table } of this.store.undecided()) {
      if (found.has(ref)) continue;
      found.set(ref, {
        ref,
        who: this.store.caller(ref)?.name ?? '',
        api,
        table,
      });
    }
    return [...found.values()];
  });
  /** The columns, each once. */
  private names = computed(() => [
    ...new Set(
      this.store
        .undecided()
        .map(({ table, column }) => placeOf(table, column.name))
    ),
  ]);
  readonly left = computed(() => this.names().length);
  readonly named = computed(() => {
    const all = this.names();
    return all.length > NAMED
      ? `${all.slice(0, NAMED).join(', ')}, …`
      : all.join(', ');
  });
  /** Who changes rows of these tables: while the number of a row is held back
   *  too, a call cannot say which row it means. */
  readonly writers = computed(() => {
    const open = this.store.undecided();
    return this.store
      .callers()
      .filter(({ access }) =>
        open.some(({ api, table }) =>
          gets(access[api], table).some(
            verb => verb === 'change' || verb === 'delete'
          )
        )
      )
      .map(({ name }) => name)
      .join(', ');
  });

  /** Tables nobody has looked at for personal data. */
  readonly unseen = computed(() => {
    const byApi = new Map<
      string,
      { api: string; label: string; tables: string[]; costs: boolean }
    >();
    if (!this.store.covers()) return [];
    for (const { api, table } of this.store.newTables()) {
      const state = this.store.look(api, table)?.state;
      if (state !== 'cost' && state !== 'failed') continue;
      const one = byApi.get(api) ?? {
        api,
        label: this.store.api(api)?.label ?? api,
        tables: [],
        costs: false,
      };
      one.tables.push(table);
      one.costs ||= state === 'cost';
      byApi.set(api, one);
    }
    return [...byApi.values()];
  });

  /** Keys that do not exist yet have somebody who gets them. */
  readonly newKey = computed(() =>
    this.store.callers().some(({ existing, moves }) => !existing && !moves)
  );

  readonly needsMore = computed(() => {
    const needs = this.store.check()?.needs ?? [];
    return needs.length ? needs : null;
  });

  readonly anything = computed(
    () =>
      !!this.blocked().length ||
      !!this.open().length ||
      !!this.unseen().length ||
      (this.newKey() && this.canName())
  );

  /** The fields for whom to ask, also for whoever comes from the list. */
  ask(): void {
    this.asking.set(true);
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLInputElement>('[data-testid=draft-decider]')
        ?.focus()
    );
  }

  setReceiver(change: { name?: string; email?: string }): void {
    this.store.receiver.update(person => ({ ...person, ...change }));
  }

  /** A name that is known brings its address. */
  setDecider(change: { name?: string; email?: string }): void {
    const known = this.known()?.find(({ name }) => name === change.name);
    this.store.decider.update(person => ({
      ...person,
      ...change,
      ...(known?.email && { email: known.email }),
    }));
  }

  byIndex = (index: number) => index;
}

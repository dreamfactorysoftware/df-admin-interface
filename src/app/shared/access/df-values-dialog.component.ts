import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { TranslocoPipe, provideTranslocoScope } from '@ngneat/transloco';
import { catchError, forkJoin, map, of } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import type { MaskFormat } from 'src/app/adf-data-masking/data-masking.catalog';
import { DfSkeletonComponent } from '../components/df-skeleton/df-skeleton.component';
import {
  DfRehearsalComponent,
  Editing,
  ProgramPick,
} from '../rehearsal/df-rehearsal.component';
import { DfRehearsalService } from '../rehearsal/df-rehearsal.service';
import { alsoMaskedIn, columnsNow, plannedBy } from '../rehearsal/record-rows';
import type {
  FormatChange,
  Rehearsal,
  RehearsalRequest,
} from '../rehearsal/rehearsal.types';
import { tierOf } from 'src/app/adf-data-masking/data-masking.catalog';
import { silent } from '../utilities/http-contexts';
import { linkedKeys, mended, withPick } from './column-picks';
import { DfDecideColumnsComponent } from './df-decide-columns.component';
import { DfPersonalColumnsService } from './df-personal-columns.service';
import { DfRealValuesService } from './df-real-values.service';
import { DfValuesChoiceComponent } from './df-values-choice.component';
import { Decided, ScannedValue, decidedByForm, toColumn } from './one-record';
import { withAlike } from './personal-data';
import {
  CallerKind,
  ColumnRef,
  ScriptUse,
  Values,
  ValuesCaller,
  ValuesRequest,
  columnId,
  inRow,
  movesWith,
  sideOfGets,
} from './real-values';
import { stateOf } from './values-state';
import { Note, callerRequest, columnRequest } from './values-request';

/** One caller with its columns, or one column with those who read it. */
export type ValuesDialogData =
  | {
      caller: { kind: CallerKind; id: string; name: string };
      /** What somebody just asked for. */
      to?: Values;
    }
  | {
      column: ColumnRef;
      to?: Values;
      /** Said beside a mask, before it is saved. */
      note?: string;
    }
  /** New keys and what runs on the server, or AI as an administrator too. */
  | { defaults: 'newKeys' | 'both'; to?: Values };

const ADMIN_AI = 'agent_as_admin';

const WORD: Record<Values, string> = { masked: 'mask', real: 'real' };
/** A button has room for so many characters of a name. */
const LONG_NAME = 28;
const MOST_WATCHED = 3;
/** Masked for new keys too, unless somebody says otherwise: every number of a
 *  government, a card or a bank, passwords, and data about health. */
const newKeysToo = (kind: string | null | undefined) =>
  tierOf(kind) === 'restricted';

/**
 * What a change of masked and real values does, before anything is saved.
 * Closes with the request, which the opener sends, or with nothing.
 */
@Component({
  selector: 'df-values-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    TranslocoPipe,
    DfDecideColumnsComponent,
    DfSkeletonComponent,
    DfValuesChoiceComponent,
    DfRehearsalComponent,
  ],
  providers: [provideTranslocoScope('rehearsal')],
  template: `
    <h2 mat-dialog-title>
      {{
        'rehearsal.title.' + title.key + (more() ? 'More' : '')
          | transloco: { name: title.name, n: more() }
      }}
    </h2>
    <mat-dialog-content data-testid="values-preview">
      <p *ngIf="unread()" data-testid="values-unread">
        {{ 'giveAccess.preview.unread' | transloco }}
      </p>
      <df-values-choice
        *ngIf="defaults || (ofColumn && !to && byColumn())"
        [value]="side()"
        [locked]="!canGrant() && now() !== 'real'"
        [label]="
          'rehearsal.title.' + title.key | transloco: { name: title.name }
        "
        (valueChange)="setGeneral($event)"></df-values-choice>
      <ng-container *ngIf="ofColumn && side() === 'masked'">
        <mat-checkbox
          *ngIf="later() === 'ask'"
          color="primary"
          data-testid="values-new-keys"
          [checked]="alsoNew()"
          (change)="newKeys.set($event.checked)"
          >{{ 'rehearsal.newKeys.ask' | transloco }}</mat-checkbox
        >
        <p
          *ngIf="later() === 'ask' && !alsoNew()"
          data-testid="values-new-keys-left">
          {{ 'rehearsal.newKeys.left' | transloco }}
        </p>
        <p *ngIf="later() === 'real'" data-testid="values-new-keys-real">
          {{ 'rehearsal.newKeys.real' | transloco }}
        </p>
      </ng-container>
      <p *ngIf="note && side() === 'masked'" data-testid="values-note">
        {{ note }}
      </p>
      <p *ngIf="defaults">{{ 'giveAccess.defaults.' + side() | transloco }}</p>
      <section *ngIf="scripts() as uses" data-testid="values-scripts">
        <p>
          {{
            'giveAccess.defaults.' +
              (uses.list.length ? 'scripts' : 'noScripts') | transloco
          }}
        </p>
        <ul>
          <li *ngFor="let use of uses.list; trackBy: trackUse">
            <span class="df-name">{{ use.name }}</span
            >{{ ' ' }}
            <small
              >{{ 'giveAccess.defaults.kind.' + use.kind | transloco
              }}{{
                use.tables.length
                  ? ', ' + tablesOf(use)
                  : ', ' + ('giveAccess.defaults.notTold' | transloco)
              }}</small
            >
          </li>
          <li *ngIf="uses.more">
            {{ 'giveAccess.defaults.more' | transloco: { n: uses.more } }}
          </li>
        </ul>
      </section>
      <p *ngIf="failed() as note" role="alert">
        {{ note.key! | transloco: note.params
        }}<i class="df-square no" aria-hidden="true"></i>
      </p>
      <df-skeleton
        *ngIf="!ready(); else effect"
        variant="table-row"
        [count]="3"></df-skeleton>
      <ng-template #effect>
        <p *ngIf="coverable()" data-testid="values-stored">
          {{
            'giveAccess.values.asStored' + (more() ? 'More' : '')
              | transloco: { name: caller()?.name, n: more() }
          }}
          <button
            type="button"
            class="act"
            data-testid="values-cover"
            (click)="setGeneral('masked')">
            {{ 'giveAccess.values.cover' | transloco }}
          </button>
        </p>
        <!-- A mask does not cover them until somebody decides. -->
        <details
          *ngIf="to !== 'real' && undecided() as columns"
          [open]="!to"
          data-testid="values-to-check">
          <summary>
            {{ 'valuesState.onlyCheck' | transloco: columns }}
          </summary>
          <df-decide-columns
            [columns]="columns.list"
            (decided)="answered.set(true)"></df-decide-columns>
        </details>
        <df-rehearsal
          [change]="change()"
          [plan]="plan()"
          [editing]="editing()"
          [labels]="labels()"
          (pick)="choose($event)"
          (mend)="mend($event)"
          (decided)="noteDecision($event)"
          (rehearsed)="answer.set($event)"></df-rehearsal>
        <p *ngIf="!ofColumn && !defaults && !caller()?.reads?.length">
          {{ 'giveAccess.columns.none' | transloco: { name: caller()?.name } }}
        </p>
      </ng-template>
    </mat-dialog-content>
    <mat-dialog-actions>
      <p class="undo" role="status" data-testid="values-foot">
        {{
          (onlyDecides()
            ? answered()
              ? 'saved'
              : 'giveAccess.preview.atOnce'
            : asleep()
              ? 'giveAccess.preview.nothing'
              : 'giveAccess.preview.undo'
          ) | transloco
        }}
      </p>
      <button
        *ngIf="!onlyDecides()"
        mat-flat-button
        color="primary"
        type="button"
        [attr.cdkFocusInitial]="to === 'masked' ? '' : null"
        data-testid="values-preview-confirm"
        [attr.aria-disabled]="!agreed() || null"
        (click)="confirm()">
        {{ action().key | transloco: action() }}
      </button>
      <button
        mat-button
        mat-dialog-close
        type="button"
        [attr.cdkFocusInitial]="to === 'real' ? '' : null">
        {{ (onlyDecides() ? 'close' : 'cancel') | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      mat-dialog-content {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--df-gap-item);
      }
      p {
        margin: 0;
      }
      ul {
        margin: var(--df-gap-word) 0 0;
        padding: 0;
        list-style: none;
      }
      li {
        padding: var(--df-gap-word) 0;
      }
      small,
      .undo {
        color: var(--df-text-2);
      }
      small {
        font: var(--df-type-note);
      }
    `,
  ],
})
export class DfValuesDialogComponent {
  private data = inject<ValuesDialogData>(MAT_DIALOG_DATA);
  private ref = inject(MatDialogRef);
  private service = inject(DfRealValuesService);
  private masking = inject(DfDataMaskingApiService);
  private rehearsal = inject(DfRehearsalService);

  readonly ofColumn = 'column' in this.data ? this.data.column : null;
  readonly defaults = 'defaults' in this.data ? this.data.defaults : null;
  readonly to = this.data.to;
  readonly note = 'note' in this.data ? this.data.note : '';
  readonly values = toSignal(this.service.live$);
  readonly caller = computed(() => {
    const { data } = this;
    const { callers } = this.values() ?? {};
    if ('defaults' in data && data.defaults === 'both') {
      return callers?.find(({ kind }) => kind === ADMIN_AI);
    }
    return 'caller' in data
      ? callers?.find(
          ({ kind, id }) => kind === data.caller.kind && id === data.caller.id
        )
      : undefined;
  });
  /** Columns it gets as stored that nobody has decided about. The list stays
   *  while its last ones are answered. */
  readonly undecided = computed(() => {
    const caller = this.caller();
    if (!caller) return null;
    const list = stateOf(caller).check;
    this.hadUndecided ||= !!list.length;
    return this.hadUndecided ? { list, n: list.length } : null;
  });
  private hadUndecided = false;
  /** It gets something as stored, and nobody has asked for anything yet. */
  readonly coverable = computed(() => {
    const caller = this.caller();
    return (
      'caller' in this.data &&
      !this.to &&
      !this.wanted() &&
      !this.picks().size &&
      !!caller &&
      !caller.fixed &&
      stateOf(caller).real.length > 0
    );
  });
  readonly byColumn = computed(() => !!this.values()?.byColumn);
  readonly canGrant = computed(() => !!this.values()?.canGrant);
  /** What it gets in general now; a column has nothing of the kind. */
  readonly now = computed(() =>
    this.defaults
      ? (this.values()?.newKeys ?? null)
      : (this.caller()?.values ?? null)
  );
  private readonly wanted = signal(this.data.to ?? null);
  readonly general = computed(() => this.wanted() ?? this.now());
  /** What somebody said about new keys and scripts; null: nothing yet. */
  readonly newKeys = signal<boolean | null>(null);
  /** Mask the column for new keys and scripts too: on by itself for the kinds
   *  that no key gets by chance, else off, because nobody of them is in the
   *  picture below. */
  readonly alsoNew = computed(() => {
    const { ofColumn } = this;
    if (!ofColumn || this.side() !== 'masked' || this.later() !== 'ask') {
      return false;
    }
    const kind = this.scan()?.known.get(columnId(ofColumn))?.class;
    return this.newKeys() ?? newKeysToo(kind);
  });
  /** What a key made later gets of the column, or that it can be chosen. */
  readonly later = computed((): Values | 'ask' => {
    const values = this.values();
    const { ofColumn } = this;
    if (!values || !ofColumn) return 'masked';
    const id = columnId(ofColumn);
    const own = values.newKeysColumns?.find(c => columnId(c) === id)?.values;
    if ((own ?? values.newKeys) === 'masked') return 'masked';
    return values.columnNewKeys && !this.picks().size ? 'ask' : 'real';
  });
  /** Column id, or for a column "kind:id" of whoever reads it. */
  private readonly picks = signal<ReadonlyMap<string, Values>>(new Map());
  /** Column id -> the form it would come in, for everybody. */
  private readonly forms = signal<ReadonlyMap<string, MaskFormat>>(new Map());

  private readonly scan = toSignal(
    forkJoin({
      columns: this.masking
        .columns(undefined, silent())
        .pipe(catchError(() => of(null))),
      services: this.masking.tables(silent()).pipe(catchError(() => of(null))),
    }).pipe(
      map(({ columns, services }) => ({
        failed: !columns,
        known: new Map(
          withAlike((columns ?? []) as ScannedValue[]).map(
            c => [`${c.id}`, toColumn(c)] as const
          )
        ),
        linked: linkedKeys(
          (columns ?? []).map(({ service, table, column, key, alike }) => ({
            alike,
            table: `${service}.${table}`,
            column,
            key: key?.ref ? { ...key, ref: `${service}.${key.ref}` } : null,
          }))
        ),
        labels: new Map(
          (services ?? []).map(s => [s.service, s.label || s.service] as const)
        ),
      }))
    )
  );
  readonly labels = computed(() => this.scan()?.labels ?? new Map());
  private readonly decisions = toSignal(
    inject(DfPersonalColumnsService).decisions(),
    { initialValue: null }
  );

  private readonly refs = computed(
    () =>
      new Map(
        (this.caller()?.reads ?? []).flatMap(({ service, table, columns }) =>
          columns.map(({ name: column }) => {
            const ref = { service, table, column };
            return [columnId(ref), ref] as const;
          })
        )
      )
  );
  private readonly request = computed((): ValuesRequest | null => {
    const values = this.values();
    if (!values) return null;
    const { defaults } = this;
    if (defaults) {
      const ai = defaults === 'both' ? this.caller() : null;
      const side = this.general();
      if (!side) return null;
      const change = ai && callerRequest(ai, wholeTo(side), new Map());
      if (side === values.newKeys && !change && !values.ask) return null;
      return {
        ...change,
        newKeys: side,
        ...(values.ask && { defaultsAnswered: true }),
      };
    }
    const choice = {
      whole: !!this.wanted(),
      general: this.ofColumn ? this.wanted() : this.general(),
      picks: this.picks(),
      links: null,
      newKeys: this.alsoNew(),
    };
    if (this.ofColumn) {
      return columnRequest(values, this.ofColumn, choice);
    }
    const caller = this.caller();
    return caller ? callerRequest(caller, choice, this.refs()) : null;
  });
  private readonly formats = computed((): FormatChange[] =>
    [...this.forms()].flatMap(([id, format]) => {
      const ref =
        this.refs().get(id) ??
        (this.ofColumn && columnId(this.ofColumn) === id
          ? this.ofColumn
          : null);
      const known = this.scan()?.known.get(id);
      return ref && known?.id
        ? [
            {
              ...ref,
              id: known.id,
              format,
              was: known.ownFormat ?? null,
              ...decidedByForm(known),
            },
          ]
        : [];
    })
  );
  readonly change = computed((): RehearsalRequest | null => {
    const callers = this.request();
    const formats = this.formats();
    if (!callers && !formats.length) return null;
    return {
      ...(callers && { callers }),
      ...(formats.length && {
        columns: formats.map(({ service, table, column, format }) => ({
          service,
          table,
          column,
          format,
        })),
      }),
    };
  });
  /** What the server says; null while and where it says nothing. */
  readonly answer = signal<Rehearsal | null>(null);
  readonly plan = computed(() => {
    const values = this.values();
    const scan = this.scan();
    return values && scan && this.change()
      ? plannedBy(values, this.request() ?? {}, this.formats(), scan.known)
      : null;
  });
  readonly editing = computed((): Editing | null => {
    const values = this.values();
    const scan = this.scan();
    if (!values?.byColumn || !scan || this.defaults) return null;
    const picks = this.picks();
    const forms = this.forms();
    const columns: Editing['columns'] = new Map(
      this.asked().map(({ kind, id, name }) => {
        const program = `${kind}|${id}`;
        const all = columnsNow(values, program, scan.known).filter(c => {
          const at = columnId(c);
          if (this.ofColumn) return at === columnId(this.ofColumn);
          return (
            !this.to ||
            c.now.values !== this.to ||
            picks.has(at) ||
            forms.has(at)
          );
        });
        return [program, { name, columns: all }] as const;
      })
    );
    return {
      columns,
      scan: scan.known,
      alsoMasked: this.alsoMasked(),
      picks: true,
      forms: true,
      locked: !values.canGrant,
      decide: this.ofColumn ? null : this.decisions(),
      linked: scan.linked,
      oneColumn: !!this.ofColumn,
    };
  });
  /** Whose values can be chosen here. */
  private readonly asked = computed((): ValuesCaller[] => {
    const { ofColumn } = this;
    const caller = this.caller();
    if (!ofColumn) return caller ? [caller] : [];
    return (this.values()?.callers ?? []).filter(
      c =>
        c.active &&
        !c.fixed &&
        getsOf(c, ofColumn) &&
        (!this.to ||
          getsOf(c, ofColumn) !== this.to ||
          this.picks().has(`${c.kind}:${c.id}`))
    );
  });
  /** Who gets a column masked besides, now or with this change. */
  private readonly alsoMasked = computed(() => {
    const values = this.values();
    return values
      ? alsoMaskedIn(values, this.caller() ?? null, this.answer() ?? undefined)
      : new Map<string, string>();
  });
  /** The key or person behind an agent, while they get less than was asked
   *  for, in one column or in general. */
  private readonly behind = computed(() => {
    const caller = this.caller();
    if (caller?.kind !== 'agent') return null;
    const all = this.general() === 'real' && this.now() !== 'real';
    const real = [...this.picks()]
      .filter(([, values]) => values === 'real')
      .map(([id]) => id);
    return this.values()?.callers.find(
      ({ roleId, kind, values, reads }) =>
        roleId === caller.roleId &&
        (kind === 'key' || kind === 'person') &&
        ((all && values === 'masked') ||
          reads.some(({ service, table, columns }) =>
            columns.some(
              ({ name: column, gets }) =>
                gets === 'masked' &&
                real.includes(columnId({ service, table, column }))
            )
          ))
    );
  });
  readonly failed = computed((): Note | null => {
    if (
      this.values() === null ||
      (!this.byColumn() && !this.defaults && this.scan()?.failed)
    ) {
      return { key: 'giveAccess.preview.failed' };
    }
    if (this.change() && this.answer()?.allowed === false) {
      return { key: 'giveAccess.values.locked' };
    }
    const behind = this.behind();
    return behind
      ? { key: 'giveAccess.preview.behind', params: { name: behind.name } }
      : null;
  });
  /** Nothing but administrators and the inside of the server reads it. */
  readonly unread = computed(() => {
    const values = this.values();
    const { ofColumn } = this;
    return (
      !!values &&
      !!ofColumn &&
      !this.answer()?.canRead &&
      !values.callers.some(
        c =>
          c.active &&
          !['admins', ADMIN_AI].includes(c.kind) &&
          getsOf(c, ofColumn)
      )
    );
  });
  /** Null too where a server cannot tell what they read. */
  readonly scripts = computed(() => {
    const scripts = this.answer()?.scripts;
    return scripts && (scripts.known || scripts.list.length) ? scripts : null;
  });
  readonly ready = computed(() => !!this.values() && !!this.scan());

  readonly title =
    'defaults' in this.data
      ? { key: this.data.defaults, name: '' }
      : 'column' in this.data
        ? {
            key: this.to ? `${WORD[this.to]}Column` : 'column',
            name: `${this.data.column.table}.${this.data.column.column}`,
          }
        : {
            key: this.to ? WORD[this.to] : 'columns',
            name: this.data.caller.name,
          };

  /** A column is on one side while everybody gets it alike. */
  readonly side = computed(() => {
    if (this.wanted() || !this.ofColumn) return this.general();
    const ref = this.ofColumn;
    const all = new Set(
      (this.values()?.callers ?? [])
        .filter(c => c.active)
        .map(c => this.picks().get(`${c.kind}:${c.id}`) ?? getsOf(c, ref))
        .filter(Boolean)
    );
    return all.size === 1 ? ([...all][0] as Values) : null;
  });
  /** So many others have the same role, so it is for them, too. */
  readonly more = computed(() => {
    const [values, caller] = [this.values(), this.caller()];
    return !this.defaults && values && caller
      ? new Set(movesWith(values, caller, this.general() ?? undefined)).size
      : 0;
  });
  /** The button says what the change does, and for whom. */
  readonly action = computed((): { key: string; name: string; n?: number } => {
    const name = this.caller()?.name ?? '';
    // Whoever reads the column now has it masked already.
    if (this.request()?.newKeysColumns)
      return { key: 'rehearsal.do.maskNew', name };
    const side = this.sideThen();
    if (!side) return { key: 'giveAccess.preview.save', name };
    if (this.ofColumn) {
      const names = this.covered(this.ofColumn, side);
      const [first = '', ...more] = names;
      const whom =
        !first || first.length > LONG_NAME
          ? 'Short'
          : more.length
            ? 'More'
            : '';
      return {
        key: `rehearsal.do.${WORD[side]}${whom}`,
        name: first,
        n: more.length,
      };
    }
    const n = this.more();
    const whom = this.defaults
      ? this.defaults === 'newKeys'
        ? 'New'
        : 'Short'
      : name.length > LONG_NAME
        ? 'Short'
        : n
          ? 'More'
          : '';
    return { key: `rehearsal.do.${WORD[side]}${whom}`, name, n };
  });
  /** Whoever gets the column otherwise after it, by name. */
  private covered(ref: ColumnRef, side: Values): string[] {
    const names = (this.values()?.callers ?? [])
      .filter(c => {
        const gets = c.active && !c.fixed && getsOf(c, ref);
        return gets && gets !== side;
      })
      .map(({ name }) => name);
    return [...new Set(names)];
  }
  private readonly sideThen = computed((): Values | null => {
    if (this.defaults) return this.general();
    if (this.ofColumn) {
      return !this.picks().size && !this.formats().length
        ? this.wanted()
        : null;
    }
    const caller = this.caller();
    const own = this.plan()?.callers.find(
      ({ kind, id }) => kind === caller?.kind && id === caller.id
    );
    if (!own) return this.wanted();
    const sides = new Set(
      own.columns.map(({ now, then }) =>
        now.values === then.values ? null : then.values
      )
    );
    return sides.size === 1 ? [...sides][0] : null;
  });
  /** A decision about a column was saved here. */
  readonly answered = signal(false);
  /** The answers about the columns are saved one by one. There is something
   *  for a button to save once the values of a column are changed. */
  readonly onlyDecides = computed(
    () => !this.to && !!this.undecided() && !this.change()
  );
  readonly agreed = computed(() => !!this.change() && !this.failed());

  setGeneral(values: Values): void {
    this.wanted.set(values);
    this.picks.set(new Map());
    this.answer.set(null);
  }

  choose({ program, row, values, format }: ProgramPick): void {
    const known = this.scan()?.known.get(row.id);
    if (format) {
      this.forms.update(forms => {
        const all = new Map(forms).set(row.id, format);
        if (known?.format === format) all.delete(row.id);
        return all;
      });
    } else if (values === 'real') {
      this.forms.update(forms => {
        const all = new Map(forms);
        // It would change for others only.
        all.delete(row.id);
        return all;
      });
    }
    if (this.ofColumn) {
      const at = program.replace('|', ':');
      const caller = this.asked().find(
        ({ kind, id }) => `${kind}:${id}` === at
      );
      const before = this.wanted() ?? (caller && getsOf(caller, this.ofColumn));
      this.picks.update(picks =>
        without(new Map(picks).set(at, values), at, before)
      );
      return;
    }
    const linked = this.scan()?.linked ?? new Map<string, string[]>();
    this.picks.update(picks => {
      const all = withPick(picks, row.id, values, linked);
      for (const id of [row.id, ...(linked.get(row.id) ?? [])]) {
        const ref = this.refs().get(id);
        const caller = this.caller();
        const before =
          this.wanted() ?? (ref && caller ? getsOf(caller, ref) : values);
        without(all, id, before);
      }
      return all;
    });
  }

  /** Makes the keys of one record match again. */
  mend(id: string): void {
    const scan = this.scan();
    if (!scan) return;
    this.forms.update(forms =>
      mended(forms, id, scan.linked, one => scan.known.get(one))
    );
    if (this.ofColumn) return;
    this.picks.update(picks => withPick(picks, id, 'masked', scan.linked));
  }

  noteDecision({ table, column }: Decided): void {
    const id =
      column.id &&
      [...this.refs()].find(
        ([, r]) => r.table === table && r.column === column.name
      )?.[0];
    if (!id) return;
    const drop = <T>(all: ReadonlyMap<string, T>) =>
      new Map([...all].filter(([at]) => at !== id));
    this.picks.update(drop);
    this.forms.update(drop);
  }

  /** The button was pressed while there was nothing to save. */
  private readonly pressed = signal(false);
  readonly asleep = computed(
    () => this.pressed() && !this.failed() && !this.agreed()
  );

  confirm(): void {
    if (!this.agreed()) {
      this.pressed.set(true);
      return;
    }
    const answer = this.answer();
    const version = answer?.version ?? this.values()?.version;
    const formats = this.formats();
    const callers = (answer?.callers ?? [])
      .filter(({ verdict }) => verdict !== 'unused')
      .slice(0, MOST_WATCHED)
      .map(({ kind, id, name }) => ({ id: `${kind}|${id}`, name }));
    this.ref.close({
      ...this.request(),
      ...(version && this.byColumn() && { version }),
      ...(formats.length && { formats }),
      ...(callers.length && {
        watch: { at: this.rehearsal.now(), callers },
      }),
      ...('caller' in this.data && this.byColumn() && { seenAll: true }),
    });
  }

  tablesOf = ({ tables }: ScriptUse): string =>
    inRow(tables.map(({ service, table }) => `${service}.${table}`));

  trackUse = (_: number, { kind, id }: ScriptUse) => `${kind}:${id}`;
}

const wholeTo = (general: Values) => ({
  general,
  whole: true,
  picks: new Map<string, Values>(),
  links: null,
});

/** What a caller gets of a column; null: it cannot read it. */
function getsOf({ reads }: ValuesCaller, ref: ColumnRef): Values | null {
  return sideOfGets(
    reads
      .find(r => r.service === ref.service && r.table === ref.table)
      ?.columns.find(({ name }) => name === ref.column)?.gets
  );
}

/** A choice that is as before is none. */
function without(
  all: Map<string, Values>,
  id: string,
  before: Values | null | undefined
): Map<string, Values> {
  if (all.get(id) === before) all.delete(id);
  return all;
}

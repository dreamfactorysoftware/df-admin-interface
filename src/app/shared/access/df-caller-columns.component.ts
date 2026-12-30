import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
  signal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { sayOf } from '../rules/say';
import {
  CallerColumn,
  SaidLater,
  arrivesIn,
  choiceOf,
  givesPersonal,
  inOrder,
  waysOf,
} from './caller-columns';
import { DfArrivesComponent } from './df-arrives.component';
import { Arrives, Way, wayOf } from './what-arrives';

/** So many undecided columns are named; of more, the number is said. */
const FEW = 3;

/** Some columns that come another way from now on. */
export interface Chosen {
  names: string[];
  way: Way;
}

interface Line {
  column: CallerColumn;
  /** The one that is chosen; null while nobody has decided. */
  way: Way | null;
  arrives: Arrives;
  ways: Way[];
  /** By name, where it is about others than the table of the list. */
  tables: string;
}

let count = 0;

/**
 * What one caller gets of a table, column by column: why it is asked, what will
 * arrive, and the choice. It saves nothing; the page around it does.
 *
 *   <df-caller-columns who="Dashboard" table="orders" [columns]="columns"
 *     (chosen)="choose($event)"></df-caller-columns>
 */
@Component({
  selector: 'df-caller-columns',
  standalone: true,
  imports: [NgFor, NgIf, NgTemplateOutlet, TranslocoPipe, DfArrivesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-caller-columns.component.html',
  styleUrls: ['./df-caller-columns.component.scss'],
})
export class DfCallerColumnsComponent implements OnChanges {
  private say = sayOf(inject(TranslocoService));

  @Input({ required: true }) who!: string;
  @Input({ required: true }) table!: string;
  @Input({ required: true }) columns!: readonly CallerColumn[];
  /** Tables of two APIs can have one name. */
  @Input() api = '';
  /** New rows are refused while so many columns do not come as stored. */
  @Input() blocked: number | null = null;
  /** Why it needs personal data as stored. */
  @Input() reason = '';
  /** Somebody else can be asked what the undecided columns are. */
  @Input() canAsk = false;
  /** What becomes of personal columns that are added later; null: this server
   *  does not say. */
  @Input() later: SaidLater | null = null;
  /** `later` is about an earlier choice; the next answer is on its way. */
  @Input() laterWaits = false;
  @Output() chosen = new EventEmitter<Chosen>();
  @Output() reasonChange = new EventEmitter<string>();
  @Output() ask = new EventEmitter<void>();

  readonly id = `caller-columns-${++count}`;
  readonly all = signal(false);
  asked: Line[] = [];
  rest: Line[] = [];
  /** Nobody has decided about these, for this caller either. */
  open: CallerColumn[] = [];
  openKey = '';
  /** By name while they are few; empty: only their number is said. */
  openNames = '';
  /** It gets some of them as stored already. */
  openReal = false;
  wantsReason = false;

  ngOnChanges(): void {
    const { asked, rest } = inOrder(this.columns);
    this.asked = asked.map(one => this.lineOf(one));
    this.rest = rest.map(one => this.lineOf(one));
    this.open = asked.filter(({ undecided, chosen }) => undecided && !chosen);
    this.openNames =
      this.open.length > FEW
        ? ''
        : this.say.list(this.open.map(({ name }) => name));
    const real = this.open.filter(({ gets }) => gets === 'real').length;
    this.openReal = real > 0;
    this.openKey = !real
      ? 'open'
      : real === this.open.length
        ? 'openReal'
        : 'openSome';
    this.wantsReason = this.columns.some(givesPersonal);
  }

  /** The column that comes as stored, as short as this table allows. */
  get like(): string {
    const like = this.later?.like;
    if (!like) return '';
    return like.table === this.table && (!this.api || like.service === this.api)
      ? like.column
      : `${like.table}.${like.column}`;
  }

  form = (n: number): string => (n === 1 ? 'one' : 'other');

  choose({ column, way }: Line, to: Way): void {
    if (to === way && column.chosen) return;
    this.chosen.emit({ names: [column.name], way: to });
  }

  forOpen(way: Way): void {
    this.chosen.emit({ names: this.open.map(({ name }) => name), way });
  }

  /** Everything that keeps new rows from being added. */
  unblock(): void {
    this.chosen.emit({
      names: this.columns
        .filter(({ gets }) => gets !== 'real')
        .map(({ name }) => name),
      way: 'stored',
    });
  }

  private lineOf(column: CallerColumn): Line {
    return {
      column,
      way: column.undecided && !column.chosen ? null : wayOf(choiceOf(column)),
      arrives: arrivesIn(column),
      ways: waysOf(column.choices),
      tables: this.say.list((column.at ?? []).map(({ table }) => table)),
    };
  }

  byName = (_: number, { column }: Line): string => column.name;
  byIndex = (index: number): number => index;
}

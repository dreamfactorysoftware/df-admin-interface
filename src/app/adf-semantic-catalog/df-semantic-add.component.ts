import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoPipe } from '@ngneat/transloco';
import { SemanticKind } from './semantic-catalog';

export type SemanticAddWay = 'ai' | 'comments' | SemanticKind | 'import';

const WAYS: Array<{ way: SemanticAddWay; label: string }> = [
  { way: 'ai', label: 'page.ways.ai' },
  { way: 'comments', label: 'page.ways.comments' },
  { way: 'metric', label: 'page.ways.metric' },
  { way: 'query', label: 'page.ways.query' },
  { way: 'note', label: 'page.ways.note' },
  { way: 'term', label: 'page.ways.term' },
  { way: 'import', label: 'page.ways.import' },
];

/** The ways to put something in the catalog, behind an Add button. */
@Component({
  selector: 'df-semantic-add',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, NgFor, MatButtonModule, MatMenuModule, TranslocoPipe],
  templateUrl: './df-semantic-add.component.html',
})
export class DfSemanticAddComponent {
  /** The column comments have a button of their own next to this one. */
  @Input() commentsBeside = false;
  /** The column comments are being added right now. */
  @Input() seeding = false;
  @Output() add = new EventEmitter<SemanticAddWay>();

  readonly ways = WAYS;
}

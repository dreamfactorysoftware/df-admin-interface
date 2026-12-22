import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoPipe } from '@ngneat/transloco';
import { SemanticKind } from './semantic-catalog';

export type SemanticAddWay = 'ai' | 'comments' | SemanticKind | 'import';

const WAYS: Array<{ way: SemanticAddWay; icon: string; label: string }> = [
  { way: 'ai', icon: 'auto_awesome', label: 'page.ways.ai' },
  { way: 'comments', icon: 'notes', label: 'page.ways.comments' },
  { way: 'metric', icon: 'functions', label: 'page.ways.metric' },
  { way: 'query', icon: 'manage_search', label: 'page.ways.query' },
  { way: 'note', icon: 'sticky_note_2', label: 'page.ways.note' },
  { way: 'term', icon: 'menu_book', label: 'page.ways.term' },
  { way: 'import', icon: 'upload_file', label: 'page.ways.import' },
];

/**
 * The ways to put something in the catalog: spelled out where there is room
 * (nothing waits for review), behind an Add button where there is not.
 */
@Component({
  selector: 'df-semantic-add',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    NgFor,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    TranslocoPipe,
  ],
  templateUrl: './df-semantic-add.component.html',
  styleUrls: ['./df-semantic-add.component.scss'],
})
export class DfSemanticAddComponent {
  @Input() layout: 'menu' | 'rows' = 'menu';
  /** How many drafts the column comments would give; null = not known. */
  @Input() comments: number | null = null;
  /** The column comments are being added right now. */
  @Input() seeding = false;
  @Output() add = new EventEmitter<SemanticAddWay>();

  blocked(way: SemanticAddWay) {
    return way === 'comments' && this.seeding;
  }

  /** Always all of them: a way that came and went would look lost. */
  readonly ways = WAYS;
}

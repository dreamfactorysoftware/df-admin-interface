import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoPipe } from '@ngneat/transloco';
import { SEMANTIC_KINDS } from './semantic-catalog';
import {
  DfSemanticEntryComponent,
  SemanticProblem,
} from './df-semantic-entry.component';
import { SemanticEntryView } from './semantic-entry-view';

export type SemanticEntryAction = 'edit' | 'approve' | 'toDrafts' | 'delete';

interface Group {
  key: string;
  /** Translation key of the heading. */
  heading: string;
  views: SemanticEntryView[];
  shown: SemanticEntryView[];
}

/** A group starts with this many; a catalog can hold a term per column. */
export const GROUP_SIZE = 25;

/** The entries of one side, by kind. What is out of date comes first. */
@Component({
  selector: 'df-semantic-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    NgFor,
    MatButtonModule,
    MatMenuModule,
    TranslocoPipe,
    DfSemanticEntryComponent,
  ],
  templateUrl: './df-semantic-list.component.html',
  styleUrls: ['./df-semantic-list.component.scss'],
})
export class DfSemanticListComponent implements OnChanges {
  @Input({ required: true }) service = '';
  /** In display order. */
  @Input({ required: true }) views: SemanticEntryView[] = [];
  /** What `views` was searched for. A new search starts short again. */
  @Input() search = '';
  /** The side of entries that wait for approval. */
  @Input() pending = false;
  @Input() busy: ReadonlySet<number> = new Set();
  @Input() locked = false;
  @Input() problems: Readonly<Record<number, SemanticProblem>> = {};
  @Input() fresh: ReadonlySet<number> = new Set();

  @Output() action = new EventEmitter<{
    type: SemanticEntryAction;
    view: SemanticEntryView;
  }>();

  groups: Group[] = [];
  private expanded = new Set<string>();

  constructor(
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['service'] || changes['search']) this.expanded = new Set();
    if (changes['service'] || changes['search'] || changes['views']) {
      this.group();
    }
  }

  /** The button goes away, so focus moves on to the first row it added. */
  showAll(g: Group) {
    const first = g.views[g.shown.length];
    this.expanded.add(g.key);
    this.group();
    this.cdr.detectChanges();
    this.host.nativeElement
      .querySelector<HTMLElement>(`[data-entry="${first.id}"] .entry__name`)
      ?.focus();
  }

  private group() {
    const byKey = new Map<string, SemanticEntryView[]>([['stale', []]]);
    for (const kind of SEMANTIC_KINDS) byKey.set(kind, []);
    for (const v of this.views) {
      const key = v.entry.status === 'stale' ? 'stale' : v.entry.kind;
      byKey.get(key)?.push(v);
    }
    this.groups = [...byKey]
      .filter(([, views]) => views.length)
      .map(([key, views]) => ({
        key,
        heading: key === 'stale' ? 'page.stale' : `kinds.${key}.many`,
        views,
        shown: this.expanded.has(key) ? views : views.slice(0, GROUP_SIZE),
      }));
  }

  trackByKey = (_: number, g: Group) => g.key;
  trackById = (_: number, v: SemanticEntryView) => v.id;
}

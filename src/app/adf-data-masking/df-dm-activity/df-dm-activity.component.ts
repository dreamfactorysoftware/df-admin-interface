import { Component, OnInit, inject } from '@angular/core';
import { NgClass, NgFor, NgIf, formatDate } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DataMaskingStore } from '../data-masking.store';
import { ActivityEvent, ActivityKind } from '../data-masking.types';
import { relTime } from '../dm-time';
import { MaskingPeople, SeenCaller, previewReaders } from '../masking-impact';
import { DfDmRuleSentenceComponent } from '../df-dm-detection/df-dm-rule-sentence.component';

export type ActivityFilter =
  | 'all'
  | 'changes'
  | 'access'
  | 'scans'
  | 'blocked'
  | 'preview';

const KINDS: Record<ActivityFilter, ActivityKind[] | null> = {
  all: null,
  changes: ['mode', 'decision', 'rule', 'baseline'],
  access: ['access'],
  scans: ['scan'],
  blocked: ['blocked'],
  preview: ['preview'],
};

interface DayGroup {
  day: string;
  events: ActivityEvent[];
}

/** Activity tab: what changed, who did it, when. Newest first, by day. */
@Component({
  selector: 'df-dm-activity',
  standalone: true,
  imports: [
    NgIf,
    NgFor,
    NgClass,
    MatButtonModule,
    MatTooltipModule,
    TranslocoPipe,
    DfEmptyStateComponent,
    DfSkeletonComponent,
    DfDmRuleSentenceComponent,
  ],
  templateUrl: './df-dm-activity.component.html',
  styleUrls: ['./df-dm-activity.component.scss'],
})
export class DfDmActivityComponent implements OnInit {
  readonly store = inject(DataMaskingStore);
  private readonly baseFilters: ActivityFilter[] = [
    'all',
    'changes',
    'access',
    'scans',
    'blocked',
  ];
  filter: ActivityFilter = 'all';
  private sawPreview = false;

  private memo?: {
    people: MaskingPeople | null;
    services: unknown;
    split: { now: SeenCaller[]; gone: SeenCaller[] };
  };

  /** Who read personal data while masking was in Preview, one line each. */
  get seen(): { now: SeenCaller[]; gone: SeenCaller[] } {
    const { people, services } = this.store;
    if (this.memo?.people !== people || this.memo?.services !== services) {
      this.memo = {
        people,
        services,
        split: previewReaders(people, services),
      };
    }
    return this.memo.split;
  }

  readWhat(c: SeenCaller): string {
    return this.store.t('activity.inTables', {
      columns: this.store.plural('columns', c.columns),
      tables: this.store.plural('tables', c.tables.length),
    });
  }

  tables(c: SeenCaller): string {
    const names = c.tables.map(t => t.target);
    return names.length > 3
      ? `${names.slice(0, 3).join(', ')} +${names.length - 3}`
      : names.join(', ');
  }

  trackSeen = (_: number, c: SeenCaller) => c.id;

  /**
   * Preview's "would mask" rows get their own chip while Preview is on, or
   * once any have been listed.
   */
  get filters(): ActivityFilter[] {
    if (!this.sawPreview) {
      this.sawPreview = (this.store.activity ?? []).some(
        e => e.kind === 'preview'
      );
    }
    return this.sawPreview ||
      this.store.mode === 'preview' ||
      this.filter === 'preview'
      ? [...this.baseFilters, 'preview']
      : this.baseFilters;
  }

  ngOnInit(): void {
    this.store.showActivity(KINDS[this.filter]);
  }

  /** Each chip asks the server for its kinds, so none hides behind another. */
  setFilter(f: ActivityFilter): void {
    if (f === this.filter) return;
    this.filter = f;
    this.store.showActivity(KINDS[f]);
  }

  get groups(): DayGroup[] {
    const kinds = KINDS[this.filter];
    // The server filters; this only guards a list that is still loading.
    const events = (this.store.activity ?? [])
      .filter(e => !kinds || kinds.includes(e.kind))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id - a.id);
    const out: DayGroup[] = [];
    for (const e of events) {
      const day = this.dayLabel(e.at);
      const last = out[out.length - 1];
      if (last && last.day === day) last.events.push(e);
      else out.push({ day, events: [e] });
    }
    return out;
  }

  ago(e: { at: string }): string {
    return relTime(e.at);
  }

  exact(e: ActivityEvent): string {
    return formatDate(e.at, 'MMM d, y, HH:mm:ss', 'en');
  }

  private dayLabel(iso: string): string {
    const d = new Date(iso);
    const today = new Date();
    const y = new Date();
    y.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) {
      return this.store.t('activity.today');
    }
    if (d.toDateString() === y.toDateString()) {
      return this.store.t('activity.yesterday');
    }
    return d.toLocaleDateString('en', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
  }

  trackDay = (_: number, g: DayGroup) => g.day;
  trackEvent = (_: number, e: ActivityEvent) => e.id;
}

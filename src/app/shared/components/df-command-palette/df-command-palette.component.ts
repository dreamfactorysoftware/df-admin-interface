import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { A11yModule } from '@angular/cdk/a11y';
import { OverlayRef } from '@angular/cdk/overlay';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';
import { tap } from 'rxjs';
import { PaletteActionsService } from './palette-actions.service';
import { PaletteEntry, closest, search, visitAddress } from './palette-index';
import { PaletteRecordsService } from './palette-records.service';
import { DOCS_URL } from './palette-words';

const MAX_RECENT = 6;

interface Group {
  /** Without one the list needs no heading: the results of a search. */
  labelKey?: string;
  items: PaletteEntry[];
}

/** Ctrl/Cmd-K: pages, records and actions by any name people have for them. */
@Component({
  selector: 'df-command-palette',
  templateUrl: './df-command-palette.component.html',
  styleUrls: ['./df-command-palette.component.scss'],
  standalone: true,
  imports: [
    A11yModule,
    ReactiveFormsModule,
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatIconModule,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfCommandPaletteComponent implements OnInit {
  private router = inject(Router);
  private records = inject(PaletteRecordsService);
  private actions = inject(PaletteActionsService);

  /** Set by the opener right after the portal attaches. */
  overlayRef?: OverlayRef;
  /** Addresses opened before, newest first. */
  recent: string[] = [];
  /** Page in view when the search opened. */
  currentUrl = '/';
  readonly docsUrl = DOCS_URL;

  @ViewChild('searchInput', { static: true })
  searchInput!: ElementRef<HTMLInputElement>;
  @ViewChild('list') list?: ElementRef<HTMLElement>;

  readonly search = new FormControl('', { nonNullable: true });
  readonly text = toSignal(
    this.search.valueChanges.pipe(tap(() => this.picked.set(null))),
    { initialValue: '' }
  );

  private entries = computed(() => [
    ...this.actions.pages(),
    ...this.records.entries(),
    ...this.actions.actions(),
  ]);
  private found = computed(() => {
    const text = this.text();
    return search(
      this.entries().filter(({ fill }) => !fill || !text.startsWith(fill)),
      text
    );
  });
  readonly nothing = computed(
    () => !!this.text().trim() && !this.found().length
  );
  readonly groups = computed<Group[]>(() => {
    const groups: Group[] = !this.text().trim()
      ? [
          { labelKey: 'recent', items: this.recentEntries() },
          { labelKey: 'suggested', items: this.actions.suggested() },
        ]
      : this.nothing()
        ? [{ labelKey: 'closest', items: closest(this.entries(), this.text()) }]
        : [{ items: this.found() }];
    return groups.filter(group => group.items.length);
  });

  private flat = computed(() => this.groups().flatMap(group => group.items));
  /** Moved to with the arrows or the mouse; else the first one counts. */
  private picked = signal<string | null>(null);
  readonly active = computed<PaletteEntry | undefined>(
    () => this.flat().find(item => item.id === this.picked()) ?? this.flat()[0]
  );

  ngOnInit(): void {
    this.records.refresh();
    queueMicrotask(() => this.searchInput.nativeElement.focus());
    // Tables are many: read once somebody looks for something, or was at one.
    if (this.recent.some(address => address.includes('table='))) {
      this.records.readTables();
    }
    this.search.valueChanges.subscribe(
      text => text.trim().length > 1 && this.records.readTables()
    );
  }

  private recentEntries(): PaletteEntry[] {
    const known = new Map(
      [...this.actions.pages(), ...this.records.entries()]
        .filter(entry => entry.kind !== 'column')
        .map(entry => [this.address(entry), entry])
    );
    const current = visitAddress(this.currentUrl);
    return this.recent
      .filter(address => address !== current && address !== '/home')
      .map(address => known.get(address))
      .filter((entry): entry is PaletteEntry => !!entry)
      .slice(0, MAX_RECENT);
  }

  private address({ path, query }: PaletteEntry): string {
    return query ? `${path}?${new URLSearchParams(query)}` : (path ?? '');
  }

  onKeydown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        this.move(event.key === 'ArrowDown' ? 1 : -1);
        break;
      case 'Enter':
        if (event.target === this.searchInput.nativeElement) {
          event.preventDefault();
          const active = this.active();
          if (active) this.run(active);
        }
        break;
      case 'Escape':
        event.preventDefault();
        this.close();
        break;
    }
  }

  private move(step: 1 | -1): void {
    const items = this.flat();
    const active = this.active();
    if (!active) return;
    const next =
      items[(items.indexOf(active) + step + items.length) % items.length];
    this.pick(next);
    this.list?.nativeElement
      .querySelector(`[id="${this.optionId(next)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }

  pick(item: PaletteEntry): void {
    this.picked.set(item.id);
  }

  run(item: PaletteEntry): void {
    if (item.fill) {
      this.search.setValue(item.fill);
      this.searchInput.nativeElement.focus();
      return;
    }
    this.close();
    if (item.run) {
      item.run();
    } else {
      void this.router.navigate([item.path], { queryParams: item.query });
    }
  }

  close(): void {
    this.overlayRef?.dispose();
  }

  optionId(item: PaletteEntry): string {
    return `palette-${item.id}`;
  }

  trackByGroup = (_: number, group: Group) => group.labelKey;
  trackByItem = (_: number, item: PaletteEntry) => item.id;
}

import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EnvironmentInjector,
  EventEmitter,
  OnInit,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import {
  takeUntilDestroyed,
  toObservable,
  toSignal,
} from '@angular/core/rxjs-interop';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  EMPTY,
  Observable,
  catchError,
  combineLatest,
  debounceTime,
  defer,
  filter,
  from,
  map,
  of,
  startWith,
  switchMap,
  timer,
} from 'rxjs';
import { PaletteActionsService } from './palette/palette-actions.service';
import { PaletteAnswersService } from './palette/palette-answers.service';
import { PaletteEntry, closest, narrow, search } from './palette/palette-index';
import { PaletteRecordsService } from './palette/palette-records.service';
import { DOCS_URL } from './palette/palette-words';
import { DfLineService } from './df-line.service';
import { LINE_READERS, LineReader, Reading } from './line-readers';
import { visitAddress } from './visits';

const MAX_RECENT = 6;
const ENTER_WAITS_MS = 6_000;

interface Group {
  /** Without one the list needs no heading: the results of a search. */
  labelKey?: string;
  items: PaletteEntry[];
}

/**
 * What opens below the line: pages, records and actions by any name people have
 * for them, and what the readers made of the text. The focus stays in the line,
 * which hands its keys to `keydown`.
 */
@Component({
  selector: 'df-line-panel',
  templateUrl: './df-line-panel.component.html',
  styleUrls: ['./df-line-panel.component.scss'],
  standalone: true,
  imports: [NgFor, NgIf, NgTemplateOutlet, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfLinePanelComponent implements OnInit {
  private router = inject(Router);
  private records = inject(PaletteRecordsService);
  private actions = inject(PaletteActionsService);
  private answering = inject(PaletteAnswersService);

  readonly line = inject(DfLineService);
  private injector = inject(EnvironmentInjector);

  /** Addresses opened before, newest first. */
  private recent = this.line.recent();
  /** Page in view when the line was opened. */
  private currentUrl = this.router.url;
  readonly docsUrl = DOCS_URL;

  @Output() closed = new EventEmitter<void>();
  @ViewChild('list') list?: ElementRef<HTMLElement>;

  /** In one line and without a password: what search and answers work with. */
  readonly text = this.line.shown;

  // ---- what the readers made of it ----

  private readings = toSignal(
    toObservable(this.line.text).pipe(
      debounceTime(120),
      switchMap(text =>
        combineLatest(
          LINE_READERS.map(reader =>
            this.wanted(reader, text)
              ? this.ask(reader, text)
              : of({ reading: null, busy: false })
          )
        ).pipe(
          map(all => ({
            text,
            all: all
              .map(({ reading }) => reading)
              .filter((one): one is Reading => !!one),
            // A name alone is found by the search too; what only a reader
            // understands is waited for.
            busy: LINE_READERS.some(
              ({ id }, i) =>
                id !== 'filter' && (all[i].busy || all[i].reading?.pending)
            ),
          }))
        )
      )
    )
  );
  private wanted = ({ wants }: LineReader, text: string): boolean =>
    !!text.trim() && !this.line.ofKeys() && wants(text);
  /** Somebody may press Enter before it is known what the text says. */
  private reads = computed(() => {
    const [found, text] = [this.readings(), this.line.text()];
    return found?.text === text
      ? found.busy
      : LINE_READERS.some(
          reader => reader.id !== 'filter' && this.wanted(reader, text)
        );
  });
  /** Enter was pressed for this text, and waits for the readers. */
  readonly entered = signal<string | null>(null);
  /** Which of them; after the last one the search on its own. */
  private turn = signal({ text: '', at: 0 });
  private asRead = computed(() => {
    const [found, text] = [this.readings(), this.line.text()];
    if (found?.text !== text) return [];
    return found.all;
  });
  private at = computed(() => {
    const { text, at } = this.turn();
    return text === this.line.text() ? at : 0;
  });
  readonly reading = computed<Reading | null>(
    () => this.asRead()[this.at()] ?? null
  );
  /** What else it could be: another reading, or a search. */
  readonly next = computed<string | null>(() => {
    const all = this.asRead();
    if (!all.length) return null;
    return all[this.nextAt()]?.as ?? 'commandPalette.asSearch';
  });
  private nextAt = computed(() => (this.at() + 1) % (this.asRead().length + 1));

  readAsNext(): void {
    this.turn.set({ text: this.line.text(), at: this.nextAt() });
  }

  private ask(
    reader: LineReader,
    text: string
  ): Observable<{ reading: Reading | null; busy: boolean }> {
    return defer(() => from(reader.load())).pipe(
      switchMap(({ read }) => this.injector.runInContext(() => read(text))),
      map(reading => ({ reading, busy: false })),
      startWith({ reading: null, busy: true }),
      // One that fails is one that has nothing to say.
      catchError(() => of({ reading: null, busy: false }))
    );
  }

  private entries = computed(() => [
    ...this.actions.pages(),
    ...this.records.entries(),
    ...this.actions.actions(),
  ]);
  /** What was asked is answered on top of what was found. */
  private answered = toSignal(
    combineLatest([
      toObservable(this.text).pipe(debounceTime(200)),
      toObservable(this.records.tableNames),
    ]).pipe(
      switchMap(([text, tables]) =>
        this.answering.to(text, tables).pipe(map(items => ({ text, items })))
      )
    )
  );
  /** Only for what stands there now, as Enter takes the first line. */
  private answers = computed(() => {
    const answered = this.answered();
    return [
      ...this.actions.forCalls(this.text()),
      ...this.actions.forAddress(this.text()),
      ...(answered?.text === this.text() ? answered.items : []),
    ];
  });
  /** The words change while the line stays, which nobody would hear. */
  readonly said = computed(() =>
    // A draft to open is an offer, no answer.
    [
      ...(this.reading()?.entries ?? []).filter(({ run }) => !run),
      ...this.answers(),
    ]
      .map(({ label }) => label)
      .join(' ')
  );
  private found = computed(() => {
    const text = this.text();
    return search(
      this.entries().filter(({ fill }) => !fill || !text.startsWith(fill)),
      text
    );
  });
  readonly nothing = computed(
    () =>
      !this.keys() &&
      !!this.text().trim() &&
      !this.found().length &&
      !this.answers().length &&
      !this.reading() &&
      !this.records.readingTables()
  );
  /** Null once something is typed that no key is called. */
  private keys = computed(() => {
    if (!this.line.ofKeys()) return null;
    const found = narrow(this.actions.keysToStop(), this.text());
    return found.length || !this.text().trim() ? found : null;
  });
  readonly groups = computed<Group[]>(() => {
    const keys = this.keys();
    if (keys) return [{ items: keys }];
    const groups: Group[] = !this.text().trim()
      ? [
          { labelKey: 'recent', items: this.recentEntries() },
          { labelKey: 'suggested', items: this.actions.suggested() },
        ]
      : this.nothing()
        ? [{ labelKey: 'closest', items: closest(this.entries(), this.text()) }]
        : [
            {
              items: [
                ...(this.reading()?.entries ?? []),
                ...this.answers(),
                ...this.found(),
              ],
            },
          ];
    return groups.filter(group => group.items.length);
  });

  private flat = computed(() =>
    this.groups()
      .flatMap(group => group.items)
      .flatMap(item => (item.beside ? [item, item.beside] : [item]))
  );
  /** Moved to with the arrows or the mouse; else the first one counts. */
  private picked = signal<string | null>(null);
  readonly active = computed<PaletteEntry | undefined>(
    () => this.flat().find(item => item.id === this.picked()) ?? this.flat()[0]
  );

  constructor() {
    toObservable(this.text)
      .pipe(takeUntilDestroyed())
      .subscribe(text => {
        this.picked.set(null);
        if (this.entered() !== this.line.text()) this.entered.set(null);
        if (text.length > 1) this.records.readTables();
      });
    const waits = (): boolean =>
      this.entered() !== null && this.entered() === this.line.text();
    toObservable(computed(() => waits() && !this.reads()))
      .pipe(filter(Boolean), takeUntilDestroyed())
      .subscribe(() => this.enter());
    // One that does not come to an end holds nobody up for long.
    toObservable(this.entered)
      .pipe(
        switchMap(text => (text === null ? EMPTY : timer(ENTER_WAITS_MS))),
        takeUntilDestroyed()
      )
      .subscribe(() => this.enter());
  }

  private enter(): void {
    this.entered.set(null);
    const active = this.active();
    if (active) this.run(active);
  }

  ngOnInit(): void {
    this.records.refresh();
    if (this.line.ofKeys()) this.records.readKeysUsed();
    // Tables are many: read once somebody looks for something, or was at one.
    if (this.recent.some(address => address.includes('table='))) {
      this.records.readTables();
    }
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

  /** From the line, which keeps the focus. */
  keydown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        this.move(event.key === 'ArrowDown' ? 1 : -1);
        break;
      case 'Enter': {
        event.preventDefault();
        // What was chosen with the arrows is meant, whatever else comes.
        if (this.picked() === null && this.reads()) {
          this.entered.set(this.line.text());
        } else {
          this.enter();
        }
        break;
      }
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
      this.line.set(item.fill);
      return;
    }
    this.closed.emit();
    if (item.run) {
      item.run();
    } else {
      void this.router.navigate([item.path], { queryParams: item.query });
    }
  }

  optionId(item: PaletteEntry): string {
    return `palette-${item.id}`;
  }

  trackByGroup = (_: number, group: Group) => group.labelKey;
  trackByItem = (_: number, item: PaletteEntry) => item.id;
}

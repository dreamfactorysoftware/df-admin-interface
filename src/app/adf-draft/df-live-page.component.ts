import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { catchError, combineLatest, distinctUntilChanged, map, of } from 'rxjs';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import type { Press } from 'src/app/shared/calls/calls.types';
import { DfNamedComponent } from 'src/app/shared/components/df-named/df-named.component';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import { sayOf } from 'src/app/shared/rules/say';
import {
  Door,
  changesDoor,
  sheetDoor,
  stopDoor,
} from 'src/app/shared/shell/doors';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { DfLiveCallerComponent } from './df-live-caller.component';
import { LiveNotes, Notes } from './live-notes';
import { LiveSheetsService, NOT_KEPT } from './live-sheets.service';
import { After, SaveDraftService } from './save-draft';

/** Something was made live: each caller with its call and what comes back, and
 *  the way back. Also the page of any key, later on. */
@Component({
  selector: 'df-live-page',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    MatButtonModule,
    TranslocoPipe,
    DfLiveCallerComponent,
    DfNamedComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-live-page.component.html',
  styleUrls: ['./draft.scss', './df-live-page.component.scss'],
})
export class DfLivePageComponent implements OnInit {
  private rules = inject(DfRulesService);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);
  private transloco = inject(TranslocoService);
  private calls = inject(DfCallsService);
  private saving = inject(SaveDraftService);
  private held = inject(LiveNotes);
  private sheets = inject(LiveSheetsService);
  private texts = toSignal(this.transloco.events$);

  /** All that this press made live. */
  readonly keys = signal<readonly number[]>([]);
  readonly change = signal<string | null>(null);
  readonly notes = signal<Notes | null>(null);
  /** Where it says what leaves the house and what does not. */
  readonly sheet = signal<Door | null>(null);
  readonly undo = signal<Press | null>(null);
  /** The press made a key, which ends when it is taken back. */
  readonly newKey = computed(() =>
    this.undo()?.entries.some(
      ({ type, action }) => type === 'key' && action === 'created'
    )
  );
  readonly undoing = signal<'ask' | 'busy' | 'done' | null>(null);
  readonly undoError = signal('');
  /** The server says that this press cannot be taken back. */
  readonly final = signal(false);
  /** The one that was made in the same press, also after a reload. */
  private madeServer = signal<number | null>(null);

  readonly several = computed(() => this.keys().length > 1);
  readonly callers = computed(() => {
    const all = (this.rules.book()?.facts.sheet.roles ?? []).flatMap(
      ({ callers }) => callers
    );
    return this.keys().map(id => ({
      id,
      name: all.find(one => one.id === `key:${id}`)?.name ?? '',
      stop: stopDoor(id),
    }));
  });
  readonly names = computed(() => {
    this.texts();
    return sayOf(this.transloco).list(
      this.callers().flatMap(({ name }) => name || [])
    );
  });
  readonly notMade = computed(
    () => this.notes()?.saved.notMade.join(', ') ?? ''
  );
  readonly failed = computed(() => this.notes()?.saved.failed ?? []);
  readonly again = signal<After | null>(null);
  readonly changes = changesDoor();

  ngOnInit(): void {
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(
        map(([path, query]) => ({
          id: Number(path.get('keyId')),
          change: query.get('change'),
          also: query.get('also') ?? '',
        })),
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ id, change, also }) => this.begin(id, change, also));
  }

  private begin(id: number, change: string | null, also: string): void {
    this.keys.set([
      ...new Set([id, ...also.split('.').map(Number).filter(Boolean)]),
    ]);
    this.change.set(change);
    this.notes.set(this.held.of(id));
    this.undo.set(null);
    this.final.set(false);
    this.madeServer.set(null);
    this.undoing.set(null);
    this.findUndo();
    this.findSheet(id, change);
  }

  /** That of the press which led here, else the newest of the key. */
  private findSheet(key: number, change: string | null): void {
    this.sheet.set(null);
    const held = this.sheets.held(change);
    if (held && this.held.of(key)) {
      this.sheet.set(sheetDoor(change ?? NOT_KEPT));
      return;
    }
    this.sheets
      .ifAny(change ? { change } : { key })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(
        one =>
          one?.notes.length &&
          one.change &&
          this.sheet.set(sheetDoor(one.change))
      );
  }

  /** The MCP server that was made for a key. */
  serverOf(key: number): number | null {
    const saved = this.notes()?.saved;
    const ref = saved?.made.find(one => one.key === key)?.ref;
    return (
      (ref !== undefined && saved?.servers[ref]) ||
      (this.several() ? null : this.madeServer())
    );
  }

  private findUndo(): void {
    const change = this.change();
    if (!change) return;
    this.calls
      .presses({ limit: 200 })
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(page => {
        const press = page?.rows.find(({ actionId }) => actionId === change);
        this.undo.set(press?.undo?.possible ? press : null);
        // Which one of several it belongs to is known only from the draft.
        this.madeServer.set(
          Number(
            press?.entries.find(({ type }) => type === 'service')?.recordId
          ) || null
        );
        this.final.set(!!press && !press.undone && !press.undo?.possible);
      });
  }

  takeBack(): void {
    const press = this.undo();
    if (!press || this.undoing() === 'busy') return;
    if (this.undoing() !== 'ask') {
      this.undoing.set('ask');
      return;
    }
    this.undoing.set('busy');
    this.undoError.set('');
    this.calls
      .undo(press)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.undoing.set('done'),
        error: error => {
          this.undoing.set(null);
          this.undoError.set(normalizeError(error).message);
        },
      });
  }

  stepAgain(step: After): void {
    const notes = this.notes();
    if (!notes || this.again()) return;
    this.again.set(step);
    this.saving
      .again(notes.saved, step)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(saved => {
        this.again.set(null);
        this.held.keep({ ...notes, saved });
        this.notes.set({ ...notes, saved });
      });
  }

  byId = (_: number, id: number) => id;
  byIndex = (index: number) => index;
}

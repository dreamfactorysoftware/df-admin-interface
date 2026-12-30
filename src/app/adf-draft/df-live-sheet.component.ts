import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { catchError, map, of, switchMap, tap } from 'rxjs';
import { paperTime } from 'src/app/shared/calls/when';
import { layOut } from 'src/app/shared/compare/print-paper';
import { changesDoor, rulesDoor } from 'src/app/shared/shell/doors';
import { LiveSheet, LiveSheetsService, NOT_KEPT } from './live-sheets.service';
import { ABOUT } from './sheet-notes';

/** What a draft gave when it was made live, on a page to print or to forward:
 *  what leaves the house, what does not, what no rule checks. */
@Component({
  selector: 'df-live-sheet',
  standalone: true,
  imports: [NgFor, NgIf, MatButtonModule, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-live-sheet.component.html',
  styleUrls: ['./df-live-sheet.component.scss'],
})
export class DfLiveSheetComponent {
  private sheets = inject(LiveSheetsService);
  private transloco = inject(TranslocoService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private texts = toSignal(this.transloco.events$);
  private takeAway: (() => void) | null = null;

  readonly state = signal<'wait' | 'ready' | 'none' | 'failed'>('wait');
  readonly sheet = signal<LiveSheet | null>(null);
  readonly changes = changesDoor();
  readonly rules = rulesDoor();

  readonly parts = computed(() => {
    const notes = this.sheet()?.notes ?? [];
    return [...ABOUT, null].flatMap(about => {
      const texts = notes
        .filter(one => one.about === about)
        .map(({ text }) => text);
      return texts.length
        ? [{ title: `draft.sheet.title.${about ?? 'prepared'}`, texts }]
        : [];
    });
  });

  /** Who made it live and when, and who prepared it. */
  readonly made = computed(() => {
    this.texts();
    const sheet = this.sheet();
    if (!sheet) return '';
    const { at, by, prepared } = sheet;
    const t = (key: string, fill: object) =>
      this.transloco.translate(`draft.sheet.${key}`, fill);
    const when = at ? paperTime(at) : '';
    const from = prepared?.client || prepared?.name;
    return [
      ...(when ? [t(by ? 'madeBy' : 'made', { by, when })] : []),
      ...(from ? [t('preparedBy', { by: from })] : []),
    ].join(' ');
  });
  readonly undone = computed(() => {
    this.texts();
    const undone = this.sheet()?.undone;
    return undone
      ? this.transloco.translate('draft.sheet.undone', {
          when: undone.at ? paperTime(undone.at) : '',
        })
      : '';
  });

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(
        map(path => path.get('change') ?? ''),
        tap(() => this.state.set('wait')),
        switchMap(change => {
          const held = change === NOT_KEPT ? this.sheets.held(null) : undefined;
          return (
            held !== undefined ? of(held) : this.sheets.of({ change })
          ).pipe(
            tap(sheet => {
              this.sheet.set(sheet);
              this.state.set(sheet ? 'ready' : 'none');
            }),
            catchError(() => {
              this.sheet.set(null);
              this.state.set('failed');
              return of(null);
            })
          );
        }),
        takeUntilDestroyed()
      )
      .subscribe();
  }

  print(): void {
    window.print();
  }

  @HostListener('window:beforeprint')
  beforePrint(): void {
    const paper = this.host.nativeElement.querySelector<HTMLElement>('.paper');
    if (!paper || this.takeAway) return;
    this.takeAway = layOut(paper, this.sheet()?.name ?? '');
  }

  @HostListener('window:afterprint')
  afterPrint(): void {
    this.takeAway?.();
    this.takeAway = null;
  }

  byIndex = (index: number): number => index;
}

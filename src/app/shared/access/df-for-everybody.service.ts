import { Injectable, Injector, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoService } from '@ngneat/transloco';
import { Observable, catchError, map, of, switchMap, take } from 'rxjs';
import {
  ConfirmDialogOptions,
  DfConfirmDialogComponent,
} from '../components/df-confirm-dialog/df-confirm-dialog.component';
import { DfRehearsalService } from '../rehearsal/df-rehearsal.service';
import type { Rehearsal } from '../rehearsal/rehearsal.types';
import { sayOf } from '../rules/say';
import { DfRealValuesService } from './df-real-values.service';
import { columnId, type ColumnRef } from './real-values';
import { getsMore, type GetsMore } from './gets-more';

/** So many are named; the others are counted. */
const NAMED = 8;

/** Null: not personal. */
export type Decided = ColumnRef & { class: string | null };

/**
 * A decision counts for everybody. Callers who get more of a column with it
 * than before are named with their calls before it is saved.
 */
@Injectable({ providedIn: 'root' })
export class DfForEverybodyService {
  private rehearsal = inject(DfRehearsalService);
  private values = inject(DfRealValuesService);
  private injector = inject(Injector);
  private transloco = inject(TranslocoService);

  mayClear(columns: readonly ColumnRef[]): Observable<boolean> {
    return this.may(columns.map(column => ({ ...column, class: null })));
  }

  /** False: somebody read the names and left it. Where the server cannot say
   *  who, nothing is asked. */
  may(decided: readonly Decided[]): Observable<boolean> {
    return this.givesMore(decided).pipe(
      switchMap(asked =>
        asked.length
          ? this.rehearsal.rehearse({
              columns: asked.map(({ service, table, column, class: kind }) => ({
                service,
                table,
                column,
                class: kind,
              })),
            })
          : of(null)
      ),
      catchError(() => of<Rehearsal | null>(null)),
      map(answer => answer && getsMore(answer)),
      switchMap(found =>
        found?.callers.length
          ? this.ask(
              found,
              decided.some(one => !one.class)
            )
          : of(true)
      )
    );
  }

  /** "Personal" gives nobody more, unless the column is held for somebody. */
  private givesMore(decided: readonly Decided[]): Observable<Decided[]> {
    if (decided.every(one => !one.class)) return of([...decided]);
    return this.values.read().pipe(
      take(1),
      map(values => {
        const held = new Set(
          (values?.callers ?? []).flatMap(({ reads }) =>
            reads.flatMap(({ service, table, columns }) =>
              columns
                .filter(({ gets }) => gets === 'held')
                .map(({ name: column }) => columnId({ service, table, column }))
            )
          )
        );
        return decided.filter(one => !one.class || held.has(columnId(one)));
      })
    );
  }

  private ask(
    { callers, more, days }: GetsMore,
    clears: boolean
  ): Observable<boolean> {
    const t = (key: string, params: object = {}) =>
      this.transloco.translate(`giveAccess.everybody.${key}`, params);
    const named = callers.slice(0, NAMED);
    const lines = named
      .filter(({ columns }) => columns.length)
      .map(({ name, columns, calls }) => {
        const who = { who: name, columns: columns.join(', ') };
        return calls === null
          ? t('line', who)
          : t(calls === 1 ? 'called.one' : 'called.other', {
              ...who,
              n: calls.toLocaleString('en-US'),
              days,
            });
      });
    const { list } = sayOf(this.transloco);
    // Who can read the same text is named in one sentence.
    const texts = new Map<string, string[]>();
    for (const { name, opened } of named.filter(one => one.opened.length)) {
      const text = opened.join(', ');
      texts.set(text, [...(texts.get(text) ?? []), name]);
    }
    for (const [columns, names] of texts) {
      lines.push(t('opened', { who: list(names), columns }));
    }
    const rest = Math.max(0, callers.length - NAMED) + more;
    if (rest) lines.push(t('more', { n: rest }));
    return this.injector
      .get(MatDialog)
      .open<DfConfirmDialogComponent, ConfirmDialogOptions, boolean>(
        DfConfirmDialogComponent,
        {
          data: {
            title: 'giveAccess.everybody.title',
            message: 'giveAccess.everybody.text',
            params: { who: lines.join(' ') },
            confirm: `giveAccess.everybody.${clears ? 'yes' : 'personal'}`,
          },
        }
      )
      .afterClosed()
      .pipe(map(Boolean));
  }
}

import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
  OnDestroy,
  inject,
  signal,
} from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { Subscription, catchError, of } from 'rxjs';
import { ROUTES } from '../types/routes';
import type { CallLog } from './calls.types';
import { DfCallsService } from './df-calls.service';

/** The same however long the spaces are, and with or without a full stop. */
const plain = (text: string) =>
  text.replace(/\s+/g, ' ').replace(/\.$/, '').trim().toLowerCase();
/** Whether one of the two says all that the other does. */
const sameAs = (said: string, line: string) => {
  const [a, b] = [plain(said), plain(line)];
  return a.includes(b) || (!!a && b.includes(a));
};

/**
 * What one call wrote into the log of the server: the first error, and the way
 * to all lines of that call. Without lines it says why there are none. Nothing
 * is drawn on a server that does not mark its lines.
 *
 *   <df-call-log [call]="17" [said]="reason"></df-call-log>
 *   <df-call-log [number]="traceId"></df-call-log>
 */
@Component({
  selector: 'df-call-log',
  standalone: true,
  imports: [NgIf, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngIf="log() as found">
    <p *ngIf="found.state !== 'found'" data-testid="call-log-none">
      {{ 'callLog.' + found.state | transloco }}
    </p>
    <p *ngIf="line() as text" data-testid="call-log-line">
      {{ 'callLog.line' | transloco }} <code>{{ text }}</code>
    </p>
    <a
      *ngIf="link() as way"
      class="act"
      data-testid="call-log-open"
      [routerLink]="way.path"
      [queryParams]="way.query"
      >{{
        (found.lines.length === 1 ? 'callLog.open' : 'callLog.openAll')
          | transloco: { n: found.lines.length + (found.more ? '+' : '') }
      }}</a
    >
  </ng-container>`,
  styles: [
    `
      :host {
        display: grid;
        justify-items: start;
        gap: var(--df-gap-control);
      }
      :host:empty {
        display: none;
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfCallLogComponent implements OnChanges, OnDestroy {
  /** The call in the list. */
  @Input() call: number | null = null;
  /** Its request number, for one that is not in the list. */
  @Input() number: string | null = null;
  /** What the page says already; the log is not quoted with the same. */
  @Input() said = '';

  private calls = inject(DfCallsService);
  private read?: Subscription;
  readonly log = signal<CallLog | null>(null);
  readonly line = signal('');
  readonly link = signal<{ path: string[]; query: Params } | null>(null);

  ngOnChanges(): void {
    this.read?.unsubscribe();
    this.log.set(null);
    const { call, number } = this;
    if (call === null && !number) return;
    const query = call === null ? { number } : { call };
    this.read = this.calls
      .log(call === null ? { traceId: number as string } : { id: call })
      .pipe(catchError(() => of(null)))
      .subscribe(log => {
        const line = log?.lines[log.firstError ?? 0]?.message ?? '';
        this.line.set(sameAs(this.said, line) ? '' : line.trim());
        this.link.set(
          log?.state === 'found' && log.file
            ? {
                path: [
                  `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.LOGS}/${ROUTES.VIEW}`,
                  log.file,
                ],
                query,
              }
            : null
        );
        this.log.set(log);
      });
  }

  ngOnDestroy(): void {
    this.read?.unsubscribe();
  }
}

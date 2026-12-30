import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, shareReplay } from 'rxjs';
import { ToolCall } from 'src/app/shared/calls/calls.types';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { daysAgo } from 'src/app/shared/calls/df-call-counts.service';
import { isTestId } from './own-tool-calls';

const MOST = 1000;
/** Several parts of one page ask for the same. */
const KEEP_MS = 1000;

/** Tool calls of the reports' 30 days, with the tests among them marked. */
@Injectable({ providedIn: 'root' })
export class McpTestsService {
  private calls = inject(DfCallsService);
  private known = new Map<
    string,
    { at: number; rows$: Observable<ToolCall[] | null> }
  >();

  /** Null where the server does not list tool calls. */
  read(server: string): Observable<ToolCall[] | null> {
    const known = this.known.get(server);
    if (known && Date.now() - known.at < KEEP_MS) return known.rows$;
    const rows$ = this.calls
      .collect(
        paging => this.calls.tools(server, { since: daysAgo(30), ...paging }),
        MOST
      )
      .pipe(
        map(page => page && page.rows),
        catchError(() => of(null)),
        shareReplay(1)
      );
    this.known.set(server, { at: Date.now(), rows$ });
    return rows$;
  }
}

/** Sent from these pages with a key; what the console does as itself is left
 *  out of the reports anyway. */
export const isKeyTest = ({ console, traceId, client }: ToolCall): boolean =>
  (console ?? isTestId(traceId)) && client !== 'admin';

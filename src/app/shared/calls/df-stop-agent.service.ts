import { HttpClient } from '@angular/common/http';
import { Injectable, Injector, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import {
  EMPTY,
  Observable,
  catchError,
  filter,
  forkJoin,
  from,
  map,
  switchMap,
  take,
  tap,
} from 'rxjs';
import type { AiAgent } from '../access/ai-agents';
import { AGENT_RECORDS_URL } from '../access/df-ai-agents.service';
import { DfCallersService } from '../access/df-callers.service';
import { DfConfirmDialogComponent } from '../components/df-confirm-dialog/df-confirm-dialog.component';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { normalizeError } from '../utilities/app-error';

/** Stops and starts an AI agent from wherever it is on screen, with the
 *  question of its own page. */
@Injectable({ providedIn: 'root' })
export class DfStopAgentService {
  private injector = inject(Injector);
  private http = inject(HttpClient);
  private callers = inject(DfCallersService);
  private transloco = inject(TranslocoService);
  private snackbar = inject(DfSnackbarService);
  private router = inject(Router);

  /** Emits once it is stopped; completes without a value otherwise. */
  stop(agent: AiAgent): Observable<void> {
    switch (agent.kind) {
      case 'server':
        return this.switchServer(agent, false);
      case 'key':
        return this.stopKey(agent);
      case 'record':
        return this.stopRecord(agent);
    }
  }

  /** Emits once it runs again; completes without a value otherwise. */
  start(agent: AiAgent): Observable<void> {
    switch (agent.kind) {
      case 'server':
        return this.switchServer(agent, true);
      case 'key':
        return this.startKey(agent);
      case 'record':
        return this.http
          .patch(`${AGENT_RECORDS_URL}/${agent.recordId}`, { isActive: true })
          .pipe(
            map(() => undefined),
            catchError(error => this.failed(error))
          );
    }
  }

  private startKey({ recordId, name, path }: AiAgent): Observable<void> {
    return this.keyControl().pipe(
      switchMap(control => control.start({ id: recordId, name })),
      tap(choice => {
        if (choice === 'replace') {
          this.router.navigate([path], { queryParams: { replace: 1 } });
        }
      }),
      map(() => undefined)
    );
  }

  private switchServer(
    { recordId, name, server = name }: AiAgent,
    on: boolean
  ): Observable<void> {
    return from(import('src/app/adf-mcp/mcp-server-switch.service')).pipe(
      switchMap(({ McpServerSwitchService }) =>
        this.injector
          .get(McpServerSwitchService)
          .set({ id: recordId, name: server, label: name }, on)
      ),
      map(() => undefined)
    );
  }

  private stopKey({ recordId, name }: AiAgent): Observable<void> {
    return forkJoin([this.callers.all().pipe(take(1)), this.keyControl()]).pipe(
      switchMap(([callers, control]) =>
        control.stop({
          id: recordId,
          name,
          apiKey: callers.find(({ keyId }) => keyId === recordId)?.apiKey ?? '',
        })
      )
    );
  }

  private keyControl() {
    return forkJoin([
      from(import('src/app/adf-apps/key-control/df-key-control.service')),
      // Its question comes from another part of the interface.
      this.transloco.load(`apps/${this.transloco.getActiveLang()}`),
    ]).pipe(
      map(([{ DfKeyControlService }]) => this.injector.get(DfKeyControlService))
    );
  }

  private failed(error: unknown): Observable<never> {
    this.snackbar.openSnackBar(normalizeError(error).message, 'error');
    return EMPTY;
  }

  private stopRecord({ recordId, name }: AiAgent): Observable<void> {
    return this.injector
      .get(MatDialog)
      .open(DfConfirmDialogComponent, {
        data: {
          title: 'agents.kill.title',
          message: 'agents.kill.message',
          confirm: 'agents.kill.confirm',
          item: name,
          destructive: true,
        },
      })
      .afterClosed()
      .pipe(
        filter(Boolean),
        switchMap(() =>
          this.http.patch(`${AGENT_RECORDS_URL}/${recordId}`, {
            isActive: false,
          })
        ),
        map(() => undefined),
        catchError(error => this.failed(error))
      );
  }
}

/**
 * Stops or starts an MCP server at once, after a confirmation. For the page of
 * the server and for the menu of its row in the list.
 */
import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { EMPTY, Observable, catchError, map, switchMap, tap } from 'rxjs';
import { DfDeleteApiService } from '../adf-services/delete-question/df-delete-api-dialog.component';
import { DfServiceHealthService } from '../adf-services/df-manage-services/df-service-health.service';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { normalizeError } from '../shared/utilities/app-error';
import { mcpAsk } from './df-mcp-confirm-dialog.component';
import { McpAgentApiService } from './mcp-agent-api.service';

export interface McpServerRef {
  id: number;
  name: string;
  label: string;
}

@Injectable({ providedIn: 'root' })
export class McpServerSwitchService {
  private api = inject(McpAgentApiService);
  private dialog = inject(MatDialog);
  private snackbar = inject(DfSnackbarService);
  private health = inject(DfServiceHealthService);
  private deletion = inject(DfDeleteApiService);

  /** Emits the new state once it is saved; completes without a value when
   *  cancelled or when it failed, which is then on screen. */
  set(server: McpServerRef, on: boolean): Observable<boolean> {
    const name = server.label || server.name;
    return mcpAsk(
      this.dialog,
      on
        ? {
            title: `Start ${name}?`,
            text: 'Clients that have access can connect again.',
            action: 'Start agent',
            starting: this.api.stoppedKeys(server),
          }
        : {
            title: `Stop ${name}?`,
            text: 'Clients lose access at once. You can start it again at any time.',
            action: 'Stop agent',
            ending: { id: server.id, name: server.name, server: true },
          }
    ).pipe(
      switchMap(keys =>
        this.api
          .setActive(server.id, server.name, on)
          .pipe(
            switchMap(() =>
              on
                ? this.api
                    .startKeys(keys)
                    .pipe(tap(names => this.sayStopped(names)))
                : this.deletion.stopKeys(keys)
            )
          )
      ),
      map(() => {
        this.health.reset();
        this.snackbar.openSnackBar(
          on ? `${name} is running.` : `${name} is stopped.`,
          'success'
        );
        return on;
      }),
      catchError(error => {
        this.snackbar.openSnackBar(
          `${name} could not be ${on ? 'started' : 'stopped'}: ${normalizeError(error).message}`,
          'error'
        );
        return EMPTY;
      })
    );
  }

  private sayStopped(names: string[]): void {
    if (!names.length) return;
    this.snackbar.openSnackBar(
      `Could not be started: ${names.join(', ')}.`,
      'error'
    );
  }
}

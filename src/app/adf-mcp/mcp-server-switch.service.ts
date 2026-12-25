/**
 * Stops or starts an MCP server at once, after a confirmation. For the page of
 * the server and for the menu of its row in the list.
 */
import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { EMPTY, Observable, catchError, filter, map, switchMap } from 'rxjs';
import { DfServiceHealthService } from '../adf-services/df-manage-services/df-service-health.service';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { normalizeError } from '../shared/utilities/app-error';
import { mcpConfirm } from './df-mcp-confirm-dialog.component';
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

  /** Emits the new state once it is saved; completes without a value when
   *  cancelled or when it failed, which is then on screen. */
  set(server: McpServerRef, on: boolean): Observable<boolean> {
    const name = server.label || server.name;
    return mcpConfirm(
      this.dialog,
      on
        ? {
            title: `Start ${name}?`,
            text: 'Clients that have access can connect again.',
            action: 'Start server',
          }
        : {
            title: `Stop ${name}?`,
            text: 'Clients lose access at once. The settings, roles and keys stay, and the keys still open the APIs themselves.',
            action: 'Stop server',
          }
    ).pipe(
      filter(yes => yes),
      switchMap(() => this.api.setActive(server.id, server.name, on)),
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
}

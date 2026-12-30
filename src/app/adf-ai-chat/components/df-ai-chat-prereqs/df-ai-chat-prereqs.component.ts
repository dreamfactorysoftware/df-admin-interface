import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnInit,
  Output,
  inject,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { DfServiceRoleScopeDialogComponent } from 'src/app/adf-services/df-service-details/df-service-role-scope-dialog.component';
import { BASE_URL } from 'src/app/shared/constants/urls';
import {
  DfPickerListComponent,
  PickerId,
  PickerItem,
} from 'src/app/shared/components/df-picker-list/df-picker-list.component';

interface AiConnectionRow {
  id: number;
  name: string;
  label?: string;
}

interface RoleRow {
  id: number;
  name: string;
}

const toRoleItem = (r: RoleRow): PickerItem => ({ id: r.id, label: r.name });

@Component({
  selector: 'df-ai-chat-prereqs',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    MatButtonModule,
    TranslocoPipe,
    DfPickerListComponent,
  ],
  template: `
    <section
      [class.ng-invalid]="
        connectionMissing && !selectedConnectionId && !connections.length
      ">
      <div class="ai-head">
        <h2>{{ 'aiChatPrereqs.connection' | transloco }}</h2>
        <a
          target="_blank"
          [routerLink]="['/ai/connections/create']"
          (click)="leftToCreate = true"
          >{{ 'aiChatPrereqs.createConnection' | transloco }}</a
        >
      </div>
      <p class="ai-note" *ngIf="loading">
        {{ 'aiChatPrereqs.loading' | transloco }}
      </p>
      <p class="ai-note bad" *ngIf="failed">
        {{ 'aiChatPrereqs.failed' | transloco }}
      </p>
      <p
        class="ai-note warn"
        *ngIf="!loading && !failed && !connections.length">
        {{ 'aiChatPrereqs.none' | transloco }}
      </p>
      <df-picker-list
        *ngIf="connections.length"
        [class.ng-invalid]="connectionMissing && !selectedConnectionId"
        [noun]="'aiChatPrereqs.connections' | transloco"
        testId="prereqs-connections"
        [single]="true"
        [items]="connectionItems"
        [selected]="selectedConnectionId ? [selectedConnectionId] : []"
        (toggle)="selectConnection.emit(asNumber($event))"></df-picker-list>
      <p
        class="ai-note bad"
        role="alert"
        data-testid="prereqs-connection-missing"
        *ngIf="
          connectionMissing && connections.length && !selectedConnectionId
        ">
        {{ 'aiChatPrereqs.choose' | transloco }}
      </p>
    </section>

    <section>
      <div class="ai-head">
        <h2>{{ 'aiChatPrereqs.fallback' | transloco }}</h2>
        <button
          *ngIf="selectedRoleId"
          mat-button
          type="button"
          (click)="selectRole.emit(null)">
          {{ 'aiChatPrereqs.clear' | transloco }}
        </button>
        <a
          target="_blank"
          [routerLink]="['/api-connections/role-based-access/create']"
          (click)="leftToCreate = true"
          >{{ 'aiAllowedRoles.createRole' | transloco }}</a
        >
      </div>
      <p class="ai-note">
        {{ 'aiChatPrereqs.fallbackHint' | transloco }}
      </p>
      <df-picker-list
        *ngIf="roles.length"
        [noun]="'aiAllowedRoles.noun' | transloco"
        testId="prereqs-roles"
        [single]="true"
        [items]="roleItems"
        [selected]="selectedRoleId ? [selectedRoleId] : []"
        [truncated]="rolesTruncated"
        [remoteSearch]="searchRoles"
        [itemAction]="'aiChatPrereqs.reach' | transloco"
        (itemActionClick)="showReach($event)"
        (toggle)="selectRole.emit(asNumber($event))"></df-picker-list>
    </section>
  `,
  styles: [
    `
      @use '../../../shared/components/df-ai-section';

      section + section {
        margin-top: var(--df-gap-section);
      }
    `,
  ],
})
export class DfAiChatPrereqsComponent implements OnInit {
  private http = inject(HttpClient);
  private dialog = inject(MatDialog);

  @Input() selectedConnectionId: number | null = null;
  @Input() selectedRoleId: number | null = null;
  /** The form was submitted without a connection. */
  @Input() connectionMissing = false;

  @Output() selectConnection = new EventEmitter<number>();
  @Output() selectRole = new EventEmitter<number | null>();

  loading = true;
  failed = false;
  connections: AiConnectionRow[] = [];
  roles: RoleRow[] = [];
  connectionItems: PickerItem[] = [];
  roleItems: PickerItem[] = [];
  /** True when the server capped the role load; the picker then searches server-side. */
  rolesTruncated = false;

  ngOnInit(): void {
    this.load();
  }

  private load(): void {
    this.failed = false;
    forkJoin({
      conn: this.http
        .get<{ resource: AiConnectionRow[] }>(`${BASE_URL}/system/service`, {
          params: {
            filter: 'type = "ai_connection"',
            fields: 'id,name,label',
            sort: 'name',
          },
        })
        .pipe(
          catchError(() => {
            this.failed = true;
            return of({ resource: [] });
          })
        ),
      roles: this.http
        .get<{ resource: RoleRow[]; meta?: { count?: number } }>(
          `${BASE_URL}/system/role`,
          {
            params: { fields: 'id,name', sort: 'name', include_count: 'true' },
          }
        )
        .pipe(
          catchError(() => {
            this.failed = true;
            return of({
              resource: [] as RoleRow[],
              meta: undefined as { count?: number } | undefined,
            });
          })
        ),
    }).subscribe(({ conn, roles }) => {
      this.connections = conn.resource ?? [];
      this.roles = roles.resource ?? [];
      this.connectionItems = this.connections.map(c => ({
        id: c.id,
        label: c.label || c.name,
        code: c.label && c.label !== c.name ? c.name : undefined,
      }));
      this.roleItems = this.roles.map(toRoleItem);
      const total = roles.meta?.count ?? this.roles.length;
      this.rolesTruncated = total > this.roles.length;
      this.loading = false;
    });
  }

  /** Server-side role search for instances whose role list exceeded the load cap. */
  searchRoles = (query: string): Observable<PickerItem[]> =>
    this.http
      .get<{ resource: RoleRow[] }>(`${BASE_URL}/system/role`, {
        params: {
          fields: 'id,name',
          sort: 'name',
          limit: '50',
          filter: `name like "%${query.replace(/["\\%]/g, '')}%"`,
        },
      })
      .pipe(map(res => (res.resource ?? []).map(toRoleItem)));

  /** In a dialog: the form around this list is not saved yet. */
  showReach(role: PickerItem): void {
    this.dialog.open(DfServiceRoleScopeDialogComponent, {
      ...DF_DIALOG.middle,
      autoFocus: false,
      data: { roleId: role.id, roleName: role.label },
    });
  }

  /** What was created in the other tab is in the list on return. */
  leftToCreate = false;
  @HostListener('window:focus')
  onReturn(): void {
    if (!this.leftToCreate) return;
    this.leftToCreate = false;
    this.load();
  }

  asNumber(id: PickerId): number {
    return Number(id);
  }
}

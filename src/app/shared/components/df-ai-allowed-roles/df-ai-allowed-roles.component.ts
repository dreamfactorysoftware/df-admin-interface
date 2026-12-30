import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, Input, OnInit, inject } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoModule } from '@ngneat/transloco';
import { Observable } from 'rxjs';
import { map, tap } from 'rxjs/operators';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { DfDisclosureComponent } from '../df-disclosure/df-disclosure.component';
import { DfScopeMapComponent } from '../df-scope-map/df-scope-map.component';
import {
  DfPickerListComponent,
  PickerId,
  PickerItem,
} from '../df-picker-list/df-picker-list.component';

interface RoleRow {
  id: number;
  name: string;
  description?: string;
}

const toItem = (r: RoleRow): PickerItem => ({
  id: r.id,
  label: r.name,
  hint: r.description,
});

@Component({
  selector: 'df-ai-allowed-roles',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    TranslocoModule,
    DfDisclosureComponent,
    DfPickerListComponent,
    DfScopeMapComponent,
  ],
  template: `
    <ng-container *transloco="let t; read: 'aiAllowedRoles'">
      <div class="ai-head">
        <h2>{{ t('title') }}</h2>
        <span *ngIf="!loading && roles.length">{{
          t('count', {
            selected: selected.length,
            available: total ?? roles.length,
          })
        }}</span>
        <a [routerLink]="['/api-connections/role-based-access/create']">{{
          t('createRole')
        }}</a>
      </div>

      <p class="ai-note" *ngIf="loading">{{ t('loading') }}</p>
      <p class="ai-note bad" *ngIf="failed">{{ t('failed') }}</p>
      <p class="ai-note" *ngIf="!loading && !failed && !roles.length">
        {{ t('empty') }}
      </p>
      <p
        class="ai-note warn"
        *ngIf="!loading && roles.length > 0 && !selected.length">
        {{ t('noneWarning') }}
      </p>

      <df-picker-list
        *ngIf="!loading && roles.length > 0"
        [noun]="t('noun')"
        testId="allowed-roles"
        [items]="items"
        [selected]="selected"
        [truncated]="truncated"
        [remoteSearch]="searchRoles"
        (toggle)="toggle($event)"></df-picker-list>

      <!-- Rendered on demand: every role's reach is a request of its own. -->
      <df-disclosure
        *ngIf="!loading && selected.length > 0"
        [title]="t('reachTitle')">
        <section *ngFor="let r of selectedRoles; trackBy: trackById">
          <h3>{{ r.name }}</h3>
          <df-scope-map [roleId]="r.id"></df-scope-map>
        </section>
      </df-disclosure>
    </ng-container>
  `,
  styles: [
    `
      @use '../df-ai-section';

      df-disclosure {
        display: block;
        margin-top: var(--df-gap-item);
      }
      h3 {
        margin: var(--df-gap-item) 0 var(--df-gap-control);
        font: var(--df-type-body);
      }
    `,
  ],
})
export class DfAiAllowedRolesComponent implements OnInit {
  /** Service form. Reads/writes config.allowedRoles as a JSON array of role IDs. */
  @Input({ required: true }) form!: FormGroup;

  private http = inject(HttpClient);

  loading = true;
  failed = false;
  roles: RoleRow[] = [];
  items: PickerItem[] = [];
  /** meta.count from the load; null until known. */
  total: number | null = null;
  /** True when the server capped the load, so the picker also searches server-side. */
  truncated = false;
  /** Roles found through server-side search, so a picked one can still be shown. */
  private found = new Map<number, RoleRow>();

  ngOnInit(): void {
    this.http
      .get<{ resource: RoleRow[]; meta?: { count?: number } }>(
        `${BASE_URL}/system/role`,
        {
          params: {
            fields: 'id,name,description',
            sort: 'name',
            include_count: 'true',
          },
        }
      )
      .subscribe({
        next: res => {
          this.roles = res.resource ?? [];
          this.items = this.roles.map(toItem);
          const total = res.meta?.count ?? this.roles.length;
          this.total = total;
          this.truncated = total > this.roles.length;
          this.loading = false;
        },
        error: () => {
          this.failed = true;
          this.loading = false;
        },
      });
  }

  /** Server-side role search for instances whose role list exceeded the load cap. */
  searchRoles = (query: string): Observable<PickerItem[]> =>
    this.http
      .get<{ resource: RoleRow[] }>(`${BASE_URL}/system/role`, {
        params: {
          fields: 'id,name,description',
          sort: 'name',
          limit: '50',
          filter: `name like "%${query.replace(/["\\%]/g, '')}%"`,
        },
      })
      .pipe(
        map(res => res.resource ?? []),
        tap(rows => rows.forEach(r => this.found.set(r.id, r))),
        map(rows => rows.map(toItem))
      );

  /** Read the current allowed_roles list from the form, normalized to numbers. */
  get selected(): number[] {
    const raw = this.form.get('config.allowedRoles')?.value;
    return this.parse(raw);
  }

  /** The role records currently attached to this AI connection, in list order.
   *  Each renders an inline df-scope-map so the resolved reach is visible in
   *  place instead of behind a link. */
  get selectedRoles(): RoleRow[] {
    const ids = this.selected;
    const known = new Map<number, RoleRow>(this.found);
    this.roles.forEach(r => known.set(r.id, r));
    return ids
      .map(id => known.get(id))
      .filter((r): r is RoleRow => r !== undefined);
  }

  toggle(id: PickerId): void {
    const roleId = Number(id);
    const cur = this.selected;
    const next = cur.includes(roleId)
      ? cur.filter(x => x !== roleId)
      : [...cur, roleId];
    this.form.get('config.allowedRoles')?.setValue(next);
    this.form.markAsDirty();
  }

  /** Backend stores allowed_roles as JSON. Form may already have it parsed
   *  (camelCased + decoded by the case interceptor) or still as a JSON
   *  string — handle both. */
  private parse(raw: unknown): number[] {
    if (Array.isArray(raw)) {
      return raw.map(Number).filter(n => Number.isFinite(n));
    }
    if (typeof raw === 'string' && raw.trim().length > 0) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map(Number).filter(n => Number.isFinite(n));
        }
      } catch {
        return [];
      }
    }
    return [];
  }

  trackById(_: number, r: RoleRow): number {
    return r.id;
  }
}

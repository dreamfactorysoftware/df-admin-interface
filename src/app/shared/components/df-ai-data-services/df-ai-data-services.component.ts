import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, Input, OnInit, inject } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { TranslocoModule } from '@ngneat/transloco';
import { Observable, forkJoin } from 'rxjs';
import { map } from 'rxjs/operators';
import { BASE_URL } from 'src/app/shared/constants/urls';
import {
  DfPickerListComponent,
  PickerId,
  PickerItem,
} from '../df-picker-list/df-picker-list.component';

interface ServiceRow {
  id: number;
  name: string;
  label?: string;
  type: string;
}

interface ServiceTypeRow {
  name: string;
  group?: string;
}

// Service-type groups whose services are queryable "data" for the AI.
const DATA_GROUPS = new Set(['Database', 'Big Data', 'File', 'Excel']);

const toItem = (s: ServiceRow): PickerItem => ({
  // The form stores the API name; labels are free text and need not be unique.
  id: s.name,
  label: s.label || s.name,
  code: s.label && s.label !== s.name ? s.name : undefined,
});

@Component({
  selector: 'df-ai-data-services',
  standalone: true,
  imports: [CommonModule, DfPickerListComponent, TranslocoModule],
  template: `
    <ng-container *transloco="let t; read: 'aiDataServices'">
      <div class="ai-head">
        <h2>{{ t('title') }}</h2>
        <span *ngIf="services.length">
          {{
            selected.length
              ? t('some', { selected: selected.length, n: services.length })
              : t('all', { n: services.length })
          }}
        </span>
      </div>
      <p class="ai-note" *ngIf="loading">{{ t('loading') }}</p>
      <p class="ai-note bad" *ngIf="failed">{{ t('failed') }}</p>
      <p class="ai-note" *ngIf="!loading && !failed && !services.length">
        {{ t('empty') }}
      </p>
      <p class="ai-note" *ngIf="services.length > 0">
        {{ t(selected.length ? 'onlyThese' : 'nonePicked') }}
      </p>
      <df-picker-list
        *ngIf="!loading && services.length > 0"
        [noun]="t('noun')"
        testId="data-services"
        [items]="items"
        [selected]="selected"
        [truncated]="truncated"
        [remoteSearch]="searchServices"
        (toggle)="toggle($event)"></df-picker-list>
    </ng-container>
  `,
  styles: ["@use '../df-ai-section';"],
})
export class DfAiDataServicesComponent implements OnInit {
  /** Service form. Reads/writes config.defaultDataServices as a JSON array of
   *  data-service NAMES (strings). */
  @Input({ required: true }) form!: FormGroup;

  private http = inject(HttpClient);

  loading = true;
  failed = false;
  services: ServiceRow[] = [];
  items: PickerItem[] = [];
  /** True when the server capped the service load; the picker then searches server-side. */
  truncated = false;
  private dataTypes = new Set<string>();

  ngOnInit(): void {
    // Join service types (for their group) with the service catalog so we only
    // offer genuine data connectors, not AI/admin/utility services.
    forkJoin({
      types: this.http.get<{ resource: ServiceTypeRow[] }>(
        `${BASE_URL}/system/service_type`,
        { params: { fields: 'name,group' } }
      ),
      services: this.http.get<{
        resource: ServiceRow[];
        meta?: { count?: number };
      }>(`${BASE_URL}/system/service`, {
        params: {
          fields: 'id,name,label,type',
          sort: 'name',
          include_count: 'true',
        },
      }),
    }).subscribe({
      next: ({ types, services }) => {
        this.dataTypes = new Set(
          (types.resource ?? [])
            .filter(t => DATA_GROUPS.has(t.group ?? ''))
            .map(t => t.name)
        );
        const rows = services.resource ?? [];
        this.services = rows.filter(s => this.dataTypes.has(s.type));
        this.items = this.services.map(toItem);
        this.truncated = (services.meta?.count ?? rows.length) > rows.length;
        this.loading = false;
      },
      error: () => {
        this.failed = true;
        this.loading = false;
      },
    });
  }

  /** Server-side search for instances whose service list exceeded the load cap. */
  searchServices = (query: string): Observable<PickerItem[]> => {
    const q = query.replace(/["\\%]/g, '');
    return this.http
      .get<{ resource: ServiceRow[] }>(`${BASE_URL}/system/service`, {
        params: {
          fields: 'id,name,label,type',
          sort: 'name',
          limit: '50',
          filter: `(name like "%${q}%") or (label like "%${q}%")`,
        },
      })
      .pipe(
        map(res =>
          (res.resource ?? [])
            .filter(s => this.dataTypes.has(s.type))
            .map(toItem)
        )
      );
  };

  get selected(): string[] {
    return this.parse(this.form.get('config.defaultDataServices')?.value);
  }

  toggle(id: PickerId): void {
    const name = String(id);
    const cur = this.selected;
    const next = cur.includes(name)
      ? cur.filter(x => x !== name)
      : [...cur, name];
    // The server keeps this as text and cannot store a list.
    this.form
      .get('config.defaultDataServices')
      ?.setValue(next.length ? JSON.stringify(next) : null);
    this.form.markAsDirty();
  }

  private parse(raw: unknown): string[] {
    if (Array.isArray(raw)) {
      return raw.map(String).filter(s => s.length > 0);
    }
    if (typeof raw === 'string' && raw.trim().length > 0) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map(String).filter(s => s.length > 0);
        }
      } catch {
        return [];
      }
    }
    return [];
  }
}

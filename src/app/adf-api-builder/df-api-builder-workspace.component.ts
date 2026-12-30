import { EMPTY, catchError } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelect, MatSelectModule } from '@angular/material/select';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { DfConfirmDialogComponent } from '../shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { BASE_URL } from '../shared/constants/urls';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { normalizeError } from '../shared/utilities/app-error';
import { toastOff } from '../shared/utilities/http-contexts';

interface SvcRow {
  id: number;
  name: string;
  type: string;
  typeLabel?: string;
  label?: string;
}
// NOTE: the app's case interceptor maps response keys snake_case -> camelCase
// (and request body keys camelCase -> snake_case), so this component speaks
// camelCase on both sides. Query params are NOT transformed (kept snake_case).
interface WorkspaceLink {
  id: number;
  apiId: number;
  serviceId: number;
}
interface RelRow {
  id: number;
  service: string;
  table: string;
  type: string;
  name: string;
  alias?: string;
  refService?: string;
  refTable?: string;
}

/**
 * The sources one custom API may read from, and the relationships between
 * tables of those sources. Relationships live in the shared schema, so other
 * APIs see them too.
 */
@Component({
  selector: 'df-api-builder-workspace',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSnackBarModule,
  ],
  templateUrl: './df-api-builder-workspace.component.html',
  styleUrls: ['./df-api-builder-workspace.component.scss'],
})
export class DfApiBuilderWorkspaceComponent implements OnChanges {
  @Input() apiId: number | null = null;
  @Input() services: SvcRow[] = [];
  /** Ids of the chosen sources; null when there are none, which allows all. */
  @Output() sourcesChange = new EventEmitter<Set<number> | null>();

  private http = inject(HttpClient);
  private snackbar = inject(DfSnackbarService);
  private dialog = inject(MatDialog);

  @ViewChild('source') private sourceSelect?: MatSelect;

  workspace: WorkspaceLink[] = [];
  relationships: RelRow[] = [];

  serviceToAdd: number | null = null;
  relationshipEditorOpen = false;

  localTables: string[] = [];
  localFields: string[] = [];
  refTables: string[] = [];
  refFields: string[] = [];
  junctionTables: string[] = [];
  junctionFields: string[] = [];

  rel: {
    service: string | null;
    table: string | null;
    field: string | null;
    type: string;
    ref_service: string | null;
    ref_table: string | null;
    ref_field: string | null;
    junction_service: string | null;
    junction_table: string | null;
    junction_field: string | null;
    junction_ref_field: string | null;
    name: string;
  } = this.emptyRel();

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['apiId'] && this.apiId) {
      this.loadWorkspace();
      this.loadRelationships();
      this.rel = this.emptyRel();
      this.relationshipEditorOpen = false;
    }
    if (changes['services']) {
      this.refreshServiceLists();
    }
  }

  private emptyRel() {
    return {
      service: null,
      table: null,
      field: null,
      type: 'belongs_to',
      ref_service: null,
      ref_table: null,
      ref_field: null,
      junction_service: null,
      junction_table: null,
      junction_field: null,
      junction_ref_field: null,
      name: '',
    };
  }

  serviceLabel(id: number): string {
    const service = this.services.find(s => s.id === id);
    return service?.label || service?.name || `#${id}`;
  }

  serviceType(id: number): string {
    const service = this.services.find(s => s.id === id);
    return service?.typeLabel ?? service?.type ?? '';
  }

  // Worked out on load: a list built in the template re-renders every pass.
  workspaceServices: SvcRow[] = [];
  addableServices: SvcRow[] = [];

  private refreshServiceLists(): void {
    const ids = new Set(this.workspace.map(w => w.serviceId));
    this.workspaceServices = this.services.filter(s => ids.has(s.id));
    this.addableServices = this.services.filter(s => !ids.has(s.id));
  }

  trackById(_index: number, item: { id: number }): number {
    return item.id;
  }

  trackByValue = (_index: number, value: string): string => value;

  relReady(): boolean {
    const r = this.rel;
    const baseReady = !!(
      r.service &&
      r.table &&
      r.field &&
      r.ref_service &&
      r.ref_table &&
      r.ref_field
    );
    if (!baseReady) {
      return false;
    }
    if (r.type !== 'many_many') {
      return true;
    }
    return !!(
      r.junction_service &&
      r.junction_table &&
      r.junction_field &&
      r.junction_ref_field
    );
  }

  toggleRelationshipEditor(): void {
    this.relationshipEditorOpen = !this.relationshipEditorOpen;
    if (!this.relationshipEditorOpen) {
      this.rel = this.emptyRel();
    }
  }

  relationshipSummary(r: RelRow): string {
    const target = r.refTable ? ` to ${r.refService}.${r.refTable}` : '';
    return `${this.relationshipTypeLabel(r.type)}, ${r.service}.${r.table}${target}`;
  }

  private relationshipTypeLabel(type: string): string {
    switch (type) {
      case 'belongs_to':
        return 'Many to one';
      case 'has_one':
        return 'One to one';
      case 'has_many':
        return 'One to many';
      case 'many_many':
        return 'Many to many';
      default:
        return type.replaceAll('_', ' ');
    }
  }

  private loadWorkspace(): void {
    this.http
      .get<{ resource: WorkspaceLink[] }>(`${BASE_URL}/api_builder/services`, {
        params: { filter: `api_id=${this.apiId}` },
      })
      .subscribe(r => {
        this.workspace = r.resource ?? [];
        this.refreshServiceLists();
        this.sourcesChange.emit(
          this.workspace.length
            ? new Set(this.workspace.map(w => w.serviceId))
            : null
        );
      });
  }

  private loadRelationships(): void {
    this.http
      .get<{ resource: RelRow[] }>(`${BASE_URL}/api_builder/relationships`, {
        params: { api_id: `${this.apiId}` },
      })
      .subscribe(r => (this.relationships = r.resource ?? []));
  }

  addService(): void {
    if (!this.serviceToAdd || !this.apiId) {
      return;
    }
    this.http
      .post(
        `${BASE_URL}/api_builder/services`,
        {
          // camelCase: the case interceptor maps these to api_id/service_id.
          resource: [{ apiId: this.apiId, serviceId: this.serviceToAdd }],
        },
        { context: toastOff() }
      )
      .subscribe({
        next: () => {
          this.serviceToAdd = null;
          this.sourceSelect?.focus();
          this.loadWorkspace();
        },
        error: e => this.fail(e),
      });
  }

  removeService(link: WorkspaceLink): void {
    this.http
      .delete(`${BASE_URL}/api_builder/services/${link.id}`, {
        context: toastOff(),
      })
      .subscribe({
        next: () => {
          this.sourceSelect?.focus();
          this.loadWorkspace();
        },
        error: e => this.fail(e),
      });
  }

  sourceChanged(side: 'local' | 'ref' | 'junction'): void {
    if (side === 'local') {
      this.rel.table = null;
      this.rel.field = null;
      this.localTables = [];
      this.localFields = [];
      this.loadTables(this.rel.service, side);
      return;
    }
    if (side === 'ref') {
      this.rel.ref_table = null;
      this.rel.ref_field = null;
      this.refTables = [];
      this.refFields = [];
      this.loadTables(this.rel.ref_service, side);
      return;
    }
    this.rel.junction_table = null;
    this.rel.junction_field = null;
    this.rel.junction_ref_field = null;
    this.junctionTables = [];
    this.junctionFields = [];
    this.loadTables(this.rel.junction_service, side);
  }

  tableChanged(side: 'local' | 'ref' | 'junction'): void {
    if (side === 'local') {
      this.rel.field = null;
      this.loadFields(this.rel.service, this.rel.table, side);
      return;
    }
    if (side === 'ref') {
      this.rel.ref_field = null;
      this.loadFields(this.rel.ref_service, this.rel.ref_table, side);
      return;
    }
    this.rel.junction_field = null;
    this.rel.junction_ref_field = null;
    this.loadFields(this.rel.junction_service, this.rel.junction_table, side);
  }

  loadTables(service: string | null, side: 'local' | 'ref' | 'junction'): void {
    if (!service) {
      return;
    }
    this.http
      .get<{ resource: Array<{ name: string }> }>(
        `${BASE_URL}/${service}/_table`,
        {
          params: { fields: 'name' },
        }
      )
      .pipe(catchError(() => EMPTY))
      .subscribe(r => {
        const names = (r.resource ?? []).map(t => t.name);
        if (side === 'local') {
          this.localTables = names;
        } else if (side === 'ref') {
          this.refTables = names;
        } else {
          this.junctionTables = names;
        }
      });
  }

  loadFields(
    service: string | null,
    table: string | null,
    side: 'local' | 'ref' | 'junction'
  ): void {
    if (!service || !table) {
      return;
    }
    this.http
      .get<{ field?: Array<{ name: string }> }>(
        `${BASE_URL}/${service}/_schema/${table}`,
        {
          params: { fields: 'name' },
        }
      )
      .pipe(catchError(() => EMPTY))
      .subscribe(r => {
        const names = (r.field ?? []).map(f => f.name);
        if (side === 'local') {
          this.localFields = names;
        } else if (side === 'ref') {
          this.refFields = names;
        } else {
          this.junctionFields = names;
        }
      });
  }

  createRelationship(): void {
    if (!this.relReady() || !this.apiId) {
      return;
    }
    const r = this.rel;
    const payload: Record<string, unknown> = {
      // camelCase: interceptor maps to api_id/ref_service/ref_table/ref_field.
      apiId: this.apiId,
      service: r.service,
      table: r.table,
      field: r.field,
      type: r.type,
      refService: r.ref_service,
      refTable: r.ref_table,
      refField: r.ref_field,
      name: r.name || undefined,
    };
    if (r.type === 'many_many') {
      payload['junctionService'] = r.junction_service;
      payload['junctionTable'] = r.junction_table;
      payload['junctionField'] = r.junction_field;
      payload['junctionRefField'] = r.junction_ref_field;
    }
    this.http
      .post(`${BASE_URL}/api_builder/relationships`, payload, {
        context: toastOff(),
      })
      .subscribe({
        next: () => {
          this.rel = this.emptyRel();
          this.relationshipEditorOpen = false;
          this.loadRelationships();
          this.snackbar.openSnackBar('Relationship saved.', 'success');
        },
        error: e => this.fail(e),
      });
  }

  removeRelationship(r: RelRow): void {
    const label = r.alias || r.name;
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: {
          title: 'confirmDeleteItem',
          item: label,
          message:
            'Relationships are shared. Other APIs that use this one may stop working.',
          confirm: 'delete',
        },
      })
      .afterClosed()
      .subscribe(yes => {
        if (yes) {
          this.deleteRelationship(r);
        }
      });
  }

  private deleteRelationship(r: RelRow): void {
    this.http
      .delete(`${BASE_URL}/api_builder/relationships/${r.id}`, {
        context: toastOff(),
      })
      .subscribe({
        next: () => this.loadRelationships(),
        error: e => this.fail(e),
      });
  }

  private fail(e: unknown): void {
    this.snackbar.openError(normalizeError(e));
  }
}

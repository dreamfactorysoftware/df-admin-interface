import {
  NgFor,
  NgIf,
  NgSwitch,
  NgSwitchCase,
  NgSwitchDefault,
} from '@angular/common';
import { Component, ElementRef, Input, OnInit, inject } from '@angular/core';
import { FormArray, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule, MAT_SELECT_CONFIG } from '@angular/material/select';
import { ActivatedRoute } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import {
  componentTypes,
  DfSearchPipe,
  DfSelectSearchComponent,
  SelectSearchType,
} from 'src/app/shared/components/df-select-search/df-select-search.component';
import { DfApiLookupService } from 'src/app/shared/components/df-scope-map/api-lookup.service';
import { ServiceResponseObj } from '../../shared/types/roles';
import {
  RoleRow,
  pathMeaning,
  pointlessBecause,
  sortPaths,
} from '../role-rows';
import {
  accessGroup,
  dropRow,
  filterGroup,
  FilterOp,
  needsValue,
  toRoleRow,
} from './access-row';
import { PathSearchPipe } from './path-search.pipe';

/** What the list searches in: people know an API by either name. */
interface ServiceOption {
  id: number;
  name: string;
  label: string;
  text: string;
}

/** What one table row shows. The option lists hold only the chosen value until
 *  the row is used: a role with fifty rows on an instance with three hundred
 *  services would otherwise build fifteen thousand options. */
interface AccessRow {
  form: FormGroup;
  services: ServiceOption[];
  paths: string[];
  types: SelectSearchType[];
  filtersOpen: boolean;
  /** A wider row already allows all of this one: its path. */
  pointless: string | null;
}

@UntilDestroy()
@Component({
  selector: 'df-roles-access',
  // Panels size to their options, not to the trigger: paths are long.
  providers: [{ provide: MAT_SELECT_CONFIG, useValue: { panelWidth: null } }],
  templateUrl: './df-roles-access.component.html',
  styleUrls: ['./df-roles-access.component.scss'],
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgSwitch,
    NgSwitchCase,
    NgSwitchDefault,
    ReactiveFormsModule,
    TranslocoPipe,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    DfSelectSearchComponent,
    DfSearchPipe,
    PathSearchPipe,
  ],
})
export class DfRolesAccessComponent implements OnInit {
  @Input() formArray: FormArray;
  @Input() roleForm: FormGroup;
  /** One flag per control. A saved row that is removed stays in the form,
   *  hidden and disabled, because the save has to name it. */
  @Input() visible: boolean[];

  rows: AccessRow[] = [];
  serviceOptions: ServiceOption[] = [];
  private names = new Map<number, string>();
  /** Paths per service id. */
  private known = new Map<number, string[]>([[0, ['*']]]);
  loading = new Set<number>();
  failed = new Set<number>();

  readonly verbs = [
    { value: 1, label: 'GET', name: 'verbs.get' },
    { value: 2, label: 'POST', name: 'verbs.post' },
    { value: 4, label: 'PUT', name: 'verbs.put' },
    { value: 8, label: 'PATCH', name: 'verbs.patch' },
    { value: 16, label: 'DELETE', name: 'verbs.delete' },
  ];
  readonly requesters = [
    { value: 1, label: 'roles.accessOverview.api' },
    { value: 2, label: 'roles.accessOverview.script' },
  ];
  readonly operators = [
    '=',
    '!=',
    '>',
    '<',
    '>=',
    '<=',
    'in',
    'not in',
    'start with',
    'end with',
    'contains',
    'is null',
    'is not null',
  ];
  readonly needsValue = needsValue;

  trackById = (_: number, item: { id: number }) => item.id;
  trackByForm = (_: number, row: AccessRow) => row.form;
  trackByValue = (_: number, item: unknown) => item;

  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private lookup = inject(DfApiLookupService);

  constructor(private activatedRoute: ActivatedRoute) {}

  ngOnInit() {
    this.activatedRoute.data.pipe(untilDestroyed(this)).subscribe(data => {
      this.serviceOptions = (
        (data?.['services']?.resource ?? []) as ServiceResponseObj[]
      )
        .map(({ id, name, label }) => ({
          id,
          name,
          label: label && label !== name ? label : '',
          text: `${name} ${label ?? ''}`,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      this.names = new Map(this.serviceOptions.map(o => [o.id, o.name]));
      this.sync();
    });
    // Rows also come and go by the ticks above this table.
    this.formArray.valueChanges
      .pipe(untilDestroyed(this))
      .subscribe(() => this.sync());
  }

  private sync(): void {
    const forms = this.formArray.controls.filter(
      (_, i) => this.visible[i]
    ) as FormGroup[];
    if (
      forms.length !== this.rows.length ||
      forms.some((form, i) => form !== this.rows[i].form)
    ) {
      this.rows = forms.map(
        form => this.rows.find(row => row.form === form) ?? this.rowOf(form)
      );
    }
    const shown = this.rows.map(row =>
      toRoleRow(row.form, id => this.nameOf(id))
    );
    const filled = shown.filter((row): row is RoleRow => !!row);
    this.rows.forEach((row, i) => {
      const own = shown[i];
      row.pointless = own && pointlessBecause(filled, filled.indexOf(own));
    });
  }

  nameOf(id: number): string | undefined {
    return this.names.get(id);
  }

  /** An API that is not in the list stands there with its number: an empty
   *  field reads as if none was chosen. */
  private optionsOf(id: number | null): ServiceOption[] {
    if (!id || this.names.has(id)) return this.serviceOptions;
    const name = `#${id}`;
    return [...this.serviceOptions, { id, name, label: '', text: name }];
  }

  private rowOf(form: FormGroup): AccessRow {
    const { service, component } = form.getRawValue();
    return {
      form,
      services: this.optionsOf(service).filter(({ id }) => id === service),
      paths: component === null ? [] : [component],
      types: [],
      filtersOpen: false,
      pointless: null,
    };
  }

  /** The user reached a row's list: give it its full contents. */
  listServices(row: AccessRow) {
    row.services = this.optionsOf(row.form.get('service')?.value ?? null);
  }

  /** A path belongs to the service it was picked for. Access to everything is
   *  never carried over: it has to be chosen for each service. */
  onServiceChange(row: AccessRow) {
    row.form.get('component')?.setValue(null);
    this.listPaths(row);
  }

  listPaths(row: AccessRow) {
    const id: number | null = row.form.get('service')?.value ?? null;
    if (id === null || this.loading.has(id)) return;
    const name = this.nameOf(id);
    // The email service answers no GET without a resource.
    if (!this.known.has(id) && name === 'email') this.known.set(id, ['*']);
    if (!this.known.has(id) && !name) this.failed.add(id);
    this.fillPaths(row);
    if (this.known.has(id) || !name) return;
    this.loading.add(id);
    this.failed.delete(id);
    this.lookup
      .paths(name)
      .pipe(untilDestroyed(this))
      .subscribe({
        next: paths => {
          this.loading.delete(id);
          this.known.set(id, sortPaths(paths));
          this.rows
            .filter(other => other.form.get('service')?.value === id)
            .forEach(other => this.fillPaths(other));
        },
        error: () => {
          this.loading.delete(id);
          this.failed.add(id);
        },
      });
  }

  private fillPaths(row: AccessRow) {
    const { service, component } = row.form.getRawValue();
    const known = this.known.get(service) ?? ['*'];
    // A path written through the API may be missing from the service's list.
    row.paths =
      component === null || known.includes(component)
        ? known
        : [component, ...known];
    row.types = componentTypes(row.paths);
  }

  /** Key of what a path stands for, or null. Kept, because the list asks for
   *  every option on each check. */
  meaningOf(path: string): string | null {
    let key = this.meanings.get(path);
    if (key === undefined) {
      const meaning = pathMeaning(path);
      key = meaning && `roles.pathMeaning.${meaning}`;
      this.meanings.set(path, key);
    }
    return key;
  }
  private meanings = new Map<string, string | null>();

  add(): void {
    this.visible.push(true);
    this.formArray.push(accessGroup());
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('tbody:last-of-type mat-select')
        ?.focus()
    );
  }

  remove(row: AccessRow) {
    const at = this.rows.indexOf(row);
    dropRow(this.formArray, this.visible, row.form);
    this.roleForm.markAsDirty();
    this.focusAfterRemove(at);
  }

  /** The button that had the focus is gone with its row. */
  private focusAfterRemove(at: number): void {
    setTimeout(() => {
      const host = this.host.nativeElement;
      const buttons = host.querySelectorAll<HTMLElement>('td.remove button');
      (
        buttons[Math.max(0, at - 1)] ??
        host.querySelector<HTMLElement>('button.add')
      )?.focus();
    });
  }

  filters(row: AccessRow): FormArray {
    return row.form.get('advancedFilters') as FormArray;
  }

  toggleFilters(row: AccessRow) {
    row.filtersOpen = !row.filtersOpen;
    if (row.filtersOpen && !this.filters(row).length) this.addFilter(row);
  }

  addFilter(row: AccessRow) {
    const filters = this.filters(row);
    filters.push(filterGroup({}, filters.at(0)?.value.filterOp));
  }

  removeFilter(row: AccessRow, index: number) {
    this.filters(row).removeAt(index);
    this.roleForm.markAsDirty();
    if (!this.filters(row).length) row.filtersOpen = false;
  }

  /** The filters of a row are joined one way. */
  joinFilters(row: AccessRow, op: FilterOp) {
    this.filters(row).controls.forEach(filter =>
      filter.get('filterOp')?.setValue(op)
    );
  }
}

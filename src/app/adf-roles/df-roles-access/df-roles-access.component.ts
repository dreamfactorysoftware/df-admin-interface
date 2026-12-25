import {
  NgFor,
  NgIf,
  NgSwitch,
  NgSwitchCase,
  NgSwitchDefault,
} from '@angular/common';
import {
  Component,
  ElementRef,
  Inject,
  Input,
  OnInit,
  inject,
} from '@angular/core';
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
import { BASE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import {
  componentTypes,
  DfSearchPipe,
  DfSelectSearchComponent,
  SelectSearchType,
} from 'src/app/shared/components/df-select-search/df-select-search.component';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { ServiceResponseObj } from '../../shared/types/roles';
import { accessGroup, filterGroup, FilterOp, needsValue } from './access-row';
import { PathSearchPipe } from './path-search.pipe';

interface ComponentOption {
  serviceId: number;
  components: string[];
}

type ServiceOption = Pick<ServiceResponseObj, 'id' | 'name'>;

/** What one table row shows. The option lists hold only the chosen value until
 *  the row is used: a role with fifty rows on an instance with three hundred
 *  services would otherwise build fifteen thousand options. */
interface AccessRow {
  form: FormGroup;
  services: ServiceOption[];
  paths: string[];
  types: SelectSearchType[];
  filtersOpen: boolean;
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
  /** Paths per service, asked for once. */
  componentOptions: ComponentOption[] = [{ serviceId: 0, components: ['*'] }];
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

  constructor(
    private activatedRoute: ActivatedRoute,
    @Inject(BASE_SERVICE_TOKEN)
    private baseService: DfBaseCrudService
  ) {}

  ngOnInit() {
    this.activatedRoute.data.pipe(untilDestroyed(this)).subscribe(data => {
      this.serviceOptions = [
        ...((data?.['services']?.resource ?? []) as ServiceOption[]),
      ].sort((a, b) => a.name.localeCompare(b.name));
      this.formArray.controls.forEach((control, i) => {
        if (this.visible[i]) this.show(control as FormGroup);
      });
    });
  }

  private show(form: FormGroup): AccessRow {
    const row: AccessRow = {
      form,
      services: [],
      paths: [],
      types: [],
      filtersOpen: false,
    };
    const { service, component } = form.getRawValue();
    row.services = this.serviceOptions.filter(({ id }) => id === service);
    row.paths = component === null ? [] : [component];
    this.rows = [...this.rows, row];
    return row;
  }

  /** The user reached a row's list: give it its full contents. */
  listServices(row: AccessRow) {
    row.services = this.serviceOptions;
  }

  listPaths(row: AccessRow) {
    this.getComponents(this.formArray.controls.indexOf(row.form));
    this.fillPaths(row);
  }

  /** A specific path belongs to the service it was picked for, so it is
   *  cleared when the service changes. `*` and the service root stay. */
  onServiceChange(row: AccessRow) {
    const path = row.form.get('component');
    if (path?.value === null) path.setValue('*');
    else if (path?.value !== '*' && path?.value !== '') path?.setValue(null);
    this.listPaths(row);
  }

  /** Loads the paths of a row's service, once per service. */
  getComponents(index: number) {
    const serviceId: number | null =
      this.formArray.controls[index]?.get('service')?.value ?? null;
    if (
      serviceId === null ||
      this.loading.has(serviceId) ||
      this.componentOptions.some(option => option.serviceId === serviceId)
    ) {
      return;
    }
    const name = this.serviceOptions.find(({ id }) => id === serviceId)?.name;
    // The email service answers no GET without a resource.
    if (!name || name === 'email') {
      this.componentOptions.push({ serviceId, components: ['*'] });
      return;
    }
    this.loading.add(serviceId);
    this.failed.delete(serviceId);
    this.baseService
      .get<{ resource: string[] }>(name, {
        additionalParams: [{ key: 'as_access_list', value: true }],
        showSpinner: false,
        errorHandling: 'toast-off',
      })
      .pipe(untilDestroyed(this))
      .subscribe({
        next: ({ resource }) => {
          this.loading.delete(serviceId);
          this.componentOptions.push({ serviceId, components: resource });
          this.rows
            .filter(row => row.form.get('service')?.value === serviceId)
            .forEach(row => this.fillPaths(row));
        },
        error: () => {
          this.loading.delete(serviceId);
          this.failed.add(serviceId);
        },
      });
  }

  private fillPaths(row: AccessRow) {
    const { service, component } = row.form.getRawValue();
    const known = this.componentOptions.find(
      option => option.serviceId === service
    )?.components ?? ['*'];
    // A path written through the API may be missing from the service's list.
    row.paths =
      component === null || known.includes(component)
        ? known
        : [component, ...known];
    row.types = componentTypes(row.paths);
  }

  /** A new row starts at the service above it: most roles list several paths
   *  of one service. */
  add(): void {
    const last = this.rows[this.rows.length - 1]?.form.get('service')?.value;
    const form = accessGroup({ serviceId: last ?? undefined });
    this.formArray.push(form);
    this.visible.push(true);
    this.show(form);
    this.roleForm.markAsDirty();
  }

  remove(row: AccessRow) {
    const at = this.rows.indexOf(row);
    const index = this.formArray.controls.indexOf(row.form);
    if (row.form.get('id')?.value) {
      this.visible[index] = false;
      row.form.disable();
    } else {
      this.visible.splice(index, 1);
      this.formArray.removeAt(index);
    }
    this.rows = this.rows.filter(other => other !== row);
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

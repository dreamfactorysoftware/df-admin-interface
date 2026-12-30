import { Component, Inject, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { BASE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';
import { NgFor, NgIf } from '@angular/common';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { TableField } from '../df-table-details/df-table-details.types';
import { Service } from 'src/app/shared/types/service';
import { UntilDestroy } from '@ngneat/until-destroy';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import {
  DfSearchPipe,
  DfSelectSearchComponent,
} from 'src/app/shared/components/df-select-search/df-select-search.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { fieldError, showSaveErrors } from '../../adf-config/form-errors';

interface BasicOption {
  label: string;
  value: string | number;
}

const TYPES = ['belongs_to', 'has_many', 'has_one', 'many_many'];

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-relationship-details',
  templateUrl: './df-relationship-details.component.html',
  styles: [
    `
      h2 {
        margin: var(--df-gap-control) 0 0;
        font: var(--df-type-lead);
      }
      p {
        margin: 0;
        color: var(--df-text-2);
      }
    `,
  ],
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatCheckboxModule,
    TranslocoPipe,
    NgFor,
    NgIf,
    DfAlertComponent,
    DfDisclosureComponent,
    DfSearchPipe,
    DfSelectSearchComponent,
  ],
})
export class DfRelationshipDetailsComponent
  implements OnInit, HasUnsavedChanges
{
  relationshipForm: FormGroup;
  type: string;
  dbName: string;
  tableName: string;

  serviceOptions: BasicOption[];

  referenceFieldOptions: BasicOption[];
  referenceTableOptions: BasicOption[];

  junctionTableOptions: BasicOption[];
  junctionFieldOptions: BasicOption[];

  typeOptions: BasicOption[] = TYPES.map(value => ({
    label: `schema.relationships.types.${value}`,
    value,
  }));

  fieldOptions: BasicOption[];

  alertMsg = '';
  showApi = false;

  trackByValue = (_: number, option: BasicOption): string | number =>
    option.value;

  errorOf = (name: string) => fieldError(this.relationshipForm.controls[name]);

  constructor(
    @Inject(BASE_SERVICE_TOKEN)
    private crudService: DfBaseCrudService,
    private fb: FormBuilder,
    private activatedRoute: ActivatedRoute,
    private router: Router
  ) {
    this.relationshipForm = this.fb.group({
      name: [{ value: null, disabled: true }],
      alias: [null],
      label: [null],
      description: [null],
      alwaysFetch: [false],
      type: [null, Validators.required],
      isVirtual: [{ value: true, disabled: true }],
      field: [null, Validators.required],
      refServiceId: [null, Validators.required],
      refTable: [null, Validators.required],
      refField: [null, Validators.required],
      junctionServiceId: [{ value: null, disabled: true }, Validators.required],
      junctionTable: [{ value: null, disabled: true }, Validators.required],
      junctionField: [{ value: null, disabled: true }, Validators.required],
      junctionRefField: [{ value: null, disabled: true }, Validators.required],
    });
  }

  ngOnInit(): void {
    this.activatedRoute.data.subscribe(data => {
      this.type = data['type'];
      this.dbName = this.activatedRoute.snapshot.params['name'];
      this.tableName = this.activatedRoute.snapshot.params['id'];

      this.fieldOptions = data['fields'].resource.map((field: TableField) => {
        return {
          label: field.name,
          value: field.name,
        };
      });

      this.serviceOptions = data['services'].resource.map((item: Service) => {
        return {
          label: item.name,
          value: item.id,
        };
      });

      if (this.type === 'edit') {
        this.relationshipForm.patchValue({
          name: data['data'].name,
          alias: data['data'].alias,
          label: data['data'].label,
          description: data['data'].description,
          alwaysFetch: data['data'].alwaysFetch,
          type: data['data'].type,
          isVirtual: data['data'].isVirtual,
          field: data['data'].field,
          refServiceId: data['data'].refServiceId,
          refTable: data['data'].refTable,
          refField: data['data'].refField,
          junctionServiceId: data['data'].junctionServiceId,
          junctionTable: data['data'].junctionTable,
          junctionField: data['data'].junctionField,
          junctionRefField: data['data'].junctionRefField,
        });

        if (data['data'].refServiceId) {
          this.getTables('reference', data['data'].refServiceId);
          this.getFields(
            'reference',
            data['data'].refTable,
            data['data'].refServiceId
          );
        }

        if (data['data'].junctionServiceId) {
          this.getTables('junction', data['data'].junctionServiceId);
          this.getFields(
            'junction',
            data['data'].junctionTable,
            data['data'].junctionServiceId
          );
        }

        if (data['data'].type === 'many_many') {
          this.relationshipForm.get('junctionServiceId')?.enable();
          this.relationshipForm.get('junctionTable')?.enable();
          this.relationshipForm.get('junctionField')?.enable();
          this.relationshipForm.get('junctionRefField')?.enable();
        }
        this.showApi = !!(data['data'].alias || data['data'].description);
      }
    });

    // form changes
    this.relationshipForm.get('type')?.valueChanges.subscribe(value => {
      if (value === 'many_many') {
        this.relationshipForm.get('junctionServiceId')?.enable();
      } else {
        this.relationshipForm.get('junctionServiceId')?.disable();
        this.relationshipForm.get('junctionTable')?.disable();
        this.relationshipForm.get('junctionField')?.disable();
        this.relationshipForm.get('junctionRefField')?.disable();
      }
    });

    this.relationshipForm.get('refServiceId')?.valueChanges.subscribe(value => {
      if (!value) return;

      this.relationshipForm.get('refTable')?.reset();
      this.relationshipForm.get('refField')?.reset();
      this.getTables('reference', value);
    });

    this.relationshipForm.get('refTable')?.valueChanges.subscribe(value => {
      if (!value) return;

      this.relationshipForm.get('refField')?.reset();
      this.getFields(
        'reference',
        value,
        this.relationshipForm.get('refServiceId')?.value
      );
    });

    this.relationshipForm
      .get('junctionServiceId')
      ?.valueChanges.subscribe(value => {
        if (!value) return;

        this.relationshipForm.get('junctionTable')?.reset();
        this.relationshipForm.get('junctionTable')?.enable();
        this.getTables('junction', value);
      });

    this.relationshipForm
      .get('junctionTable')
      ?.valueChanges.subscribe(value => {
        if (!value) return;

        this.relationshipForm.get('junctionField')?.reset();
        this.relationshipForm.get('junctionField')?.enable();
        this.relationshipForm.get('junctionRefField')?.reset();
        this.relationshipForm.get('junctionRefField')?.enable();
        this.getFields(
          'junction',
          value,
          this.relationshipForm.get('junctionServiceId')?.value
        );
      });
  }

  private getTables(source: 'reference' | 'junction', serviceId: number) {
    this.crudService
      .get(`${this.getServiceName(serviceId)}/_schema`)
      .subscribe((data: any) => {
        // Another database was chosen meanwhile.
        if (this.chosen(source, 'ServiceId') !== serviceId) return;
        const options = this.toOptions(data.resource);
        if (source === 'reference') this.referenceTableOptions = options;
        else this.junctionTableOptions = options;
      });
  }

  private getFields(
    source: 'reference' | 'junction',
    tableName: string,
    serviceId: number
  ) {
    this.crudService
      .get(`${this.getServiceName(serviceId)}/_schema/${tableName}`)
      .subscribe((data: any) => {
        if (
          this.chosen(source, 'ServiceId') !== serviceId ||
          this.chosen(source, 'Table') !== tableName
        ) {
          return;
        }
        const options = this.toOptions(data.field);
        if (source === 'reference') this.referenceFieldOptions = options;
        else this.junctionFieldOptions = options;
      });
  }

  private chosen(
    source: 'reference' | 'junction',
    what: 'ServiceId' | 'Table'
  ): unknown {
    const name = source === 'reference' ? 'ref' : 'junction';
    return this.relationshipForm.get(`${name}${what}`)?.value;
  }

  private getServiceName(serviceId: number) {
    return this.serviceOptions.find(item => item.value === serviceId)?.label;
  }

  private toOptions(items: { name: string }[] = []): BasicOption[] {
    return items.map(({ name }) => ({ label: name, value: name }));
  }

  hasUnsavedChanges(): boolean {
    return this.relationshipForm.dirty;
  }

  goBack() {
    this.router.navigate(['../../'], {
      relativeTo: this.activatedRoute,
    });
  }

  save() {
    if (this.relationshipForm.invalid) {
      this.relationshipForm.markAllAsTouched();
      return;
    }
    this.alertMsg = '';
    const payload = {
      resource: [{ ...this.relationshipForm.getRawValue() }],
    };
    const path = `${this.dbName}/_schema/${this.tableName}/_related`;
    const save$ =
      this.type === 'edit'
        ? this.crudService.patch(path, payload, {
            errorHandling: 'toast-off',
            snackbarSuccess: 'schema.relationships.alerts.updateSuccess',
          })
        : this.crudService.create(
            payload,
            {
              errorHandling: 'toast-off',
              snackbarSuccess: 'schema.relationships.alerts.createSuccess',
            },
            path
          );
    save$.subscribe({
      next: () => {
        this.relationshipForm.markAsPristine();
        this.goBack();
      },
      error: err => {
        this.alertMsg = showSaveErrors(this.relationshipForm, err);
        this.showApi ||= ['alias', 'label', 'description'].some(
          name => this.relationshipForm.controls[name].invalid
        );
      },
    });
  }
}

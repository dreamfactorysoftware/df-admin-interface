import { Clipboard } from '@angular/cdk/clipboard';
import { Component, Inject, OnInit, inject } from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';
import { NgIf } from '@angular/common';
import { DfFieldsTableComponent } from './df-fields-table.component';
import { DfRelationshipsTableComponent } from './df-relationships-table.component';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { BASE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { MatTabsModule } from '@angular/material/tabs';
import { DfAceEditorComponent } from 'src/app/shared/components/df-ace-editor/df-ace-editor.component';
import { UntilDestroy } from '@ngneat/until-destroy';
import { AceEditorMode } from 'src/app/shared/types/scripts';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { TableDetailsType } from './df-table-details.types';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { fieldError, showSaveErrors } from '../../adf-config/form-errors';

/** Every new table starts with this field. */
const ID_FIELD = {
  alias: null,
  name: 'id',
  label: 'Id',
  description: null,
  native: [],
  type: 'id',
  dbType: null,
  length: null,
  precision: null,
  scale: null,
  default: null,
  required: false,
  allowNull: false,
  fixedLength: false,
  supportsMultibyte: false,
  autoIncrement: true,
  isPrimaryKey: false,
  isUnique: false,
  isIndex: false,
  isForeignKey: false,
  refTable: null,
  refField: null,
  refOnUpdate: null,
  refOnDelete: null,
  picklist: null,
  validation: null,
  dbFunction: null,
  isVirtual: false,
  isAggregate: false,
};

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-table-details',
  templateUrl: './df-table-details.component.html',
  styleUrls: ['./df-table-details.component.scss'],
  standalone: true,
  imports: [
    MatButtonModule,
    RouterLink,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
    NgIf,
    DfFieldsTableComponent,
    DfRelationshipsTableComponent,
    MatTabsModule,
    DfAlertComponent,
    DfAceEditorComponent,
  ],
})
export class DfTableDetailsComponent implements OnInit, HasUnsavedChanges {
  tableDetailsForm: FormGroup;
  access: number;
  primaryKey: string[];
  type: string;
  dbName: string;
  tableFields: [];
  tableRelated: [];
  jsonData = new FormControl();
  AceEditorMode = AceEditorMode;
  alertMsg = '';
  copied = false;
  private clipboard = inject(Clipboard);
  private server = inject(DfServerAddressService);

  constructor(
    @Inject(BASE_SERVICE_TOKEN)
    private crudService: DfBaseCrudService,
    private fb: FormBuilder,
    private activatedRoute: ActivatedRoute,
    private router: Router
  ) {
    this.tableDetailsForm = this.fb.group({
      name: ['', Validators.required],
      alias: [null],
      label: [null],
      plural: [null],
      description: [null],
    });
  }

  errorOf = (name: string) => fieldError(this.tableDetailsForm.controls[name]);

  ngOnInit(): void {
    this.server.load().subscribe();
    this.activatedRoute.data.subscribe(data => {
      this.dbName = this.activatedRoute.snapshot.params['name'];
      this.type = data['type'];
      this.jsonData.setValue(
        JSON.stringify(
          data['data'] ?? { name: '', label: '', field: [ID_FIELD] },
          null,
          2
        )
      );

      if (this.type === 'edit') {
        this.tableDetailsForm.patchValue({
          name: data['data'].name,
          alias: data['data'].alias,
          label: data['data'].label,
          plural: data['data'].plural,
          description: data['data'].description,
        });

        this.tableDetailsForm.get('name')?.disable();
        this.tableFields = data['data'].field;
        this.tableRelated = data['data'].related;
        this.access = data['data'].access;
        this.primaryKey = data['data'].primaryKey;
      }
    });
  }

  /** The address that reads the rows of this table. */
  get address(): string {
    const { name } = this.tableDetailsForm.getRawValue();
    return `${this.server.origin()}${BASE_URL}/${
      this.dbName
    }/_table/${encodeURIComponent(name)}`;
  }

  copyAddress(): void {
    this.copied = this.clipboard.copy(this.address);
  }

  hasUnsavedChanges(): boolean {
    return this.tableDetailsForm.dirty || this.jsonData.dirty;
  }

  private saved(): void {
    this.tableDetailsForm.markAsPristine();
    this.jsonData.markAsPristine();
  }

  goBack() {
    this.router.navigate(['../'], {
      relativeTo: this.activatedRoute,
    });
  }

  save() {
    if (this.tableDetailsForm.invalid) {
      this.tableDetailsForm.markAllAsTouched();
      return;
    }
    this.send(
      this.type === 'edit'
        ? {
            ...this.tableDetailsForm.getRawValue(),
            access: this.access,
            primary_key: this.primaryKey,
          }
        : { ...this.tableDetailsForm.value, field: [ID_FIELD] }
    );
  }

  saveJson() {
    try {
      // The fields of the other tab are not on screen, so no message goes there.
      this.send(JSON.parse(this.jsonData.value), new FormGroup({}));
    } catch {
      this.alertMsg = 'schema.notJson';
    }
  }

  private send(table: unknown, form = this.tableDetailsForm) {
    this.alertMsg = '';
    const error = (err: unknown) => (this.alertMsg = showSaveErrors(form, err));
    if (this.type === 'edit') {
      const name = this.tableDetailsForm.getRawValue().name;
      this.crudService
        .patch(`${this.dbName}/_schema/${name}`, table, {
          errorHandling: 'toast-off',
          snackbarSuccess: 'schema.alerts.updateSuccess',
        })
        .subscribe({
          next: () => {
            this.saved();
            this.goBack();
          },
          error,
        });
    } else {
      this.crudService
        .create<GenericListResponse<TableDetailsType>>(
          { resource: [table] },
          {
            errorHandling: 'toast-off',
            snackbarSuccess: 'schema.alerts.createSuccess',
            fields: '*',
          },
          `${this.dbName}/_schema`
        )
        .subscribe({
          next: res => {
            this.saved();
            this.router.navigate(['/api-connections/data-explorer'], {
              queryParams: {
                service: this.dbName,
                table: res.resource[0].name,
              },
            });
          },
          error,
        });
    }
  }
}

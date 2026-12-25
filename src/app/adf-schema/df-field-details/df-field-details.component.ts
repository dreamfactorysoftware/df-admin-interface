import { TextFieldModule } from '@angular/cdk/text-field';
import { NgIf, NgFor } from '@angular/common';
import { Component, Inject, OnInit } from '@angular/core';
import {
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { JsonObjectValidator } from 'src/app/shared/validators/json.validator';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { BASE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfFunctionUseComponent } from './df-function-use/df-function-use.component';
import { DatabaseSchemaFieldType } from './df-field-details.types';
import { CsvValidator } from '../validators/csv.validator';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { fieldError, showSaveErrors } from '../../adf-config/form-errors';

@Component({
  selector: 'df-field-details',
  templateUrl: './df-field-details.component.html',
  styleUrls: ['./df-field-details.component.scss'],
  standalone: true,
  imports: [
    DfAlertComponent,
    DfDisclosureComponent,
    DfFunctionUseComponent,
    TextFieldModule,
    ReactiveFormsModule,
    MatSlideToggleModule,
    NgIf,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    NgFor,
    TranslocoPipe,
  ],
})
export class DfFieldDetailsComponent implements OnInit, HasUnsavedChanges {
  fieldDetailsForm: FormGroup;
  databaseFieldToEdit: DatabaseSchemaFieldType | null;

  fieldName: string | null;
  dbName: string;
  tableName: string;

  /** The value that makes room for a free-text database type. */
  readonly manualType = 'I will manually enter a type';
  typeDropdownMenuOptions = [
    this.manualType,
    'id',
    'string',
    'integer',
    'text',
    'boolean',
    'binary',
    'float',
    'double',
    'decimal',
    'datetime',
    'date',
    'time',
    'reference',
    'user_id',
    'user_id_on_create',
    'user_id_on_update',
    'timestamp',
    'timestamp_on_create',
    'timestamp_on_update',
  ];

  referenceTableDropdownMenuOptions: { name: string }[] = [];
  referenceFieldDropdownMenuOptions: DatabaseSchemaFieldType[] = [];
  type = '';
  alertMsg = '';
  showApi = false;
  showAdvanced = false;

  trackByName = (_: number, item: { name: string }): string => item.name;

  constructor(
    @Inject(BASE_SERVICE_TOKEN)
    private service: DfBaseCrudService,
    private formBuilder: FormBuilder,
    private activatedRoute: ActivatedRoute,
    private router: Router
  ) {
    this.fieldDetailsForm = this.formBuilder.group({
      name: ['', Validators.required],
      alias: [''],
      label: [''],
      isVirtual: [false],
      isAggregate: [{ value: false, disabled: true }],
      type: ['', Validators.required],
      dbType: [{ value: '', disabled: true }],
      length: [],
      precision: [{ value: '', disabled: true }],
      scale: [{ value: 0, disabled: true }],
      fixedLength: [{ value: false, disabled: true }],
      supportsMultibyte: [{ value: false, disabled: true }],
      allowNull: [false],
      autoIncrement: [false],
      default: [],
      isIndex: [false],
      isUnique: [false],
      isPrimaryKey: [{ value: false, disabled: true }],
      isForeignKey: [false],
      refTable: [{ value: '', disabled: true }],
      refField: [{ value: '', disabled: true }],
      validation: ['', JsonObjectValidator],
      dbFunction: this.formBuilder.array([]),
      picklist: ['', CsvValidator],
    });
  }

  ngOnInit(): void {
    this.activatedRoute.data.subscribe(data => {
      this.type = data['type'];
    });

    this.dbName = this.activatedRoute.snapshot.params['name'];
    this.tableName = this.activatedRoute.snapshot.params['id'];

    if (this.type === 'edit') {
      this.fieldName = this.activatedRoute.snapshot.params['fieldName'];
    }

    if (this.fieldName) {
      this.service
        .get(
          `${this.dbName}/_schema/${this.tableName}/_field/${this.fieldName}`
        )
        .subscribe((data: any) => {
          this.databaseFieldToEdit = data;

          this.fieldDetailsForm.patchValue({
            name: data.name,
            alias: data.alias,
            label: data.label,
            isVirtual: data.isVirtual,
            isAggregate: data.isAggregate,
            type: data.type,
            dbType: data.dbType,
            length: data.length,
            precision: data.precision,
            scale: data.scale,
            fixedLength: data.fixedLength,
            supportsMultibyte: data.supportsMultibyte,
            allowNull: data.allowNull,
            autoIncrement: data.autoIncrement,
            default: data.default,
            isIndex: data.isIndex,
            isUnique: data.isUnique,
            isPrimaryKey: data.isPrimaryKey,
            isForeignKey: data.isForeignKey,
            refTable: data.refTable,
            refField: data.refField,
            validation: this.validationToText(data.validation),
            picklist: data.picklist,
          });

          data.dbFunction?.forEach((item: any) => {
            (this.fieldDetailsForm.controls['dbFunction'] as FormArray).push(
              new FormGroup({
                use: new FormControl(item.use, Validators.required),
                function: new FormControl(item.function),
              })
            );
          });
          this.showApi = !!(
            data.alias ||
            data.picklist?.length ||
            data.validation ||
            data.dbFunction?.length
          );
          this.showAdvanced = !!data.isVirtual;
        });
    }

    this.fieldDetailsForm.get('refTable')?.valueChanges.subscribe(data => {
      if (data) {
        this.service
          .get(`${this.dbName}/_schema/${data}`)

          .subscribe((data: any) => {
            this.referenceFieldDropdownMenuOptions = data['field'];
            this.enableFormField('refField');
          });
      }
    });

    this.fieldDetailsForm.get('isForeignKey')?.valueChanges.subscribe(data => {
      if (data) {
        this.service
          .get(`${this.dbName}/_schema`)

          .subscribe((data: any) => {
            this.enableFormField('refTable');
            this.referenceTableDropdownMenuOptions = data['resource'];
          });
      } else {
        this.disableFormField('refTable');
        this.disableFormField('refField');
      }
    });

    this.fieldDetailsForm.get('isVirtual')?.valueChanges.subscribe(data => {
      if (data) {
        this.disableFormField('dbType');
        this.enableFormField('isAggregate');
      } else {
        if (this.fieldDetailsForm.get('type')?.value === this.manualType)
          this.enableFormField('dbType');
        this.disableFormField('isAggregate');
      }
    });

    this.fieldDetailsForm.get('type')?.valueChanges.subscribe(data => {
      switch (data) {
        case this.manualType:
          if (this.fieldDetailsForm.get('isVirtual')?.value === false) {
            this.enableFormField('dbType');
            this.disableFormField('length');
            this.disableFormField('precision');
            this.disableFormField('scale');
          } else this.disableFormField('dbType');
          this.removeFormField('picklist');
          this.disableFormField('fixedLength');
          this.disableFormField('supportsMultibyte');
          break;

        case 'string':
          this.addFormField('picklist');
          this.disableFormField('dbType');
          this.enableFormField('length');
          this.disableFormField('precision');
          this.disableFormField('scale');
          this.enableFormField('fixedLength');
          this.enableFormField('supportsMultibyte');
          break;

        case 'integer':
          this.addFormField('picklist');
          this.disableFormField('dbType');
          this.enableFormField('length');
          this.disableFormField('precision');
          this.disableFormField('scale');
          this.disableFormField('fixedLength');
          this.disableFormField('supportsMultibyte');
          break;

        case 'text':
        case 'binary':
          this.disableFormField('dbType');
          this.enableFormField('length');
          this.disableFormField('precision');
          this.disableFormField('scale');
          this.removeFormField('picklist');
          this.disableFormField('fixedLength');
          this.disableFormField('supportsMultibyte');
          break;

        case 'float':
        case 'double':
        case 'decimal':
          this.disableFormField('dbType');
          this.disableFormField('length');
          this.enableFormField('precision');
          this.enableFormField('scale', 0);
          this.removeFormField('picklist');
          this.disableFormField('fixedLength');
          this.disableFormField('supportsMultibyte');
          break;

        default:
          this.disableFormField('dbType');
          this.disableFormField('length');
          this.disableFormField('precision');
          this.disableFormField('scale');
          this.removeFormField('picklist');
          this.disableFormField('fixedLength');
          this.disableFormField('supportsMultibyte');
      }
    });
  }

  private addFormField(fieldName: string): void {
    this.fieldDetailsForm.addControl(
      fieldName,
      this.formBuilder.control('', CsvValidator)
    );
  }

  private removeFormField(fieldName: string): void {
    this.fieldDetailsForm.removeControl(fieldName);
  }

  private disableFormField(fieldName: string): void {
    this.fieldDetailsForm.controls[fieldName].setValue(null);
    this.fieldDetailsForm.controls[fieldName].disable();
  }

  private enableFormField(fieldName: string, value?: any): void {
    if (this.fieldDetailsForm.controls[fieldName].disabled)
      this.fieldDetailsForm.controls[fieldName].enable();

    if (value) this.fieldDetailsForm.controls[fieldName].setValue(value);
  }

  // The API stores `validation` as given: raw textarea text gets wrapped as
  // ["{...}"] and is never applied, so send the parsed rules object (or null to
  // clear them).
  private validationFromText(
    text: string | null
  ): Record<string, unknown> | null {
    return text && text.trim() ? JSON.parse(text) : null;
  }

  // Older UI builds saved the raw text wrapped in an array (["{...}"], or [""]
  // once cleared). Unwrap those so re-saving the field repairs the stored rules.
  private validationToText(validation: unknown): string {
    if (Array.isArray(validation)) {
      if (validation.length !== 1 || typeof validation[0] !== 'string') {
        return validation.length ? JSON.stringify(validation, null, 2) : '';
      }
      const legacy = validation[0].trim();
      if (!legacy) return '';
      try {
        validation = JSON.parse(legacy);
      } catch (e) {
        return legacy;
      }
    }
    return validation ? JSON.stringify(validation, null, 2) : '';
  }

  /** Fields that do not apply to the chosen type are left out. */
  shows(name: string): boolean {
    const control = this.fieldDetailsForm.controls[name];
    return !!control && (control.enabled || !!control.value);
  }

  errorOf(name: string): string {
    const control = this.fieldDetailsForm.controls[name];
    if (control?.hasError('jsonInvalid')) return 'schema.field.validationError';
    if (control?.hasError('csvInvalid')) return 'schema.field.picklistError';
    return fieldError(control);
  }

  /** Opens the parts that hold a message. */
  private showInvalid(): void {
    const invalid = (name: string) =>
      !!this.fieldDetailsForm.controls[name]?.invalid;
    this.showApi ||= [
      'label',
      'alias',
      'picklist',
      'validation',
      'dbFunction',
    ].some(invalid);
  }

  onSubmit() {
    if (this.fieldDetailsForm.invalid) {
      this.fieldDetailsForm.markAllAsTouched();
      this.showInvalid();
      return;
    }
    this.alertMsg = '';
    const path = `${this.dbName}/_schema/${this.tableName}/_field`;
    const payload = {
      resource: [
        {
          ...this.fieldDetailsForm.value,
          validation: this.validationFromText(
            this.fieldDetailsForm.value.validation
          ),
        },
      ],
    };
    const save$ = this.databaseFieldToEdit
      ? this.service.update(path, payload, {
          errorHandling: 'toast-off',
          snackbarSuccess: 'schema.field.updateSuccess',
        })
      : this.service.create(
          payload,
          {
            errorHandling: 'toast-off',
            snackbarSuccess: 'schema.field.createSuccess',
          },
          path
        );
    save$.subscribe({
      next: () => {
        this.fieldDetailsForm.markAsPristine();
        this.onCancel();
      },
      error: err => {
        this.alertMsg = showSaveErrors(this.fieldDetailsForm, err);
        this.showInvalid();
      },
    });
  }

  hasUnsavedChanges(): boolean {
    return this.fieldDetailsForm.dirty;
  }

  onCancel() {
    this.router.navigate(['../../'], {
      relativeTo: this.activatedRoute,
    });
  }
}

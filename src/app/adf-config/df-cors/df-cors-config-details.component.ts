import { TextFieldModule } from '@angular/cdk/text-field';
import { NgIf } from '@angular/common';
import { Component, Inject, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Router, ActivatedRoute } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy } from '@ngneat/until-destroy';
import { CONFIG_CORS_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfVerbPickerComponent } from 'src/app/shared/components/df-verb-picker/df-verb-picker.component';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { CorsConfigData } from '../../shared/types/config';
import { GenericCreateResponse } from 'src/app/shared/types/generic-http';
import { fieldError, showSaveErrors } from '../form-errors';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-cors-config-details',
  templateUrl: './df-cors-config-details.component.html',
  styles: [
    `
      .methods-error {
        margin: 4px 16px 0;
        color: var(--df-danger);
        font-size: var(--df-font-size-xs);
      }
    `,
  ],
  standalone: true,
  imports: [
    DfAlertComponent,
    DfVerbPickerComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSlideToggleModule,
    NgIf,
    ReactiveFormsModule,
    TextFieldModule,
    TranslocoPipe,
  ],
})
export class DfCorsConfigDetailsComponent implements OnInit, HasUnsavedChanges {
  corsForm: FormGroup;
  corsConfigToEdit: CorsConfigData | undefined;
  type = 'create';
  alertMsg = '';

  constructor(
    @Inject(CONFIG_CORS_SERVICE_TOKEN)
    private corsConfigService: DfBaseCrudService,
    private router: Router,
    private activatedRoute: ActivatedRoute,
    private formBuilder: FormBuilder,
    private snackbarService: DfSnackbarService
  ) {
    this.corsForm = this.formBuilder.group({
      path: ['', Validators.required],
      description: [''],
      origins: ['', Validators.required],
      headers: ['', Validators.required],
      exposedHeaders: [''],
      maxAge: [0, Validators.required],
      methods: ['', Validators.required],
      credentials: [true],
      enabled: [true],
    });
  }

  ngOnInit(): void {
    this.activatedRoute.data.subscribe(data => {
      this.type = data['type'];
      if (this.type === 'edit') {
        this.corsConfigToEdit = data['data'] as CorsConfigData;
        this.snackbarService.setPageLabel(
          this.router.url,
          this.corsConfigToEdit.path
        );
        this.corsForm.setValue({
          path: this.corsConfigToEdit.path,
          description: this.corsConfigToEdit.description,
          origins: this.corsConfigToEdit.origin,
          headers: this.corsConfigToEdit.header,
          exposedHeaders: this.corsConfigToEdit.exposedHeader,
          maxAge: this.corsConfigToEdit.maxAge,
          methods: this.corsConfigToEdit.method,
          credentials: this.corsConfigToEdit.supportsCredentials,
          enabled: this.corsConfigToEdit.enabled,
        });
      }
    });
  }

  hasUnsavedChanges(): boolean {
    return this.corsForm.dirty;
  }

  errorOf = (name: string) => fieldError(this.corsForm.controls[name]);

  private assemblePayload(): Partial<CorsConfigData> {
    const payload = {
      path: this.corsForm.value.path,
      description: this.corsForm.value.description,
      origin: this.corsForm.value.origins,
      header: this.corsForm.value.headers,
      exposedHeader: this.corsForm.value.exposedHeaders,
      maxAge: this.corsForm.value.maxAge,
      method: this.corsForm.value.methods,
      supportsCredentials: this.corsForm.value.credentials,
      enabled: this.corsForm.value.enabled,
    };

    if (this.corsConfigToEdit) {
      return {
        ...payload,
        createdById: this.corsConfigToEdit.createdById,
        createdDate: this.corsConfigToEdit.createdDate,
        lastModifiedById: this.corsConfigToEdit.lastModifiedById,
        lastModifiedDate: this.corsConfigToEdit.lastModifiedDate,
      };
    }

    return payload;
  }

  onSubmit() {
    if (this.corsForm.invalid) {
      this.corsForm.markAllAsTouched();
      return;
    }
    this.alertMsg = '';
    const payload = this.assemblePayload();
    const error = (err: unknown) =>
      (this.alertMsg = showSaveErrors(this.corsForm, err));
    if (this.corsConfigToEdit) {
      this.corsConfigService
        .update(this.corsConfigToEdit.id, payload, {
          errorHandling: 'toast-off',
          snackbarSuccess: 'cors.alerts.updateSuccess',
        })
        .subscribe({
          next: () => {
            this.corsForm.markAsPristine();
            this.onCancel();
          },
          error,
        });
    } else {
      this.corsConfigService
        .create<GenericCreateResponse>(
          { resource: [payload] },
          {
            fields: '*',
            errorHandling: 'toast-off',
            snackbarSuccess: 'cors.alerts.createSuccess',
          }
        )
        .subscribe({
          next: res => {
            this.corsForm.markAsPristine();
            this.router.navigate(['../', res.resource[0].id], {
              relativeTo: this.activatedRoute,
            });
          },
          error,
        });
    }
  }

  onCancel() {
    this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }
}

import { TextFieldModule } from '@angular/cdk/text-field';
import { NgIf } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  Inject,
  OnInit,
  ViewChild,
} from '@angular/core';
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
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { DfVerbPickerComponent } from 'src/app/shared/components/df-verb-picker/df-verb-picker.component';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { CorsConfigData } from '../../shared/types/config';
import {
  GenericCreateResponse,
  GenericListResponse,
} from 'src/app/shared/types/generic-http';
import { fieldError, showSaveErrors } from '../form-errors';
import { addressesIn, isAddress, toOrigins } from './cors-address';

const ALL_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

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
      df-disclosure {
        display: block;
        margin-top: 24px;
      }
      .existing {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 16px;
        flex-basis: 100%;
      }
    `,
  ],
  standalone: true,
  imports: [
    DfAlertComponent,
    DfDisclosureComponent,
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
export class DfCorsConfigDetailsComponent
  implements OnInit, AfterViewInit, HasUnsavedChanges
{
  @ViewChild('origins') private origins?: ElementRef<HTMLInputElement>;
  corsForm: FormGroup;
  corsConfigToEdit: CorsConfigData | undefined;
  type = 'create';
  alertMsg = '';
  advancedOpen = false;
  /** The entries there are; the server uses one for each path. */
  private entries: CorsConfigData[] = [];
  /** The entry that already answers for the path of a new one. */
  existing: CorsConfigData | null = null;

  constructor(
    @Inject(CONFIG_CORS_SERVICE_TOKEN)
    private corsConfigService: DfBaseCrudService,
    private router: Router,
    private activatedRoute: ActivatedRoute,
    private formBuilder: FormBuilder,
    private snackbarService: DfSnackbarService
  ) {
    this.corsForm = this.formBuilder.group({
      path: ['api/*', Validators.required],
      description: [''],
      origins: ['', [Validators.required, isAddress]],
      headers: ['*', Validators.required],
      exposedHeaders: [''],
      maxAge: [0, Validators.required],
      methods: [ALL_METHODS, Validators.required],
      credentials: [true],
      enabled: [true],
    });
  }

  /** The one thing a new entry needs. After the page has moved the focus. */
  ngAfterViewInit(): void {
    if (this.type === 'create') {
      setTimeout(() => this.origins?.nativeElement.focus());
    }
  }

  ngOnInit(): void {
    this.activatedRoute.data.subscribe(data => {
      this.type = data['type'];
      if (this.type === 'edit') {
        this.corsConfigToEdit = data['data'] as CorsConfigData;
        this.snackbarService.setPageLabel(
          this.router.url,
          this.corsConfigToEdit.origin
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
      } else {
        this.corsConfigService
          .getAll<GenericListResponse<CorsConfigData>>({
            limit: 0,
            showSpinner: false,
            errorHandling: 'silent',
          })
          .subscribe({
            next: res => (this.entries = res?.resource ?? []),
            // Then two entries can end up with one path, as before.
            error: () => undefined,
          });
      }
    });
  }

  hasUnsavedChanges(): boolean {
    return this.corsForm.dirty;
  }

  errorOf = (name: string) =>
    name === 'origins' && !this.corsForm.controls[name].hasError('server')
      ? 'cors.addressInvalid'
      : fieldError(this.corsForm.controls[name]);

  get allMethods(): boolean {
    const chosen: string[] = this.corsForm.value.methods ?? [];
    return ALL_METHODS.every(method => chosen.includes(method));
  }

  chooseAllMethods(): void {
    this.corsForm.controls['methods'].setValue(ALL_METHODS);
    this.corsForm.markAsDirty();
  }

  /** Shows what will be saved: the origin, not the page that was pasted. */
  tidyOrigins(): void {
    const { origins } = this.corsForm.controls;
    const tidy = toOrigins(origins.value);
    if (origins.dirty && tidy !== origins.value) origins.setValue(tidy);
  }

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

  /** One more address for the entry that already has this path. */
  addToExisting(): void {
    const entry = this.existing;
    if (!entry) return;
    const origins = addressesIn(entry.origin).concat(
      addressesIn(this.corsForm.value.origins)
    );
    this.corsConfigService
      .update(
        entry.id,
        { ...entry, origin: [...new Set(origins)].join(',') },
        {
          errorHandling: 'toast-off',
          snackbarSuccess: 'cors.alerts.updateSuccess',
        }
      )
      .subscribe({
        next: () => {
          this.corsForm.markAsPristine();
          this.router.navigate(['../', entry.id], {
            relativeTo: this.activatedRoute,
          });
        },
        error: err => (this.alertMsg = showSaveErrors(this.corsForm, err)),
      });
  }

  onSubmit() {
    this.tidyOrigins();
    this.existing = null;
    if (this.corsForm.invalid) {
      this.corsForm.markAllAsTouched();
      const { origins, ...rest } = this.corsForm.controls;
      if (Object.values(rest).some(control => control.invalid)) {
        this.advancedOpen = true;
      }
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
      this.existing =
        this.entries.find(
          entry => entry.enabled && entry.path === payload.path
        ) ?? null;
      if (this.existing) return;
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

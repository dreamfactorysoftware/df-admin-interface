import { DatePipe, NgFor, NgIf } from '@angular/common';
import { Component, Inject, Input, OnInit } from '@angular/core';
import {
  FormControl,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { switchMap } from 'rxjs';
import { BASE_SERVICE_TOKEN } from '../../constants/tokens';
import { DfBaseCrudService } from '../../services/df-base-crud.service';
import { Service, ServiceType } from '../../types/service';
import { normalizeError } from '../../utilities/app-error';
import { readAsText } from '../../utilities/file';
import { DfAceEditorComponent } from '../df-ace-editor/df-ace-editor.component';
import { DfDisclosureComponent } from '../df-disclosure/df-disclosure.component';
import { DfLinkServiceComponent } from '../df-link-service/df-link-service.component';
import { DfScriptsGithubDialogComponent } from '../df-scripts-github-dialog/df-scripts-github-dialog.component';

/**
 * A script: typed here, or run from a file. A linked file is read at every
 * call, so the editor then shows a copy of it.
 */
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-script-editor',
  templateUrl: './df-script-editor.component.html',
  styleUrls: ['./df-script-editor.component.scss'],
  standalone: true,
  imports: [
    DatePipe,
    NgFor,
    NgIf,
    FormsModule,
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    TranslocoPipe,
    DfAceEditorComponent,
    DfDisclosureComponent,
    DfLinkServiceComponent,
  ],
})
export class DfScriptEditorComponent implements OnInit {
  @Input({ required: true }) type: FormControl;
  @Input({ required: true }) content: FormControl;
  @Input({ required: true }) storageServiceId: FormControl;
  @Input({ required: true }) storagePath: FormControl;
  @Input() scmRepository?: FormControl;
  @Input() scmReference?: FormControl;
  /** Script or service whose cached copy can be cleared. */
  @Input() cache = '';
  @Input() cacheScope: 'event' | 'service' = 'event';

  storageServices: Service[] = [];
  /** Those with repositories, which can also be browsed. */
  sourceControl: Service[] = [];
  fromFile = false;
  repositoryOpen = false;
  loadedAt: Date | null = null;
  refreshError: string | null = null;

  constructor(
    private dialog: MatDialog,
    @Inject(BASE_SERVICE_TOKEN) private baseService: DfBaseCrudService
  ) {}

  ngOnInit(): void {
    this.baseService
      .getAll<{ serviceTypes: ServiceType[]; services: Service[] }>({
        additionalParams: [{ key: 'group', value: 'source control,file' }],
      })
      .pipe(untilDestroyed(this))
      .subscribe(({ services, serviceTypes }) => {
        this.storageServices = services ?? [];
        const types = new Set(
          (serviceTypes ?? [])
            .filter(type => type.group === 'Source Control')
            .map(type => type.name)
        );
        this.sourceControl = this.storageServices.filter(service =>
          types.has(service.type)
        );
      });

    if (this.storageServiceId.value || this.storagePath.value) {
      this.fromFile = true;
      this.storagePath.addValidators([Validators.required]);
      this.loadedAt = new Date();
    }
    // Track the previous value so the path is reset only when a person changes
    // the service, not when the parent fills in the form.
    let previous = this.storageServiceId.value;
    this.storageServiceId.valueChanges
      .pipe(untilDestroyed(this))
      .subscribe(value => {
        const swapped = !!previous && value !== previous && value !== null;
        previous = value;
        if (swapped) {
          this.storagePath.reset();
        }
        if (value) {
          this.storagePath.addValidators([Validators.required]);
        } else {
          this.storagePath.removeValidators([Validators.required]);
        }
        this.storagePath.updateValueAndValidity();
      });
  }

  trackById = (_: number, service: Service) => service.id;

  /** Off means the script above runs: a hidden link must not be saved. */
  onFromFile(fromFile: boolean): void {
    if (!fromFile) {
      if (this.storageServiceId.value) this.storageServiceId.markAsDirty();
      this.storageServiceId.setValue(null);
      this.storagePath.setValue('');
    }
  }

  /** A file picked in a repository is linked, not only copied. */
  onRepositoryFile(): void {
    this.fromFile = !!this.storageServiceId.value;
    this.loadedAt = new Date();
    this.refreshError = null;
  }

  fileUpload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    readAsText(file).subscribe(value => this.replaceContent(value));
    // Picking the same file again must fire another change.
    input.value = '';
  }

  githubImport(): void {
    this.dialog
      .open(DfScriptsGithubDialogComponent)
      .afterClosed()
      .subscribe(result => {
        if (result) this.replaceContent(fromBase64(result.data.content));
      });
  }

  private replaceContent(text: string): void {
    this.content.setValue(text);
    this.content.markAsDirty();
  }

  /** Reads the linked file into the editor. */
  viewLatest(): void {
    this.refreshError = null;
    const serviceId = this.storageServiceId.value;
    const service = this.storageServices.find(s => s.id === serviceId);
    if (!service) {
      this.refreshError = serviceId
        ? 'scripts.linked.serviceMissing'
        : 'scripts.linked.chooseService';
      return;
    }
    const path = this.storagePath.value;
    if (!path) {
      this.refreshError = 'scripts.linked.enterPath';
      return;
    }

    const repository = this.scmRepository?.value;
    const inRepository = service.type === 'github' && !!repository;
    const filePath = inRepository
      ? `${service.name}/_repo/${repository}?branch=${encodeURIComponent(
          this.scmReference?.value || 'main'
        )}&content=1&path=${encodeURIComponent(path)}`
      : `${service.name}/${path}`;
    const text$ =
      !inRepository && filePath.endsWith('.json')
        ? this.baseService.downloadJson(filePath)
        : this.baseService
            .downloadFile(filePath)
            .pipe(switchMap(res => readAsText(res as Blob)));
    text$.pipe(untilDestroyed(this)).subscribe({
      next: text => {
        this.replaceContent(text);
        this.loadedAt = new Date();
      },
      error: error => (this.refreshError = normalizeError(error).message),
    });
  }
}

/** GitHub sends UTF-8 bytes in base64; atob alone garbles accents. */
function fromBase64(text: string): string {
  const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

import { Component, OnInit, inject } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { finalize } from 'rxjs';
import { FileApiService } from '../../services/df-file-api.service';
import { normalizeError } from '../../utilities/app-error';
import { FileApiInfo, SelectedFile } from './df-file-selector.component';

/** Where the server keeps the files of a local file service. */
const STORAGE_ROOT = '/opt/dreamfactory/storage/app/';

interface FileItem {
  name: string;
  path: string;
  folder: boolean;
  /** Not one of the allowed file types. */
  refused: boolean;
}

/** Pick a file from a file service, or put one there first. */
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-file-selector-dialog',
  templateUrl: './df-file-selector-dialog.component.html',
  styleUrls: ['./df-file-selector-dialog.component.scss'],
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    TranslocoPipe,
  ],
})
export class DfFileSelectorDialogComponent implements OnInit {
  readonly data = inject<{
    fileApis: FileApiInfo[];
    allowedExtensions: string[];
  }>(MAT_DIALOG_DATA);
  private dialogRef = inject(MatDialogRef<DfFileSelectorDialogComponent>);
  private fileApi = inject(FileApiService);

  service: FileApiInfo = this.data.fileApis[0];
  /** Folders end in a slash; that is how the file API tells them apart. */
  currentPath = '';
  crumbs: string[] = [];
  files: FileItem[] = [];
  selected: FileItem | null = null;
  /** Name of the folder being made, while its field is open. */
  newFolder: string | null = null;
  loading = false;
  uploading = false;
  /** Translation key, or the server's own sentence. */
  error: string | null = null;

  trackByPath = (_: number, file: FileItem) => file.path;
  trackById = (_: number, service: FileApiInfo) => service.id;
  trackByIndex = (index: number) => index;

  ngOnInit(): void {
    if (this.service) this.open('');
  }

  /** Lists a folder; `select` picks the file just uploaded there. */
  open(path: string, select?: string): void {
    this.currentPath = path;
    this.crumbs = path.split('/').filter(Boolean);
    this.selected = null;
    this.error = null;
    this.loading = true;
    this.fileApi
      .listFiles(this.service.name, path)
      .pipe(
        finalize(() => (this.loading = false)),
        untilDestroyed(this)
      )
      .subscribe(response => {
        this.error = response.error ?? null;
        const list = Array.isArray(response)
          ? response
          : (response.resource ?? []);
        this.files = list.map((file: any) => {
          const name = file.name || file.path?.split('/').pop() || '';
          const folder = file.type === 'folder';
          return {
            name,
            path: file.path || `${path}${name}`,
            folder,
            refused: !folder && !this.allowed(name),
          };
        });
        this.selected = this.files.find(file => file.name === select) ?? null;
      });
  }

  openCrumb(index: number): void {
    this.open(
      this.crumbs
        .slice(0, index + 1)
        .map(crumb => `${crumb}/`)
        .join('')
    );
  }

  pick(file: FileItem): void {
    if (file.folder) {
      this.open(file.path.replace(/\/?$/, '/'));
    } else {
      this.selected = file;
    }
  }

  confirm(): void {
    if (!this.selected) return;
    const { name, path } = this.selected;
    const file: SelectedFile = {
      path: STORAGE_ROOT + path,
      relativePath: path,
      fileName: name,
      name,
      serviceId: this.service.id,
      serviceName: this.service.name,
    };
    this.dialogRef.close(file);
  }

  createFolder(): void {
    const name = this.newFolder?.trim();
    if (!name) return;
    this.error = null;
    this.fileApi
      .createDirectory(this.service.name, this.currentPath, name)
      .pipe(untilDestroyed(this))
      .subscribe({
        next: () => {
          this.newFolder = null;
          this.open(this.currentPath);
        },
        error: error => (this.error = normalizeError(error).message),
      });
  }

  upload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Picking the same file again must fire another change.
    input.value = '';
    if (!file) return;
    if (!this.allowed(file.name)) {
      this.error = 'fileSelector.wrongType';
      return;
    }
    this.error = null;
    this.uploading = true;
    this.fileApi
      .uploadFile(this.service.name, file, this.currentPath)
      .pipe(
        finalize(() => (this.uploading = false)),
        untilDestroyed(this)
      )
      .subscribe({
        next: () => this.open(this.currentPath, file.name),
        error: error => (this.error = normalizeError(error).message),
      });
  }

  private allowed(name: string): boolean {
    const extension = `.${name.split('.').pop()?.toLowerCase()}`;
    return this.data.allowedExtensions.includes(extension);
  }
}

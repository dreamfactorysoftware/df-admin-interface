import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  inject,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { FileApiService } from '../../services/df-file-api.service';
import { DfFieldInfoComponent } from '../df-field-info/df-field-info.component';
import { DfFileSelectorDialogComponent } from './df-file-selector-dialog.component';

export interface FileApiInfo {
  id: number;
  name: string;
  label: string;
  type: string;
}

export interface SelectedFile {
  /** Absolute path on the server, as the service config stores it. */
  path: string;
  /** Path within the file service. */
  relativePath?: string;
  fileName: string;
  name?: string;
  serviceId: number;
  serviceName: string;
}

/** A form field whose value is a file on the server, e.g. a private key. */
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-file-selector',
  standalone: true,
  imports: [
    NgIf,
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfFieldInfoComponent,
  ],
  template: `
    <span class="label">{{ label }}</span>
    <code *ngIf="selectedFile as file; else none">{{ file.path }}</code>
    <ng-template #none>
      <span class="none">{{ 'noFileSelected' | transloco }}</span>
    </ng-template>
    <button mat-stroked-button type="button" (click)="openFileSelector()">
      {{ 'fileSelector.choose' | transloco }}
    </button>
    <button
      *ngIf="selectedFile"
      mat-button
      type="button"
      (click)="clearSelection()">
      {{ 'fileSelector.clear' | transloco }}
    </button>
    <df-field-info
      *ngIf="plainDescription"
      [label]="label"
      [text]="plainDescription"></df-field-info>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .label {
        margin-right: 8px;
      }
      .none,
      code {
        flex: 1 1 200px;
        min-width: 0;
        color: var(--df-text-2);
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfFileSelectorComponent implements OnInit {
  @Input() label = 'Private Key File';
  /** The schema's text; may hold markup, which a tooltip cannot show. */
  @Input() set description(html: string) {
    this.plainDescription =
      new DOMParser().parseFromString(html ?? '', 'text/html').body
        .textContent ?? '';
  }
  @Input() allowedExtensions: string[] = ['.pem', '.p8', '.key'];
  @Input() initialValue = '';
  @Output() fileSelected = new EventEmitter<SelectedFile | undefined>();

  private dialog = inject(MatDialog);
  private files = inject(FileApiService);

  plainDescription = '';
  selectedFile?: SelectedFile;
  fileApis: FileApiInfo[] = [];

  ngOnInit(): void {
    this.setPath(this.initialValue);
    this.files
      .getFileServices()
      .pipe(untilDestroyed(this))
      .subscribe(({ resource }) => (this.fileApis = resource));
  }

  openFileSelector(): void {
    this.dialog
      .open(DfFileSelectorDialogComponent, {
        width: '640px',
        maxWidth: '92vw',
        data: {
          fileApis: this.fileApis,
          allowedExtensions: this.allowedExtensions,
        },
      })
      .afterClosed()
      .subscribe((file?: SelectedFile) => {
        if (file) {
          this.selectedFile = file;
          this.fileSelected.emit(file);
        }
      });
  }

  clearSelection(): void {
    this.selectedFile = undefined;
    this.fileSelected.emit(undefined);
  }

  /** Shows a saved path; its file service is not known. */
  setPath(path: string): void {
    if (!path) return;
    const fileName = path.split('/').pop() ?? path;
    this.selectedFile = {
      path,
      fileName,
      name: fileName,
      serviceId: 0,
      serviceName: 'Unknown',
    };
  }
}

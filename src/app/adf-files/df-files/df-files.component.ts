import { Component, ViewChild } from '@angular/core';
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfFilesTableComponent } from './df-files-table.component';
import { DfFolderDialogComponent } from '../df-folder-dialog/df-folder-dialog.component';

@Component({
  selector: 'df-files',
  templateUrl: './df-files.component.html',
  standalone: true,
  imports: [
    DfFilesTableComponent,
    MatButtonModule,
    MatDialogModule,
    NgIf,
    TranslocoPipe,
  ],
})
export class DfFilesComponent {
  @ViewChild(DfFilesTableComponent) filesTable: DfFilesTableComponent;

  /** The log folder is written by the server; it takes no uploads. */
  isLogs = this.activatedRoute.snapshot.data?.['type'] === 'logs';

  constructor(
    private activatedRoute: ActivatedRoute,
    public dialog: MatDialog
  ) {}

  uploadFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files?.length) return;
    this.filesTable.uploadFile(input.files);
    // The same file can be chosen again.
    input.value = '';
  }

  createFolder(): void {
    this.dialog
      .open(DfFolderDialogComponent, {
        ...DF_DIALOG.small,
        data: {
          route: decodeURIComponent(
            this.activatedRoute.snapshot.url.toString()
          ),
        },
      })
      .afterClosed()
      .subscribe(result => {
        if (result?.refreshData) this.filesTable.refreshTable();
      });
  }
}

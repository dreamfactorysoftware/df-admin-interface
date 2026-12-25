import { Component, Inject, inject } from '@angular/core';
import {
  DfManageTableComponent,
  DfManageTableModules,
  IN_PLACE,
} from '../../shared/components/df-manage-table/df-manage-table.component';
import { ActivatedRoute, Router } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { BASE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { FileTableRow, FileType } from '../../shared/types/files';
import { formatDate } from 'src/app/shared/pipes/df-date.pipe';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { ROUTES } from 'src/app/shared/types/routes';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { faDownload } from 'src/app/shared/icons';
import { saveAsFile } from 'src/app/shared/utilities/file';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { catchError, concatMap, finalize, from, of } from 'rxjs';
import { UntilDestroy } from '@ngneat/until-destroy';
import { Actions } from 'src/app/shared/types/table';

type FileRow = FileTableRow & { size?: number; modified: number };

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-files-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfFilesTableComponent extends DfManageTableComponent<FileRow> {
  type: 'files' | 'logs';
  path: string;
  private snackbar = inject(DfSnackbarService);

  constructor(
    @Inject(BASE_SERVICE_TOKEN)
    private crudService: DfBaseCrudService,
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);

    this._activatedRoute.data.subscribe(data => {
      this.type = data['type'];
    });
    this._activatedRoute.paramMap.subscribe(
      params => (this.path = params.get('entity') || '')
    );
  }
  override emptyStateMessage = 'files.empty';
  override allowFilter = false;
  override allowCreate = false;
  override columns = [
    {
      columnDef: 'name',
      header: 'name',
      cell: (row: FileRow) => row.name,
    },
    {
      columnDef: 'type',
      header: 'type',
      cell: (row: FileRow) =>
        row.type === 'folder'
          ? this._translateService.translate('files.folder')
          : row.contentType,
    },
    {
      columnDef: 'size',
      header: 'files.size',
      cell: (row: FileRow) => formatSize(row.size),
    },
    {
      columnDef: 'modified',
      header: 'files.modified',
      cell: (row: FileRow) => formatDate(row.modified || null),
    },
    {
      columnDef: 'actions',
    },
  ];

  override actions: Actions<FileRow> = {
    default: {
      label: 'view',
      function: row => this.viewRow(row),
      disabled: row => row.type === 'file' && this.type !== 'logs',
    },
    additional: [
      {
        label: 'delete',
        function: row => this.confirmDelete(row),
        icon: this.faTrashCan,
      },
      {
        label: 'files.download',
        icon: faDownload,
        function: (row: FileRow) => this.download(row),
      },
    ],
  };

  protected override compactColumns = ['modified'];

  protected override rowLink = (row: FileRow) => [
    '/',
    ROUTES.ADMIN_SETTINGS,
    this.type,
    ...(row.type === 'file' ? [ROUTES.VIEW] : []),
    row.path,
  ];

  protected override deleteNote = (row: FileRow) =>
    row.type === 'folder' ? 'deleteNote.folder' : undefined;

  download(row: FileTableRow) {
    const isFolder = row.type === 'folder';
    this.crudService
      .downloadFile(`${this.type}/${row.path}`, {
        additionalParams: isFolder ? [{ key: 'zip', value: 'true' }] : [],
      })
      .subscribe(res => {
        if (res) saveAsFile(res, `${row.name}${isFolder ? '.zip' : ''}`);
      });
  }

  mapDataToTable(
    data: Array<FileType & { contentLength?: number }>
  ): FileRow[] {
    const files =
      this.type === 'logs'
        ? data.filter(({ name }) => !name.startsWith('.'))
        : data;
    return files.map(file => ({
      name: file.name,
      path: file.path,
      type: file.type,
      contentType: file.contentType,
      size: file.contentLength,
      modified: Date.parse(file.lastModified ?? '') || 0,
    }));
  }

  filterQuery = getFilterQuery();

  override deleteRow(row: FileTableRow): void {
    this.crudService
      .legacyDelete(`${this.type}/${row.path}`, {
        additionalParams: [{ key: 'force', value: 'true' }],
        snackbarSuccess:
          row.type === 'folder'
            ? 'files.alerts.deleteFolderSuccess'
            : 'files.alerts.deleteFileSuccess',
      })
      .subscribe(() => {
        this.refreshTable(0);
      });
  }

  uploadFile(files: FileList) {
    const list = Array.from(files);
    const failed: Array<{ name: string; error: AppError }> = [];
    // One request per file: the server keeps only the last of several.
    from(list)
      .pipe(
        concatMap((file, i) =>
          this.crudService
            .uploadFile(
              `${this.type}/${this.path}`,
              [file] as unknown as FileList,
              {
                errorHandling: 'toast-off',
                ...(i === list.length - 1 &&
                  !failed.length && {
                    snackbarSuccess: 'files.alerts.uploadSuccess',
                  }),
              }
            )
            .pipe(
              catchError(err => {
                failed.push({ name: file.name, error: normalizeError(err) });
                return of(null);
              })
            )
        ),
        finalize(() => this.refreshTable(0))
      )
      .subscribe({ complete: () => this.reportFailed(failed, list.length) });
  }

  /** Names the files that did not arrive, and says how many did. */
  private reportFailed(
    failed: Array<{ name: string; error: AppError }>,
    total: number
  ): void {
    if (!failed.length) return;
    const t = this._translateService;
    const { error } = failed[0];
    const message = [
      total > 1 &&
        t.translate('files.alerts.uploadPartial', {
          done: total - failed.length,
          total,
        }),
      t.translate('files.alerts.uploadFailed', {
        names: failed.map(f => f.name).join(', '),
        // The words of the server stay under Details.
        reason: t.translate(
          error.message.startsWith('errors.')
            ? error.message
            : 'files.alerts.refused'
        ),
      }),
    ];
    this.snackbar.openError({
      ...error,
      message: message.filter(Boolean).join('. '),
    });
  }

  refreshTable(limit?: number): void {
    const route = decodeURIComponent(
      this._activatedRoute.snapshot.url.toString()
    );
    this.read(() =>
      this.crudService.get<GenericListResponse<FileType>>(
        `${this.type}/${route}`,
        { ...IN_PLACE, limit }
      )
    );
  }
}

function formatSize(bytes?: number): string {
  if (bytes === undefined) return '';
  const power = Math.min(Math.floor(Math.log2(Math.max(bytes, 1)) / 10), 3);
  const value = (bytes / 1024 ** power).toFixed(power && 1);
  return `${value} ${['B', 'KB', 'MB', 'GB'][power]}`;
}

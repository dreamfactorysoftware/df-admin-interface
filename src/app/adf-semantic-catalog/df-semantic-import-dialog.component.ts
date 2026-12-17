import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  Inject,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Subscription, filter, merge } from 'rxjs';
import { readAsText } from 'src/app/shared/utilities/file';
import {
  SemanticExportDoc,
  SemanticImportReport,
  SemanticRejected,
  parseExportDoc,
  serverMessage,
  Translate,
} from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';

export interface SemanticImportDialogData {
  service: string;
}

/** How the server starts the reason for an entry it stored but did not approve. */
const NOT_APPROVED = /^not approved:\s*/;

/**
 * df-semantic-import-dialog: choose, drop or paste an export document and
 * upsert it into this service's catalog (POST _import). It closes with the
 * report, so the page can reload: by itself when everything went in, else once
 * the failures it lists have been read.
 */
@Component({
  selector: 'df-semantic-import-dialog',
  standalone: true,
  templateUrl: './df-semantic-import-dialog.component.html',
  styleUrls: ['./df-semantic-import-dialog.component.scss'],
  imports: [
    NgIf,
    NgFor,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    TranslocoPipe,
  ],
})
export class DfSemanticImportDialogComponent implements OnInit, OnDestroy {
  /** Larger documents are refused before they are read. */
  static readonly MAX_BYTES = 5 * 1024 * 1024;

  @ViewChild('closeButton', { read: ElementRef })
  private closeButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('runButton', { read: ElementRef })
  private runButton?: ElementRef<HTMLButtonElement>;

  json = '';
  approve = true;
  fileName = '';
  /** A file is being dragged over the dialog. */
  dragging = false;
  /** The parsed document, recomputed when the text changes. */
  doc: SemanticExportDoc | null = null;
  entryCount = 0;
  /** The text is not an export document (shown once it is final). */
  invalid = false;

  running = false;
  /** A file that could not be read, or the server's message. */
  error = '';
  report: SemanticImportReport | null = null;
  failures: Array<{ label: string; rows: SemanticRejected[] }> = [];

  private reading?: Subscription;
  private closing?: Subscription;

  private readonly t: Translate = (key, params) =>
    this.transloco.translate(`semanticCatalog.${key}`, params);

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: SemanticImportDialogData,
    private dialogRef: MatDialogRef<
      DfSemanticImportDialogComponent,
      SemanticImportReport | undefined
    >,
    private api: SemanticCatalogApiService,
    private transloco: TranslocoService,
    private announcer: LiveAnnouncer,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    // Escape and the backdrop close with the report too.
    this.dialogRef.disableClose = true;
    this.closing = merge(
      this.dialogRef.backdropClick(),
      this.dialogRef.keydownEvents().pipe(filter(e => e.key === 'Escape'))
    ).subscribe(() => this.close());
  }

  ngOnDestroy(): void {
    this.reading?.unsubscribe();
    this.closing?.unsubscribe();
  }

  onJson(text: string) {
    this.reading?.unsubscribe();
    this.json = text ?? '';
    this.doc = parseExportDoc(this.json);
    this.entryCount = this.doc?.entries.length ?? 0;
    this.invalid = false;
    this.error = '';
  }

  /** Text typed or pasted over a file's is no longer that file. */
  onText(text: string) {
    this.fileName = '';
    this.onJson(text);
  }

  onFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // So that choosing the same file again is a change.
    input.value = '';
    if (file) this.read(file);
  }

  @HostListener('dragenter', ['$event'])
  @HostListener('dragover', ['$event'])
  onDragOver(event: DragEvent) {
    // Dragged text still goes into the field as usual.
    if (!event.dataTransfer?.types.includes('Files')) return;
    // Without this the browser opens the file instead of dropping it.
    event.preventDefault();
    this.dragging = !this.running && !this.report;
  }

  @HostListener('dragleave', ['$event'])
  onDragLeave(event: DragEvent) {
    const inside = (event.currentTarget as Node | null)?.contains(
      event.relatedTarget as Node | null
    );
    if (!inside) this.dragging = false;
  }

  @HostListener('drop', ['$event'])
  onDrop(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    const accepted = this.dragging;
    this.dragging = false;
    const file = event.dataTransfer.files[0];
    if (accepted && file) this.read(file);
  }

  run() {
    if (this.running) return;
    if (!this.doc) {
      this.invalid = true;
      return;
    }
    this.running = true;
    this.error = '';
    this.api.import(this.data.service, this.doc, this.approve).subscribe({
      next: report => {
        this.running = false;
        this.report = report;
        // Left by the browser's back button meanwhile: nobody to tell.
        if (this.closing?.closed) return;
        if (!report.failed.length) {
          this.close();
          return;
        }
        const stored = report.failed.filter(f => NOT_APPROVED.test(f.reason));
        this.failures = [
          {
            label: 'import.failed',
            rows: report.failed.filter(f => !NOT_APPROVED.test(f.reason)),
          },
          {
            label: 'import.notApproved',
            rows: stored.map(f => ({
              ...f,
              reason: f.reason.replace(NOT_APPROVED, ''),
            })),
          },
        ].filter(group => group.rows.length);
        // The button that had the focus is gone.
        this.focus('closeButton');
        void this.announcer.announce(
          this.failures
            .map(g => `${this.t(g.label)} ${g.rows.length}`)
            .join(', ')
        );
      },
      error: err => {
        this.running = false;
        this.error = serverMessage(err, this.t);
        // It lost the focus when it was disabled.
        if (!this.closing?.closed) this.focus('runButton');
      },
    });
  }

  close() {
    // Half an import cannot be taken back, and the page needs its report.
    if (this.running) return;
    this.dialogRef.close(this.report ?? undefined);
  }

  private focus(what: 'closeButton' | 'runButton') {
    this.cdr.detectChanges();
    this[what]?.nativeElement.focus();
  }

  private read(file: File) {
    // What was there before goes, also when this file turns out unreadable.
    this.onJson('');
    this.fileName = file.name;
    if (file.size > DfSemanticImportDialogComponent.MAX_BYTES) {
      this.error = this.t('import.tooLarge', { max: 5 });
      return;
    }
    this.reading = readAsText(file).subscribe({
      next: text => {
        this.onJson(text);
        this.invalid = !this.doc;
      },
      error: () => {
        this.error = this.t('import.readFailed', { name: file.name });
      },
    });
  }
}

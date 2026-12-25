import {
  ProviderFailure,
  explainProviderFailure,
} from '../shared/components/df-ai-test-connection/provider-failure';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  Inject,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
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
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Subscription, filter, interval, merge } from 'rxjs';
import {
  DfPickerListComponent,
  PickerId,
  PickerItem,
} from 'src/app/shared/components/df-picker-list/df-picker-list.component';
import {
  AiConnectionRow,
  SemanticDraftReport,
  SemanticDraftRequest,
  numberText,
  serverMessage,
  Translate,
} from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';

export interface SemanticDraftDialogData {
  service: string;
  /** null when the table list could not be loaded. */
  tables: string[] | null;
}

/** The "All N tables" chip; a number, so no table name can equal it. */
const ALL_TABLES = 0;
/** One array, so the picker is not told of a change on every pass. */
const ONLY_ALL: PickerId[] = [ALL_TABLES];

/**
 * df-semantic-draft-dialog: ask the LLM behind a df-ai AI Connection for
 * catalog entries (POST _draft). Everything it proposes lands as a draft; the
 * dialog lists what was added and what was rejected, and closes with the
 * report, however it is closed, so the page can reload.
 */
@Component({
  selector: 'df-semantic-draft-dialog',
  standalone: true,
  templateUrl: './df-semantic-draft-dialog.component.html',
  styleUrls: ['./df-semantic-draft-dialog.component.scss'],
  imports: [
    NgIf,
    NgFor,
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    TranslocoPipe,
    DfPickerListComponent,
  ],
})
export class DfSemanticDraftDialogComponent implements OnInit, OnDestroy {
  /** Above this many tables the backend insists on a table selection. */
  static readonly MAX_TABLES = 60;
  readonly maxTables = DfSemanticDraftDialogComponent.MAX_TABLES;

  @ViewChild('cancelButton', { read: ElementRef })
  private cancelButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('runButton', { read: ElementRef })
  private runButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('modelInput') private modelInput?: ElementRef<HTMLInputElement>;

  connections: AiConnectionRow[] | null = null;
  /** Why the AI Connection list is unavailable, when it is. */
  connectionsError: 'forbidden' | 'failed' | null = null;
  aiService = '';

  /** Tables picked from the list; none = all of them. */
  tables: string[] = [];
  /** Comma-separated names, typed when the table list is unknown. */
  tablesText = '';
  /** Set when a pick was refused because the cap is reached. */
  capHit = false;
  tableItems: PickerItem[] = [];

  /** Off by default: sample rows are customer data sent to the model. */
  includeSamples = false;
  moreOptions = false;
  model = '';
  maxEntries: number | null = 40;

  running = false;
  /** Seconds since the model was asked. */
  elapsed = 0;
  error = '';
  /** The error in a sentence; the words of the provider go below it. */
  problem: ProviderFailure = { text: '', detail: null };
  report: SemanticDraftReport | null = null;

  private cancelled = false;
  private request?: Subscription;
  private subs = new Subscription();

  private readonly t: Translate = (key, params) =>
    this.transloco.translate(`semanticCatalog.${key}`, params);

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: SemanticDraftDialogData,
    private dialogRef: MatDialogRef<
      DfSemanticDraftDialogComponent,
      SemanticDraftReport | undefined
    >,
    private api: SemanticCatalogApiService,
    private transloco: TranslocoService,
    private announcer: LiveAnnouncer,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    // Escape and the backdrop close with the report too, and cannot drop a
    // draft that is still running.
    this.dialogRef.disableClose = true;
    this.subs.add(
      merge(
        this.dialogRef.backdropClick(),
        this.dialogRef.keydownEvents().pipe(filter(e => e.key === 'Escape'))
      ).subscribe(() => {
        if (!this.running) this.close();
      })
    );

    const known = this.data.tables ?? [];
    this.tableItems = known.map(t => ({ id: t, label: t }));
    if (!this.needsTables && known.length > 1) {
      this.tableItems.unshift({
        id: ALL_TABLES,
        label: this.t('draft.allTables', { count: known.length }),
      });
    } else if (known.length === 1) {
      this.tables = [...known];
    }
    this.loadConnections();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.request?.unsubscribe();
  }

  loadConnections() {
    this.connections = null;
    this.connectionsError = null;
    this.subs.add(
      this.api.aiConnections().subscribe(({ rows, error }) => {
        this.connections = rows;
        this.connectionsError = error;
        this.aiService = rows[0]?.name ?? '';
      })
    );
  }

  get connectionLabel() {
    const c = this.connections?.find(c => c.name === this.aiService);
    return c?.label || this.aiService;
  }

  /**
   * Nobody waits for a draft that was asked for, but the server may still
   * store it, so the page has to look again.
   */
  get abandoned(): boolean {
    return this.cancelled || this.running;
  }

  get tablesKnown() {
    return Array.isArray(this.data.tables);
  }

  /** The tables this draft would send, from the picker or the text field. */
  get picked(): string[] {
    if (this.tablesKnown) return this.tables;
    return this.tablesText
      .split(',')
      .map(t => t.trim())
      .filter((t, i, all) => !!t && all.indexOf(t) === i);
  }

  /** The chips shown as pressed. */
  get pressed(): PickerId[] {
    return this.tables.length ? this.tables : ONLY_ALL;
  }

  toggleTable(id: PickerId) {
    this.capHit = false;
    if (id === ALL_TABLES) {
      this.tables = [];
      return;
    }
    const t = String(id);
    if (this.tables.includes(t)) {
      this.tables = this.tables.filter(x => x !== t);
    } else if (this.tables.length >= this.maxTables) {
      this.capHit = true;
    } else {
      this.tables = [...this.tables, t];
    }
  }

  /**
   * Large catalogs (Oracle system schemas, for instance) must be narrowed.
   * When the list could not be loaded the size is unknown, so tables are
   * required rather than risking a request the backend refuses.
   */
  get needsTables() {
    return !this.tablesKnown || this.data.tables!.length > this.maxTables;
  }

  get tooManyTables() {
    return this.capHit || this.picked.length > this.maxTables;
  }

  /** Next to "Tables": the cap while nothing is picked, then how many are. */
  get tablesNote(): string {
    const max = this.maxTables;
    if (this.tooManyTables) return this.t('draft.tooManyTables', { max });
    const count = this.picked.length;
    if (count) {
      const of = Math.min(max, this.data.tables?.length ?? max);
      return this.t('draft.picked', { count, max: of });
    }
    return this.needsTables ? this.t('draft.tablesLimit', { max }) : '';
  }

  get canRun() {
    return (
      !!this.aiService &&
      !this.running &&
      this.data.tables?.length !== 0 &&
      this.picked.length <= this.maxTables &&
      (!this.needsTables || this.picked.length > 0)
    );
  }

  run() {
    if (!this.canRun) return;
    this.running = true;
    this.elapsed = 0;
    this.error = '';
    this.capHit = false;
    const body: SemanticDraftRequest = { ai_service: this.aiService };
    if (this.maxEntries) body.max_entries = this.maxEntries;
    const picked = this.picked;
    if (picked.length) body.tables = picked;
    if (this.model.trim()) body.model = this.model.trim();
    // Sent only when on, so a stock backend sees the request it always did.
    if (this.includeSamples) body.include_samples = true;

    // The button that was pressed goes away.
    this.focus('cancelButton');
    void this.announcer.announce(this.t('draft.running'));

    const started = Date.now();
    this.request = interval(1000).subscribe(() => {
      this.elapsed = Math.round((Date.now() - started) / 1000);
    });
    this.request.add(
      this.api.draft(this.data.service, body).subscribe({
        next: report => {
          this.stop();
          this.report = report;
          this.focus('cancelButton');
          void this.announcer.announce(
            [
              `${this.t('draft.saved')} ${report.created}`,
              `${this.t('draft.rejected')} ${report.rejected.length}`,
            ].join(', ')
          );
        },
        error: err => {
          this.stop();
          this.error = serverMessage(err, this.t);
          this.problem = explainProviderFailure(this.error);
          // "has no default model": the one answer that asks for an option.
          if (/default model/i.test(this.error) && !this.model.trim()) {
            this.moreOptions = true;
            this.focus('modelInput');
          } else {
            this.focus('runButton');
          }
        },
      })
    );
  }

  /** Stops waiting while a draft runs; otherwise closes. */
  cancel() {
    if (!this.running) {
      this.close();
      return;
    }
    this.stop();
    this.cancelled = true;
    this.focus('runButton');
  }

  close() {
    this.dialogRef.close(this.report ?? undefined);
  }

  number(value: number | null) {
    return numberText(value, this.transloco.getActiveLang() || 'en');
  }

  /** m:ss */
  get clock() {
    const seconds = String(this.elapsed % 60).padStart(2, '0');
    return `${Math.floor(this.elapsed / 60)}:${seconds}`;
  }

  private stop() {
    this.request?.unsubscribe();
    this.running = false;
  }

  private focus(what: 'cancelButton' | 'runButton' | 'modelInput') {
    this.cdr.detectChanges();
    this[what]?.nativeElement.focus();
  }
}

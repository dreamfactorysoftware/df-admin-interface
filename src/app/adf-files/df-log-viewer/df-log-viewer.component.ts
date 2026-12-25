import { NgFor, NgIf } from '@angular/common';
import {
  AfterViewInit,
  Component,
  Inject,
  OnInit,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { ActivatedRoute } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { EMPTY, catchError, filter, switchMap, timer } from 'rxjs';
import { BASE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { readAsText } from 'src/app/shared/utilities/file';
import { DfAceEditorComponent } from 'src/app/shared/components/df-ace-editor/df-ace-editor.component';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { DfDatePipe } from 'src/app/shared/pipes/df-date.pipe';
import { LogEntry, LogGroup, parseLog } from './log-entries';

const POLL_MS = 5000;
const PAGE = 100;

/** A log as entries, newest first, or any other file as plain text. */
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-log-viewer',
  templateUrl: './df-log-viewer.component.html',
  styleUrls: ['./df-log-viewer.component.scss'],
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSlideToggleModule,
    TranslocoPipe,
    DfAceEditorComponent,
    DfDatePipe,
    DfEmptyStateComponent,
  ],
})
export class DfLogViewerComponent implements OnInit, AfterViewInit {
  content: string;
  live = true;
  /** The file as it is, oldest entry first. */
  plain = false;

  entries: LogEntry[] = [];
  /** After level and search; `shown` is what is on the page so far. */
  matching: LogEntry[] = [];
  shown: LogEntry[] = [];
  readonly groups: Array<LogGroup | 'all'> = [
    'all',
    'error',
    'warning',
    'info',
  ];
  counts: Record<string, number> = {};
  group: LogGroup | 'all' = 'all';
  text = '';
  private limit = PAGE;

  @ViewChild(DfAceEditorComponent) editor: DfAceEditorComponent;

  constructor(
    private activatedRoute: ActivatedRoute,
    @Inject(BASE_SERVICE_TOKEN) private crudService: DfBaseCrudService
  ) {
    this.activatedRoute.data.subscribe(({ data }) => this.show(data));
  }

  ngOnInit(): void {
    // tail -f: poll while live, follow the bottom on new content.
    // Whole-file refetch every poll; switch to a ranged/tail API if
    // log sizes ever make this heavy.
    timer(POLL_MS, POLL_MS)
      .pipe(
        filter(() => this.live),
        switchMap(() => this.fetchLog()),
        untilDestroyed(this)
      )
      .subscribe(text => {
        if (text !== this.content) {
          this.show(text);
          queueMicrotask(() => this.editor?.scrollToBottom());
        }
      });
  }

  ngAfterViewInit(): void {
    if (this.live) {
      queueMicrotask(() => this.editor?.scrollToBottom());
    }
  }

  onLiveToggle(checked: boolean): void {
    this.live = checked;
    if (checked) {
      this.editor?.scrollToBottom();
    }
  }

  setGroup(group: LogGroup | 'all'): void {
    this.group = group;
    this.filter();
  }

  setPlain(plain: boolean): void {
    this.plain = plain;
    if (plain) {
      setTimeout(() => this.editor?.scrollToBottom());
    }
  }

  clear(): void {
    this.group = 'all';
    this.text = '';
    this.filter();
  }

  filter(): void {
    this.limit = PAGE;
    this.apply();
  }

  more(): void {
    this.limit += PAGE;
    this.apply();
  }

  trackEntry = (_: number, e: LogEntry): number => e.id;
  trackGroup = (_: number, g: string): string => g;

  private show(content: string): void {
    this.content = content;
    this.entries = parseLog(content);
    this.counts = { all: this.entries.length, error: 0, warning: 0, info: 0 };
    this.entries.forEach(e => this.counts[e.group]++);
    this.apply();
  }

  private apply(): void {
    const text = this.text.trim().toLowerCase();
    this.matching = this.entries.filter(
      e =>
        (this.group === 'all' || e.group === this.group) &&
        (!text || `${e.message} ${e.details}`.toLowerCase().includes(text))
    );
    this.shown = this.matching.slice(0, this.limit);
  }

  private fetchLog() {
    const entity = this.activatedRoute.snapshot.paramMap.get('entity') ?? '';
    const type = this.activatedRoute.snapshot.data['type'];
    return this.crudService
      .downloadFile(`${type}/${entity}`, {
        showSpinner: false,
        errorHandling: 'silent',
      })
      .pipe(
        switchMap(res => readAsText(res as Blob)),
        // A transient poll failure keeps the last content; next tick retries.
        catchError(() => EMPTY)
      );
  }
}

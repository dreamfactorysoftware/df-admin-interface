/**
 * Instructions tab: the text a client is told when it connects, part by part
 * in the order it is sent. The server puts it together, also for changes that
 * are not saved, so what stands here is what goes out. Only custom tools and
 * the name of the server are in it as they were saved. The shell owns Save.
 */
import { TextFieldModule } from '@angular/cdk/text-field';
import { DecimalPipe, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  Subscription,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  startWith,
  switchMap,
} from 'rxjs';
import { DfCopyComponent } from 'src/app/shared/components/df-copy/df-copy.component';
import { ROUTES } from 'src/app/shared/types/routes';
import { mcpConfirm } from '../df-mcp-confirm-dialog.component';
import type { McpTab } from '../df-mcp-details/df-mcp-details.component';
import { openPreview } from '../df-mcp-preview/df-mcp-preview.component';
import {
  McpServerApiService,
  ServerInstructions,
  instructionsAsked,
} from '../mcp-server-api.service';
import { McpEditorStore } from '../mcp-store';

/** As many as the server takes. */
export const MOST_OWN = 10_000;
/** Claude Code cuts what a server tells it here (code.claude.com/docs/en/mcp). */
export const CLAUDE_CODE_READS = 4096;

const SETTLE_MS = 250;

/** As the server counts: an emoji is one. */
const lengthOf = (text: string): number => [...text].length;

@Component({
  selector: 'df-mcp-instructions',
  standalone: true,
  imports: [
    DecimalPipe,
    DfCopyComponent,
    MatCheckboxModule,
    MatDialogModule,
    NgIf,
    NgTemplateOutlet,
    RouterLink,
    TextFieldModule,
    TranslocoPipe,
  ],
  templateUrl: './df-mcp-instructions.component.html',
  styleUrls: ['./df-mcp-instructions.component.scss'],
})
export class DfMcpInstructionsComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) store!: McpEditorStore;
  @Output() goToTab = new EventEmitter<McpTab>();
  @ViewChild('own') private own?: ElementRef<HTMLTextAreaElement>;

  private server = inject(McpServerApiService);
  private dialog = inject(MatDialog);
  private transloco = inject(TranslocoService);
  private changes = inject(ChangeDetectorRef);
  private reading = new Subscription();

  readonly most = MOST_OWN;
  readonly reads = CLAUDE_CODE_READS;
  readonly roles = ['/', ROUTES.API_CONNECTIONS, ROUTES.ROLE_BASED_ACCESS];
  readonly masking = ['/', ROUTES.API_SECURITY, ROUTES.DATA_MASKING];

  told: ServerInstructions | null = null;
  failed = false;
  /** Characters in all. */
  size = 0;
  /** DreamFactory's text as far as Claude Code reads it, and the rest. */
  guide: [read: string, cut: string] = ['', ''];
  /** The end of the own text is beyond that as well. */
  cutsOwn = false;

  ngOnChanges(): void {
    this.told = null;
    this.read();
  }

  ngOnDestroy(): void {
    this.reading.unsubscribe();
  }

  read(): void {
    const { store } = this;
    this.failed = false;
    this.reading.unsubscribe();
    this.reading = store.changes
      .pipe(
        debounceTime(SETTLE_MS),
        startWith(undefined),
        // Once more after every save: then it is what clients really get.
        map(() => [store.savedCfg, JSON.stringify(instructionsAsked(store))]),
        distinctUntilChanged((a, b) => a[0] === b[0] && a[1] === b[1]),
        filter(() => !this.tooLong),
        switchMap(() => this.server.instructions(store))
      )
      .subscribe(told => this.show(told));
  }

  private show(told: ServerInstructions | null): void {
    this.failed = !told;
    if (!told) return;
    this.told = told;
    this.size = lengthOf(told.sent);
    const { guide, own, sent } = told;
    const before = this.store.instructions?.standard
      ? sent.length - guide.length
      : sent.length;
    const read = Math.max(0, this.reads - before);
    this.guide =
      before < sent.length
        ? [guide.slice(0, read), guide.slice(read)]
        : [guide, ''];
    this.cutsOwn = !!own && sent.indexOf(own) + own.length > this.reads;
  }

  /** Characters of the own text. */
  get length(): number {
    return lengthOf(this.store.instructions?.own.trim() ?? '');
  }

  get tooLong(): boolean {
    return this.length > this.most;
  }

  /** Below the own text, so that what is sent stays the same. */
  editCopy(): void {
    const own = this.store.instructions?.own.trim() ?? '';
    const copy = this.told?.guide.trim() ?? '';
    this.store.setInstructions({
      own: own ? `${own}\n\n${copy}` : copy,
      standard: false,
    });
    this.changes.detectChanges();
    const field = this.own?.nativeElement;
    // Before the focus, which brings the caret into view.
    field?.setSelectionRange(own.length, own.length);
    field?.focus();
  }

  useOurs(): void {
    const own = this.store.instructions?.own.trim() ?? '';
    const copy = this.told?.guide.trim();
    if (!own || (copy && own.endsWith(copy))) {
      // An unchanged copy goes as it came.
      this.ours(copy ? own.slice(0, -copy.length).trim() : '');
      return;
    }
    const text = (key: string) =>
      this.transloco.translate(`mcpInstructions.replace.${key}`);
    mcpConfirm(this.dialog, {
      title: text('title'),
      text: text('text'),
      action: text('action'),
      destructive: true,
    }).subscribe(yes => yes && this.ours(''));
  }

  private ours(own: string): void {
    this.store.setInstructions({ own, standard: true });
  }

  openTools(): void {
    openPreview(this.dialog, this.store).subscribe(
      tab => tab && this.goToTab.emit(tab)
    );
  }
}

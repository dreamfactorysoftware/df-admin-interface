import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DOCUMENT, NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { MatSelectModule } from '@angular/material/select';
import {
  TranslocoDirective,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
import { DfNewKeysRealComponent } from '../access/df-new-keys-real.component';
import { DfLogoComponent } from '../components/df-logo/df-logo.component';
import { forMeeting } from './compare.logic';
import {
  Compared,
  CompareSubject,
  DfCompareService,
} from './df-compare.service';
import { rankTables } from './tables';
import { DfComparePictureComponent } from './df-compare-picture.component';
import { Words, readerGroups, stillOpen } from './who-reads';

export interface SheetCompliance {
  name: string;
  pass: number;
  checked: number;
  open: Array<{ title: string; who: 'server' | 'data' | 'admin' }>;
}

export interface CompareSheetData {
  service?: string;
  /** What people call the API. */
  api: string;
  person: string;
  subject: CompareSubject;
  compared: Compared;
  /** How the instance does against its baseline, and what to do first. */
  compliance?: SheetCompliance;
  /** Made-up records. */
  sample: boolean;
  /** Other APIs the page can be about, and how to get it. */
  apis?: Array<{ service: string; label: string }>;
  read?: (service: string) => Promise<CompareSheetData>;
}

const isWords = (value: unknown): value is Words =>
  typeof value === 'object' && value !== null && 'key' in value;

const PRINTING = 'compare-printing';
/** More lines than this are no page for a meeting any more. */
const MOST_NAMES = 12;
/** What a landscape sheet, A4 or Letter, has room for at 96 dpi. */
const PAPER = { width: 960, height: 680 };

/**
 * The comparison alone on a page, to show in a meeting or to print on one
 * sheet. Personal values start covered, whatever was uncovered elsewhere, but
 * for made-up ones.
 */
@Component({
  selector: 'df-compare-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    MatSelectModule,
    TranslocoDirective,
    DfComparePictureComponent,
    DfLogoComponent,
    DfNewKeysRealComponent,
  ],
  providers: [provideTranslocoScope('compare')],
  templateUrl: './df-compare-sheet.component.html',
  styleUrls: ['./df-compare-sheet.component.scss'],
})
export class DfCompareSheetComponent implements OnDestroy {
  private first: CompareSheetData = inject(MAT_DIALOG_DATA);
  readonly apis = this.first.apis ?? [];
  readonly sheet = signal(this.first);
  private document = inject(DOCUMENT);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private transloco = inject(TranslocoService);

  private compare = inject(DfCompareService);

  readonly shown = signal(this.first.sample);
  readonly picture = computed(() => forMeeting(this.sheet().compared.picture));
  /** Tables of this API with personal data that somebody reads. */
  readonly tables = computed(() => {
    const { service, table, values } = this.sheet().subject;
    const names = rankTables(values, service).map(one => one.table);
    return [...new Set([table, ...names])];
  });
  /** Keys that read it and that nobody asked as. */
  readonly notAsked = computed(() => {
    const { compared, subject } = this.sheet();
    const asked = new Set(compared.picture.lines.map(({ id }) => id));
    return (subject.readers?.keys ?? [])
      .filter(({ id }) => !asked.has(`key-${id}`) && !asked.has(`agent-${id}`))
      .map(({ name }) => name)
      .join(', ');
  });
  readonly at = computed(() =>
    new Intl.DateTimeFormat('en-US', {
      dateStyle: 'long',
      timeStyle: 'short',
      hourCycle: 'h23',
    }).format(this.sheet().compared.at)
  );
  readonly groups = computed(() => {
    const { readers, scan, values } = this.sheet().subject;
    return readerGroups(readers, !!scan, values);
  });
  /** They come in with any key that reads the table. */
  readonly withoutRole = computed(() => {
    const { readers } = this.sheet().subject;
    return readers?.keys?.length
      ? (readers.peopleWithoutRole ?? []).join(', ')
      : '';
  });
  readonly open = computed(() => {
    const { subject, compared } = this.sheet();
    return stillOpen(subject, compared.picture);
  });

  /** The API or table being read: its page takes the place of this one. */
  readonly loading = signal<{ service?: string; table?: string } | null>(null);
  readonly failed = signal(false);

  private paper: HTMLElement[] = [];
  private title = '';
  private wasDark = false;

  ngOnDestroy(): void {
    this.afterPrint();
  }

  readonly most = MOST_NAMES;

  words = ({ key, params }: Words): string =>
    this.transloco.translate(
      `compare.sheet.${key}`,
      Object.fromEntries(
        Object.entries(params ?? {}).map(([name, value]) => [
          name,
          Array.isArray(value)
            ? new Intl.ListFormat('en-US').format(value.map(this.words))
            : isWords(value)
              ? this.words(value)
              : value,
        ])
      )
    );

  async choose(service: string): Promise<void> {
    const { read } = this.first;
    if (!read || service === this.sheet().service) return;
    await this.change({ service }, () => read(service));
  }

  async chooseTable(table: string): Promise<void> {
    if (table !== this.sheet().subject.table) await this.toTable(table);
  }

  /** The same page after something was changed on it. */
  reread = (): Promise<void> => this.toTable(this.sheet().subject.table);

  private async toTable(table: string): Promise<void> {
    const sheet = this.sheet();
    await this.change({ table }, async () => {
      const subject = await firstValueFrom(
        this.compare.read(sheet.subject.service, table)
      );
      if (subject.own?.status !== 200) throw new Error('not read');
      const compared = await firstValueFrom(this.compare.forMeeting(subject));
      return { ...sheet, subject, compared };
    });
  }

  private async change(
    to: { service?: string; table?: string },
    read: () => Promise<CompareSheetData>
  ): Promise<void> {
    this.loading.set(to);
    this.failed.set(false);
    try {
      const next = await read();
      // Another one was chosen meanwhile.
      if (this.loading() !== to) return;
      this.shown.set(next.sample);
      this.sheet.set(next);
    } catch {
      if (this.loading() === to) this.failed.set(true);
    }
    if (this.loading() === to) this.loading.set(null);
  }

  print(): void {
    window.print();
  }

  /** The page lies in a layer that scrolls, which paper cuts off: a copy under
   *  the body is printed, black on white. */
  @HostListener('window:beforeprint')
  beforePrint(): void {
    const page = this.host.nativeElement.querySelector('.page');
    if (!page || this.paper.length) return;
    const { body, head } = this.document;
    const copy = this.document.createElement('div');
    copy.className = 'compare-paper';
    copy.style.width = `${PAPER.width}px`;
    copy.appendChild(page.cloneNode(true));
    copy
      .querySelectorAll('.dark-theme')
      .forEach(part => part.classList.remove('dark-theme'));
    copy.querySelectorAll('button').forEach(one => one.remove());
    const rule = this.document.createElement('style');
    rule.textContent = '@page { size: landscape; margin: 12mm; }';
    this.wasDark = body.classList.contains('dark-theme');
    body.classList.remove('dark-theme');
    body.append(copy);
    head.append(rule);
    this.paper = [copy, rule];
    // Smaller only as far as it has to be, and always as wide as the paper.
    let scale = 1;
    for (let i = 0; i < 14 && copy.offsetHeight * scale > PAPER.height; i++) {
      scale *= 0.92;
      copy.style.width = `${Math.floor(PAPER.width / scale)}px`;
    }
    copy.style.setProperty('zoom', scale.toFixed(3));
    body.classList.add(PRINTING);
    // The name the browser gives the PDF.
    this.title = this.document.title;
    this.document.title = `${this.sheet().api} ${this.sheet().subject.table}`;
  }

  @HostListener('window:afterprint')
  afterPrint(): void {
    if (!this.paper.length) return;
    this.paper.forEach(part => part.remove());
    this.paper = [];
    const { body } = this.document;
    body.classList.remove(PRINTING);
    if (this.wasDark) body.classList.add('dark-theme');
    this.document.title = this.title;
  }

  trackIndex = (index: number): number => index;
}

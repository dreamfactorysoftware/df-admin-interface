import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Input,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import {
  TranslocoPipe,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
import { DfCertificateTrustComponent } from 'src/app/adf-services/df-service-details/df-certificate-trust.component';
import { DfDriverMissingComponent } from 'src/app/adf-services/df-service-details/df-driver-missing.component';
import {
  ConnectionParts,
  engineOf,
  missingIn,
  readConnection,
} from 'src/app/adf-services/df-service-details/connection-string';
import { DfCallLogComponent } from 'src/app/shared/calls/df-call-log.component';
import { DfCoveredComponent } from 'src/app/shared/rules/df-covered.component';
import { DfBreakpointService } from 'src/app/shared/services/df-breakpoint.service';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { DfMarkComponent } from 'src/app/shared/rules/df-mark.component';
import { DfSampleDataService } from 'src/app/shared/sample/df-sample-data.service';
import { HandedOver, draftDoor } from 'src/app/shared/shell/doors';
import {
  coverSecrets,
  secretsIn,
  showIn,
  uncover,
} from 'src/app/shared/shell/line-text';
import { DfProductMarkComponent } from 'src/app/shared/components/df-product-mark/df-product-mark.component';
import { ROUTES } from 'src/app/shared/types/routes';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { ConnectService, Connected, NotConnected } from './connect.service';
import { DfTableRowsComponent } from './df-table-rows.component';
import { Names, ReadWord, readText } from './line/read-text';

/** Somebody who does not exist, as four people get the record. */
const PERSON = [
  { name: 'name', you: 'Maya Lindqvist', agent: null, app: null },
  { name: 'born', you: '1984-03-12', agent: null, app: '1984' },
  { name: 'ssn', you: '911-12-3307', agent: null, app: null },
  { name: 'plan', you: 'Gold', agent: 'Gold', app: 'Gold' },
  { name: 'state', you: 'OH', agent: 'OH', app: 'OH' },
];
/** Databases that are named before "more". */
const NAMED = 5;

/** A setting of a connection, in the order in which people write it. */
const SETTINGS = [
  'username',
  'password',
  'host',
  'port',
  'database',
  'serviceName',
  'schema',
  'dsn',
];

/** Nobody gets a connection without them; some databases need no login. */
const NEEDED = ['host', 'database'];

/**
 * The first page of an empty server: what this is, shown on one made-up
 * person, and the two ways to begin. With a database connected it says so and
 * asks who reads what.
 */
@Component({
  selector: 'df-first-page',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    MatButtonModule,
    TranslocoPipe,
    DfCallLogComponent,
    DfCertificateTrustComponent,
    DfCoveredComponent,
    DfDriverMissingComponent,
    DfMarkComponent,
    DfProductMarkComponent,
    DfTableRowsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Also where no route brings its texts.
  providers: [
    provideTranslocoScope('rules'),
    provideTranslocoScope('draft'),
    provideTranslocoScope('services'),
  ],
  templateUrl: './df-first-page.component.html',
  styleUrls: ['./draft.scss', './words.scss', './df-first-page.component.scss'],
})
export class DfFirstPageComponent {
  private connection = inject(ConnectService);
  private handed = inject(HandedOver);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private transloco = inject(TranslocoService);
  private paid = inject(DfPaidReadsService);
  readonly sample = inject(DfSampleDataService);

  /** The server has APIs already: this is about one more. */
  @Input() another = false;
  /** Pasted elsewhere, and read as a connection. */
  @Input() set pasted(parts: ConnectionParts | null) {
    if (parts) this.take(parts);
  }

  /** What was asked for along with it. */
  @Input() set asked(text: string) {
    if (text) this.wish.set(text);
  }

  @ViewChild('box') private box?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('who') private who?: ElementRef<HTMLInputElement>;

  readonly person = PERSON;
  readonly types = toSignal(this.connection.types$, { initialValue: [] });
  readonly all = signal(false);
  readonly shownTypes = computed(() =>
    this.all() ? this.types() : this.types().slice(0, NAMED)
  );
  readonly create = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_TYPES}/${ROUTES.DATABASE}/${ROUTES.CREATE}`;

  readonly parts = signal<ConnectionParts | null>(null);
  /** What the text did not say, each with a field. */
  readonly gaps = signal<readonly string[]>([]);
  readonly gapNames = computed(() =>
    this.gaps()
      .map(name => this.transloco.translate(`draft.setting.${name}`))
      .join(', ')
  );
  /** What was typed into these fields. */
  private filled = signal<Record<string, string>>({});
  /** Connect was pressed while one of them was needed. */
  readonly gapAsked = signal(false);
  /** Everything that is known, for the connection and for the full form. */
  private whole = computed<ConnectionParts | null>(() => {
    const parts = this.parts();
    if (!parts) return null;
    const typed = Object.entries(this.filled()).filter(([, value]) => value);
    return {
      ...parts,
      values: { ...parts.values, ...Object.fromEntries(typed) },
    };
  });
  /** Behind the bars of the box, in this field only. */
  private raw = '';
  /** Pasted, and not a connection. */
  readonly unknown = signal(false);
  readonly picked = signal<string | null>(null);
  readonly wish = signal('');
  readonly connecting = signal(false);
  readonly problem = signal<NotConnected | null>(null);
  readonly connected = signal<Connected | null>(null);
  readonly sampleProblem = signal('');
  readonly leaving = signal(false);

  readonly engine = computed(
    () => this.picked() ?? engineOf(this.parts() ?? { values: {} })
  );
  readonly engineLabel = computed(
    () =>
      this.types().find(({ name }) => name === this.engine())?.label ??
      this.engine()
  );
  /** The server cannot connect to what the text names. */
  readonly noDriver = computed(
    () =>
      !!this.engine() &&
      this.types().length > 0 &&
      !this.types().some(({ name }) => name === this.engine())
  );
  /** Types whose driver was installed while the page was open. */
  private installed = signal<ReadonlySet<string>>(new Set());
  /** The server lacks the driver of the type; it can be installed. */
  readonly driverMissing = computed(() => {
    const name = this.engine();
    if (!name || this.noDriver() || this.installed().has(name)) return false;
    return (
      this.problem()?.id === 'driver' ||
      this.types().find(type => type.name === name)?.driver?.loaded === false
    );
  });
  /** The settings that were found, the password covered. */
  readonly settings = computed(() => {
    // Once connected, also what was filled in.
    const { values = {} } =
      (this.connected() ? this.whole() : this.parts()) ?? {};
    return SETTINGS.filter(name => values[name] !== undefined).map(name => ({
      name,
      value: name === 'password' ? null : `${values[name]}`,
    }));
  });

  readonly words = computed<ReadWord[]>(() => {
    const api = this.connected();
    const text = this.wish().trim();
    if (!api || !text) return [];
    const names: Names = {
      apis: [
        {
          name: api.name,
          label: api.label,
          kind: 'tables',
          tables: api.tables,
        },
      ],
      callers: [],
      roles: [],
    };
    return readText(text, names).flatMap(({ words }) => words);
  });
  readonly shownTables = computed(
    () => this.connected()?.tables.slice(0, 12) ?? []
  );

  /** The table whose rows are shown. */
  readonly opened = signal<string | null>(null);
  /** The server was asked whether a read costs money, and a person if so. */
  readonly mayRead = signal(false);
  /** One column less is shown. */
  readonly narrow = toSignal(inject(DfBreakpointService).isXSmallScreen, {
    initialValue: false,
  });

  /** Rows are only read for this press, and where each read costs money only
   *  after a person has said yes to that. */
  openRows(table: string): void {
    const api = this.connected();
    if (!api) return;
    if (this.opened() === table) {
      this.opened.set(null);
      return;
    }
    this.opened.set(table);
    this.mayRead.set(false);
    this.paid
      .ask([api.name])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(may => {
        if (this.opened() !== table) return;
        if (may) this.mayRead.set(true);
        else this.opened.set(null);
      });
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    const box = this.box?.nativeElement;
    const put = (text: string) => {
      if (!text || this.read(text) || !box) return;
      this.show(box, text);
      this.unknown.set(true);
    };
    const file = event.dataTransfer?.files[0];
    if (file && file.size < 100_000) void file.text().then(put);
    else put(event.dataTransfer?.getData('text') ?? '');
  }

  /** However the text gets there, a password in it is covered before anybody
   *  sees it. A paste is read at once; what somebody types, when they are
   *  done. */
  onInput(box: HTMLTextAreaElement): void {
    this.unknown.set(false);
    const before = this.raw;
    const text = uncover(box.value, before);
    if (text.length - before.length > 1 && this.read(text)) box.value = '';
    else this.show(box, text);
  }

  private show(box: HTMLTextAreaElement, text: string): void {
    this.raw = text;
    showIn(box, coverSecrets(text));
  }

  private read(text: string): boolean {
    const found = readConnection(text);
    if (found) this.take(found.parts);
    return !!found;
  }

  private take(parts: ConnectionParts): void {
    this.again();
    this.parts.set(parts);
    this.gaps.set(missingIn(parts));
  }

  again(): void {
    this.raw = '';
    this.parts.set(null);
    this.gaps.set([]);
    this.filled.set({});
    this.gapAsked.set(false);
    this.leftOut.set(false);
    this.engineAsked.set(false);
    this.unknown.set(false);
    this.problem.set(null);
    this.picked.set(null);
  }

  onDriver(): void {
    this.installed.update(all => new Set([...all, this.engine() ?? '']));
    this.problem.set(null);
  }

  /** The same connection once more, with the certificate as it is. */
  trustCertificate(change: Record<string, unknown>): void {
    const parts = this.parts();
    if (!parts || this.connecting()) return;
    this.parts.set({
      ...parts,
      values: { ...parts.values, ...change } as ConnectionParts['values'],
    });
    this.connect();
  }

  /** A field for one setting. A whole connection put into it is read, and a
   *  password that is not in its own field does not stay in sight. */
  onFill(name: string, field: HTMLInputElement): void {
    const text = field.value;
    this.leftOut.set(false);
    const before = this.filled()[name] ?? '';
    if (name === 'password' || text.length - before.length < 2) {
      this.fill(name, text);
      return;
    }
    const found = readConnection(text, true);
    if (found) {
      const known = this.whole();
      const picked = this.picked();
      this.take({
        ...known,
        ...found.parts,
        values: { ...known?.values, ...found.parts.values },
      });
      this.picked.set(found.parts.engine ? null : picked);
      return;
    }
    if (secretsIn(text).length) {
      field.value = before;
      this.leftOut.set(true);
      return;
    }
    this.fill(name, text);
  }
  /** Something was not put into a field, because it held a password. */
  readonly leftOut = signal(false);

  fill(name: string, value: string): void {
    this.filled.update(filled => ({ ...filled, [name]: value }));
    this.gapAsked.set(false);
  }

  /** The form with every field begins with what is known here. */
  handOver(type = this.engine()): void {
    const parts = this.whole() ?? readConnection(this.raw)?.parts;
    if (parts) {
      this.handed.give('connection', {
        ...parts,
        ...(type && { engine: type }),
      });
    }
  }

  /** Connect was pressed before the kind of database was chosen. */
  readonly engineAsked = signal(false);
  @ViewChild('which') private which?: ElementRef<HTMLElement>;
  @ViewChild('fields') private fields?: ElementRef<HTMLElement>;
  @ViewChild('other') private other?: ElementRef<HTMLElement>;

  connect(box?: HTMLTextAreaElement): void {
    if (this.connecting()) return;
    if (!this.parts() && box?.value) this.read(this.raw || box.value);
    const parts = this.whole();
    if (!parts) {
      this.unknown.set(true);
      box?.focus();
      return;
    }
    const gap = NEEDED.find(
      name => this.gaps().includes(name) && !this.filled()[name]?.trim()
    );
    if (gap) {
      this.gapAsked.set(true);
      this.fields?.nativeElement
        .querySelector<HTMLInputElement>(`[name=${gap}]`)
        ?.focus();
      return;
    }
    const type = this.engine();
    if (!type) {
      this.engineAsked.set(true);
      this.which?.nativeElement.querySelector('button')?.focus();
      return;
    }
    // Why it cannot connect stands above; what helps is another connection.
    if (this.noDriver() || this.driverMissing()) {
      this.other?.nativeElement.focus();
      return;
    }
    this.connecting.set(true);
    this.problem.set(null);
    this.connection
      .connect(parts, type)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: connected => {
          this.connecting.set(false);
          this.connected.set(connected);
          setTimeout(() => this.who?.nativeElement.focus());
        },
        error: (problem: NotConnected) => {
          this.connecting.set(false);
          this.problem.set(problem);
        },
      });
  }

  draft(): void {
    const text = this.wish().trim();
    const api = this.connected();
    if (!api) return;
    if (text) this.handed.give('request', text);
    const { path, query } = draftDoor(
      text ? { from: 'request', api: api.name } : { api: api.name }
    );
    void this.router.navigate([path], { queryParams: query });
  }

  disconnect(): void {
    const api = this.connected();
    if (!api || this.leaving()) return;
    this.leaving.set(true);
    this.connection
      .remove(api.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.leaving.set(false);
          this.connected.set(null);
        },
        error: () => this.leaving.set(false),
      });
  }

  /** Goes straight to a rule, so that the first thing one sees is what
   *  somebody would get. */
  useSample(): void {
    if (this.sample.step()) return;
    this.sampleProblem.set('');
    this.sample
      .create()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ name }) => {
          this.handed.give(
            'request',
            this.transloco.translate('draft.first.sampleRule')
          );
          const { path, query } = draftDoor({ from: 'request', api: name });
          void this.router.navigate([path], { queryParams: query });
        },
        error: error => this.sampleProblem.set(normalizeError(error).message),
      });
  }

  byName = (_: number, one: { name: string }) => one.name;
  byText = (_: number, one: string) => one;
  byIndex = (index: number) => index;
}

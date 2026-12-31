import { Clipboard } from '@angular/cdk/clipboard';
import { NgIf } from '@angular/common';
import {
  Component,
  EventEmitter,
  Inject,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { forkJoin, Subscription } from 'rxjs';
import { canCall } from 'src/app/shared/access/access-rule';
import type { Sent } from 'src/app/shared/access/answers';
import { DfStatusMeaningComponent } from 'src/app/shared/access/df-status-meaning.component';
import { Caller } from 'src/app/shared/access/access.types';
import {
  CopyText,
  DfCopyTextsComponent,
} from 'src/app/shared/access/df-copy-texts.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { DfStatusCodesService } from 'src/app/shared/access/df-status-codes.service';
import { NamedFile } from 'src/app/shared/access/df-openapi-files.component';
import { curlFor } from 'src/app/shared/access/give-access.logic';
import { DfWriteSampleService } from 'src/app/shared/access/df-write-sample.service';
import { curlWrite, fetchFor } from 'src/app/shared/access/sample-code';
import { RoleAccess } from 'src/app/shared/components/df-scope-map/df-access-words.component';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import {
  ROLE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { shareOrigin } from 'src/app/shared/utilities/local-address';
import { maskSecret } from 'src/app/shared/utilities/mask';
import { developerText } from './developer-text';
import {
  onlyRead,
  readsUnseen,
  sampleCall,
  SampleGrant,
  SampleService,
  writeCall,
} from './sample-call';

/** The answer to a test call: the last part of `apps.check.*`. */
export interface CheckLine {
  key: string;
  light: string;
  params: Record<string, unknown>;
  /** The number in it that needs a word. */
  why?: { status: number; sent: Sent };
}

interface TableOf {
  api: string;
  table: string;
}

/** A key for more APIs than this gets their files in the API docs. */
const MOST_FILES = 4;

/** An API key, ready to use: the key itself and a call its role allows. */
@Component({
  selector: 'df-key-panel',
  standalone: true,
  imports: [
    NgIf,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    TranslocoPipe,
    DfCopyTextsComponent,
    DfDisclosureComponent,
    DfStatusMeaningComponent,
  ],
  templateUrl: './df-key-panel.component.html',
  styleUrls: ['./df-key-panel.component.scss'],
})
export class DfKeyPanelComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) apiKey = '';
  /** The saved role, which is the one the server applies. */
  @Input() roleId: number | null = null;
  @Input() keyId: number | null = null;
  @Input() active = true;
  /** Another number reads the role again. */
  @Input() version = 0;
  @Input() name = '';
  /** What the role allows, for the text to hand over. */
  @Input() access: RoleAccess | null = null;
  @Input() accessFailed = false;
  /** What the role allows is to be read once more. */
  @Output() again = new EventEmitter<void>();
  /** Rate limits on the role, for the same text; undefined when they could not
   *  be read. */
  @Input() limits: Caller['limits'] | null = null;
  @Input() replaceable = true;
  /** The state of a stopped key offers to replace it. */
  @Input() askedAbove = false;
  /** Apps call with it, so how to do that is folded away. Null while that is
   *  not known. */
  @Input() called: boolean | null = null;
  open = false;
  /** Just made as a copy: whoever made it came for the key. */
  @Input() fresh = false;
  /** What became of the test call, said beside its button. */
  @Input() result: CheckLine | null = null;
  @Output() replace = new EventEmitter<void>();
  @Output() duplicate = new EventEmitter<void>();
  /** The key left this page, alone or in a text. */
  @Output() copied = new EventEmitter<void>();
  /** Asks for a call with the key to this path below /api/v2. */
  @Output() test = new EventEmitter<string>();
  /** The GET that shows what the key can do, once it is known. */
  @Output() sample = new EventEmitter<string | null>();

  private codes = inject(DfStatusCodesService);
  readonly texts = signal<CopyText[]>([]);
  /** The OpenAPI files of what the key can call. */
  files: NamedFile[] = [];
  /** Covered until somebody asks: the page is often open beside others. */
  shown = false;
  /** Why there is no sample call, once that is known: the role reads nothing,
   *  or this account does not see where. */
  noCommand: 'noRead' | 'unseen' | null = null;

  call: string | null = null;
  /** Where it may add a record. */
  writes: string | null = null;
  /** An MCP server is not called through an OpenAPI file. */
  private mcp = new Set<string>();
  private request?: Subscription;
  private reading?: Subscription;
  private records = inject(DfWriteSampleService);
  private record: { api: string; table: string; body: string } | null = null;
  private recordFor = '';

  constructor(
    @Inject(ROLE_SERVICE_TOKEN) private roleService: DfBaseCrudService,
    @Inject(SERVICES_SERVICE_TOKEN) private servicesService: DfBaseCrudService,
    private clipboard: Clipboard,
    private snackbar: DfSnackbarService,
    private transloco: TranslocoService
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if ('roleId' in changes || 'version' in changes) this.loadSample();
    if ('apiKey' in changes) this.shown = false;
    if ('called' in changes) {
      this.open = this.fresh || this.called === false;
    }
    this.write();
  }

  ngOnDestroy(): void {
    this.reading?.unsubscribe();
    this.request?.unsubscribe();
  }

  /** The last test, also while the rest is folded away. */
  get summary(): string | null {
    const { result } = this;
    return result && !this.open
      ? this.transloco.translate(`apps.check.${result.key}`, result.params)
      : null;
  }

  get value(): string {
    return this.shown ? this.apiKey : maskSecret(this.apiKey);
  }

  copyKey(): void {
    if (!this.clipboard.copy(this.apiKey)) return;
    this.snackbar.openSnackBar('apps.key.copied', 'success');
    this.copied.emit();
  }

  private loadSample(): void {
    this.request?.unsubscribe();
    this.writes = null;
    if (this.roleId === null) this.call = null;
    this.noCommand = null;
    if (this.roleId === null) return;
    const background = {
      showSpinner: false,
      errorHandling: 'silent' as const,
    };
    this.request = forkJoin({
      role: this.roleService.get<{
        roleServiceAccessByRoleId?: SampleGrant[];
      }>(this.roleId, {
        related: 'role_service_access_by_role_id',
        ...background,
      }),
      services: this.servicesService.getAll<GenericListResponse<SampleService>>(
        { fields: 'id,name,type,is_active', sort: 'name', ...background }
      ),
    }).subscribe({
      next: ({ role, services }) => {
        const grants = role.roleServiceAccessByRoleId ?? [];
        const apis = services.resource ?? [];
        this.mcp = new Set(
          apis.filter(({ type }) => type === 'mcp').map(({ name }) => name)
        );
        this.call = sampleCall(grants, apis);
        this.writes = writeCall(grants, apis);
        this.noCommand = this.call
          ? null
          : readsUnseen(grants, apis)
            ? 'unseen'
            : 'noRead';
        this.sample.emit(this.call);
        this.write();
      },
      // The key is what matters here; a sample that cannot be built is left out.
      error: () => undefined,
    });
  }

  /** A table it may add to: one its role names, else the first of an API. */
  private get addsTo(): TableOf | null {
    const [, api, table] =
      /^([^/]+)\/_table\/(.+)$/.exec(decodeURI(this.writes ?? '')) ?? [];
    if (table) return { api, table };
    const { rows = [], apis = [] } = this.access ?? {};
    for (const { name, tables } of apis) {
      const first =
        name !== null &&
        tables.find(table => canCall(rows, name, 'POST', `_table/${table}`));
      if (first) return { api: name, table: first };
    }
    return null;
  }

  /** What a test says about changing: a table of the same API that it reads and
   *  may not change, else one that it may write to. */
  get changes(): { refused: TableOf | null; may: string | null } {
    const [api] = decodeURI(this.call ?? '').split('/');
    const { rows = [], apis = [] } = this.access ?? {};
    const tables = apis.find(({ name }) => name === api)?.tables ?? [];
    const table = onlyRead(rows, api, tables);
    return {
      refused: table ? { api, table } : null,
      may: table ? null : (this.addsTo?.table ?? null),
    };
  }

  private readRecord(): void {
    const to = this.addsTo;
    const path = to ? `${to.api}/${to.table}` : '';
    if (path === this.recordFor) return;
    this.recordFor = path;
    this.record = null;
    this.reading?.unsubscribe();
    if (!to) return;
    this.reading = this.records.body(to.api, to.table).subscribe(body => {
      this.record = body ? { ...to, body } : null;
      this.write();
    });
  }

  /** What the text for a developer cannot say yet. */
  get lacks(): 'reading' | 'failed' | null {
    if (this.roleId === null) return null;
    if (this.accessFailed || this.access?.given === null) return 'failed';
    return this.access?.given ? null : 'reading';
  }

  private addText(): CopyText[] {
    if (!this.record) return [];
    const { api, table, body } = this.record;
    const url =
      `${shareOrigin()}${BASE_URL}/` +
      `${encodeURIComponent(api)}/_table/${encodeURIComponent(table)}`;
    return [
      { id: 'write', text: curlWrite(url, this.apiKey, body), changes: table },
    ];
  }

  private write(): void {
    this.readRecord();
    const { access, name: key } = this;
    this.files = (access?.apis ?? [])
      .flatMap(({ name, label }) =>
        name === null || this.mcp.has(name)
          ? []
          : [
              {
                service: name,
                label,
                // Others have none in their description, which is no harm.
                withTables: true,
                key: { name: key, rows: access?.rows ?? [] },
                ...(this.keyId !== null && { who: { key: this.keyId } }),
              },
            ]
      )
      .slice(0, MOST_FILES);
    const url = this.call && `${shareOrigin()}${BASE_URL}/${this.call}`;
    const command = url ? curlFor(url, API_KEY_HEADER, this.apiKey) : '';
    this.texts.set([
      ...(url
        ? [
            { id: 'curl' as const, text: command },
            ...this.addText(),
            {
              id: 'javascript' as const,
              text: fetchFor(url, this.apiKey),
              url,
            },
          ]
        : []),
      {
        id: 'developer',
        // Everything needed to call with this key, as one text.
        text: developerText(
          {
            name: this.name,
            apiKey: this.apiKey,
            baseUrl: `${shareOrigin()}${BASE_URL}`,
            access: this.access,
            active: this.active,
            limits: this.limits,
            limitsKnown: this.roleId === null || this.limits !== undefined,
            codes: this.codes.active(),
            command,
          },
          (key, params) => this.transloco.translate(key, params)
        ),
      },
    ]);
  }
}

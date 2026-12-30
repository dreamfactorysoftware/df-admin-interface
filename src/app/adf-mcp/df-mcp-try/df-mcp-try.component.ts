/**
 * Runs one tool of the saved server and shows the answer the way a client gets
 * it. The first call is filled in. It is a real call: as the signed-in
 * administrator, or with the key of a role and nothing else.
 */
import { TranslocoPipe } from '@ngneat/transloco';
import { DF_SHEET } from 'src/app/shared/constants/dialog';
import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';
import { DfMcpCodesComponent } from '../df-mcp-codes.component';
import { McpAgentApiService } from '../mcp-agent-api.service';
import {
  ADMIN_IDENTITY,
  Identity,
  McpContext,
  McpContextService,
  identityLabel,
  maskedThrough,
  savedApis,
} from '../mcp-context.service';
import { clientName, rememberedClient } from '../mcp-client-choice';
import { WRITE_VERBS } from '../mcp-catalog';
import { McpServedTool, isWriteCapableCustomTool } from '../mcp-effective';
import { apisFor } from '../mcp-first-call';
import { McpPaidService, apisOf, labelsOf } from '../mcp-paid.service';
import { McpEditorStore } from '../mcp-store';
import {
  TryAnswer,
  TryApi,
  TryField,
  buildArguments,
  codeNote,
  codedColumns,
  fieldsOf,
  firstTable,
  firstValues,
  isMainField,
  knownTool,
  rowsOf,
  sizeOf,
} from '../mcp-try';

/** The client this server was set up for, by name. */
function receiver(server: string): string {
  const client = rememberedClient(server);
  return client && client !== 'json' ? clientName(client) : 'the AI agent';
}

export interface McpTryData {
  store: McpEditorStore;
  /** The name a client calls. */
  tool: string;
  /** Opens on this API when the tool serves several. */
  api?: string;
  /** The identity to begin as; missing: the first with a key. */
  as?: string;
}

export function openTry(
  dialog: MatDialog,
  data: McpTryData
): MatDialogRef<DfMcpTryComponent> {
  return dialog.open(DfMcpTryComponent, {
    data,
    ...DF_SHEET,
    restoreFocus: dialogOpener(),
  });
}

@Component({
  selector: 'df-mcp-try',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoPipe,
    DfMcpCodesComponent,
    NgFor,
    NgIf,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  templateUrl: './df-mcp-try.component.html',
  styleUrls: ['./df-mcp-try.component.scss'],
})
export class DfMcpTryComponent implements OnInit {
  readonly data: McpTryData = inject(MAT_DIALOG_DATA);
  private api = inject(McpAgentApiService);
  private contexts = inject(McpContextService);
  private paid = inject(McpPaidService);
  private destroyRef = inject(DestroyRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly store = this.data.store;
  readonly tools: McpServedTool[] = this.servedTools();
  readonly toolName = signal(this.data.tool);
  readonly context = signal<McpContext | null>(null);
  readonly who = signal<Identity>(ADMIN_IDENTITY);
  readonly values = signal<Record<string, string>>({});
  readonly problems = signal<Record<string, string>>({});
  readonly showAll = signal(false);
  readonly running = signal(false);
  readonly answer = signal<TryAnswer | null>(null);
  /** Keys may come in, as the server was saved. */
  readonly keysAllowed = signal(this.store.savedCfg.allowApiKeyAuth);
  readonly allowing = signal(false);
  readonly allowProblem = signal('');
  /** The answer as the client reads it, not as a table. */
  readonly asJson = signal(false);

  /** The one this server was set up for. */
  readonly receives = `What ${receiver(this.store.service.name)} receives`;

  readonly rows = computed(() => {
    const a = this.answer();
    return a?.state === 'ok' ? rowsOf(a.text) : null;
  });

  readonly shownRows = computed(() => (this.asJson() ? null : this.rows()));

  /** "Masked: full_name, ssn." As the server said with the answer. */
  readonly maskedWords = computed(() => {
    const rows = this.rows();
    const masked = this.answer()?.masked;
    if (!rows) return '';
    if (!masked) return 'Which fields are covered, this server does not say.';
    const names = new Set(masked.flatMap(({ fields }) => fields));
    return names.size ? `Covered: ${[...names].join(', ')}.` : '';
  });

  /** Columns with codes that only somebody who knows them can read. */
  readonly codes = computed(() => {
    const rows = this.rows();
    const columns = rows ? codedColumns(rows) : [];
    const table = this.values()['table_name'];
    const api = this.currentApi(this.values())?.name;
    return columns.length && table && api ? { api, table, columns } : null;
  });

  /** Beside a refusal: what its code means here. */
  readonly code = computed(() => {
    const a = this.answer();
    return a ? codeNote(a) : '';
  });

  readonly label = identityLabel;

  readonly tool = computed(() =>
    this.tools.find(t => t.name === this.toolName())
  );

  /** Why nothing can be run, in the order it has to be put right. */
  readonly blocked = computed(() => {
    if (!this.store.service.isActive) {
      return 'This server is stopped. Start it to try a tool.';
    }
    if (!this.store.serverCatalog) {
      return 'The server did not send its tool list, so there is nothing to try.';
    }
    if (!this.tool()) {
      return `The saved server does not offer ${this.toolName()}. Turn it on and save first.`;
    }
    return '';
  });

  /** Those with a key can be run as, if the server takes keys. */
  readonly keys = computed(() =>
    this.store.isSystemMcp || !this.keysAllowed()
      ? []
      : (this.context()?.identities ?? []).filter(i => !!i.apiKey)
  );

  readonly cannotRunAs = computed(() => {
    const context = this.context();
    if (!context || this.store.isSystemMcp) return '';
    if (!context.callers) {
      return 'The keys could not be read, so this runs as an administrator.';
    }
    if (!context.identities.length) return '';
    if (!this.keysAllowed()) {
      return 'To run as a role, the server has to accept its API key.';
    }
    const without = context.identities.filter(i => !i.apiKey).map(i => i.name);
    return without.length
      ? `Cannot be tried without a key: ${without.join(', ')}.`
      : '';
  });

  private readonly apis = computed((): TryApi[] => {
    const context = this.context();
    if (!context) return [];
    return apisFor(this.toolName(), this.store, context, this.who());
  });

  readonly fields = computed((): TryField[] => {
    const tool = this.tool();
    if (!tool) return [];
    // A caller that reaches one database is not asked which.
    const oneApi =
      this.apis().filter(a => this.isDatabase(a.name)).length === 1;
    return fieldsOf(tool).filter(
      f => f.name !== 'service' || !oneApi || !this.who().keyId
    );
  });
  readonly mainFields = computed(() => this.fields().filter(isMainField));
  readonly moreFields = computed(() =>
    this.fields().filter(f => !isMainField(f))
  );
  readonly shownFields = computed(() =>
    this.showAll()
      ? [...this.mainFields(), ...this.moreFields()]
      : this.mainFields()
  );

  readonly tableChoices = computed(() => {
    const { tables = [], closed = [] } = this.currentApi(this.values()) ?? {};
    return [
      ...tables.map(name => ({ name, closed: false })),
      ...closed.map(name => ({ name, closed: true })),
    ];
  });

  readonly personalHere = computed(() => {
    const context = this.context();
    const api = this.currentApi(this.values());
    const table = this.values()['table_name'];
    if (!context || !api?.personal.has(table) || this.who().keyId === null) {
      return false;
    }
    return (
      maskedThrough(context.values, this.store.service.id, this.who()) === false
    );
  });

  readonly changesData = computed(() => {
    const name = this.toolName();
    const custom = (this.store.savedCfg.customTools ?? []).find(
      (t: any) => t?.name === name
    );
    if (custom) return isWriteCapableCustomTool(custom);
    if (this.store.isSystemMcp) return !/^(get_|list_)/.test(name);
    return [...WRITE_VERBS].some(v => name === v || name.endsWith(`_${v}`));
  });

  /** The databases this call can reach that send a bill for it. */
  private readonly paidHere = computed(() =>
    this.paid.known()
      ? apisOf(this.toolName(), this.values(), savedApis(this.store)).filter(
          api => this.paid.asksFirst(api)
        )
      : []
  );
  readonly costs = computed(() => labelsOf(this.paidHere()));
  readonly knowsCost = signal(false);

  readonly outcome = computed(() => {
    const a = this.answer();
    if (!a) return null;
    const word =
      a.state === 'ok'
        ? 'Answered'
        : a.state === 'refused'
          ? 'Refused'
          : a.status
            ? 'Failed'
            : 'No answer';
    return {
      light: a.state === 'ok' ? 'ok' : 'open',
      text: `${word} · ${a.ms} ms · ${sizeOf(a.bytes)}`,
    };
  });

  ngOnInit(): void {
    this.fill();
    if (this.store.isSystemMcp) return;
    this.contexts
      .load(this.store)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(context => {
        this.context.set(context);
        // An administrator is refused nothing, so start as those who are.
        const first =
          this.data.as === ADMIN_IDENTITY.id
            ? undefined
            : (this.keys().find(({ id }) => id === this.data.as) ??
              this.keys()[0]);
        if (first && this.who() === ADMIN_IDENTITY) this.who.set(first);
        this.fill();
      });
  }

  /** An on-demand list leaves most tools out; they can be called all the same. */
  private servedTools(): McpServedTool[] {
    const sent = this.store.serverCatalog?.tools ?? [];
    if (!this.store.serverCatalog?.lazy) return sent;
    return sent.some(t => t.name === this.data.tool)
      ? sent
      : [...sent, knownTool(this.data.tool, savedApis(this.store))];
  }

  private isDatabase(name: string): boolean {
    return this.store.backendServices.some(
      s => s.name === name && s.kind === 'db'
    );
  }

  /** The API the call goes to: the one chosen, or the one in the tool's name. */
  private currentApi(values: Record<string, string>): TryApi | undefined {
    const apis = this.apis();
    if (values['service']) return apis.find(a => a.name === values['service']);
    const tool = this.toolName();
    return (
      apis
        .filter(a => tool.startsWith(`${a.name}_`))
        .sort((a, b) => b.name.length - a.name.length)[0] ??
      apis.find(a => this.isDatabase(a.name))
    );
  }

  private fill(): void {
    const wanted = this.apis().find(a => a.name === this.data.api);
    const prefixed = this.currentApi({});
    const values = firstValues(
      this.fields(),
      wanted
        ? [wanted]
        : this.has('service') || !prefixed
          ? this.apis()
          : [prefixed]
    );
    this.values.set(values);
    this.problems.set({});
    this.answer.set(null);
  }

  private has(field: string): boolean {
    return this.fields().some(f => f.name === field);
  }

  /** Changes the setting right here, then runs as the first role. */
  allowKeys(): void {
    if (this.allowing()) return;
    this.allowing.set(true);
    this.allowProblem.set('');
    this.api
      .allowKeys(this.store)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.allowing.set(false);
          this.keysAllowed.set(true);
          const [first] = this.keys();
          if (first) this.setWho(first.id);
        },
        error: err => {
          this.allowing.set(false);
          this.allowProblem.set(normalizeError(err).message);
        },
      });
  }

  setTool(name: string): void {
    this.toolName.set(name);
    this.showAll.set(false);
    this.fill();
  }

  setWho(id: string): void {
    this.who.set(this.keys().find(i => i.id === id) ?? ADMIN_IDENTITY);
    this.fill();
  }

  setValue(name: string, value: string): void {
    const values = { ...this.values(), [name]: String(value ?? '') };
    if (name === 'service' && this.has('table_name')) {
      values['table_name'] = firstTable(this.currentApi(values));
    }
    this.values.set(values);
    // It answered the question before.
    this.answer.set(null);
    this.problems.update(({ [name]: _, ...rest }) => rest);
  }

  run(): void {
    if (this.running() || this.blocked() || !this.paid.known()) return;
    if (this.paidHere().length) {
      if (!this.knowsCost()) return;
      this.paid.agree(this.paidHere());
      this.knowsCost.set(false);
    }
    const { args, problems } = buildArguments(this.fields(), this.values());
    this.problems.set(problems);
    if (Object.keys(problems).length) {
      if (this.moreFields().some(f => problems[f.name])) this.showAll.set(true);
      return;
    }
    const { keyId, apiKey } = this.who();
    this.running.set(true);
    this.api
      .call(
        this.store.service.name,
        this.toolName(),
        args,
        keyId === null ? null : { keyId, apiKey }
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(answer => {
        // The live line on Connect waits for somebody else's call.
        if (keyId !== null) this.store.ownCalls++;
        this.running.set(false);
        this.answer.set(answer);
        // It may come out below what can be seen.
        setTimeout(() =>
          this.host.nativeElement
            .querySelector('.mcp-try-answer')
            ?.scrollIntoView?.({ block: 'nearest' })
        );
      });
  }

  readonly trackByName = (_: number, item: { name: string }): string =>
    item.name;
  readonly trackById = (_: number, item: Identity): string => item.id;
}

/**
 * What the client gets, before it is connected: a real read of one row from
 * the table with the most personal data, made as the one who will connect. Nothing is read before a press, and
 * a database that sends a bill for each use only when a person agrees to it.
 */
import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { Subscription } from 'rxjs';
import { DfCoveredComponent } from 'src/app/shared/rules/df-covered.component';
import { DfMcpCodesComponent } from './df-mcp-codes.component';
import { McpAgentApiService } from './mcp-agent-api.service';
import { Identity, McpContext, savedApis } from './mcp-context.service';
import {
  McpBackendService,
  McpServedTool,
  emittedDbToolName,
  isVerbServed,
} from './mcp-effective';
import { AnswerLine, callText, rowLines } from './mcp-first-call';
import { McpPaidService, apisOf, labelsOf } from './mcp-paid.service';
import { reachOf } from './mcp-reach';
import { McpEditorStore } from './mcp-store';
import {
  TryAnswer,
  codeNote,
  codedColumns,
  firstTable,
  rowsOf,
} from './mcp-try';

const VERB = 'get_table_data';
const ROWS = 1;

export interface ProofCall {
  tool: string;
  /** Columns with personal data; they come first. */
  personal: string[];
  args: Record<string, unknown>;
  /** The databases it can reach. */
  apis: McpBackendService[];
}

/** The call that shows most: null when there is no table to read. */
export function proofCall(
  store: McpEditorStore,
  context: McpContext,
  who: Identity,
  skip: (api: McpBackendService) => boolean = () => false
): ProofCall | null {
  const cfg = store.savedCfg;
  const apis = savedApis(store).filter(
    ({ kind, name }) => kind === 'db' && isVerbServed(cfg, name, VERB)
  );
  const reads = reachOf(cfg, apis, who.rows, context.tables).apis.filter(
    api =>
      api.reads.length && !skip(apis.find(({ name }) => name === api.name)!)
  );
  const [most] = context.personal
    .filter(p =>
      reads.some(api => api.name === p.api && api.reads.includes(p.table))
    )
    .sort((a, b) => b.columns.length - a.columns.length);
  const api = most?.api ?? reads[0]?.name;
  if (!api) return null;
  const table =
    most?.table ??
    firstTable({ name: api, tables: reads[0].reads, personal: new Set() });
  const style = store.savedEffective().effectiveStyle;
  // A key that reaches one database is not asked which.
  const reached = reachOf(cfg, apis, who.rows, context.tables).apis.filter(
    one => one.reached
  );
  const which =
    style === 'merged' && apis.length > 1 && (reached.length > 1 || !who.keyId);
  return {
    tool: emittedDbToolName(style, api, VERB),
    personal: most?.columns ?? [],
    args: {
      ...(which && { service: api }),
      table_name: table,
      limit: ROWS,
    },
    apis: apis.filter(({ name }) => name === api),
  };
}

@Component({
  selector: 'df-mcp-proof',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatCheckboxModule,
    DfCoveredComponent,
    DfMcpCodesComponent,
  ],
  templateUrl: './df-mcp-proof.component.html',
  styleUrls: ['./df-mcp-proof.component.scss'],
})
export class DfMcpProofComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) store!: McpEditorStore;
  @Input({ required: true }) context!: McpContext;
  @Input({ required: true }) who!: Identity;
  /** The client by name. */
  @Input() client = '';
  /** Somebody agreed to the cost: the tables can be listed now. */
  @Output() agreed = new EventEmitter<void>();

  private api = inject(McpAgentApiService);
  private paid = inject(McpPaidService);
  private cdr = inject(ChangeDetectorRef);
  private reading?: Subscription;
  private waiting?: Subscription;

  call: ProofCall | null = null;
  /** Those that send a bill for it, while nobody has pressed. */
  costs: McpBackendService[] = [];
  /** This person has agreed to it before. */
  allowed = false;
  knows = false;
  /** Pressed before the tables were known: goes on when they are. */
  private goesOn = false;

  /** It is offered: nobody has pressed yet. */
  offered = false;
  running = false;
  at = '';
  lines: AnswerLine[] | null = null;
  text = '';
  masked = new Set<string>();
  /** Personal columns that came with their real values. */
  covered = new Set<string>();
  shown = false;
  problem = '';
  /** Columns with codes that only somebody who knows them can read. */
  codes: { api: string; table: string; columns: string[] } | null = null;
  code = '';

  /** Another client gets the same. */
  ngOnChanges({ store, context, who }: SimpleChanges): void {
    if (!store && !context && !who) return;
    this.waiting?.unsubscribe();
    this.waiting = this.paid.whenKnown().subscribe(() => {
      this.plan();
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this.waiting?.unsubscribe();
    this.reading?.unsubscribe();
  }

  get title(): string {
    const how = this.who.keyId ? 'with its key' : 'as you';
    return this.costs.length || this.offered
      ? `What ${this.client} gets back`
      : `What ${this.client} gets back, tried ${how}`;
  }

  get callLine(): string {
    return this.call ? callText(this.call.tool, this.call.args) : '';
  }

  get costNames(): string {
    return labelsOf(this.costs);
  }

  get columnsMasked(): string {
    return this.masked.size ? `Covered: ${[...this.masked].join(', ')}.` : '';
  }

  private plan(): void {
    this.clear();
    const { store, context, who } = this;
    const costs = (api: McpBackendService) => this.paid.costs(api);
    this.call =
      proofCall(store, context, who, costs) ?? proofCall(store, context, who);
    const paid = (this.call?.apis ?? this.unlisted()).filter(costs);
    this.allowed = !paid.some(api => this.paid.asksFirst(api));
    const wanted = this.goesOn;
    this.goesOn = false;
    if (paid.length && !(wanted && this.allowed)) this.costs = paid;
    else if (wanted) this.run();
    else this.offered = !!this.call;
  }

  /** It reads them, but which tables they have nobody has asked. */
  private unlisted(): McpBackendService[] {
    const { store, context, who } = this;
    const { apis } = reachOf(
      store.savedCfg,
      savedApis(store),
      who.rows,
      context.tables
    );
    return savedApis(store).filter(
      ({ name }) =>
        context.unasked?.includes(name) &&
        apis.some(api => api.name === name && api.tools.includes(VERB))
    );
  }

  private clear(): void {
    this.reading?.unsubscribe();
    this.call = null;
    this.costs = [];
    this.codes = null;
    this.lines = null;
    this.shown = this.running = this.knows = this.offered = false;
    this.masked = new Set();
    this.covered = new Set();
    this.at = this.text = this.problem = this.code = '';
  }

  /** A person says that the cost is known. */
  goAhead(): void {
    if (this.running || (!this.allowed && !this.knows)) return;
    this.paid.agree(this.costs);
    this.costs = [];
    if (this.call) {
      this.run();
      return;
    }
    this.goesOn = true;
    this.running = true;
    this.agreed.emit();
  }

  run(): void {
    if (!this.call || this.running) return;
    this.offered = false;
    const { keyId, apiKey, id } = this.who;
    const { store, call } = this;
    this.running = true;
    this.reading = this.api
      .call(
        store.service.name,
        call.tool,
        call.args,
        keyId === null ? null : { keyId, apiKey },
        true
      )
      .subscribe(answer => {
        const at = new Date();
        if (keyId !== null) store.ownCalls++;
        this.running = false;
        this.at = at.toLocaleTimeString('en-GB');
        this.show(answer);
        if (call.tool.endsWith(VERB)) {
          store.tried.set({ who: id, at, state: answer.state });
        }
        this.cdr.markForCheck();
      });
  }

  private show(answer: TryAnswer): void {
    if (answer.state !== 'ok') {
      this.problem = answer.fact || answer.text;
      this.code = codeNote(answer);
      return;
    }
    const personal = this.call?.personal ?? [];
    this.masked = new Set(answer.masked?.flatMap(({ fields }) => fields));
    this.lines = rowLines(answer.text, new Set([...this.masked, ...personal]));
    if (!this.lines) {
      this.text = answer.text;
      return;
    }
    const columns = this.lines.map(({ column }) => column);
    this.codes = this.codesIn(answer.text);
    this.covered = new Set(
      personal.filter(name => columns.includes(name) && !this.masked.has(name))
    );
  }

  private codesIn(text: string): DfMcpProofComponent['codes'] {
    const rows = rowsOf(text);
    const { apis = [], args = {} } = this.call ?? {};
    const columns = rows ? codedColumns(rows) : [];
    return columns.length && apis.length === 1 && args['table_name']
      ? { api: apis[0].name, table: String(args['table_name']), columns }
      : null;
  }

  readonly trackAt = (at: number): number => at;
}

import { Clipboard } from '@angular/cdk/clipboard';
import { AsyncPipe, NgIf } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { API_KEY_HEADER } from '../constants/http-headers';
import { BASE_URL, URLS } from '../constants/urls';
import { DfPresentationService } from '../services/df-presentation.service';
import { noteOwnCall } from '../live/own-calls';
import { ROUTES } from '../types/routes';
import { silent } from '../utilities/http-contexts';
import {
  isLocalAddress,
  saveShareOrigin,
  shareOrigin,
} from '../utilities/local-address';
import { maskSecretsIn } from '../utilities/mask';
import { systemWrites$ } from '../utilities/system-writes';
import { Caller, GiveAccessData, GiveAccessResult } from './access.types';
import { DfCallersService } from './df-callers.service';
import { FirstCall, NO_CALL, afterOwnCall, readCall } from './first-call';
import {
  AccessLevel,
  PARTS,
  Part,
  curlFor,
  partLevelKey,
} from './give-access.logic';

export type Period = 'minute' | 'hour' | 'day';

export interface McpServer {
  id: number;
  name: string;
  label: string;
  /** The server lets a client in with an API key. */
  takesKeys: boolean;
}

/** What the form made, for the hand-over. */
export interface MadeAccess extends GiveAccessData, GiveAccessResult {
  level: AccessLevel;
  hasTables: boolean;
  tables: string[];
  /** Those of `tables` that are only read. */
  readOnly: string[];
  everyTable: boolean;
  /** What else of the API it may use. */
  parts: Record<Part, AccessLevel>;
  /** A GET the key can make, below /api/v2. */
  call: string | null;
  /** Columns with personal data whose values the key gets as they are. */
  exposed: string[];
  agent: boolean;
  server?: McpServer;
  limit: { rate: number; period: Period } | null;
}

interface TestResult {
  status: number;
  /** What came back when it tried to add a record it may not add. */
  change: number | null;
  at: Date;
}

interface Line {
  /** See `.port` in _base.scss. */
  light: 'ok' | 'warn' | 'open' | 'idle';
  /** Below `giveAccess`. */
  key: string;
  params?: Record<string, unknown>;
}

function lightOf(status: number): 'ok' | 'warn' | 'open' {
  if (status < 400) return 'ok';
  return status === 401 || status === 403 ? 'open' : 'warn';
}

/** "14:02", in the reader's own time. */
function timeOf(at: Date): string {
  return at.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

/**
 * The second face of "Give access": the key with a working call, a text to
 * hand over, and a line that waits for the first call to arrive.
 */
@Component({
  selector: 'df-access-ready',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-access-ready.component.html',
  styleUrls: ['./df-access-ready.component.scss'],
  imports: [
    AsyncPipe,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    RouterLink,
    TranslocoPipe,
  ],
})
export class DfAccessReadyComponent implements OnInit {
  @Input({ required: true }) made!: MadeAccess;
  @Output() done = new EventEmitter<void>();

  readonly presentation = inject(DfPresentationService);
  private http = inject(HttpClient);
  private callers = inject(DfCallersService);
  private clipboard = inject(Clipboard);
  private transloco = inject(TranslocoService);
  private router = inject(Router);
  private ref = inject(MatDialogRef);
  private destroyRef = inject(DestroyRef);

  readonly localOnly = isLocalAddress();
  /** What others call this server, while this page has no such address. */
  address = shareOrigin() === window.location.origin ? '' : shareOrigin();
  readonly addressWrong = signal(false);
  readonly page = window.location.origin;
  readonly maskingLink = `/${ROUTES.API_SECURITY}/${ROUTES.DATA_MASKING}`;
  /** What to run: a call, or the line that connects an MCP client. */
  command = '';
  maskedCommand = '';
  private developerText = '';
  /** "Schema (read), Stored procedures (run)"; empty without any. */
  also = '';

  readonly copied = signal<'developer' | 'key' | 'failed' | null>(null);
  readonly testing = signal(false);
  readonly test = signal<TestResult | 'noAnswer' | null>(null);
  readonly limitState = signal<'saving' | 'set' | 'failed' | null>(null);
  readonly first = signal<FirstCall>(NO_CALL);
  /** Calls are reported here, so waiting for one makes sense. */
  readonly watching = signal(false);

  ngOnInit(): void {
    this.write();
    this.setLimit();
    this.callers
      .watch(this.made.keyId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: caller => this.note(caller),
        error: () => this.watching.set(false),
      });
  }

  /** The role exists only now, and a limit belongs to one role. */
  setLimit(): void {
    const { limit, keyName, roleId } = this.made;
    if (!limit || this.limitState() === 'saving') return;
    this.limitState.set('saving');
    this.http
      .post(
        URLS.LIMITS,
        {
          resource: [
            {
              name: `${keyName}, ${limit.rate} a ${limit.period}`,
              type: 'instance.role',
              role_id: roleId,
              rate: limit.rate,
              period: limit.period,
              is_active: true,
            },
          ],
        },
        { context: silent() }
      )
      .subscribe({
        next: () => this.limitState.set('set'),
        error: () => this.limitState.set('failed'),
      });
  }

  /** One call with the new key alone, as an app would make it. */
  async sendTest(): Promise<void> {
    if (this.testing() || !this.made.call) return;
    this.testing.set(true);
    try {
      // Not through HttpClient, which would add the session of this person.
      const { status } = await fetch(`${BASE_URL}/${this.made.call}`, {
        headers: { [API_KEY_HEADER]: this.made.apiKey },
        credentials: 'omit',
        cache: 'no-store',
      });
      noteOwnCall(this.made.keyId, status, true);
      this.first.update(first => afterOwnCall(first, status));
      const change = await this.tryChange();
      this.test.set({ status, change, at: new Date() });
    } catch {
      this.test.set('noAnswer');
    }
    this.testing.set(false);
  }

  /** A table the key may read and not change. */
  private get lockedTable(): string | undefined {
    const { level, tables, readOnly } = this.made;
    return level === 'read' ? tables[0] : readOnly[0];
  }

  /**
   * "Can only read" is a promise, so the server is asked. The call carries no
   * record, so it writes nothing.
   */
  private async tryChange(): Promise<number | null> {
    const { made, lockedTable: table } = this;
    if (!table) return null;
    const { status } = await fetch(
      `${BASE_URL}/${encodeURIComponent(made.serviceName)}/_table/${encodeURIComponent(table)}`,
      {
        method: 'POST',
        headers: {
          [API_KEY_HEADER]: made.apiKey,
          'Content-Type': 'application/json',
        },
        body: '{"resource":[]}',
        credentials: 'omit',
      }
    );
    noteOwnCall(made.keyId, status);
    this.first.update(first => afterOwnCall(first, status));
    return status;
  }

  private note(caller: Caller): void {
    // Without a count, the test call hides the first real one.
    this.watching.set(
      !!caller.usageKnown && (caller.calls !== null || !this.first().own)
    );
    // While the test call runs it cannot be told from the first real one.
    if (this.testing()) return;
    const before = this.first().arrivedAt;
    this.first.update(first => readCall(first, caller, new Date()));
    if (!before && this.first().arrivedAt) {
      systemWrites$.next(URLS.ACCESS_USAGE);
    }
  }

  copy(what: 'developer' | 'key'): void {
    const text = what === 'key' ? this.made.apiKey : this.developerText;
    this.copied.set(this.clipboard.copy(text) ? what : 'failed');
  }

  setAddress(text: string): void {
    this.address = text;
    this.addressWrong.set(!saveShareOrigin(text));
    if (!this.addressWrong()) this.write();
  }

  openMcp(): void {
    const { server, serviceName, roleId } = this.made;
    // The page behind hears about the new key before it is left.
    this.ref
      .afterClosed()
      .subscribe(() =>
        this.router.navigate(
          ['/', ROUTES.AI, ROUTES.AI_MCP, server?.id ?? ROUTES.CREATE],
          server ? {} : { queryParams: { service: serviceName, role: roleId } }
        )
      );
    this.done.emit();
  }

  readonly live = computed<Line>(() => {
    const { arrivedAt, status, refusedAt } = this.first();
    const name = this.made.keyName;
    if (arrivedAt) {
      return {
        light: status === null ? 'ok' : lightOf(status),
        key: status === null ? 'arrived' : 'arrivedStatus',
        params: {
          name,
          api: this.made.serviceLabel || this.made.serviceName,
          status,
          time: timeOf(arrivedAt),
        },
      };
    }
    return refusedAt
      ? { light: 'open', key: 'refused', params: { time: timeOf(refusedAt) } }
      : { light: 'warn', key: 'waiting', params: { name } };
  });

  readonly testLine = computed<Line>(() => {
    const test = this.test();
    if (this.testing()) return { light: 'warn', key: 'test.sending' };
    if (!test) return { light: 'idle', key: 'test.none' };
    if (test === 'noAnswer') return { light: 'open', key: 'test.noAnswer' };
    const { status, change, at } = test;
    const light = lightOf(status);
    if (light === 'ok' && change) {
      const refused = lightOf(change) === 'open';
      return {
        light: refused ? 'ok' : 'warn',
        key: refused ? 'test.readOnly' : 'test.notRefused',
        params: {
          status,
          change,
          table: this.lockedTable,
          time: timeOf(at),
        },
      };
    }
    return {
      light,
      key: `test.${light}`,
      params: { status, time: timeOf(at) },
    };
  });

  private write(): void {
    const { made } = this;
    const origin = shareOrigin();
    const key = made.apiKey;
    const mcpUrl = made.server && `${origin}/mcp/${made.server.name}`;
    const curl = made.call
      ? curlFor(`${origin}${BASE_URL}/${made.call}`, API_KEY_HEADER, key)
      : '';
    this.command = !made.agent
      ? curl
      : made.server?.takesKeys
        ? `claude mcp add --transport http ${made.server.name} ${mcpUrl} \\\n` +
          `  --header "${API_KEY_HEADER}: ${key}"`
        : '';
    this.maskedCommand = maskSecretsIn(this.command, [key]);

    const t = (name: string, params?: Record<string, unknown>) =>
      this.transloco.translate(`giveAccess.developer.${name}`, params);
    const service = encodeURIComponent(made.serviceName);
    const changed = made.tables.filter(name => !made.readOnly.includes(name));
    const mixed = made.readOnly.length > 0;
    const tables =
      made.everyTable && !mixed ? t('everyTable') : changed.join(', ');
    const readOnly =
      made.everyTable && mixed ? t('everyTable') : made.readOnly.join(', ');
    this.also = PARTS.filter(part => made.parts[part] !== 'none')
      .map(
        part =>
          `${this.transloco.translate(`giveAccess.part.${part}`)} (${this.transloco
            .translate(partLevelKey(part, made.parts[part]))
            .toLowerCase()})`
      )
      .join(', ');
    this.developerText = [
      `${made.keyName}: ${made.serviceLabel || made.serviceName}`,
      '',
      ...(made.server?.takesKeys && made.agent
        ? [`${t('mcp')}: ${mcpUrl}`]
        : []),
      `${t('baseUrl')}: ${origin}${BASE_URL}/${service}`,
      ...(isLocalAddress(new URL(origin).hostname)
        ? [t('local', { origin })]
        : []),
      `${t('header')}: ${API_KEY_HEADER}: ${key}`,
      ...(readOnly ? [`${t('tables.read')}: ${readOnly}`] : []),
      ...(tables
        ? [`${t(`tables.${made.level}`)}: ${tables}`]
        : made.hasTables
          ? []
          : [t(`access.${made.level}`)]),
      ...(this.also ? [`${t('also')}: ${this.also}`] : []),
      ...(made.limit ? [t(`limit.${made.limit.period}`, made.limit)] : []),
      // Answers any key; it lists what this one may use.
      `${t('docs')}: ${origin}${BASE_URL}/api_docs/${service}`,
      ...(curl ? ['', curl] : []),
      ...(made.agent && this.command ? ['', this.command] : []),
    ].join('\n');
  }
}

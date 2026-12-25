import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Inject,
  Input,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { finalize } from 'rxjs';
import { describeAccess } from 'src/app/shared/access/access-words';
import { Caller } from 'src/app/shared/access/access.types';
import { APP_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';
import {
  Light,
  LimitRecord,
  describeLimit,
  describeUse,
  limitOn,
} from './hub.logic';

/** An MCP server that hands this API to AI agents. */
export interface AgentServer {
  id: number;
  name: string;
  label: string;
}

interface Row {
  caller: Caller;
  light: Light;
  reach: TranslatableText;
  limit: TranslatableText | null;
  use: TranslatableText[];
}

const ORDER: Light[] = ['open', 'ok', 'warn', 'idle'];
/** Rows before "Show all". */
const SHORT = 8;

/** Who can call an API: each key with its reach, limit and last call. */
@Component({
  selector: 'df-api-callers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    RouterLink,
    TranslocoPipe,
  ],
  templateUrl: './df-api-callers.component.html',
  styleUrls: ['./df-api-rows.scss'],
})
export class DfApiCallersComponent {
  private transloco = inject(TranslocoService);
  private snackbar = inject(DfSnackbarService);

  private callers$ = signal<Caller[]>([]);
  private tables$ = signal<string[]>([]);
  private limits$ = signal<LimitRecord[] | null>(null);
  private api$ = signal({ id: 0, name: '' });

  @Input({ required: true }) set callers(value: Caller[]) {
    this.callers$.set(value);
  }
  @Input() set tables(value: string[] | null) {
    this.tables$.set(value ?? []);
  }
  /** null: this instance has no rate limits, so none are missing. */
  @Input() set limits(value: LimitRecord[] | null) {
    this.limits$.set(value);
  }
  @Input({ required: true }) set service(value: { id: number; name: string }) {
    this.api$.set(value);
  }
  @Input() agents: AgentServer[] = [];
  /** The page has rows to show as a key. */
  @Input() canShow = false;

  /** A key was stopped or started. */
  @Output() changed = new EventEmitter<void>();
  @Output() giveAccess = new EventEmitter<void>();
  @Output() showAs = new EventEmitter<number>();

  readonly all = signal(false);
  readonly busy = signal<number | null>(null);
  readonly rows = computed<Row[]>(() => {
    const { id, name } = this.api$();
    const limits = this.limits$();
    return this.callers$()
      .map(caller => {
        const { light, texts } = describeUse(caller, name);
        const limit = limits && limitOn(limits, id, caller.roleId);
        return {
          caller,
          light,
          use: texts,
          reach: describeAccess(caller.rows, name, this.tables$()),
          limit:
            limits &&
            (limit ? describeLimit(limit) : { key: 'services.hub.limit.none' }),
        };
      })
      .sort((a, b) => ORDER.indexOf(a.light) - ORDER.indexOf(b.light));
  });
  readonly shown = computed(() =>
    this.all() ? this.rows() : this.rows().slice(0, SHORT)
  );

  constructor(
    @Inject(APP_SERVICE_TOKEN) private appService: DfBaseCrudService
  ) {}

  trackRow = (_: number, row: Row) => row.caller.keyId;
  trackAgent = (_: number, agent: AgentServer) => agent.id;
  trackText = (_: number, text: TranslatableText) => text.key;

  setActive(caller: Caller, active: boolean): void {
    if (this.busy()) return;
    this.busy.set(caller.keyId);
    this.appService
      .patch(caller.keyId, { isActive: active })
      .pipe(finalize(() => this.busy.set(null)))
      .subscribe({
        next: () => {
          this.snackbar.openSnackBar(
            this.transloco.translate(
              active ? 'services.hub.started' : 'services.hub.stopped',
              { name: caller.name }
            ),
            'success'
          );
          this.changed.emit();
        },
        // The interceptor has said why.
        error: () => undefined,
      });
  }
}

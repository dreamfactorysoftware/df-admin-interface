import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { Subscription, catchError, forkJoin, of, take } from 'rxjs';
import {
  DfMcpToolCallsComponent,
  ToolCounts,
} from '../adf-mcp/df-mcp-tool-calls/df-mcp-tool-calls.component';
import type { AiAgent } from '../shared/access/ai-agents';
import { DfAiAgentsService } from '../shared/access/df-ai-agents.service';
import type { CallFilter, ToolCall } from '../shared/calls/calls.types';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { DfAgentSwitchComponent } from '../shared/calls/df-agent-switch.component';
import { stopDoor } from '../shared/shell/doors';

/** So many tell which agents there are. */
const SHOWN = 20;

/** What AI agents did, tool by tool. Draws nothing where no tool call is
 *  noted. */
@UntilDestroy()
@Component({
  selector: 'df-agent-doings',
  standalone: true,
  imports: [
    NgIf,
    MatButtonModule,
    RouterLink,
    TranslocoPipe,
    DfAgentSwitchComponent,
    DfMcpToolCallsComponent,
  ],
  template: `
    <div *ngIf="calls().length" data-testid="agent-doings">
      <div class="top">
        <h2>{{ 'stop.doings.title' | transloco }}</h2>
        <df-agent-switch
          *ngIf="one() as agent; else which"
          [agent]="agent"
          (switched)="switched()"></df-agent-switch>
        <ng-template #which>
          <a mat-stroked-button [routerLink]="stopPath">{{
            'stop.doings.stop' | transloco
          }}</a>
        </ng-template>
      </div>
      <df-mcp-tool-calls
        [bare]="true"
        [filter]="filter"
        [version]="version"
        [tests]="!!filter.console"
        [nameOf]="nameOf"
        (counted)="counted.emit($event)"></df-mcp-tool-calls>
      <p class="quiet">
        {{
          (one() ? 'stop.doings.foot' : 'stop.doings.footAll')
            | transloco: { name: one()?.name }
        }}
      </p>
      <h2 class="behind">{{ 'stop.doings.behind' | transloco }}</h2>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .top {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--df-gap-control) var(--df-gap-item);
      }
      h2 {
        margin: 0;
        font: var(--df-type-lead);
      }
      .behind {
        margin-top: var(--df-gap-block);
      }
      .quiet {
        color: var(--df-text-2);
      }
      p {
        margin: var(--df-gap-item) 0 0;
        font: var(--df-type-note);
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfAgentDoingsComponent implements OnChanges {
  @Input() filter: CallFilter = {};
  @Input() version = 0;
  /** Its agent was stopped, or started again. */
  @Output() stopped = new EventEmitter<void>();
  @Output() counted = new EventEmitter<ToolCounts>();

  private log = inject(DfCallsService);
  private agents = inject(DfAiAgentsService);
  private reading = new Subscription();
  readonly calls = signal<ToolCall[]>([]);
  private known = signal<AiAgent[]>([]);
  readonly stopPath = stopDoor().path;

  private agentOf(call: ToolCall): AiAgent | undefined {
    return this.known().find(({ server }) => server === call.server);
  }
  /** With the client it was used from. */
  readonly nameOf = (call: ToolCall): string => {
    const name = this.agentOf(call)?.name ?? call.server;
    return call.client && call.client !== name
      ? `${name}, from ${call.client}`
      : name;
  };
  /** The one that did all of it, stopped or not. */
  readonly one = computed(() => {
    const all = new Set(this.calls().map(call => this.agentOf(call)));
    const [agent] = all;
    return all.size === 1 && agent ? agent : null;
  });

  ngOnChanges(): void {
    this.reading.unsubscribe();
    const { since, until, appId, outcome, service, table } = this.filter;
    const tests = this.filter.console;
    this.reading = forkJoin([
      this.log
        .tools('', {
          since,
          until,
          appId,
          outcome,
          service,
          table,
          // Counted in the headline or not, the same here.
          console: tests,
          limit: SHOWN,
        })
        .pipe(catchError(() => of(null))),
      this.agents.all().pipe(
        take(1),
        catchError(() => of(null))
      ),
    ])
      .pipe(untilDestroyed(this))
      .subscribe(([page, agents]) => {
        this.known.set(agents ?? []);
        this.calls.set(page?.rows ?? []);
      });
  }

  switched(): void {
    this.ngOnChanges();
    this.stopped.emit();
  }
}

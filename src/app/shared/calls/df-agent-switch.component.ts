import { NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { Subscription } from 'rxjs';
import type { AiAgent } from '../access/ai-agents';
import { DfLastStopService } from './df-last-stop.service';
import { DfStopAgentService } from './df-stop-agent.service';

/** Stops an agent beside what it did. Once it is stopped the same place says
 *  who stopped it and when, and starts it again. */
@UntilDestroy()
@Component({
  selector: 'df-agent-switch',
  standalone: true,
  imports: [MatButtonModule, NgIf, NgTemplateOutlet],
  template: `
    <span *ngIf="!agent.active" data-testid="agent-stopped"
      >Stopped{{ stopped() && ' ' + stopped() }}.</span
    >
    <button
      *ngIf="quiet"
      type="button"
      class="act"
      [attr.data-testid]="agent.active ? stopId : startId"
      [attr.aria-label]="label"
      [attr.aria-disabled]="busy || null"
      (click)="press()">
      <ng-container [ngTemplateOutlet]="words"></ng-container>
    </button>
    <button
      *ngIf="!quiet"
      mat-stroked-button
      type="button"
      [attr.data-testid]="agent.active ? stopId : startId"
      [attr.aria-label]="label"
      [attr.aria-disabled]="busy || null"
      (click)="press()">
      <ng-container [ngTemplateOutlet]="words"></ng-container>
    </button>
    <ng-template #words>{{
      agent.active ? 'Stop ' + (short ? 'agent' : agent.name) : 'Start again'
    }}</ng-template>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control);
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfAgentSwitchComponent implements OnChanges {
  @Input({ required: true }) agent!: AiAgent;
  /** Something else beside it is being done. */
  @Input() busy = false;
  /** A press in a line of text. */
  @Input() quiet = false;
  /** Its name stands right beside it. */
  @Input() short = false;
  @Input() stopId = 'agent-stop';
  @Input() startId = 'agent-start-again';
  /** It was stopped or started. */
  @Output() switched = new EventEmitter<void>();

  private service = inject(DfStopAgentService);
  private last = inject(DfLastStopService);
  private asked = '';
  private reading = new Subscription();
  readonly stopped = signal('');

  get label(): string {
    return `${this.agent.active ? 'Stop agent' : 'Start again'} ${this.agent.name}`;
  }

  ngOnChanges(): void {
    const { id, active } = this.agent;
    // The list of agents is read again often; the stop only when it is new.
    const asked = active ? '' : id;
    if (asked === this.asked) return;
    this.asked = asked;
    this.reading.unsubscribe();
    this.stopped.set('');
    if (active) return;
    this.reading = this.last
      .words(this.agent)
      .pipe(untilDestroyed(this))
      .subscribe(words => this.stopped.set(words));
  }

  press(): void {
    if (this.busy) return;
    const { agent } = this;
    (agent.active ? this.service.stop(agent) : this.service.start(agent))
      .pipe(untilDestroyed(this))
      .subscribe(() => this.switched.emit());
  }
}

/** Where the agent runs, then which program it is. An agent on the internet
 *  needs an address it can open, so that is asked for right here. */
import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfServerAddressComponent } from 'src/app/shared/access/df-server-address.component';
import {
  FIRST_AT,
  MCP_CLIENTS,
  MCP_PLACES,
  McpClientId,
  McpPlace,
  clientName,
  fromInternet,
  ownModel,
  placeOf,
} from './mcp-client-choice';
import { isPublicAddress } from './mcp-effective';

@Component({
  selector: 'df-mcp-client-choice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatCheckboxModule,
    TranslocoPipe,
    DfServerAddressComponent,
  ],
  template: `
    <div
      class="df-segments"
      role="group"
      [attr.aria-label]="'mcpClient.label' | transloco">
      <button
        *ngFor="let one of places; trackBy: same"
        type="button"
        [attr.aria-pressed]="one === place"
        [attr.data-testid]="'mcp-place-' + one"
        (click)="setPlace(one)">
        {{ 'mcpClient.places.' + one | transloco }}
      </button>
    </div>
    <div
      *ngIf="programs.length"
      class="df-segments"
      role="group"
      [attr.aria-label]="'mcpClient.program' | transloco">
      <button
        *ngFor="let one of programs; trackBy: byId"
        type="button"
        [attr.aria-pressed]="one.id === client"
        [attr.data-testid]="'mcp-client-chip-' + one.id"
        (click)="pick(one.id)">
        {{ one.label }}
      </button>
    </div>
    <mat-checkbox
      *ngIf="asksModel"
      [checked]="modelHere"
      (change)="modelHereChange.emit($event.checked)"
      data-testid="mcp-model-here">
      {{ 'mcpClient.modelHere' | transloco }}
    </mat-checkbox>
    <div *ngIf="cannotReach" class="stop">
      <p data-testid="mcp-needs-public">
        <span
          >{{ 'mcpClient.needsPublic' | transloco: { client: name }
          }}<span class="df-square un" aria-hidden="true"></span
        ></span>
      </p>
      <df-server-address
        [settings]="true"
        [endpoint]="endpoint"></df-server-address>
      <p>
        {{ 'mcpClient.without' | transloco }}
        <button
          type="button"
          class="act"
          data-testid="mcp-use-local"
          (click)="setPlace('network')">
          {{ 'mcpClient.places.network' | transloco }}
        </button>
      </p>
    </div>
  `,
  styles: [
    `
      :host {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        justify-items: start;
        gap: var(--df-gap-item);
      }
      .df-segments {
        flex-wrap: wrap;
        max-width: 100%;
      }
      .stop {
        display: grid;
        gap: var(--df-gap-item);
        justify-self: stretch;
      }
      p {
        margin: 0;
      }
    `,
  ],
})
export class DfMcpClientChoiceComponent {
  @Input({ required: true }) client!: McpClientId;
  @Input() modelHere = false;
  /** The address others use for this server. */
  @Input({ required: true }) origin!: string;
  /** What has to answer there: "/mcp/claims". */
  @Input() endpoint = '';
  @Output() clientChange = new EventEmitter<McpClientId>();
  @Output() modelHereChange = new EventEmitter<boolean>();

  readonly places = MCP_PLACES;
  readonly same = (_: number, one: string): string => one;
  readonly byId = (_: number, one: { id: string }): string => one.id;

  get place(): McpPlace {
    return placeOf(this.client);
  }

  /** claude.ai and ChatGPT are one program each. */
  get programs() {
    return fromInternet(this.client)
      ? []
      : MCP_CLIENTS.filter(({ place }) => place === this.place);
  }

  get asksModel(): boolean {
    return ownModel(this.client);
  }

  get name(): string {
    return clientName(this.client);
  }

  get cannotReach(): boolean {
    return fromInternet(this.client) && !isPublicAddress(this.origin);
  }

  setPlace(place: McpPlace): void {
    if (place !== this.place) this.pick(FIRST_AT[place]);
  }

  pick(id: McpClientId): void {
    this.clientChange.emit(id);
  }
}

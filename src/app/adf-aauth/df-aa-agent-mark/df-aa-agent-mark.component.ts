import {
  ChangeDetectionStrategy,
  Component,
  HostBinding,
  Input,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfLogoComponent } from 'src/app/shared/components/df-logo/df-logo.component';

/** The id the built-in Playground agent signs with: aauth:playground@<issuer host>. */
export const PLAYGROUND_LOCAL_ID = 'aauth:playground';

function hostnameOf(url: string | null | undefined): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * True for this DreamFactory's own Playground agent: its id is
 * aauth:playground@<host of this DreamFactory's AAuth issuer>. The same
 * local id from any other provider is just another agent.
 */
export function isPlaygroundAgent(
  agentId: string | null | undefined,
  issuer: string | null | undefined
): boolean {
  const host = hostnameOf(issuer);
  return (
    !!host &&
    (agentId ?? '').trim().toLowerCase() === `${PLAYGROUND_LOCAL_ID}@${host}`
  );
}

/**
 * Sits after an agent's name: the DreamFactory mark for this DreamFactory's
 * own Playground agent, nothing for any other. Names are chosen by the
 * agents, so the mark goes by the id. Never an agent-supplied logo.
 */
@Component({
  selector: 'df-aa-agent-mark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, TranslocoPipe, DfLogoComponent],
  template: `<df-logo
    *ngIf="playground"
    [markOnly]="true"
    [title]="'aauth.servers.local' | transloco"
    data-testid="aa-agent-mark-gear"></df-logo>`,
  styles: [
    `
      :host {
        display: none;
        flex: none;
      }

      :host(.is-playground) {
        display: inline-flex;
      }

      df-logo {
        height: 12px;
      }
    `,
  ],
})
export class DfAaAgentMarkComponent {
  /** The agent's id (sub of its agent token), e.g. aauth:reports@agent.example. */
  @Input() agentId: string | null | undefined = null;
  /** This DreamFactory's AAuth issuer; identifies the Playground agent. */
  @Input() issuer: string | null | undefined = null;

  @HostBinding('attr.data-testid') readonly testId = 'aa-agent-mark';

  @HostBinding('class.is-playground') get playground(): boolean {
    return isPlaygroundAgent(this.agentId, this.issuer);
  }
}

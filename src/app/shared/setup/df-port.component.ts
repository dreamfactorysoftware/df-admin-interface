import {
  ChangeDetectionStrategy,
  Component,
  HostBinding,
  Input,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { PortState } from './setup.types';

/**
 * One network port. In place: a plug and a green light. To do: an empty socket
 * and an orange light. Idle: an empty socket, no light. The plug makes the
 * state readable without colour. Decorative; the parent names the state.
 */
@Component({
  selector: 'df-port',
  standalone: true,
  imports: [NgIf],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="lights"><i class="lk"></i><i class="ac"></i></span>
    <svg viewBox="0 0 28 22" aria-hidden="true">
      <path class="socket" d="M1 1h26v15h-5v3h-4v2h-8v-2h-4v-3h-5z" />
      <path *ngIf="state === 'ok'" class="plug" d="M5 4h18v9h-4v3h-10v-3h-4z" />
    </svg>
  `,
  styles: [
    `
      :host {
        display: inline-grid;
        gap: 4px;
        width: 28px;
      }
      .lights {
        display: flex;
        justify-content: space-between;
      }
      i {
        width: 9px;
        height: 4px;
        background: var(--df-led-off);
      }
      svg {
        display: block;
        width: 100%;
      }
      .socket {
        fill: none;
        stroke: var(--df-border-strong);
      }
      .plug {
        fill: var(--df-text);
      }
      :host([data-state='ok']) .lk {
        background: var(--df-led-on);
      }
      :host([data-state='ok'][data-warn]) i {
        background: var(--df-led-busy);
      }
      :host([data-state='open']) .lk {
        background: var(--df-led-open);
      }
      :host([data-state='open']) .socket {
        stroke: var(--df-text);
      }
      :host([data-state='idle']) {
        opacity: 0.45;
      }
    `,
  ],
})
export class DfPortComponent {
  @HostBinding('attr.data-state') @Input() state: PortState = 'idle';
  @Input() warn?: boolean;
  @HostBinding('attr.data-warn') get warnAttr() {
    return this.warn ? '' : null;
  }
}

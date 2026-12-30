import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  signal,
} from '@angular/core';
import { NgFor } from '@angular/common';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfLogoComponent } from '../df-logo/df-logo.component';

/** A piece of a value, and the callers (by index) who get a bar instead. */
interface Part {
  text: string;
  hidden: number[];
}
const AGENT = 1;
const STRANGER = 2;
const all = (text: string): Part[] => [{ text, hidden: [STRANGER] }];
const personal = (text: string): Part[] => [
  { text, hidden: [AGENT, STRANGER] },
];

/**
 * The left half of the signed-out pages: one record, and what of it each
 * caller gets back. Plays once and rests on the AI agent; pointing at a caller
 * shows its answer. An illustration, so hidden from assistive technology and
 * out of the tab order.
 */
@Component({
  selector: 'df-auth-panel',
  standalone: true,
  imports: [NgFor, TranslocoPipe, DfLogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <df-logo></df-logo>
    <div class="scene" aria-hidden="true">
      <div class="record">
        <span class="value" *ngFor="let value of record; index as row"
          ><span
            class="part"
            *ngFor="let part of value"
            [class.bar]="part.hidden.includes(caller())"
            [style.--row]="row"
            >{{ part.text }}</span
          ></span
        >
      </div>
      <ul>
        <li
          *ngFor="let key of callers; index as i"
          [class.on]="caller() === i"
          [class.refused]="key === 'stranger'"
          (mouseenter)="show(i)">
          <i class="led"></i>
          <span>{{ 'shell.panel.' + key | transloco }}</span>
          <span class="gets">{{
            'shell.panel.' + key + 'Gets' | transloco
          }}</span>
        </li>
      </ul>
    </div>
  `,
  styleUrls: ['./df-auth-panel.component.scss'],
})
export class DfAuthPanelComponent implements OnDestroy {
  readonly callers = ['app', 'agent', 'stranger'];
  readonly record: Part[][] = [
    personal('Ada Whitfield'),
    [...personal('March 12,'), ...all(' 1984')],
    [...personal('000-12-'), ...all('3456')],
    all('Type 2 diabetes'),
    all('Gold PPO'),
  ];
  readonly caller = signal(0);
  private timer = setTimeout(() => this.caller.set(AGENT), 1600);

  show(caller: number): void {
    this.ngOnDestroy();
    this.caller.set(caller);
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }
}

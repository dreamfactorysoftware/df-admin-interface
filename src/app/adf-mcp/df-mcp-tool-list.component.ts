/** The tools an agent is offered, what each costs in tokens, and one press to
 *  see what it answers. */
import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { ToolLine, aboutTokens } from './mcp-tool-words';

const FIRST = 6;
/** A longer list is looked through on the tab with its search. */
const MOST = 60;

@Component({
  selector: 'df-mcp-tool-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf],
  template: `
    <div class="top">
      <h2>{{ total === 1 ? '1 tool' : total + ' tools' }}</h2>
      <span *ngIf="lines.length">Description, in tokens</span>
    </div>
    <ul>
      <li
        *ngFor="let line of shown; trackBy: byName"
        [class.on]="line.name === tried"
        [attr.data-testid]="'mcp-tool-' + line.name">
        <span class="what">
          <code>{{ line.name }}</code>
          <span>{{ line.words }}</span>
        </span>
        <span class="tokens">{{ about(line.tokens) }}</span>
        <button
          *ngIf="canTry"
          type="button"
          class="act"
          [attr.aria-label]="
            (line.name === tried ? 'Try again: ' : 'Try ') + line.name
          "
          (click)="try.emit(line)">
          {{ line.name === tried ? 'Try again' : 'Try' }}
        </button>
      </li>
    </ul>
    <p *ngIf="note">{{ note }}</p>
    <button
      *ngIf="lines.length > first"
      type="button"
      class="act more"
      data-testid="mcp-tools-more"
      [attr.aria-expanded]="lines.length <= most ? all : null"
      (click)="more()">
      {{ all ? 'Fewer' : lines.length - first + ' more' }}
    </button>
  `,
  styleUrls: ['./df-mcp-tool-list.component.scss'],
})
export class DfMcpToolListComponent {
  @Input({ required: true }) lines: ToolLine[] = [];
  /** The number the rest of the page says too. */
  @Input({ required: true }) total = 0;
  /** The tool whose answer stands beside the list. */
  @Input() tried = '';
  @Input() canTry = true;
  @Input() note = '';
  @Output() try = new EventEmitter<ToolLine>();
  @Output() openTools = new EventEmitter<void>();

  readonly first = FIRST;
  readonly most = MOST;
  readonly about = aboutTokens;
  all = false;

  get shown(): ToolLine[] {
    if (this.all) return this.lines;
    const first = this.lines.slice(0, FIRST);
    const tried = this.lines.find(({ name }) => name === this.tried);
    return tried && !first.includes(tried) ? [...first, tried] : first;
  }

  more(): void {
    if (this.lines.length > MOST) this.openTools.emit();
    else this.all = !this.all;
  }

  readonly byName = (_: number, { name }: ToolLine): string => name;
}

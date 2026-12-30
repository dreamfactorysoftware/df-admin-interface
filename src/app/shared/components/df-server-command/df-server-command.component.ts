import { NgFor, NgIf } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfCopyComponent } from '../df-copy/df-copy.component';

/** Names in braces that the page can explain. */
const KNOWN = ['container', 'former_key', 'address', 'port', 'client_folder'];

const namesIn = (text: string): string[] =>
  KNOWN.filter(name => text.includes(`{${name}}`));

/**
 * A command to run on the server, with the word Copy, and what stands for each
 * name in braces, such as {container}. It wraps, so that nothing of it is out
 * of sight.
 *
 *   <df-server-command [command]="reset.command"></df-server-command>
 */
@Component({
  selector: 'df-server-command',
  standalone: true,
  imports: [NgFor, NgIf, TranslocoPipe, DfCopyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<pre class="df-code" data-testid="server-command">{{ text }}</pre>
    <df-copy
      [text]="text"
      [name]="'serverCommand.name' | transloco"
      testId="server-command-copy"></df-copy>
    <p *ngFor="let name of toSay" data-testid="server-command-fill">
      {{ 'serverCommand.fill.' + name | transloco: { name: '{' + name + '}' } }}
    </p>`,
  styles: [
    `
      :host {
        display: grid;
        gap: var(--df-gap-control);
        justify-items: start;
      }
      pre {
        box-sizing: border-box;
        width: 100%;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      p {
        margin: 0;
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfServerCommandComponent {
  text = '';
  private fill: string[] = [];

  /** Several commands are run one after the other, a line each. */
  @Input({ required: true }) set command(command: string | string[]) {
    this.text = [command].flat().join('\n');
    this.fill = namesIn(this.text);
  }
  /** Commands that stand above this one: their names are explained there. */
  @Input() after = '';

  get toSay(): string[] {
    const said = namesIn(this.after);
    return this.fill.filter(name => !said.includes(name));
  }
}

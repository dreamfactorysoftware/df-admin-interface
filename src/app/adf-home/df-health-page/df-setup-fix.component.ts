import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfServerCommandComponent } from '../../shared/components/df-server-command/df-server-command.component';
import type { SetupFix } from '../df-home-health/df-api-health.service';
import { stepsOf } from '../df-home-health/setup-words';

/** What to do about one part of the setup: the commands for this kind of
 *  installation, and asking the server again. */
@Component({
  selector: 'df-setup-fix',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    TranslocoPipe,
    DfServerCommandComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p *ngFor="let note of notes" data-testid="setup-note">{{ note }}</p>
    <ol>
      <li *ngFor="let step of steps">
        <p>{{ step.text | transloco }}</p>
        <df-server-command
          [command]="step.commands"
          [after]="step.after"></df-server-command>
      </li>
    </ol>
    <div class="after">
      <button
        *ngIf="confirms"
        mat-stroked-button
        type="button"
        data-testid="setup-confirm"
        [attr.aria-disabled]="busy || null"
        (click)="busy || confirm.emit()">
        {{ 'home.health.setup.saved' | transloco }}
      </button>
      <button
        type="button"
        class="act"
        data-testid="setup-again"
        [attr.aria-disabled]="busy || null"
        (click)="busy || again.emit()">
        {{ (busy ? 'home.health.running' : 'home.health.again') | transloco }}
      </button>
      <span role="status" data-testid="setup-said">{{ busy ? '' : said }}</span>
    </div>
  `,
  styles: [
    `
      :host {
        display: grid;
        gap: var(--df-gap-item);
        max-width: var(--df-measure);
        padding-bottom: var(--df-gap-item);
      }
      p {
        margin: 0;
      }
      ol {
        display: grid;
        gap: var(--df-gap-item);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: grid;
        gap: var(--df-gap-control);
      }
      .after {
        display: flex;
        flex-wrap: wrap;
        gap: var(--df-gap-control) var(--df-gap-item);
        align-items: center;
      }
    `,
  ],
})
export class DfSetupFixComponent {
  steps: ReturnType<typeof stepsOf> = [];
  confirms = false;

  @Input({ required: true }) set fix(fix: SetupFix) {
    this.steps = stepsOf(fix);
    this.confirms = fix.confirm === 'app_key_saved';
  }
  @Input() notes: string[] = [];
  /** The server is asked. */
  @Input() busy = false;
  /** What asking it again brought. */
  @Input() said = '';
  @Output() again = new EventEmitter<void>();
  /** Somebody says that the app key is saved elsewhere. */
  @Output() confirm = new EventEmitter<void>();
}

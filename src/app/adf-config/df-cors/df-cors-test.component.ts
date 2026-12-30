import { Clipboard } from '@angular/cdk/clipboard';
import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfServerAddressComponent } from 'src/app/shared/access/df-server-address.component';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { DfWebKeyStepsComponent } from 'src/app/shared/access/df-web-key-steps.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { CorsConfigData } from '../../shared/types/config';
import {
  CorsTest,
  canTestHere,
  corsTest,
  preflightCommand,
  preflightHere,
} from './cors-test';

/** Whether a saved entry works: asked by this browser where it can, else as a
 *  command that asks the same from anywhere. */
@Component({
  selector: 'df-cors-test',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    MatButtonModule,
    TranslocoPipe,
    DfDisclosureComponent,
    DfServerAddressComponent,
    DfWebKeyStepsComponent,
  ],
  template: `
    <section *ngIf="test as t" class="df-section" data-testid="cors-test">
      <h2>{{ 'cors.test.title' | transloco }}</h2>
      <div class="line" *ngIf="here && result() !== 'none'; else command">
        <span role="status"
          >{{ 'cors.test.' + result() | transloco: t
          }}<i
            *ngIf="light() !== 'idle'"
            class="df-square"
            aria-hidden="true"
            [attr.data-st]="light()"></i
        ></span>
        <button
          mat-stroked-button
          type="button"
          data-testid="cors-test-run"
          [attr.aria-disabled]="result() === 'running' || null"
          (click)="run(t)">
          {{ 'cors.test.run' | transloco }}
        </button>
      </div>
      <ng-template #command>
        <div class="line">
          <span role="status"
            ><span data-testid="cors-test-says">{{
              (t.takesKeys ? 'cors.test.allowed' : 'cors.test.noKey')
                | transloco: t
            }}</span
            ><i *ngIf="!t.takesKeys" class="df-square no" aria-hidden="true"></i
          ></span>
        </div>
        <df-disclosure
          *ngIf="t.takesKeys"
          [title]="'cors.test.command' | transloco">
          <div class="command">
            <pre class="df-code" data-testid="cors-test-command">{{
              commandFor(t)
            }}</pre>
            <button mat-stroked-button type="button" (click)="copy(t)">
              {{
                (copied() === 'yes'
                  ? 'giveAccess.copied'
                  : 'giveAccess.texts.copy.curl'
                ) | transloco
              }}
            </button>
            <span *ngIf="copied() === 'failed'" role="alert">{{
              'giveAccess.texts.failed' | transloco
            }}</span>
            <p>
              {{ 'cors.test.expect' | transloco }}
              <code data-testid="cors-test-expect">{{ expected(t) }}</code>
            </p>
            <df-server-address></df-server-address>
          </div>
        </df-disclosure>
      </ng-template>
      <!-- As the web page tab says it, where a key is handed over. -->
      <div *ngIf="t.takesKeys" data-testid="cors-sign-in">
        <df-web-key-steps></df-web-key-steps>
        <ng-container *ngIf="t.missing">{{
          'cors.test.signIn' | transloco: t
        }}</ng-container>
      </div>
    </section>
  `,
  styles: [
    `
      section {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        justify-items: start;
        gap: var(--df-gap-item);
        max-width: var(--df-measure);
      }
      h2,
      p {
        margin: 0;
      }
      .command {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        justify-items: start;
        gap: var(--df-gap-item);
      }
      df-disclosure,
      df-server-address,
      .df-code {
        box-sizing: border-box;
        width: 100%;
      }
      .df-code {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-item);
      }
      .line [role='status'] {
        flex: 0 1 auto;
      }
    `,
  ],
})
export class DfCorsTestComponent {
  /** As it was saved. */
  @Input({ required: true }) set entry(entry: CorsConfigData) {
    this.test = corsTest(entry);
    this.here = canTestHere(entry);
    this.result.set('ready');
  }
  test: CorsTest | null = null;
  here = false;

  private clipboard = inject(Clipboard);
  private server = inject(DfServerAddressService);
  /** `none`: the browser gave no answer, so the command is shown. */
  readonly result = signal<'ready' | 'running' | 'passed' | 'stopped' | 'none'>(
    'ready'
  );
  readonly copied = signal<'yes' | 'failed' | null>(null);

  light(): string {
    const result = this.result();
    return result === 'passed' ? 'ok' : result === 'stopped' ? 'open' : 'idle';
  }

  async run(test: CorsTest): Promise<void> {
    if (this.result() === 'running') return;
    this.result.set('running');
    const passed = await preflightHere(test);
    this.result.set(passed === null ? 'none' : passed ? 'passed' : 'stopped');
  }

  commandFor(test: CorsTest): string {
    return preflightCommand(test, this.server.origin());
  }

  /** The line without which a browser stops. */
  expected(test: CorsTest): string {
    return `Access-Control-Allow-Origin: ${test.allowed}`;
  }

  copy(test: CorsTest): void {
    this.copied.set(
      this.clipboard.copy(this.commandFor(test)) ? 'yes' : 'failed'
    );
  }
}

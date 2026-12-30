import { HttpClient } from '@angular/common/http';
import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { Subscription } from 'rxjs';
import { DfServerCommandComponent } from 'src/app/shared/components/df-server-command/df-server-command.component';
import { URLS } from 'src/app/shared/constants/urls';
import { Driver, ServiceType } from 'src/app/shared/types/service';
import { silent } from 'src/app/shared/utilities/http-contexts';

interface Step {
  do: string;
  commands: string[];
  url?: string;
  /** The commands above it, whose names in braces are explained there. */
  after: string;
}

/** The commands in their order; those with the same sentence are one step. */
function stepsOf(driver: Driver | null): Step[] {
  const steps: Step[] = [];
  let after = '';
  for (const { do: what, command, url } of driver?.fix?.commands ?? []) {
    const last = steps[steps.length - 1];
    if (command && last?.do === what && !last.url) last.commands.push(command);
    else {
      steps.push({ do: what, url, commands: command ? [command] : [], after });
    }
    if (command) after += `${command}\n`;
  }
  return steps;
}

/**
 * In place of the fields of a connection whose driver the server lacks: how to
 * install it, and asking the server again.
 */
@Component({
  selector: 'df-driver-missing',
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
    <p data-testid="driver-missing">
      {{
        (driver()?.needs
          ? 'services.driver.missing'
          : 'services.driver.missingPlain'
        ) | transloco: { type: label, needs: driver()?.needs }
      }}<i class="df-square no" aria-hidden="true"></i>
    </p>
    <ng-container *ngIf="driver()?.fix as fix; else ask">
      <ng-container *ngIf="steps().length; else maker">
        <p>{{ 'services.driver.steps' | transloco }}</p>
        <ol>
          <li *ngFor="let step of steps(); trackBy: byStep">
            <p>
              {{ 'services.driver.do.' + step.do | transloco }}
              <a
                *ngIf="step.url as url"
                class="df-link"
                target="_blank"
                rel="noopener noreferrer"
                [href]="url"
                >{{ url }}</a
              >
            </p>
            <df-server-command
              *ngIf="step.commands.length"
              [command]="step.commands"
              [after]="step.after"></df-server-command>
          </li>
        </ol>
      </ng-container>
      <ng-template #maker>
        <p data-testid="driver-maker">
          {{
            'services.driver.maker'
              | transloco
                : {
                    needs: driver()?.needs,
                    where:
                      'services.driver.where.' + (fix.installation ?? 'server')
                      | transloco,
                  }
          }}
        </p>
      </ng-template>
      <p *ngIf="fix.untilRebuild">
        {{ 'services.driver.rebuild' | transloco }}
      </p>
    </ng-container>
    <ng-template #ask>
      <p *ngIf="!busy()">{{ 'services.driver.ask' | transloco }}</p>
    </ng-template>
    <div class="after">
      <button
        mat-flat-button
        color="primary"
        type="button"
        data-testid="driver-again"
        [attr.aria-disabled]="busy() || null"
        (click)="busy() || read(true)">
        {{
          (busy() ? 'services.driver.checking' : 'services.driver.again')
            | transloco
        }}
      </button>
      <span role="status" data-testid="driver-said">{{
        said() ? (said() | transloco) : ''
      }}</span>
    </div>
  `,
  styles: [
    `
      :host {
        display: grid;
        gap: var(--df-gap-item);
        max-width: var(--df-measure);
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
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
        align-items: center;
        gap: var(--df-gap-control) var(--df-gap-item);
      }
    `,
  ],
})
export class DfDriverMissingComponent implements OnChanges, OnDestroy {
  /** Name of the type, such as "oracle". */
  @Input({ required: true }) type = '';
  @Input() label = '';
  /** The server has it now. */
  @Output() loaded = new EventEmitter<Driver>();

  private http = inject(HttpClient);
  private request?: Subscription;
  readonly driver = signal<Driver | null>(null);
  readonly steps = signal<Step[]>([]);
  readonly busy = signal(false);
  readonly said = signal('');

  byStep = (index: number) => index;

  ngOnChanges(): void {
    this.driver.set(null);
    this.steps.set([]);
    this.said.set('');
    this.read(false);
  }

  /** `again`: somebody asked for it and is told what it brought. */
  read(again: boolean): void {
    this.request?.unsubscribe();
    this.busy.set(true);
    this.said.set('');
    this.request = this.http
      .get<ServiceType>(`${URLS.SERVICE_TYPE}/${this.type}`, {
        context: silent(),
      })
      .subscribe({
        next: ({ driver }) => {
          this.busy.set(false);
          if (driver?.loaded) {
            this.loaded.emit(driver);
            return;
          }
          this.driver.set(driver ?? null);
          this.steps.set(stepsOf(driver ?? null));
          if (again) this.said.set('services.driver.still');
        },
        error: () => {
          this.busy.set(false);
          if (again) this.said.set('services.driver.failed');
        },
      });
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }
}

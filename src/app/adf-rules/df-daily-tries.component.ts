import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfServerSettingsService } from '../shared/services/df-server-settings.service';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { normalizeError } from '../shared/utilities/app-error';

const SETTING = 'daily_tries';
const AT = '06:00';

/** The last line below the table: whether the server tries by itself, every
 *  day, that each caller gets what it may have and nothing else. */
@Component({
  selector: 'df-daily-tries',
  standalone: true,
  imports: [NgIf, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p *ngIf="time() as now" data-testid="rules-daily">
      <ng-container *ngIf="now === 'off'; else on">
        <button
          type="button"
          class="act"
          [attr.aria-disabled]="busy() || null"
          (click)="set(at)">
          {{ 'rules.daily.turnOn' | transloco: { at } }}
        </button>
      </ng-container>
      <ng-template #on>
        <span class="on">{{ 'rules.daily.on' | transloco: { at: now } }}</span>
        <button
          type="button"
          class="act"
          [attr.aria-disabled]="busy() || null"
          (click)="set('off')">
          {{ 'rules.daily.turnOff' | transloco }}
        </button>
      </ng-template>
      <span *ngIf="wrong() as text" class="wrong" role="alert">{{
        text | transloco
      }}</span>
    </p>
  `,
  styles: [
    `
      p {
        margin: var(--df-gap-word) 0 0;
        color: var(--df-text-2);
        font: var(--df-type-note);
      }

      .on {
        margin-right: var(--df-gap-item);
      }
      .wrong {
        margin-left: var(--df-gap-item);
        color: var(--df-danger);
      }
    `,
  ],
})
export class DfDailyTriesComponent {
  private settings = inject(DfServerSettingsService);
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$
  );
  private mayChange = toSignal(this.settings.canOpen$, { initialValue: false });

  readonly at = AT;
  readonly busy = signal(false);
  readonly wrong = signal('');
  /** `off` or when; empty where the server cannot, or for somebody who may not
   *  change it. */
  readonly time = computed(() => {
    const rules = this.environment()?.platform?.rules;
    return rules?.tries && this.mayChange() ? (rules.dailyTries ?? 'off') : '';
  });

  set(value: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.wrong.set('');
    this.settings.update(SETTING, value).subscribe({
      next: () => this.busy.set(false),
      error: error => {
        this.busy.set(false);
        this.wrong.set(normalizeError(error).message);
      },
    });
  }
}

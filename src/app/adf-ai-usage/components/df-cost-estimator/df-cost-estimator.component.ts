import { DecimalPipe, NgFor } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ProviderRates } from '../../types/usage';
import { estimateCost, formatUSD } from '../../utils/cost';
import { UsageBarRow } from '../df-usage-bars/df-usage-bars.component';

type RateField = 'inputPer1k' | 'outputPer1k';
/** Null while a field is empty. It counts as zero, but stays empty. */
type EditableRates = Record<RateField, number | null>;

interface ProviderCost {
  provider: string;
  label: string;
  input: number;
  output: number;
  rates: EditableRates;
  logged: string;
  cost: string;
}

/** The same traffic at other prices. Nothing here is saved. */
@Component({
  selector: 'df-cost-estimator',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, FormsModule, NgFor],
  template: `
    <p>Edit a price to reprice the traffic above. Nothing is saved.</p>
    <div class="cost">
      <table class="df-table">
        <thead>
          <tr>
            <th scope="col">Provider</th>
            <th scope="col">Input tokens</th>
            <th scope="col">$ per 1K input</th>
            <th scope="col">Output tokens</th>
            <th scope="col">$ per 1K output</th>
            <th scope="col">Logged cost</th>
            <th scope="col">At these prices</th>
          </tr>
        </thead>
        <tbody>
          <tr *ngFor="let row of view; trackBy: trackRow">
            <th scope="row" class="df-name">{{ row.label }}</th>
            <td>{{ row.input | number }}</td>
            <td>
              <input
                class="df-input"
                type="number"
                step="0.0001"
                min="0"
                [attr.aria-label]="row.label + ', $ per 1K input tokens'"
                [ngModel]="row.rates.inputPer1k"
                (ngModelChange)="
                  updateRate(row.provider, 'inputPer1k', $event)
                " />
            </td>
            <td>{{ row.output | number }}</td>
            <td>
              <input
                class="df-input"
                type="number"
                step="0.0001"
                min="0"
                [attr.aria-label]="row.label + ', $ per 1K output tokens'"
                [ngModel]="row.rates.outputPer1k"
                (ngModelChange)="
                  updateRate(row.provider, 'outputPer1k', $event)
                " />
            </td>
            <td>{{ row.logged }}</td>
            <td>{{ row.cost }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colspan="5">Total</th>
            <td>{{ totalLogged }}</td>
            <td>{{ totalCost }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  `,
  styleUrls: ['./df-cost-estimator.component.scss'],
})
export class DfCostEstimatorComponent implements OnChanges {
  /** Usage per provider. */
  @Input({ required: true }) rows: UsageBarRow[] = [];
  /** Starting prices per provider, as the server lists them. */
  @Input() defaultRates: Record<string, ProviderRates> = {};

  view: ProviderCost[] = [];
  totalLogged = '';
  totalCost = '';
  private customRates = new Map<string, EditableRates>();

  ngOnChanges(): void {
    this.rebuild();
  }

  updateRate(provider: string, field: RateField, value: number | null): void {
    this.customRates.set(provider, {
      ...this.ratesOf(provider),
      [field]: value,
    });
    this.rebuild();
  }

  trackRow(_: number, row: ProviderCost): string {
    return row.provider;
  }

  private ratesOf(provider: string): EditableRates {
    return (
      this.customRates.get(provider) ??
      this.defaultRates[provider] ?? { inputPer1k: 0, outputPer1k: 0 }
    );
  }

  private rebuild(): void {
    let logged = 0;
    let total = 0;
    this.view = this.rows.map(r => {
      const rates = this.ratesOf(r.key);
      const input = r.input ?? 0;
      const output = r.output ?? 0;
      const cost = estimateCost(input, output, {
        provider: r.key,
        inputPer1k: rates.inputPer1k ?? 0,
        outputPer1k: rates.outputPer1k ?? 0,
      });
      logged += r.costUsd ?? 0;
      total += cost;
      return {
        provider: r.key,
        label: r.label,
        input,
        output,
        rates,
        logged: formatUSD(r.costUsd ?? 0),
        cost: formatUSD(cost),
      };
    });
    this.totalLogged = formatUSD(logged);
    this.totalCost = formatUSD(total);
  }
}

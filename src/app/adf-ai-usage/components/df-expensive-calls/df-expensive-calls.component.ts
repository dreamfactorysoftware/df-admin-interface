import { DatePipe, NgFor } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
} from '@angular/core';
import { formatUSD } from '../../utils/cost';

export interface ExpensiveCallRow {
  id: number;
  provider: string;
  model: string;
  resource: string;
  userLabel: string;
  appLabel: string;
  serviceLabel: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  status: string;
  createdAt: string;
}

interface ViewRow {
  call: ExpensiveCallRow;
  input: string;
  output: string;
  latency: string;
  cost: string;
  ok: boolean;
  status: string;
}

const COUNT = new Intl.NumberFormat('en-US');
const STATUS: Record<string, string> = {
  success: 'Done',
  error: 'Failed',
  partial: 'Cut off',
};

/** Single calls, so one outlier does not hide in an average. */
@Component({
  selector: 'df-expensive-calls',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, NgFor],
  template: `
    <div class="exp">
      <table class="exp__table">
        <thead>
          <tr>
            <th scope="col">Model</th>
            <th scope="col">Cost</th>
            <th scope="col" class="wide">Input tokens</th>
            <th scope="col" class="wide">Output tokens</th>
            <th scope="col" class="wide">Latency</th>
            <th scope="col" class="exp__text">User</th>
            <th scope="col" class="exp__text wide">App</th>
            <th scope="col" class="exp__text wide">Connection</th>
            <th scope="col" class="exp__text">Status</th>
            <th scope="col" class="exp__text">Time</th>
          </tr>
        </thead>
        <tbody>
          <tr *ngFor="let v of rows; trackBy: trackRow">
            <th scope="row">
              {{ v.call.model }}
              <span class="exp__provider">{{ v.call.provider }}</span>
            </th>
            <td>{{ v.cost }}</td>
            <td class="wide">{{ v.input }}</td>
            <td class="wide">{{ v.output }}</td>
            <td class="wide">{{ v.latency }}</td>
            <td class="exp__text">{{ v.call.userLabel }}</td>
            <td class="exp__text wide">{{ v.call.appLabel }}</td>
            <td class="exp__text wide">{{ v.call.serviceLabel }}</td>
            <td class="exp__text">
              <span
                class="port"
                aria-hidden="true"
                [attr.data-st]="v.ok ? 'ok' : 'open'"
                ><i class="lk"></i><i class="ac"></i
              ></span>
              {{ v.status }}
            </td>
            <td class="exp__text">
              {{ v.call.createdAt | date: 'MMM d, y, HH:mm' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  `,
  styleUrls: ['./df-expensive-calls.component.scss'],
})
export class DfExpensiveCallsComponent implements OnChanges {
  @Input() data: ExpensiveCallRow[] = [];

  rows: ViewRow[] = [];

  ngOnChanges(): void {
    this.rows = this.data.map(call => ({
      call,
      input: COUNT.format(call.inputTokens),
      output: COUNT.format(call.outputTokens),
      latency:
        call.latencyMs < 1000
          ? `${call.latencyMs} ms`
          : `${(call.latencyMs / 1000).toFixed(1)} s`,
      cost: formatUSD(call.costUsd),
      ok: call.status === 'success',
      status: STATUS[call.status] ?? call.status,
    }));
  }

  trackRow(_: number, v: ViewRow): number {
    return v.call.id;
  }
}

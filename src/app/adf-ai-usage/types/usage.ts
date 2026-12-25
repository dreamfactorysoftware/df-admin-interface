export type TimeRange = '24h' | '7d' | '30d' | 'all';

/** Provider rate sheet for cost estimation. Costs are per 1k tokens. */
export interface ProviderRates {
  provider: string;
  inputPer1k: number;
  outputPer1k: number;
}

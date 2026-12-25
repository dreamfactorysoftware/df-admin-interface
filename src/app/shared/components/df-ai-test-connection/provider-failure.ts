export interface ProviderFailure {
  /** What happened and what to do next. */
  text: string;
  /** The provider's own words, when `text` does not already carry them. */
  detail: string | null;
}

const CASES: Array<[RegExp, string]> = [
  [
    /curl error (6|7|28)\b|timed out|could not resolve|failed to connect/i,
    'The provider did not answer. Check the base URL and that it is running.',
  ],
  [
    /\b401\b|unauthori[sz]ed|(invalid|incorrect)[^.]*key/i,
    'The provider did not accept the API key.',
  ],
];

/** Turns the raw message of a failed provider call into a sentence. */
export function explainProviderFailure(message?: string): ProviderFailure {
  if (!message) {
    return { text: 'The provider refused the request.', detail: null };
  }
  const known = CASES.find(([pattern]) => pattern.test(message));
  return known
    ? { text: known[1], detail: message }
    : { text: message, detail: null };
}

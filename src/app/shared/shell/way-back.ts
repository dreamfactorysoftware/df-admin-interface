import { isWithin } from './everything-map';

/** A page that was left: its whole address, so that filters and tabs come back
 *  with it, and what it was called. */
export interface Step {
  url: string;
  label: string;
}

const pathOf = (url: string) => url.split(/[?#]/)[0];

/**
 * The pages one came through, for the one way back on top of a page. Going up,
 * going back and going to a page that was already passed never make it longer,
 * so two pages cannot lead back to each other.
 */
export class WayBack {
  private steps: Step[] = [];

  /** The page to go back to. Null: only the one above is known. */
  get last(): Step | null {
    return this.steps[this.steps.length - 1] ?? null;
  }

  /** `from` is null when the page left is nothing to go back to. */
  went(from: Step | null, to: string, how: { back?: boolean } = {}): void {
    const path = pathOf(to);
    if (from && pathOf(from.url) === path) return;
    const passed = this.steps.findIndex(({ url }) => pathOf(url) === path);
    if (passed >= 0) this.steps.length = passed;
    // Back in the browser to a page that is not known here.
    else if (how.back) this.steps = [];
    else if (from && !isWithin(pathOf(from.url), path)) this.steps.push(from);
  }

  /** On one of the four words everything begins again. */
  clear(): void {
    this.steps = [];
  }
}

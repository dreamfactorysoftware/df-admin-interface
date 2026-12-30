import type { Say } from './say';
import type { Runs } from './rules.types';

/** Lines of a role about procedures and functions. */
export const RUNS = /^\/?_(proc|func)\//i;

/** What such lines give: all of one kind, or as many as they name. */
export function runsIn(components: readonly string[]): Runs {
  const every = (kind: string) =>
    components.some(one =>
      new RegExp(`^/?_${kind}/\\*?/?$`, 'i').test(one.trim())
    );
  const [procedures, functions] = [every('proc'), every('func')];
  if (procedures && functions) return 'both';
  if (procedures) return 'procedures';
  if (functions) return 'functions';
  return new Set(
    components
      .filter(one => RUNS.test(one))
      .map(one => one.replace(/^\/|\/\*?$/g, '').toLowerCase())
  ).size;
}

/** Of several APIs together. */
export function runsTogether(all: readonly Runs[]): Runs {
  const some = all.filter(Boolean);
  if (some.length < 2) return some[0] ?? 0;
  // All of one API are not all there are.
  return some.reduce<Runs>(
    (sum, one) =>
      typeof sum === 'number' && typeof one === 'number' ? sum + one : 'some',
    0
  );
}

/** "runs 2 procedures", "runs every procedure". `many`: several do it. */
export const runsText = (runs: Runs, say: Say, many = false): string => {
  const key = `rules.runs.${many ? 'readers' : 'reader'}`;
  return typeof runs === 'number'
    ? say.text(`${key}.n`, { n: runs }, runs)
    : say.text(`${key}.${runs}`);
};

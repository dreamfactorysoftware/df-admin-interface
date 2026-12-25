/** The fixed verticals, in the order the rail lists them. Labels are i18n. */
const VERTICALS = [
  'healthcare',
  'payments',
  'banking',
  'government',
  'privacy',
  'general',
];

/** Sort position of a vertical; unknown verticals go last, in order seen. */
export function verticalOrder(id: string): number {
  const i = VERTICALS.indexOf(id);
  return i < 0 ? VERTICALS.length : i;
}

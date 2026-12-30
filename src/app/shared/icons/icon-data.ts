// Outline drawings on a 24 grid; the line is set in styles/_base.scss.
// From Lucide, https://lucide.dev, ISC License, (c) Lucide Contributors; portions (c) Cole Bemis (Feather, MIT).

/** The six drawings of the interface. Everything else is said by its word. */
export const DRAWINGS: Readonly<Record<string, string>> = {
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  expand_more: '<path d="m6 9 6 6 6-6"/>',
  chevron_right: '<path d="m9 18 6-6-6-6"/>',
  more_vert:
    '<g fill="currentColor" stroke="none"><circle fill="currentColor" cx="12" cy="12" r="1.7"/><circle fill="currentColor" cx="12" cy="5" r="1.7"/><circle fill="currentColor" cx="12" cy="19" r="1.7"/></g>',
};

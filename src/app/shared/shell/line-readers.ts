import type { Observable } from 'rxjs';
import type { PaletteEntry } from './palette/palette-index';

/** What a reader made of the text in the line. */
export interface Reading {
  /** Key of what it was read as: "A rule", "A key". */
  as: string;
  /** The words it understood, each with what it took it for. */
  words: Array<{ text: string; as: string }>;
  /** Words it did not understand; the panel names them. */
  unknown: string[];
  /** What one can do with it. A line opens something, it changes nothing. */
  entries: PaletteEntry[];
  /** Where the form by hand is, filled with what was understood. */
  form?: { path: string; query?: Record<string, string> };
  /** What it is can be seen, the rest is still being read. */
  pending?: boolean;
}

/** Loaded once its text shows up. Runs inside Angular's injection context, so
 *  it may `inject()`. */
export interface Reader {
  /** Null: this is nothing for it after all. */
  read(text: string): Observable<Reading | null>;
}

export interface LineReader {
  id: 'key' | 'filter' | 'request';
  /** Asked on every key stroke: a pattern, nothing that is read or sent. */
  wants(text: string): boolean;
  load(): Promise<Reader>;
}

/** In this order when several want a text; the search comes last and always. */
export const LINE_READERS: readonly LineReader[] = [
  {
    id: 'key',
    // A key, a call with one, a request number, an address, a status code.
    wants: text =>
      /(?:^|[\s"'=:])[0-9a-f]{32,}\b/i.test(text) ||
      /^\s*(?:\$\s*)?curl\s/i.test(text) ||
      /\b(?:4\d\d|5\d\d)\b/.test(text) ||
      /\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(text) ||
      /\b[0-9a-f]{8}-[0-9a-f-]{12,}\b/i.test(text),
    load: () => import('src/app/adf-stop/line/read-key').then(m => m.readKey),
  },
  {
    id: 'filter',
    wants: text => text.trim().length > 1 && !text.includes('\n'),
    load: () =>
      import('src/app/adf-rules/line/read-filter').then(m => m.readFilter),
  },
  {
    id: 'request',
    wants: text =>
      text.includes('\n') ||
      /\b[a-z][\w+.-]*:\/\/\S+/i.test(text) ||
      text.trim().split(/\s+/).length > 2,
    load: () =>
      import('src/app/adf-draft/line/read-request').then(m => m.readRequest),
  },
];

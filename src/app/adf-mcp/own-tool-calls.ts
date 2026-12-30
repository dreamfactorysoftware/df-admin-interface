/**
 * Tool calls made on these pages to try something. Their number says so, and
 * counts together with the mark of the server (see console-mark.ts). For a
 * server without marks the numbers are kept here.
 */
export const TRACE_HEADER = 'X-DreamFactory-Trace-Id';

const STORE = 'ownToolCalls';
const KEEP = 200;

function read(): string[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(all) ? all.map(String) : [];
  } catch {
    return [];
  }
}

/** The request log knows a test by this, whichever browser sent it. */
const TEST = 'console-';

/** The sample rows on the Connect tab, which nobody asked for by hand. */
const PREVIEW = `${TEST}preview-`;

export const isPreviewId = (id: string | null): boolean =>
  !!id?.startsWith(PREVIEW);

export const isTestId = (id: string | null): boolean => !!id?.startsWith(TEST);

/** A number for one test, remembered. At most 36 characters are kept. */
export function ownToolCall(preview = false): string {
  // randomUUID is missing on pages without https.
  const id =
    (preview ? PREVIEW : TEST) +
    Array.from(
      crypto.getRandomValues(new Uint8Array(preview ? 10 : 14)),
      byte => byte.toString(16).padStart(2, '0')
    ).join('');
  try {
    localStorage.setItem(STORE, JSON.stringify([...read(), id].slice(-KEEP)));
  } catch {
    // Without storage the test shows like any other call.
  }
  return id;
}

export const ownToolCalls = (): ReadonlySet<string> => new Set(read());

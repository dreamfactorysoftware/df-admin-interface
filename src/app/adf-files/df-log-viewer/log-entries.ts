import type { CallLog } from 'src/app/shared/calls/calls.types';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';

export type LogGroup = 'error' | 'warning' | 'info';

export interface LogEntry {
  /** Place in the file, so an entry keeps its row while the log grows. */
  id: number;
  at: Date | null;
  level: string;
  group: LogGroup;
  message: string;
  /** Context and stack trace. */
  details: string;
}

const HEAD =
  /^\[(\d{4}-\d\d-\d\d[ T][\d:.]+(?:Z|[+-]\d\d:?\d\d)?)\] \w+\.(\w+): ?/;
const ERRORS = ['EMERGENCY', 'ALERT', 'CRITICAL', 'ERROR'];

/** "Error", and what it counts as. */
function levelOf(name: string): Pick<LogEntry, 'level' | 'group'> {
  const level = name.toUpperCase();
  return {
    level: level.slice(0, 1) + level.slice(1).toLowerCase(),
    group: ERRORS.includes(level)
      ? 'error'
      : level === 'WARNING'
        ? 'warning'
        : 'info',
  };
}

/** What one call wrote, in the order it was written. */
export const entriesOf = ({ lines }: CallLog): LogEntry[] =>
  lines.map(({ at, level, message }, id) => {
    const [first, ...rest] = message.trim().split(/\r?\n/);
    return {
      id,
      at,
      ...levelOf(level),
      message: first,
      details: rest.join('\n').trim(),
    };
  });

/** The entries of an application log, newest first. Any other file gives []. */
export function parseLog(text: string | null | undefined): LogEntry[] {
  const entries: Array<LogEntry & { lines: string[] }> = [];
  for (const line of (text ?? '').split(/\r?\n/)) {
    const head = HEAD.exec(line);
    if (head) {
      entries.push({
        id: entries.length,
        at: parseDfDate(head[1]),
        ...levelOf(head[2]),
        message: '',
        details: '',
        lines: [line.slice(head[0].length)],
      });
    } else {
      entries[entries.length - 1]?.lines.push(line);
    }
  }
  return entries
    .map(({ lines, ...entry }) => {
      // The context is JSON at the end of the first line.
      const at = lines[0].search(/ \{"/);
      return {
        ...entry,
        message: (at < 0 ? lines[0] : lines[0].slice(0, at)).trim(),
        details: [at < 0 ? '' : lines[0].slice(at), ...lines.slice(1)]
          .join('\n')
          .trim(),
      };
    })
    .reverse();
}

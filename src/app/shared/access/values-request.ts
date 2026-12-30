import {
  ColumnRef,
  Links,
  RealValues,
  Values,
  ValuesCaller,
  ValuesChange,
  ValuesRequest,
} from './real-values';

/** A text as the server sent it, or a key with what goes into it. */
export interface Note {
  text?: string;
  key?: string;
  params?: Record<string, unknown>;
}

/** What somebody chose in the dialog so far. */
export interface Choice {
  /** The caller as a whole; null for a column. */
  general: Values | null;
  /** Somebody chose the side, so single columns no longer differ from it. */
  whole?: boolean;
  /** Column id, or for a column the id of a caller -> its box. */
  picks: ReadonlyMap<string, Values>;
  links: Links | null;
  /** A column masked for keys made later and scripts too. */
  newKeys?: boolean;
}

/** The request for one caller; null when nothing is asked for. */
export function callerRequest(
  caller: ValuesCaller,
  { general, whole: chosen, picks, links }: Choice,
  refs: Map<string, ColumnRef>
): ValuesRequest | null {
  const whole =
    general !== caller.values ||
    caller.exceptRestricted ||
    (chosen &&
      (caller.exceptions ?? []).some(
        ({ values, forLink }) => values !== caller.values && !forLink
      ));
  const columns = [...picks].flatMap(([id, values]) => {
    const ref = refs.get(id);
    return ref ? [{ ...ref, values }] : [];
  });
  if (!whole && !columns.length) return null;
  const change: ValuesChange = {
    kind: caller.kind,
    id: caller.id,
    ...(whole && general && { values: general }),
    ...(columns.length && { columns }),
    ...(links && { links }),
  };
  return { changes: [change] };
}

/** The same for one column and those who read it. */
export function columnRequest(
  values: RealValues,
  ref: ColumnRef,
  { general, picks, links, newKeys }: Choice
): ValuesRequest | null {
  const changes = [...picks].flatMap(([id, gets]): ValuesChange[] => {
    const at = id.indexOf(':');
    const caller = values.callers.find(
      c => c.kind === id.slice(0, at) && c.id === id.slice(at + 1)
    );
    return caller
      ? [
          {
            kind: caller.kind,
            id: caller.id,
            columns: [{ ...ref, values: gets }],
            ...(links && { links }),
          },
        ]
      : [];
  });
  if (!general && newKeys && !changes.length) {
    return { newKeysColumns: [{ ...ref, values: 'masked' }] };
  }
  if (!general && !changes.length) return null;
  return {
    ...(general && {
      column: {
        ...ref,
        values: general,
        ...(general === 'masked' && newKeys && { newKeys: true as const }),
      },
    }),
    ...(links && { links }),
    ...(changes.length && { changes }),
  };
}

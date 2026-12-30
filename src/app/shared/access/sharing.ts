/** Enough names to know whom to ask; the role page has them all. */
const MOST_NAMES = 3;

/** The other keys with the same role: "Batch job", "Batch job, Portal, +2".
 *  Empty when there is none. */
export function sharedWith(
  keys: ReadonlyArray<{ keyId: number; name: string; roleId: number | null }>,
  roleId: number | null,
  keyId?: number
): string {
  if (roleId === null) return '';
  return firstNames(
    keys
      .filter(key => key.roleId === roleId && key.keyId !== keyId)
      .map(({ name }) => name)
  );
}

/** "members, claims, +2" */
export function firstNames(names: string[], most = MOST_NAMES): string {
  const more = names.length - most;
  return [...names.slice(0, most), ...(more > 0 ? [`+${more}`] : [])].join(
    ', '
  );
}

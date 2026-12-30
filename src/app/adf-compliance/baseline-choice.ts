const LAST_KEY = 'complianceBaseline';

/** The one somebody opened here last. */
function lastBaseline(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

export function rememberBaseline(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    // Without it the next visit opens the chosen one.
  }
}

type Listed = { id: string; adopted: boolean; chosen?: boolean };

/** `preferred`, else the one that is followed: the chosen one or a tracked one.
 *  Else the one opened here last. Undefined: nobody has said which one is
 *  theirs. */
export function knownBaseline<B extends Listed>(
  list: readonly B[],
  preferred: string | null = null
): B | undefined {
  const last = lastBaseline();
  const opened = list.find(b => b.id === last);
  return (
    list.find(b => b.id === preferred) ??
    list.find(b => b.chosen) ??
    (opened?.adopted ? opened : list.find(b => b.adopted)) ??
    opened
  );
}

/** The one a page outside of Compliance names: none before somebody has chosen
 *  one, or said what kind of organization this is. */
export const baselineToShow = knownBaseline;

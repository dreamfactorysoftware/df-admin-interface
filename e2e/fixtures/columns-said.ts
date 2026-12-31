import { expect } from '@playwright/test';
import { Send, must } from './real-values-seed';

interface Caller {
  kind: string;
  name: string;
  active: boolean;
  reads: Array<{
    service: string;
    table: string;
    columns: Array<{ name: string; gets: string }>;
  }>;
  waiting?: Array<{ service: string; table: string; column: string }>;
}

const ADMINS = ['admins', 'agent_as_admin'];

/** The sentence about who gets real values, against what the server says each
 *  caller gets. `service`: only of that API. `withAdmins`: false for a
 *  sentence about keys and agents only. */
export async function countsRight(
  send: Send,
  said: string,
  service?: string,
  withAdmins = true
): Promise<void> {
  const { callers } = await must(send, 'GET', 'system/data_masking/callers');
  // Who gets a column known to be personal as it is stored; those nobody has
  // decided about are counted, never said as real values.
  const getters = new Set<string>();
  const check = new Set<string>();
  let admins = false;
  for (const {
    active,
    kind,
    name,
    reads,
    waiting = [],
  } of callers as Caller[]) {
    if (!active) continue;
    const wait = waiting
      .filter(column => !service || column.service === service)
      .map(({ service: at, table, column }) => [at, table, column].join('.'));
    const real = reads
      .filter(read => !service || read.service === service)
      .flatMap(({ service: at, table, columns }) =>
        columns
          .filter(({ gets }) => gets === 'real')
          .map(column => [at, table, column.name].join('.'))
      )
      .filter(id => !wait.includes(id));
    if (ADMINS.includes(kind)) {
      admins ||= !!real.length;
      continue;
    }
    wait.forEach(id => check.add(id));
    if (real.length) getters.add(name);
  }
  if (!getters.size) {
    expect(said).not.toContain('Real values for');
    if (check.size) expect(said).toContain(`${check.size} to check`);
    else expect(said).toMatch(/for every key|No key/);
  } else {
    const named = [...getters].filter(name => said.includes(name)).length;
    const more = Number(/and (\d+) more\./.exec(said)?.[1] ?? 0);
    expect(named + more, said).toBe(getters.size);
    expect(named, said).toBeGreaterThan(0);
  }
  if (!withAdmins) return;
  expect(/dministrators.* see (some )?real values/.test(said), said).toBe(
    admins
  );
}

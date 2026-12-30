import { HealthCheck, ServerPart } from './df-api-health.service';
import { overText, partText, notCheckedText } from './health-words';

const words: Record<string, string> = {
  'home.health.skippedChargedOne': 'costs money:',
  'home.health.skipped': 'not checked:',
  'home.health.part.database': 'Database',
  'home.health.part.disk': 'Disk',
  'home.health.code.low': 'low',
  'home.health.code.other': 'other',
  'home.health.overApi': 'answers again:',
};
const t = (key: string, params?: Record<string, unknown>) =>
  key in words
    ? [words[key], ...Object.values(params ?? {}).filter(Boolean)].join(' ')
    : key;
const part = (name: string, ok: boolean | null, code = ''): ServerPart => ({
  name,
  ok,
  code,
});

describe('the words of the health line', () => {
  it('says in one sentence what was not asked, and why only for money', () => {
    const skipped = [
      { label: 'Risk score', link: '' },
      { label: 'Warehouse', charged: true, link: '' },
      { label: 'Files', link: '' },
    ];
    expect(notCheckedText({ skipped } as unknown as HealthCheck, t)).toBe(
      'costs money: Warehouse not checked: Risk score and Files'
    );
  });

  it('says how much room is left, and something for an unknown word', () => {
    const low = {
      ...part('disk', false, 'low'),
      params: { free: 1.26 * 1024 ** 3, total: 76 * 1024 ** 3 },
    };
    expect(partText(low, t, String)).toBe('low 1.3 76');
    expect(partText(part('disk', false, 'new'), t, String)).toBe('other');
  });

  it('says what a problem means', () => {
    const consequence = 'Scheduled jobs have not run for 54 minutes.';
    const late = {
      ...part('scheduler', false, 'late'),
      consequence,
    };
    expect(partText(late, t, String)).toBe(consequence);
    const low = { ...part('disk', false, 'new'), consequence: 'Calls fail.' };
    expect(partText(low, t, String)).toBe('other. Calls fail.');
  });

  it('says what is over', () => {
    const gone = { to: '', detail: 'Jobs did not run. They run again.' };
    const parts = [{ ...part('scheduler', true), gone }];
    const over = [{ label: 'Rates' }];
    expect(overText({ parts, over } as unknown as HealthCheck, t)).toBe(
      'Jobs did not run. They run again. answers again: Rates'
    );
  });
});

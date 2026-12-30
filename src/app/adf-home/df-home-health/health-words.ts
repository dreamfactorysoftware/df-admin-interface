import type {
  ApiHealth,
  HealthCheck,
  ServerCheck,
  ServerPart,
} from './df-api-health.service';
import type { Say } from 'src/app/shared/rules/say';

type Translate = (key: string, params?: Record<string, unknown>) => string;

const GB = 1024 ** 3;

const gigabytes = (bytes = 0): string =>
  (bytes / GB).toLocaleString('en-US', {
    maximumFractionDigits: bytes < 10 * GB ? 1 : 0,
  });

/** "Last run today 14:02", "1.2 GB of 76 GB free", and what that means where
 *  the server says it. */
export function partText(
  { name, code, params, consequence }: ServerPart,
  t: Translate,
  time: (at: string) => string
): string {
  const key = `home.health.code.${code}`;
  const text = t(key, {
    free: gigabytes(params?.free),
    total: gigabytes(params?.total),
    time: params?.lastAt ? time(params.lastAt) : '',
  });
  // A newer server may know more words.
  const words = text === key ? t('home.health.code.other') : text;
  if (!consequence) return words;
  // For the scheduler the sentence begins with how it is.
  return name === 'scheduler' ? consequence : `${words}. ${consequence}`;
}

/** "Treasury rates answers again." */
export function overText(
  { parts, over = [] }: HealthCheck,
  t: Translate
): string {
  return [
    ...parts.flatMap(({ gone }) => gone?.detail ?? []),
    ...over.map(was =>
      'part' in was
        ? t('home.health.overPart', { name: partName(was.part, t) })
        : t('home.health.overApi', { name: was.label })
    ),
  ].join(' ');
}

export function partName(name: string, t: Translate): string {
  const key = `home.health.part.${name}`;
  const text = t(key);
  return text === key ? name : text;
}

const listOf = (names: string[]) => new Intl.ListFormat('en').format(names);

/** "Risk score was not checked.": why only where it can cost money. */
export function notCheckedText(
  { skipped }: Pick<HealthCheck, 'skipped'>,
  t: Translate
): string {
  const say = (key: string, apis: ApiHealth[]) =>
    apis.length
      ? t(`home.health.${key}${apis.length === 1 ? 'One' : ''}`, {
          names: listOf(apis.map(({ label }) => label)),
        })
      : '';
  return [
    say(
      'skippedCharged',
      skipped.filter(({ charged }) => charged)
    ),
    say(
      'skipped',
      skipped.filter(({ charged }) => !charged)
    ),
  ]
    .filter(Boolean)
    .join(' ');
}

/** Parts of the server that have a problem, each with what it is. */
export const wrongParts = (
  parts: readonly ServerPart[],
  t: Translate,
  time: (at: string) => string
): Array<{ name: string; text: string }> =>
  parts
    .filter(({ ok }) => ok === false)
    .map(part => ({
      name: partName(part.name, t),
      text: partText(part, t, time).replace(/\.$/, ''),
    }));

/** What is wrong now, a sentence each and the worst first: APIs that do not
 *  answer, then parts of the server. The headline of Rules, the page Health
 *  and its line in Everything all begin with the first one. */
export function troublesOf(
  down: string[],
  parts: ReadonlyArray<{ name: string; text: string }>,
  say: Say
): string[] {
  return [
    ...(down.length
      ? [
          say.text(
            'home.health.down',
            { names: say.list([...down].sort((a, b) => a.localeCompare(b))) },
            down.length
          ),
        ]
      : []),
    ...parts.map(({ name, text }) => `${name}: ${text}`),
  ];
}

/** How the server is, in one sentence for every page that says it: "Database,
 *  cache, disk, and scheduler work", or what does not. Null where the server
 *  does not say. */
export function serverText(
  server: ServerCheck | null,
  t: Translate,
  time: (at: string) => string
): { ok: boolean; text: string } | null {
  const parts = server?.parts ?? [];
  const wrong = wrongParts(parts, t, time);
  if (wrong.length) {
    return {
      ok: false,
      text: wrong.map(({ name, text }) => `${name}: ${text}`).join('. '),
    };
  }
  const well = parts.filter(({ ok }) => ok);
  if (!well.length) return null;
  const names = listOf(
    well.map(({ name }, i) => {
      const said = partName(name, t);
      return i ? said.toLowerCase() : said;
    })
  );
  return {
    ok: true,
    text: t(`home.health.work${well.length === 1 ? 'One' : ''}`, { names }),
  };
}

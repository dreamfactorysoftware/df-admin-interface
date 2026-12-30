import type { Say } from 'src/app/shared/rules/say';
import type { SetupCheck, SetupFix } from './df-api-health.service';

type Translate = (key: string, params?: Record<string, unknown>) => string;

const HEALTH = 'home.health.setup';

/** What a check of the setup found, in one sentence. */
export function setupText(
  { name, ok, code, detail, params, fix }: SetupCheck,
  t: Translate,
  say: Say,
  time: (at: string) => string
): string {
  const key = `${HEALTH}.${name}.${code}`;
  const n = params?.count;
  const values: Record<string, string | number> = {
    n: n ?? '',
    host: params?.host ?? '',
    time: params?.savedAt ? time(params.savedAt) : '',
  };
  // Why something could not be checked only the server knows, and a newer one
  // may know more words.
  const words =
    ok === null
      ? detail.replace(/\.$/, '')
      : say.has(`${key}.other`) && n !== undefined
        ? say.text(key, values, n)
        : say.has(key)
          ? t(key, values)
          : detail.replace(/\.$/, '');
  return ok === false && !fix ? `${words}. ${t(`${HEALTH}.askAdmin`)}` : words;
}

/** The commands in their order; those with the same sentence are one step. */
export function stepsOf(
  fix: SetupFix
): Array<{ text: string; commands: string[]; after: string }> {
  const steps: ReturnType<typeof stepsOf> = [];
  let after = '';
  for (const { do: what, command } of fix.commands ?? []) {
    const text = `${HEALTH}.do.${what}`;
    const last = steps[steps.length - 1];
    if (last?.text === text) last.commands.push(command);
    else steps.push({ text, commands: [command], after });
    after += `${command}\n`;
  }
  return steps;
}

/** What to know before the first command. */
export function setupNotes(
  { code, params, fix }: SetupCheck,
  t: Translate,
  say: Say
): string[] {
  const names = params?.apis?.map(({ label }) => label) ?? params?.packages;
  const more = (params?.count ?? 0) - (names?.length ?? 0);
  const notes: string[] = [];
  if (names?.length) {
    notes.push(
      more > 0
        ? t(`${HEALTH}.aboutMore`, { names: names.join(', '), n: more })
        : t(`${HEALTH}.about`, { names: say.list(names) })
    );
  }
  if (code === 'changed') {
    const { readable } = params ?? {};
    if (readable) {
      notes.push(say.text(`${HEALTH}.readable`, { n: readable }, readable));
    }
    if (fix?.installation === 'docker') notes.push(t(`${HEALTH}.compose`));
  }
  return notes;
}

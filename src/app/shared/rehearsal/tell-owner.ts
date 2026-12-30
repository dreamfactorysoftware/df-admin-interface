import { byTable, rowOf } from './record-rows';
import type { Program, Said } from './rehearsal.logic';

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** For whoever runs the program: what would change, as a question, because the
 *  change is not saved yet. It goes to another place, so no stored value is in
 *  it. */
export function tellOwner(
  program: Program,
  apiOf: (service: string) => string,
  t: Translate
): string {
  const { name, state, caller, notes } = program;
  const say = ({ key, params }: Said) => t(key, params);
  const lines = [t(`tell.${state === 'stops' ? 'stops' : 'title'}`, { name })];
  for (const { service, table, columns } of byTable(caller.columns)) {
    lines.push('', t('tell.table', { api: apiOf(service), table }));
    for (const column of columns) {
      const row = rowOf(column, undefined, null);
      const meaning = row.says ? ` ${say(row.says)}` : '';
      const same = row.same ? ` ${t('sameIn', { columns: row.same })}` : '';
      lines.push(
        `- ${row.name}: ${
          row.then.json ?? t(`word.${row.then.word}`)
        }.${meaning}${same}`
      );
    }
  }
  const effects = notes.filter(({ key }) => TOLD.test(key)).map(say);
  if (effects.length) lines.push('', ...effects);
  if (state !== 'stops') lines.push('', t('tell.rest'));
  lines.push('', t('tell.ask'));
  return lines.join('\n');
}

/** What it is told of the rest is for the person who decides. */
const TOLD = /^(stop\.|starts|wouldStop|writes|stoppedUnused|limit|notAllowed)/;

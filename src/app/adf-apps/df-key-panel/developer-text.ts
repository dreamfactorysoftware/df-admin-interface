import { RoleAccess } from 'src/app/shared/components/df-scope-map/df-access-words.component';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';

type Translate = (key: string, params?: Record<string, unknown>) => string;

export interface KeyHandover {
  name: string;
  apiKey: string;
  /** Up to and with /api/v2. */
  baseUrl: string;
  access: RoleAccess | null;
  /** A call that works. */
  command: string;
}

/** The whole hand-over as text: where to call, with what, what for. */
export function developerText(key: KeyHandover, t: Translate): string {
  const lines = [
    key.name,
    '',
    `${t('giveAccess.developer.baseUrl')}: ${key.baseUrl}`,
    `${t('giveAccess.developer.header')}: ${API_KEY_HEADER}: ${key.apiKey}`,
  ];
  for (const { name, label, words } of key.access?.apis ?? []) {
    const says = t(words.key, words.params);
    if (name === null) {
      lines.push('', `${t('scopeMap.everyApi')}: ${says}`);
      continue;
    }
    const path = encodeURIComponent(name);
    lines.push(
      '',
      `${label}: ${says}`,
      `${key.baseUrl}/${path}`,
      // Answers any key; it lists what this one may use.
      `${t('giveAccess.developer.docs')}: ${key.baseUrl}/api_docs/${path}`
    );
  }
  if (key.command) lines.push('', key.command);
  return lines.join('\n');
}

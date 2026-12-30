import {
  API_KEY_HEADER,
  SESSION_TOKEN_HEADER,
} from 'src/app/shared/constants/http-headers';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { CorsConfigData } from '../../shared/types/config';
import { addressesIn } from './cors-address';

const ANY = '*';
const WAIT_MS = 8_000;

export interface CorsTest {
  /** The web app the test speaks for. */
  origin: string;
  /** All of them, for the sentence. */
  origins: string;
  /** The address in the answer: that one, or "*" where any is allowed
   *  and no sign-in goes along. */
  allowed: string;
  method: string;
  /** Below the address of the server. */
  path: string;
  /** What the entry covers, as it was written. */
  covers: string;
  /** A page may send a key along. */
  takesKeys: boolean;
  /** The headers that signing in needs besides, as far as they are missing. */
  missing: string;
}

export function corsTest(entry: CorsConfigData): CorsTest | null {
  const origins = addressesIn(entry.origin);
  const [first] = origins;
  if (!entry.enabled || !first) return null;
  const methods = entry.method ?? [];
  const headers = (entry.header ?? '')
    .split(',')
    .map(name => name.trim().toLowerCase());
  const takes = (name: string) =>
    headers.includes(ANY) || headers.includes(name.toLowerCase());
  const origin = first === ANY ? 'https://app.example.com' : first;
  return {
    origin,
    allowed: origins.includes(ANY) && !entry.supportsCredentials ? ANY : origin,
    method: methods.includes('GET') ? 'GET' : (methods[0] ?? 'GET'),
    path: pathIn(entry.path),
    covers: entry.path,
    origins: origins.includes(ANY) ? origin : origins.join(', '),
    takesKeys: takes(API_KEY_HEADER),
    missing: [SESSION_TOKEN_HEADER, 'Content-Type']
      .filter(name => !takes(name))
      .join(', '),
  };
}

/** A path that the entry covers, as the server compares it: "a/*" is not "a".
 *  Where it can be, one that every server has. */
function pathIn(entryPath: string): string {
  const pattern = entryPath.trim().replace(/^\/+/, '');
  const covers = new RegExp(
    `^${pattern
      .split(ANY)
      .map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`
  );
  return covers.test(BASE_URL.replace(/^\/+/, ''))
    ? BASE_URL
    : `/${pattern.split(ANY).join('test')}`;
}

/** The question a browser asks before the call of another site. */
export function preflightCommand(test: CorsTest, server: string): string {
  return [
    `curl -i -X OPTIONS "${server}${test.path}"`,
    `  -H "Origin: ${test.origin}"`,
    `  -H "Access-Control-Request-Method: ${test.method}"`,
    `  -H "Access-Control-Request-Headers: ${API_KEY_HEADER}"`,
  ].join(' \\\n');
}

/** This browser can only speak for its own page and, in a closed frame, for a
 *  site without a name. That one counts where every site is allowed. */
export function canTestHere(entry: CorsConfigData): boolean {
  return (
    addressesIn(entry.origin).includes(ANY) &&
    (entry.method ?? []).includes('GET')
  );
}

/** Lets the browser itself ask, from a frame that is another site to it. Null
 *  when the frame gave no answer. */
export function preflightHere(test: CorsTest): Promise<boolean | null> {
  const url = `${window.location.origin}${test.path}`;
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.hidden = true;
  frame.srcdoc = `<script>
    fetch(${JSON.stringify(url)}, {
      headers: { ${JSON.stringify(API_KEY_HEADER)}: '' },
    }).then(
      () => parent.postMessage('cors-passed', '*'),
      () => parent.postMessage('cors-stopped', '*')
    );
  </script>`;
  return new Promise(resolve => {
    const end = (passed: boolean | null) => {
      clearTimeout(timer);
      window.removeEventListener('message', hear);
      frame.remove();
      resolve(passed);
    };
    const hear = ({ source, data }: MessageEvent) => {
      if (source !== frame.contentWindow) return;
      if (data === 'cors-passed') end(true);
      if (data === 'cors-stopped') end(false);
    };
    const timer = setTimeout(() => end(null), WAIT_MS);
    window.addEventListener('message', hear);
    document.body.append(frame);
  });
}

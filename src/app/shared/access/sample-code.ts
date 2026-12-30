import {
  API_KEY_HEADER,
  SESSION_TOKEN_HEADER,
} from '../constants/http-headers';
import type { StatusCodes } from './answers';

/** The call of the curl line in Python. */
export function pythonFor(url: string, key: string): string {
  return [
    `import requests`,
    ``,
    `response = requests.get(`,
    `    ${JSON.stringify(url)},`,
    `    headers={"${API_KEY_HEADER}": "${key}"},`,
    `)`,
    `print(response.json())`,
  ].join('\n');
}

/** The call of the curl line, for Node. */
export function fetchFor(url: string, key: string): string {
  return [
    `const response = await fetch(${JSON.stringify(url)}, {`,
    `  headers: { "${API_KEY_HEADER}": "${key}" },`,
    `});`,
    `const data = await response.json();`,
    `console.log(data);`,
  ].join('\n');
}

/** Adds one record, with a body as it was written for the table. */
export function curlWrite(url: string, key: string, body: string): string {
  return [
    `curl -X POST "${url.replace(/\$/g, '%24')}"`,
    `  -H "${API_KEY_HEADER}: ${key}"`,
    `  -H "Content-Type: application/json"`,
    `  -d '${body.replace(/'/g, `'\\''`)}'`,
  ].join(' \\\n');
}

/** What the answers mean, in the words of `answerRows`. */
const REFUSALS: Record<StatusCodes, string[]> = {
  classic: [
    `  // 400 wrong key, 401 not signed in or not allowed,`,
    `  // 403 key stopped, 429 too many calls: try again later.`,
  ],
  standard: [
    `  // 401 wrong key or not signed in, 403 not allowed or key stopped,`,
    `  // 429 too many calls: try again later.`,
  ],
};

/** A call that says what went wrong, for the page and whoever builds it. */
const callWith = (codes: StatusCodes) => [
  `async function call(url, options) {`,
  `  const response = await fetch(url, options);`,
  `  const body = await response.json();`,
  `  if (response.ok) return body;`,
  ...REFUSALS[codes],
  `  throw new Error(\`\${response.status}: \${body.error?.message}\`);`,
  `}`,
];

/** The call of the curl line, in a page with the key in it. */
export function pageFor(url: string, key: string, codes: StatusCodes): string {
  return [
    ...callWith(codes),
    ``,
    `const data = await call(${JSON.stringify(url)}, {`,
    `  headers: { "${API_KEY_HEADER}": "${key}" },`,
    `});`,
    `console.log(data);`,
  ].join('\n');
}

/** The same call from a web page: a person signs in, and the call goes out in
 *  their name. A key without a role opens nothing by itself, so it may stand in
 *  the page. Measured: both headers are needed. */
export function signInFor(url: string, codes: StatusCodes): string {
  const api = url.slice(0, url.indexOf('/api/v2') + '/api/v2'.length);
  return [
    `// A key without a role: by itself it opens nothing.`,
    `const key = "YOUR_WEB_PAGE_KEY";`,
    ``,
    ...callWith(codes),
    ``,
    `// email and password come from your sign-in form.`,
    `const { session_token } = await call(${JSON.stringify(`${api}/user/session`)}, {`,
    `  method: "POST",`,
    `  headers: {`,
    `    "${API_KEY_HEADER}": key,`,
    `    "Content-Type": "application/json",`,
    `  },`,
    `  body: JSON.stringify({ email, password }),`,
    `});`,
    ``,
    `const data = await call(${JSON.stringify(url)}, {`,
    `  headers: {`,
    `    "${API_KEY_HEADER}": key,`,
    `    "${SESSION_TOKEN_HEADER}": session_token,`,
    `  },`,
    `});`,
  ].join('\n');
}

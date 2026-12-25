/** A new API key, in the form the server makes them: 64 hex characters. */
export function generateApiKey(): string {
  // getRandomValues works on plain http, where crypto.subtle does not exist.
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

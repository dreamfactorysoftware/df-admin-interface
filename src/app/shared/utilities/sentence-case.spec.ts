import { insideSentence, sentenceCase } from './sentence-case';

it.each([
  ['Port Number', 'Port number'],
  ['Additional SQL Statements', 'Additional SQL statements'],
  ['AI Provider', 'AI provider'],
  ['Storage Service Id', 'Storage service ID'],
  ['Base Uri', 'Base URI'],
  ['OAuth2 Client ID', 'OAuth2 client ID'],
  ['Map Entra ID Groups to Roles', 'Map Entra ID groups to roles'],
  ['Trino ODBC Driver Path/Name', 'Trino ODBC driver path/name'],
  [
    'Identity Provider X.509 Certificate',
    'Identity provider X.509 certificate',
  ],
  [
    'Identity Provider Single Sign-On URL',
    'Identity provider single sign-on URL',
  ],
  ['Open Reg Email  Template', 'Open registration email template'],
  ['GitHub Token', 'GitHub token'],
  ['Audit webhook Authorization header', 'Audit webhook Authorization header'],
  [
    'Default cost per 1k input tokens (USD)',
    'Default cost per 1k input tokens (USD)',
  ],
])('writes %s as %s', (from, to) => expect(sentenceCase(from)).toBe(to));

it('starts lower inside a sentence, except for names', () => {
  expect(insideSentence('Base URL')).toBe('base URL');
  expect(insideSentence('AI provider')).toBe('AI provider');
  expect(insideSentence('Trino host')).toBe('Trino host');
});

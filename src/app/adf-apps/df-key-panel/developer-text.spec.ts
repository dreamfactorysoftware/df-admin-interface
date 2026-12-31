import { developerText, replacedText } from './developer-text';

const t = (key: string, params?: Record<string, unknown>) =>
  [key.split('.').pop(), ...Object.values(params ?? {})].join(' ');
const text = (component: string, limits?: { rate: number; period: string }[]) =>
  developerText(
    {
      name: 'Dashboard',
      apiKey: 'k',
      codes: 'classic',
      baseUrl: 'https://api.example.com/api/v2',
      access: {
        rows: [{ service: 'claims', component, verbMask: 1, requestorMask: 3 }],
        apis: [
          {
            name: 'claims',
            label: 'Claims',
            words: { key: 'reads' },
            tables: [],
          },
        ],
      },
      limits,
      command: '',
    },
    t
  );

describe('the text for a developer', () => {
  it('has the limit and what a refusal looks like', () => {
    expect(text('*', [{ rate: 60, period: 'minute' }])).toContain('minute 60');
    const rows = '400 wrongKey\n  401 notAllowed\n  403 stopped';
    expect(text('*', [{ rate: 60, period: 'minute' }])).toContain(
      `${rows}\n  429 limited`
    );
    expect(text('*')).toContain(`answers:\n  ${rows}`);
    expect(text('*')).not.toContain('429');
  });

  it('says what it cannot name, and that the limits are not known', () => {
    const sheet = (
      service: string,
      limitsKnown?: boolean,
      verbMask = 1,
      requestorMask = 3
    ) =>
      developerText(
        {
          name: 'Dashboard',
          apiKey: 'k',
          codes: 'classic',
          baseUrl: 'https://api.example.com/api/v2',
          access: {
            rows: [{ service, component: '*', verbMask, requestorMask }],
            apis: [],
          },
          limitsKnown,
          command: '',
        },
        t
      );
    expect(sheet('#7')).toContain('notNamedOne 1');
    expect(sheet('claims')).not.toContain('notNamed');
    // The key does not get there: no verb, or for scripts alone.
    expect(sheet('#7', undefined, 0)).not.toContain('notNamed');
    expect(sheet('#7', undefined, 1, 2)).not.toContain('notNamed');
    expect(sheet('claims', false)).toContain('limitsFailed');
    // Known, or not there yet.
    expect(sheet('claims', true)).not.toContain('limitsFailed');
    expect(sheet('claims')).not.toContain('limitsFailed');
  });

  it('says after it was replaced that only the key is new', () => {
    const sheet = (active = true) =>
      replacedText({ name: 'Dashboard', apiKey: 'abc', active }, t);
    expect(sheet()).toContain('X-DreamFactory-API-Key: abc');
    expect(sheet()).not.toContain('://');
    expect(sheet()).not.toContain('stopped');
    expect(sheet(false)).toContain('stopped');
  });

  it('says until when the old key goes on, once that is known', () => {
    const sheet = (oldUntil?: string | null) =>
      replacedText({ name: 'A', apiKey: 'abc', active: true, oldUntil }, t);
    expect(sheet('27 Dec, 14:00')).toContain('oldUntil 27 Dec, 14:00');
    expect(sheet(null)).toContain('oldEnded');
    expect(sheet()).not.toContain('old');
  });

  it('names the tables, and an MCP server at its own address', () => {
    const row = { service: 'claims', requestorMask: 3 };
    const lines = developerText(
      {
        name: 'Agent',
        apiKey: 'k',
        codes: 'classic',
        baseUrl: 'https://api.example.com/api/v2',
        access: {
          rows: [
            { ...row, component: '_table/claims/*', verbMask: 1 },
            { ...row, component: '_table/notes/*', verbMask: 7 },
          ],
          apis: [
            {
              name: 'claims',
              label: 'Claims',
              words: { key: 'mixed' },
              tables: ['claims', 'notes', 'members'],
            },
            {
              name: 'claims_mcp',
              label: 'Claims MCP',
              words: { key: 'access.words.tools' },
              tables: [],
            },
          ],
        },
        command: '',
      },
      t
    ).split('\n');
    expect(lines).toContain('read (GET): claims');
    expect(lines).toContain('change (GET, POST, PUT): notes');
    expect(lines).toContain('mcp: https://api.example.com/mcp/claims_mcp');
    expect(lines).not.toContain('https://api.example.com/api/v2/claims_mcp');
  });

  it('names the API of a column where the key has all of them', () => {
    const given = new Map([
      [
        'claims',
        { masked: [{ table: 'members', name: 'ssn', format: null }], real: [] },
      ],
    ]);
    const access = {
      rows: [],
      apis: [{ name: null, label: '', words: { key: 'all' }, tables: [] }],
      given,
    };
    expect(
      developerText(
        {
          name: 'A',
          apiKey: 'k',
          codes: 'classic',
          baseUrl: 'https://api.example.com/api/v2',
          access,
          command: '',
        },
        t
      )
    ).toContain('claims/members.ssn');
  });

  it('names the docs only where they list the calls of the key', () => {
    expect(text('*')).toContain('/api_docs/claims');
    expect(text('_table/members/*')).not.toContain('/api_docs/');
  });

  it('says at each API what comes masked, and that the key is stopped', () => {
    const api = (name: string) => ({
      name,
      label: name,
      words: { key: 'reads' },
      tables: ['members'],
    });
    const column = (name: string) => ({ table: 'members', name, format: null });
    const lines = developerText(
      {
        name: 'Portal',
        apiKey: 'k',
        active: false,
        codes: 'classic',
        baseUrl: 'https://api.example.com/api/v2',
        access: {
          rows: ['claims', 'crm'].map(service => ({
            service,
            component: '_table/members/*',
            verbMask: 1,
            requestorMask: 1,
          })),
          apis: [api('claims'), api('crm')],
          given: new Map([
            ['claims', { masked: [column('ssn')], real: [] }],
            ['crm', { masked: [], real: [column('email')] }],
          ]),
        },
        command: '',
      },
      t
    );
    const at = (part: string) => lines.indexOf(part);
    expect(lines).toContain('stopped');
    expect(at('members.ssn')).toBeGreaterThan(at('claims: '));
    expect(at('members.ssn')).toBeLessThan(at('crm: '));
    expect(at('members.email')).toBeGreaterThan(at('crm: '));
  });
});

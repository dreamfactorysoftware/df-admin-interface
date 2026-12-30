import { ConfigSchema } from 'src/app/shared/types/service';
import { Outgoing } from 'src/app/shared/types/system';
import { connectionRequest } from './connection-request';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ask } = require('src/assets/i18n/services/en.json');

const FIELDS = [
  { name: 'host', label: 'Host', type: 'string' },
  { name: 'password', label: 'Password', type: 'password' },
] as ConfigSchema[];

const text = (
  outgoing?: Outgoing | null,
  values: Record<string, unknown> = { port: 5432 }
) =>
  connectionRequest(
    'PostgreSQL',
    FIELDS,
    values,
    [],
    (key, params = {}) =>
      ask[key].replace(/{{(\w+)}}/g, (_: string, name: string) => params[name]),
    outgoing
  );

describe('connectionRequest', () => {
  it('names the port and the address that somebody entered', () => {
    expect(text({ address: '203.0.113.7', known: 'set' })).toContain(
      'allow connections from 203.0.113.7 to port 5432.'
    );
  });

  it('says for whom the address of the network is right', () => {
    const said = text({ address: '192.0.2.4', known: 'network' });
    expect(said).toContain('In its own network that is 192.0.2.4');
    expect(said).toContain('to port 5432');
  });

  it('does not guess an address, nor a port', () => {
    for (const outgoing of [null, undefined, { address: null, known: null }]) {
      expect(text(outgoing)).toContain('I do not know the address');
    }
    expect(text(null, {})).not.toContain('port');
  });
});

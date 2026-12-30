import { fieldHelp } from './field-help';

describe('fieldHelp', () => {
  it.each([
    ['The name of the database user.', 'Username'],
    [
      'The password for the database user. This can be a lookup key.',
      'User password',
    ],
    ['Select a service type.', 'Service type'],
    ['', 'Host'],
  ])('says nothing for %s below %s', (description, label) => {
    expect(fieldHelp(description, label)).toBe('');
  });

  it('keeps an example, a default and a consequence', () => {
    const host =
      'The name of the database host, i.e. localhost, 192.168.1.1, etc.';
    expect(fieldHelp(host, 'Host')).toBe(host);
    expect(
      fieldHelp('Port of your broker. Default is 5672.', 'Broker port')
    ).toBe('Default is 5672.');
    expect(
      fieldHelp('Do not use with host and port.', 'Socket connection')
    ).toBe('Do not use with host and port.');
  });

  it('reads markup as text', () => {
    expect(fieldHelp('See <a href="#">the manual</a>', 'Options')).toBe(
      'See the manual'
    );
  });
});

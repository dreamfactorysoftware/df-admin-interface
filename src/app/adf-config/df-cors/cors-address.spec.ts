import { FormControl } from '@angular/forms';
import { isAddress, toOrigins } from './cors-address';

describe('CORS addresses', () => {
  it.each([
    ['https://app.example.com/orders?x=1', 'https://app.example.com'],
    ['app.example.com', 'https://app.example.com'],
    ['localhost:4200', 'http://localhost:4200'],
    ['http://App.Example.com:8080/', 'http://app.example.com:8080'],
    [
      'https://a.com, https://b.com/ https://a.com',
      'https://a.com,https://b.com',
    ],
    ['*', '*'],
    ['', ''],
  ])('turns %s into %s', (typed, origins) => {
    expect(toOrigins(typed)).toBe(origins);
  });

  it('says when something is no address', () => {
    expect(isAddress(new FormControl('https://'))).toEqual({ address: true });
    expect(isAddress(new FormControl('https://a.com, *'))).toBeNull();
  });
});

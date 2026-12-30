import { isLocalAddress, saveShareOrigin, shareOrigin } from './local-address';

describe('the address to hand to others', () => {
  beforeEach(() => localStorage.clear());

  it('knows the names of this computer', () => {
    expect(isLocalAddress('127.0.0.1')).toBe(true);
    expect(isLocalAddress('localhost')).toBe(true);
    expect(isLocalAddress('api.example.com')).toBe(false);
  });

  it('keeps only the address of what was typed', () => {
    expect(saveShareOrigin(' api.example.com/dreamfactory/ ')).toBe(true);
    expect(shareOrigin()).toBe('https://api.example.com');
    saveShareOrigin('http://api.example.com:8080/x');
    expect(shareOrigin()).toBe('http://api.example.com:8080');
  });

  it('goes back to the address of the page', () => {
    saveShareOrigin('api.example.com');
    saveShareOrigin('');
    expect(shareOrigin()).toBe(window.location.origin);
    expect(saveShareOrigin('not an address')).toBe(false);
  });
});

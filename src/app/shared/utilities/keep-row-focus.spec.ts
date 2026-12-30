import { fakeAsync, tick } from '@angular/core/testing';
import { keepRowFocus } from './keep-row-focus';

describe('keepRowFocus', () => {
  const list = (...names: string[]) =>
    (document.body.innerHTML = names
      .map(name => `<button class="act" aria-label="Actions ${name}"></button>`)
      .join(''));
  const focused = () => document.activeElement?.getAttribute('aria-label');
  const press = (at: number) =>
    document.querySelectorAll<HTMLElement>('.act')[at].focus();
  afterEach(() => (document.body.innerHTML = ''));

  it('stays with the row when others come before it', fakeAsync(() => {
    list('a', 'b');
    press(0);
    keepRowFocus('.act', 'main');
    list('new', 'a', 'b');
    tick();
    expect(focused()).toBe('Actions a');
  }));

  it('goes to the row now in its place when its own is gone', fakeAsync(() => {
    list('a', 'b', 'c');
    press(1);
    keepRowFocus('.act', 'main');
    list('a', 'c');
    tick();
    expect(focused()).toBe('Actions c');
  }));
});

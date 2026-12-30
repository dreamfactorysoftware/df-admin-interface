import { NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { focusTitleAfterNavigation } from './focus-title';

describe('focusTitleAfterNavigation', () => {
  const events = new Subject<unknown>();
  const go = (id: number) => {
    events.next(new NavigationEnd(id, '/a', '/a'));
    jest.runAllTimers();
  };

  beforeAll(() => {
    jest.useFakeTimers();
    focusTitleAfterNavigation({ events } as unknown as Router, document);
  });
  afterAll(() => jest.useRealTimers());
  beforeEach(() => {
    document.body.innerHTML = '<h1>APIs</h1><input />';
  });

  it('moves to the title when the focused control is gone', () => {
    go(2);
    expect(document.activeElement?.textContent).toBe('APIs');
  });

  it('leaves a field that has the focus alone', () => {
    document.querySelector('input')?.focus();
    go(3);
    expect(document.activeElement?.tagName).toBe('INPUT');
  });

  it('does nothing on the first page', () => {
    go(1);
    expect(document.activeElement).toBe(document.body);
  });
});

import { TestBed } from '@angular/core/testing';
import { DfUsageBarsComponent, UsageBarRow } from './df-usage-bars.component';

function headers(rows: UsageBarRow[], unit: 'tokens' | 'bytes') {
  const fixture = TestBed.createComponent(DfUsageBarsComponent);
  fixture.componentRef.setInput('name', 'Model');
  fixture.componentRef.setInput('unit', unit);
  fixture.componentRef.setInput('rows', rows);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const kept = (selector: string) =>
    Array.from(el.querySelectorAll(selector))
      .filter(c => !c.classList.contains('wide'))
      .map(c => c.textContent?.trim());
  return { head: kept('thead th'), body: kept('tbody td') };
}

describe('DfUsageBarsComponent on a phone', () => {
  const row = { key: 'a', label: 'a', requests: 3, input: 2000, output: 40 };

  it('keeps requests and cost, and leaves the token columns out', () => {
    const { head, body } = headers(
      [{ ...row, costUsd: 1.5, costPer1k: 0.7 }],
      'tokens'
    );
    expect(head).toEqual(['Model', 'Requests', 'Cost']);
    expect(body[0]).toBe('3');
    expect(body.length).toBe(2);
  });

  it('keeps every column where there is no cost', () => {
    expect(headers([row], 'bytes').head).toEqual([
      'Model',
      'Requests',
      'Received',
      'Sent',
    ]);
  });

  it('says so when there is nothing to rank', () => {
    const fixture = TestBed.createComponent(DfUsageBarsComponent);
    fixture.componentRef.setInput('name', 'Tool');
    fixture.componentRef.setInput('empty', 'No tool was called.');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent.trim()).toBe(
      'No tool was called.'
    );
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
  });
});

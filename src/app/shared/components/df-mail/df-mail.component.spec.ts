import { TestBed } from '@angular/core/testing';
import { DfMailComponent } from './df-mail.component';

const show = (text: string): HTMLElement => {
  const fixture = TestBed.createComponent(DfMailComponent);
  fixture.componentRef.setInput('text', text);
  fixture.detectChanges();
  return fixture.nativeElement;
};

describe('DfMailComponent', () => {
  it('can break before the @ and stays the same text', () => {
    const page = show('office@example.com');
    expect(page.textContent).toBe('office@example.com');
    expect(page.querySelector('wbr')?.nextSibling?.textContent).toBe(
      '@example.com'
    );
  });

  it('leaves a name alone', () => {
    const page = show('Web portal');
    expect(page.textContent).toBe('Web portal');
    expect(page.querySelector('wbr')).toBeNull();
  });
});

import { TestBed } from '@angular/core/testing';
import { DfDmChangeTextComponent } from './df-dm-change-text.component';
import { dmTransloco } from './dm-testing';

describe('DfDmChangeTextComponent', () => {
  function said(
    change: DfDmChangeTextComponent['change'],
    tellsUndone = false
  ): string {
    TestBed.resetTestingModule().configureTestingModule({
      imports: [DfDmChangeTextComponent, dmTransloco()],
    });
    const fixture = TestBed.createComponent(DfDmChangeTextComponent);
    fixture.componentRef.setInput('change', change);
    fixture.componentRef.setInput('tellsUndone', tellsUndone);
    fixture.detectChanges();
    return fixture.nativeElement.textContent.replace(/\s+/g, ' ').trim();
  }
  const text = 'Billing gets crm.people.email masked';

  it('says nothing past as if it were now', () => {
    expect(said({ text: 'Billing now gets crm.people.email masked' })).toBe(
      text
    );
    expect(said({ text: '2 keys now get a.b.c masked' })).toBe(
      '2 keys get a.b.c masked'
    );
  });

  it('says when a decision came without a reason', () => {
    expect(said({ text: 'Marked not personal', target: 'crm.a.b' })).toBe(
      'Marked not personal, without a reason crm.a.b'
    );
    expect(said({ text: 'Marked 3 columns not personal' })).toBe(
      'Marked 3 columns not personal, without a reason'
    );
    expect(said({ text: 'Marked not personal: a room' })).toBe(
      'Marked not personal: a room'
    );
  });

  it('says what was taken back, by whom and when, where that is asked', () => {
    const undone = { at: '2026-12-28T17:01:00', actor: 'Dora' };
    expect(said({ text, undone }, true)).toBe(
      `${text} Undone by Dora, Dec 28, 2026, 17:01`
    );
    expect(said({ text, undone })).toBe(text);
  });

  it('counts the other changes of the same press', () => {
    expect(said({ text, count: 6 })).toBe(`${text}, and 5 more changes`);
  });

  it('counts one of them as one', () => {
    expect(said({ text, count: 2 })).toBe(`${text}, and 1 more change`);
  });

  it('counts nothing where the sentence is about all of them', () => {
    expect(said({ text, count: 6, saysAll: true })).toBe(text);
  });

  it('names the column once', () => {
    expect(said({ text, target: 'crm.people.email' })).toBe(text);
  });

  it('names a column that the sentence leaves out', () => {
    expect(said({ text: 'Marked as an email', target: 'crm.a.mail' })).toBe(
      'Marked as an email crm.a.mail'
    );
  });
});

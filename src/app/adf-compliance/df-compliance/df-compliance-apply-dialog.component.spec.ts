import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import {
  ApplyDialogData,
  DfComplianceApplyDialogComponent,
} from './df-compliance-apply-dialog.component';
import { cpTransloco } from '../compliance-testing';
import { BaselineChange } from '../compliance.types';

const RULES: BaselineChange[] = [
  { id: 'rule:0', text: 'Add a detection rule: medical record numbers.' },
];

describe('DfComplianceApplyDialogComponent', () => {
  let fixture: ComponentFixture<DfComplianceApplyDialogComponent>;

  const el = () => fixture.nativeElement as HTMLElement;
  const listed = () =>
    Array.from(
      el().querySelectorAll('[data-testid="cp-apply-changes"] li')
    ).map(li => li.textContent?.trim());

  function create(data: ApplyDialogData) {
    TestBed.configureTestingModule({
      imports: [
        DfComplianceApplyDialogComponent,
        NoopAnimationsModule,
        cpTransloco(),
      ],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close: jest.fn() } },
      ],
    });
    fixture = TestBed.createComponent(DfComplianceApplyDialogComponent);
    fixture.detectChanges();
  }

  const words = (id: string) =>
    el().querySelector(`[data-testid="${id}"]`)?.textContent?.trim();

  it('names the columns a new rule matches', () => {
    const columns = [{ id: 'crm.people.mrn', new: true }];
    create({
      name: 'HIPAA',
      changes: RULES,
      rules$: of([{ matches: 3, columns }]),
    });
    expect(words('cp-apply-matches')).toBe('Matches crm.people.mrn +2');
    expect(words('cp-apply-rules')).toBeUndefined();
  });

  it('says when only a scan can tell what a rule matches', () => {
    create({ name: 'HIPAA', changes: RULES });
    expect(words('cp-apply-matches')).toBeUndefined();
    expect(words('cp-apply-rules')).toContain('after the next scan');
  });

  it('lists exactly the changes of the server', () => {
    create({ name: 'HIPAA', changes: RULES });
    expect(el().textContent).toContain('Apply HIPAA?');
    expect(words('cp-apply-new-rules')).toContain(RULES[0].text);
  });

  it('keeps rules that match nothing apart from what changes', () => {
    const mode = { id: 'mode', text: 'Masking mode: Preview' };
    create({ name: 'HIPAA', changes: [mode], idle: RULES });
    expect(listed()).toEqual([mode.text]);
    expect(words('cp-apply-idle')).toContain(RULES[0].text);
  });

  it('says when there is nothing to change', () => {
    create({ name: 'GDPR', changes: [] });
    expect(words('cp-apply-none')).toBeTruthy();
  });

  it('puts new keys first where the settings do nothing before', () => {
    create({
      name: 'HIPAA',
      changes: [
        { id: 'ai', text: 'Mask values for AI.' },
        { id: 'admins', text: 'Admins need a grant.' },
      ],
      later: ['ai', 'admins'],
    });
    // Said once, above both.
    expect(el().textContent?.split('until new keys get covered')).toHaveLength(
      2
    );
    expect(words('cp-apply-later')).toContain('until new keys get covered');
    expect(el().textContent).toContain('Admins need a grant.');
    expect(words('cp-apply-new-keys')).toBe('Mask new keys first');
    expect(words('cp-apply-confirm')).toBe('Save settings only');
  });
});

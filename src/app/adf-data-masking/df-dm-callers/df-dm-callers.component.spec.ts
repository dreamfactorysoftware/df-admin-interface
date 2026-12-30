import { TestBed } from '@angular/core/testing';
import { EMPTY, of } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfRealValuesService } from 'src/app/shared/access/df-real-values.service';
import { DfValuesDialog } from 'src/app/shared/access/df-values-dialog';
import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import type { RealValues } from 'src/app/shared/access/real-values';
import { dmTransloco } from '../dm-testing';
import { DfDmCallersComponent } from './df-dm-callers.component';

describe('DfDmCallersComponent', () => {
  const values = realValues(
    [
      valuesCaller('key', 7, {
        reads: [reads('db', 'people', { email: 'real' })],
        lastReadAt: '2026-01-01T00:00:00Z',
      }),
      valuesCaller('agent_as_admin', 'x'),
    ],
    { ask: true } as Partial<RealValues>
  );

  function create(answer: unknown = null) {
    const open = jest.fn(() => of(answer));
    TestBed.configureTestingModule({
      imports: [DfDmCallersComponent, dmTransloco()],
      providers: [
        provideRealValues(values, { set: jest.fn(() => EMPTY) }),
        { provide: DfValuesDialog, useValue: { open } },
        {
          provide: DfCallersService,
          useValue: {
            live$: of([
              { keyId: 7, createdAt: new Date('2026-06-01T00:00:00Z') },
            ]),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfDmCallersComponent);
    fixture.componentRef.setInput('values', values);
    fixture.detectChanges();
    const press = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`).click();
    const { set } = TestBed.inject(DfRealValuesService);
    return { fixture, press, open, set };
  }

  it('shows the effect before both defaults are masked', () => {
    const { press, open, set } = create();
    press('dm-defaults-mask');
    expect(open).toHaveBeenCalledWith({ defaults: 'both', to: 'masked' });
    expect(set).not.toHaveBeenCalled();
  });

  it('saves what the dialog was answered with', () => {
    const { press, set } = create({ changes: [], newKeys: 'masked' });
    press('dm-defaults-mask');
    expect(set).toHaveBeenCalledWith([], { newKeys: 'masked' });
  });

  it('ends the question without a change when real values are kept', () => {
    const { press, open, set } = create();
    press('dm-defaults-keep');
    expect(open).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith([], { defaultsAnswered: true });
  });

  it('can mask AI alone where it shares the row of the administrators', () => {
    const { fixture, press, open } = create();
    const admins = valuesCaller('admins', 'x');
    fixture.componentRef.setInput('values', {
      ...values,
      byColumn: true,
      callers: [admins, valuesCaller('agent_as_admin', 'x')].map(c => ({
        ...c,
        reads: [reads('db', 'people', { email: 'real' })],
      })),
    });
    fixture.detectChanges();
    press('dm-mask-ai');
    expect(open).toHaveBeenCalledWith({
      caller: expect.objectContaining({ kind: 'agent_as_admin' }),
      to: 'masked',
    });
  });

  it('does not show the reads of an older key with the same number', () => {
    const { fixture } = create();
    const [key] = values.callers;
    expect(fixture.componentInstance.lastRead(key)).toBeNull();
    const later = { ...key, lastReadAt: '2026-07-01T00:00:00Z' };
    expect(fixture.componentInstance.lastRead(later)).toBe(later.lastReadAt);
  });

  it('names the columns that new keys get otherwise', () => {
    const { fixture } = create();
    const said = () =>
      fixture.nativeElement
        .querySelector('[data-testid="dm-new-keys-but"]')
        ?.textContent.trim();
    expect(said()).toBeUndefined();
    const email = { service: 'db', table: 'people', column: 'email' };
    fixture.componentRef.setInput('values', {
      ...values,
      newKeys: 'real',
      newKeysColumns: [{ ...email, values: 'masked' }],
    });
    fixture.detectChanges();
    expect(said()).toMatch(/email/);
  });
});

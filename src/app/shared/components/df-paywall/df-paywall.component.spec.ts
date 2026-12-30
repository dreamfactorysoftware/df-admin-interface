import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject } from 'rxjs';
import { DfPaywallService } from '../../services/df-paywall.service';
import { DfSystemConfigDataService } from '../../services/df-system-config-data.service';
import { DfTrialService } from '../../services/df-trial.service';
import { DfUserDataService } from '../../services/df-user-data.service';
import { showBooking } from '../../utilities/calendly';
import { DfPaywallComponent } from './df-paywall.component';

jest.mock('../../utilities/calendly', () => ({
  showBooking: jest.fn(() => Promise.resolve()),
}));
/* eslint-disable-next-line @typescript-eslint/no-var-requires */
const en = require('../../../../assets/i18n/en.json');

describe('DfPaywallComponent', () => {
  const trial$ = new BehaviorSubject<object | null>(null);
  const booking = showBooking as jest.Mock;

  function show(serviceName = 'Oracle') {
    TestBed.configureTestingModule({
      imports: [
        DfPaywallComponent,
        TranslocoTestingModule.forRoot({
          langs: { en },
          preloadLangs: true,
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        { provide: DfPaywallService, useValue: { trackPaywallHit: jest.fn() } },
        { provide: DfSystemConfigDataService, useValue: {} },
        { provide: DfUserDataService, useValue: {} },
        { provide: DfTrialService, useValue: { trial$ } },
      ],
    });
    const fixture = TestBed.createComponent(DfPaywallComponent);
    fixture.componentRef.setInput('serviceName', serviceName);
    fixture.detectChanges();
    const q = <T extends HTMLElement>(id: string) =>
      fixture.nativeElement.querySelector(`[data-testid=${id}]`) as T;
    const talk = () => {
      q('paywall-talk').click();
      fixture.detectChanges();
    };
    return { q, talk, fixture };
  }

  beforeEach(() => {
    booking.mockClear();
    trial$.next(null);
  });

  it('leads to the trial in a new tab, without a word about this server', () => {
    const link = show().q<HTMLAnchorElement>('paywall-trial');
    expect(link.textContent?.trim()).toBe('Try it for 30 days');
    expect(link.getAttribute('href')).toBe('https://portal.dreamfactory.com');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.classList).toContain('mat-mdc-unelevated-button');
  });

  it('shows phone, mail and the calendar when somebody wants to talk', async () => {
    const { q, talk } = show();
    expect(booking).not.toHaveBeenCalled();
    expect(q('paywall-contact').hidden).toBe(true);
    talk();
    expect(q('paywall-contact').hidden).toBe(false);
    expect(q('paywall-talk').getAttribute('aria-expanded')).toBe('true');
    expect(booking).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    talk();
    expect(q('paywall-contact').hidden).toBe(true);
    talk();
    expect(booking).toHaveBeenCalledTimes(1);
  });

  it('asks for the calendar again when it did not come', async () => {
    booking.mockImplementationOnce((calendar: HTMLElement) => {
      calendar.hidden = true;
      return Promise.resolve();
    });
    const { talk } = show();
    talk();
    await Promise.resolve();
    talk();
    talk();
    expect(booking).toHaveBeenCalledTimes(2);
  });

  it.each(['active', 'expired'])(
    'offers no trial where there is one already (%s)',
    status => {
      trial$.next({ status });
      const { q } = show();
      expect(q('paywall-trial')).toBeNull();
      expect(q('paywall-talk').classList).toContain(
        'mat-mdc-unelevated-button'
      );
    }
  );
});

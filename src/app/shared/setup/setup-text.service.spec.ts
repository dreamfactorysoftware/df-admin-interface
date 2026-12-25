import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfSetupService } from './df-setup.service';
import { DfSetupTextService } from './setup-text.service';
import { PortCell, SetupItem } from './setup.types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');

describe('DfSetupTextService', () => {
  it('counts one column as one', () => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [{ provide: DfSetupService, useValue: {} }],
    });
    const text = TestBed.inject(DfSetupTextService);
    const status = (state: string, count: number) =>
      text.status('mask', { state, count } as PortCell);
    expect(status('open', 1)).toBe('1 sensitive column not masked');
    expect(status('open', 2)).toBe('2 sensitive columns not masked');
    expect(status('ok', 1)).toBe('1 column masked');
    expect(status('open', 0)).toBe('To do');
    const headline = (count?: number) =>
      text.headline({ id: 'mask', api: 'Claims', count } as SetupItem);
    expect(headline(1)).toBe('1 sensitive column in Claims is not masked');
    expect(headline(3)).toBe('3 sensitive columns in Claims are not masked');
    expect(headline()).toBe('Claims has not been checked for sensitive data');
  });
});

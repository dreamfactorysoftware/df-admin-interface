import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfNewKeysRealComponent } from './df-new-keys-real.component';
import { DfRealValuesService } from './df-real-values.service';
import { DfValuesDialog } from './df-values-dialog';
import { realValues } from './real-values.fixture';
import type { RealValues } from './real-values';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('../../../assets/i18n/en.json');

describe('DfNewKeysRealComponent', () => {
  let open: jest.Mock;
  let set: jest.Mock;
  function create(over: Partial<RealValues>, answer: unknown = null) {
    open = jest.fn(() => of(answer));
    set = jest.fn(() => of(null));
    TestBed.configureTestingModule({
      imports: [
        DfNewKeysRealComponent,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: DfValuesDialog, useValue: { open } },
        { provide: DfRealValuesService, useValue: { set } },
      ],
    });
    const fixture = TestBed.createComponent(DfNewKeysRealComponent);
    fixture.componentRef.setInput('values', realValues([], over));
    fixture.detectChanges();
    return {
      fixture,
      host: fixture.nativeElement as HTMLElement,
      button: fixture.nativeElement.querySelector('button') as HTMLElement,
    };
  }

  it('says it, and shows the effect before anything is changed', () => {
    const { host, button } = create({ newKeys: 'real', canSet: true });
    expect(host.textContent).toContain(en.newKeysReal.text);
    button.click();
    expect(open).toHaveBeenCalledWith({ defaults: 'newKeys', to: 'masked' });
    expect(set).not.toHaveBeenCalled();
  });

  it('says afterwards what holds now', () => {
    const { fixture, host, button } = create(
      { newKeys: 'real', canSet: true },
      { newKeys: 'masked' }
    );
    const changed = jest.fn();
    fixture.componentInstance.changed.subscribe(changed);
    button.click();
    fixture.detectChanges();
    expect(set).toHaveBeenCalledWith([], { newKeys: 'masked' });
    expect(changed).toHaveBeenCalled();
    expect(host.textContent).toContain(en.newKeysReal.done);
  });

  it('is silent where new keys are covered, or somebody may not change it', () => {
    expect(create({ newKeys: 'masked', canSet: true }).button).toBeNull();
    TestBed.resetTestingModule();
    const { host } = create({ newKeys: 'real', canSet: false });
    expect(host.textContent?.trim()).toBe('');
  });
});

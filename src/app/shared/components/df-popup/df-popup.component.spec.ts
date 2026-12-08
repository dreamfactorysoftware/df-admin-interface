import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { provideTransloco, TranslocoService } from '@ngneat/transloco';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TranslocoHttpLoader } from '../../../transloco-loader';
import { PopupComponent } from './df-popup.component';
import { PopupOverlayService } from './popup-overlay.service';
import { POPUP_CONFIG } from './popup-config';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import { ROUTES } from '../../types/routes';

describe('PopupComponent (password security notice)', () => {
  const router = { navigate: jest.fn() };
  const overlay = { close: jest.fn() };
  const auth = { logout: jest.fn() };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PopupComponent, HttpClientTestingModule],
      providers: [
        provideTransloco({
          config: { defaultLang: 'en', availableLangs: ['en'] },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        { provide: Router, useValue: router },
        { provide: PopupOverlayService, useValue: overlay },
        { provide: DfAuthService, useValue: auth },
        {
          provide: POPUP_CONFIG,
          useValue: { message: '', showRemindMeLater: true },
        },
      ],
    });
  });

  afterEach(() => jest.clearAllMocks());

  it('"Update Password Now" opens Profile > Password without logging out', () => {
    const component = TestBed.createComponent(PopupComponent).componentInstance;

    component.closePopup(true);

    expect(overlay.close).toHaveBeenCalled();
    expect(auth.logout).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith([ROUTES.PROFILE], {
      queryParams: { tab: 'password' },
    });
  });

  it('"Remind me later" only closes the notice', () => {
    const component = TestBed.createComponent(PopupComponent).componentInstance;

    component.closePopup(false);

    expect(overlay.close).toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('states the 16-character minimum in the default text', () => {
    const component = TestBed.createComponent(PopupComponent).componentInstance;
    component.config = { message: '', showRemindMeLater: true };
    expect(component.message).toContain('16 characters');
  });
});

import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { TranslocoHttpLoader } from '../../../transloco-loader';
import {
  ADMINS_VISIBILITY_URL,
  DfManageAdminsComponent,
} from './df-manage-admins.component';
import { DfUserDataService } from '../../shared/services/df-user-data.service';
import { DfSystemConfigDataService } from '../../shared/services/df-system-config-data.service';
import { DfSnackbarService } from '../../shared/services/df-snackbar.service';

// Class logic only: the template's table is replaced, so no table services.
describe('DfManageAdminsComponent visibility setting', () => {
  const userData$ = new BehaviorSubject<unknown>(null);
  const environment$ = new BehaviorSubject<unknown>({});
  const fetchEnvironmentData = jest.fn();
  const openSnackBar = jest.fn();
  let http: HttpTestingController;

  const create = () => {
    const fixture = TestBed.createComponent(DfManageAdminsComponent);
    fixture.componentInstance.ngOnInit();
    return fixture.componentInstance;
  };

  beforeEach(() => {
    userData$.next(null);
    environment$.next({});
    fetchEnvironmentData.mockReset().mockReturnValue(of({}));
    openSnackBar.mockReset();
    TestBed.configureTestingModule({
      imports: [DfManageAdminsComponent, HttpClientTestingModule],
      providers: [
        provideTransloco({
          config: { defaultLang: 'en', availableLangs: ['en'] },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        { provide: DfUserDataService, useValue: { userData$ } },
        {
          provide: DfSystemConfigDataService,
          useValue: { environment$, fetchEnvironmentData },
        },
        { provide: DfSnackbarService, useValue: { openSnackBar } },
      ],
    }).overrideComponent(DfManageAdminsComponent, {
      set: { imports: [], template: '' },
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const env = (adminsVisibleToNonRoot?: boolean) => ({
    platform: { adminsVisibleToNonRoot },
  });

  it('offers the setting to the root admin when the backend has it', () => {
    userData$.next({ isSysAdmin: true, isRootAdmin: true });
    environment$.next(env(true));
    const c = create();
    expect(c.canManage).toBe(true);
    expect(c.canChangeVisibility).toBe(true);
    expect(c.visibleToNonRoot).toBe(true);
  });

  it('hides the setting when the backend does not report it', () => {
    userData$.next({ isSysAdmin: true, isRootAdmin: true });
    environment$.next(env(undefined));
    expect(create().canChangeVisibility).toBe(false);
  });

  it('hides the setting without df-compliance', () => {
    userData$.next({ isSysAdmin: true });
    environment$.next(env(false));
    const c = create();
    expect(c.canManage).toBe(true);
    expect(c.canChangeVisibility).toBe(false);
  });

  it('gives another admin the list read only and no setting', () => {
    userData$.next({ isSysAdmin: true, isRootAdmin: false });
    environment$.next(env(true));
    const c = create();
    expect(c.canManage).toBe(false);
    expect(c.canChangeVisibility).toBe(false);
  });

  it('saves the choice, reloads the environment and confirms', () => {
    userData$.next({ isSysAdmin: true, isRootAdmin: true });
    environment$.next(env(false));
    const c = create();
    c.setVisibility(true);
    expect(c.savingVisibility).toBe(true);
    const req = http.expectOne(ADMINS_VISIBILITY_URL);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ value: true });
    req.flush({ value: true });
    expect(fetchEnvironmentData).toHaveBeenCalledTimes(1);
    expect(openSnackBar).toHaveBeenCalledWith(expect.any(String), 'success');
    expect(c.visibleToNonRoot).toBe(true);
    expect(c.savingVisibility).toBe(false);
  });

  it('shows the stored value again when saving fails', () => {
    userData$.next({ isSysAdmin: true, isRootAdmin: true });
    environment$.next(env(false));
    const c = create();
    c.setVisibility(true);
    http
      .expectOne(ADMINS_VISIBILITY_URL)
      .flush({}, { status: 403, statusText: 'Forbidden' });
    expect(c.visibleToNonRoot).toBe(false);
    expect(c.savingVisibility).toBe(false);
    expect(openSnackBar).not.toHaveBeenCalled();
    expect(fetchEnvironmentData).not.toHaveBeenCalled();
  });

  it('keeps the saved value when only the environment reload fails', () => {
    userData$.next({ isSysAdmin: true, isRootAdmin: true });
    environment$.next(env(false));
    fetchEnvironmentData.mockReturnValue(throwError(() => new Error('500')));
    const c = create();
    c.setVisibility(true);
    http.expectOne(ADMINS_VISIBILITY_URL).flush({ value: true });
    expect(c.visibleToNonRoot).toBe(true);
    expect(c.savingVisibility).toBe(false);
    expect(openSnackBar).toHaveBeenCalledWith(expect.any(String), 'success');
  });
});

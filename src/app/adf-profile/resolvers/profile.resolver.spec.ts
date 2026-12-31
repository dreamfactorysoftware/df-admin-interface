import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { Observable, firstValueFrom, of, throwError } from 'rxjs';
import { DfSnackbarService } from '../../shared/services/df-snackbar.service';
import { DfProfileService } from '../services/df-profile.service';
import { profileResolver } from './profile.resolver';

describe('profileResolver', () => {
  const openError = jest.fn();
  const resolve = (answer: Observable<unknown>) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: DfSnackbarService, useValue: { openError } },
        {
          provide: DfProfileService,
          useValue: { getProfile: () => answer },
        },
      ],
    });
    return firstValueFrom(
      TestBed.runInInjectionContext(() =>
        profileResolver({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)
      ) as Observable<unknown>
    );
  };
  beforeEach(() => openError.mockReset());

  it('gives the profile', async () => {
    const profile = { email: 'a@example.com' };
    await expect(resolve(of(profile))).resolves.toBe(profile);
  });

  it.each([401, 403])(
    'opens the page without one where the server answers %s',
    async status => {
      await expect(resolve(throwError(() => ({ status })))).resolves.toBeNull();
      expect(openError).not.toHaveBeenCalled();
    }
  );

  it('says what else went wrong and keeps the page before', async () => {
    const error = { status: 500, message: 'No answer' };
    await expect(resolve(throwError(() => error))).rejects.toBe(error);
    expect(openError).toHaveBeenCalledWith(error);
  });
});

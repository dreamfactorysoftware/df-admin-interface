import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@ngneat/transloco';
import { Observable, Subject, throwError } from 'rxjs';
import { textsGuard } from './texts.guard';

describe('textsGuard', () => {
  const load = jest.fn();
  const run = () =>
    TestBed.runInInjectionContext(() =>
      textsGuard('roles', 'users')({} as never, {} as never)
    ) as Observable<boolean>;

  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        {
          provide: TranslocoService,
          useValue: { load, getActiveLang: () => 'en' },
        },
      ],
    })
  );

  it('opens the page when every text is there', () => {
    const files: Record<string, Subject<unknown>> = {
      'roles/en': new Subject(),
      'users/en': new Subject(),
    };
    load.mockImplementation((path: string) => files[path]);
    const open = jest.fn();
    run().subscribe(open);
    files['roles/en'].next({});
    files['roles/en'].complete();
    expect(open).not.toHaveBeenCalled();
    files['users/en'].next({});
    files['users/en'].complete();
    expect(open).toHaveBeenCalledWith(true);
  });

  it('opens the page without them when they cannot be loaded', () => {
    load.mockReturnValue(throwError(() => new Error('offline')));
    const open = jest.fn();
    run().subscribe(open);
    expect(open).toHaveBeenCalledWith(true);
  });
});

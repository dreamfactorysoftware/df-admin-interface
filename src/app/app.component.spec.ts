import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { Event, NavigationError, Router } from '@angular/router';
import { Location } from '@angular/common';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { Subject } from 'rxjs';
import { DfErrorService } from './shared/services/df-error.service';
import { AppComponent } from './app.component';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

describe('AppComponent', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [
        RouterTestingModule,
        HttpClientTestingModule,
        AppComponent,
        MatDialogModule,
        MatSnackBarModule,
        NoopAnimationsModule,
      ],
    })
  );

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  function failing() {
    const router = TestBed.inject(Router);
    const events = new Subject<Event>();
    jest.spyOn(router, 'events', 'get').mockReturnValue(events);
    const go = jest.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const address = jest.spyOn(TestBed.inject(Location), 'replaceState');
    TestBed.createComponent(AppComponent).componentInstance['showLoadError']();
    const fail = (error: unknown) =>
      events.next(new NavigationError(1, '/roles/9', error));
    return { router, go, address, fail };
  }

  it('shows a page that failed on first load as such, under its own address', async () => {
    const { router, go, address, fail } = failing();
    fail({ status: 404, __appError: true });
    expect(go).toHaveBeenCalledWith(
      '/not-found',
      expect.objectContaining({ skipLocationChange: true })
    );
    expect(TestBed.inject(DfErrorService).error).toBeNull();
    fail({ status: 500, __appError: true });
    expect(go).toHaveBeenLastCalledWith(
      '/error',
      expect.objectContaining({
        skipLocationChange: true,
        state: expect.objectContaining({ retryUrl: '/roles/9' }),
      })
    );
    expect(TestBed.inject(DfErrorService).error?.status).toBe(500);
    await Promise.resolve();
    await Promise.resolve();
    expect(address).toHaveBeenCalledWith('/roles/9', '', expect.anything());
    // Inside the app the page someone came from stays.
    go.mockClear();
    router.navigated = true;
    fail({ status: 500, __appError: true });
    expect(go).not.toHaveBeenCalled();
  });

  it('opens the page asked for after loading the new files', () => {
    jest.spyOn(console, 'error').mockImplementation();
    sessionStorage.clear();
    const { go, fail } = failing();
    const open = jest.spyOn(TestBed.inject(Location), 'go');
    fail(new Error('Loading chunk 7 failed.'));
    expect(open).toHaveBeenCalledWith('/roles/9');
    expect(go).not.toHaveBeenCalled();
  });

  it('applies the theme on pages without a theme control', () => {
    localStorage.setItem('isPhosphor', 'true');
    TestBed.createComponent(AppComponent);
    expect(document.body.classList).toContain('phosphor-theme');
    localStorage.removeItem('isPhosphor');
  });

  it('skips to the content', () => {
    const main = document.createElement('main');
    main.id = 'main';
    main.tabIndex = -1;
    document.body.append(main);
    TestBed.createComponent(AppComponent).componentInstance.skip();
    expect(document.activeElement).toBe(main);
    main.remove();
  });
});

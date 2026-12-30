import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import {
  Event,
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationStart,
  Router,
} from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule, Translation } from '@ngneat/transloco';
import { Subject } from 'rxjs';
import { DfErrorService } from '../services/df-error.service';
import { AppError } from '../utilities/app-error';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { DfPageHeadComponent } from './df-page-head.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const EN: Translation = require('../../../assets/i18n/en.json');

describe('DfPageHeadComponent', () => {
  let fixture: ComponentFixture<DfPageHeadComponent>;
  let events: Subject<Event>;

  /** On a page: its address, the parameters and the data of its route. */
  function open(url: string, params = {}, data = {}, path = 'x') {
    TestBed.configureTestingModule({
      imports: [
        DfPageHeadComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: EN },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
    });
    const router = TestBed.inject(Router);
    events = new Subject();
    jest.spyOn(router, 'events', 'get').mockReturnValue(events);
    jest.spyOn(router, 'url', 'get').mockReturnValue(url);
    Object.defineProperty(router, 'routerState', {
      value: { snapshot: { root: { params, data, routeConfig: { path } } } },
    });
    fixture = TestBed.createComponent(DfPageHeadComponent);
    events.next(new NavigationEnd(1, url, url));
    fixture.detectChanges();
  }
  const head = () => {
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const back = el.querySelector('a.back');
    return {
      title: el.querySelector('h1.page-header')?.textContent?.trim(),
      back: back?.textContent?.replace('←', '').trim(),
      to: back?.getAttribute('href'),
    };
  };

  it('a list leads back to Everything', () => {
    open('/api-connections/api-keys');
    expect(head()).toEqual({
      title: 'Keys',
      back: 'Everything',
      to: '/everything',
    });
    expect(document.title).toBe('Keys | DreamFactory');
  });

  it('a record leads back to its list, whatever stands in the address', () => {
    open(
      '/api-connections/api-keys/12?tab=calls',
      { id: '12' },
      { data: { name: 'Shop' } }
    );
    expect(head()).toEqual({
      title: 'Shop',
      back: 'Keys',
      to: '/api-connections/api-keys',
    });
  });

  it('leads back to the page one came from, with its filters', () => {
    const from = '/activity?view=changes';
    open(from, {}, {}, 'activity');
    TestBed.inject(DfSnackbarService).setPageLabel(from, 'Changes');
    fixture.detectChanges();
    const to = '/api-connections/api-keys/12';
    events.next(new NavigationStart(2, to));
    jest.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue(to);
    events.next(new NavigationEnd(2, to, to));
    expect(head()).toMatchObject({
      back: 'Changes',
      to: '/activity?view=changes',
    });
  });

  it('never calls a page by its number', () => {
    const from = '/home/live/4';
    open(from, { keyId: '4' });
    expect(document.title).toBe('First calls | DreamFactory');
    const to = '/api-connections/api-keys/12';
    events.next(new NavigationStart(2, to));
    jest.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue(to);
    Object.assign(TestBed.inject(Router).routerState.snapshot.root, {
      params: { id: '12' },
    });
    events.next(new NavigationEnd(2, to, to));
    expect(head()).toMatchObject({ back: 'First calls', to: from });
    // The page says its name once it knows it.
    expect(document.title).toBe('Keys | DreamFactory');
    TestBed.inject(DfSnackbarService).setPageLabel(to, 'Shop');
    expect(document.title).toBe('Shop | DreamFactory');
  });

  it('does not lead back to a deleted record, also when sent on', () => {
    const from = '/ai/mcp/12';
    open(from, { id: '12' }, { data: { name: 'Gone' } });
    const router = TestBed.inject(Router);
    const now = jest.spyOn(router, 'getCurrentNavigation');
    now.mockReturnValue({ extras: { replaceUrl: true } } as never);
    events.next(new NavigationStart(2, '/ai/mcp'));
    const sentOn = NavigationCancellationCode.Redirect;
    events.next(new NavigationCancel(2, '/ai/mcp', '', sentOn));
    now.mockReturnValue({ extras: {} } as never);
    events.next(new NavigationStart(3, '/agents'));
    jest.spyOn(router, 'url', 'get').mockReturnValue('/agents');
    events.next(new NavigationEnd(3, '/agents', '/agents'));
    expect(head().to).toBe('/everything');
  });

  it('an address that only groups others is no way back', () => {
    open('/system-settings/config/cache');
    expect(head().to).toBe('/everything');
  });

  it('calls a record what its page says, on top and in the tab', () => {
    const url = '/ai/semantic-catalog/orders_db';
    open(url, { service: 'orders_db' });
    expect(head().title).toBe('orders_db');
    TestBed.inject(DfSnackbarService).setPageLabel(url, 'Orders');
    expect(head().title).toBe('Orders');
    expect(document.title).toBe('Orders | DreamFactory');
    // Of another page: it never stands here.
    TestBed.inject(DfSnackbarService).setPageLabel('/other', 'Else');
    expect(head().title).toBe('orders_db');
  });

  it('the settings of an API lead back to the API by its name', () => {
    const url = '/api-connections/api-types/database/12?view=settings';
    open(url, { id: '12' });
    TestBed.inject(DfSnackbarService).setPageLabel(
      url,
      'Shop settings',
      'Shop'
    );
    expect(head()).toEqual({
      title: 'Shop settings',
      back: 'Shop',
      to: '/api-connections/api-types/database/12',
    });
    expect(
      fixture.nativeElement.querySelector('[data-testid="settings-back"]')
    ).toBeTruthy();
  });

  it('a page below a record leads back to the record by its name', () => {
    const url = '/api-connections/role-based-access/1/scope';
    open(url, { id: '1' });
    const to = '/api-connections/role-based-access/1';
    expect(head()).toMatchObject({ back: 'Roles', to });
    TestBed.inject(DfSnackbarService).setPageLabel(url, 'Reach', 'Analyst');
    expect(head()).toMatchObject({ back: 'Analyst', to });
  });

  it('names an address that nobody knows', () => {
    open('/nowhere/at/all', {}, {}, '**');
    expect(head().title).toBe('Page not found');
  });

  it('a page with a headline of its own can name the tab', () => {
    const url = '/activity?view=changes';
    open(url);
    expect(head().title).toBeUndefined();
    TestBed.inject(DfSnackbarService).setPageLabel(url, 'Changes');
    expect(head().title).toBeUndefined();
    expect(document.title).toBe('Changes | DreamFactory');
  });

  it('making an agent has a headline from here', () => {
    open('/ai/mcp/create');
    expect(head().title).toBeTruthy();
  });

  it.each([
    '/home',
    '/home/draft',
    '/everything',
    '/api-security',
    '/ai/mcp/7',
  ])('leaves %s to write its own', url => {
    open(url);
    expect(head().title).toBeUndefined();
    expect(document.title).toContain('DreamFactory');
  });

  it('names an address no page answers to, also below a page with its own', () => {
    open('/home/nothing/here', {}, {}, '**');
    expect(head().title).toBeTruthy();
  });

  it('makes room for an error', () => {
    open('/api-connections/api-keys');
    TestBed.inject(DfErrorService).error = { status: 500 } as AppError;
    expect(head().title).toBeUndefined();
  });
});

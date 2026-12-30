import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfLogViewerComponent } from './df-log-viewer.component';
import { parseLog } from './log-entries';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpClientTestingModule,
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import {
  TranslocoService,
  TranslocoTestingModule,
  provideTransloco,
} from '@ngneat/transloco';
import { TranslocoHttpLoader } from 'src/transloco-loader';
import { BehaviorSubject, of } from 'rxjs';
import { ActivatedRoute, Params } from '@angular/router';
import { caseInterceptor } from 'src/app/shared/interceptors/case.interceptor';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

const JSON_TYPE = { headers: { 'Content-Type': 'application/json' } };

describe('DfLogViewerComponent', () => {
  let component: DfLogViewerComponent;
  let fixture: ComponentFixture<DfLogViewerComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfLogViewerComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
      ],
      providers: [
        provideTransloco({
          config: {
            defaultLang: 'en',
            availableLangs: ['en'],
          },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({}),
            queryParams: of({}),
            snapshot: { data: { data: '' }, paramMap: new Map() },
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfLogViewerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('breaks long lines', () => {
    component.content = 'a,b';
    fixture.detectChanges();
    expect(component.editor.wrap).toBe(true);
  });
});

describe('DfLogViewerComponent with a log', () => {
  const LOG = [
    '[2026-12-25T10:00:00.000000+00:00] local.INFO: Started',
    '[2026-12-25 10:01:00] local.ERROR: No access {"code":1045}',
    '#0 trace',
    '[2026-12-25T10:02:00.000000+00:00] local.WARNING: Slow',
    '',
  ].join('\n');

  it('reads entries, newest first, with their trace', () => {
    const entries = parseLog(LOG);
    expect(entries.map(e => e.message)).toEqual([
      'Slow',
      'No access',
      'Started',
    ]);
    expect(entries[1]).toMatchObject({
      level: 'Error',
      group: 'error',
      at: new Date(Date.UTC(2026, 11, 25, 10, 1)),
      details: '{"code":1045}\n#0 trace',
    });
  });

  it('gives no entries for any other file', () => {
    expect(parseLog('a,b\n1,2')).toEqual([]);
    expect(parseLog('')).toEqual([]);
    expect(parseLog(undefined)).toEqual([]);
  });

  it('filters by level and text', () => {
    TestBed.configureTestingModule({
      imports: [
        DfLogViewerComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { queryParams: of({}), snapshot: { data: { data: LOG } } },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfLogViewerComponent);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    const rows = () => page.querySelectorAll('[data-testid=log-entry]');
    expect(rows()).toHaveLength(3);

    page.querySelector<HTMLElement>('[data-testid=log-error]')?.click();
    fixture.detectChanges();
    expect(rows()).toHaveLength(1);

    fixture.componentInstance.clear();
    fixture.componentInstance.text = 'slow';
    fixture.componentInstance.filter();
    fixture.detectChanges();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Warning');
  });
});

describe('DfLogViewerComponent for one call', () => {
  function open(query: Params, answer: object | null) {
    const params = new BehaviorSubject<Params>(query);
    TestBed.configureTestingModule({
      imports: [
        DfLogViewerComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideHttpClient(withInterceptors([caseInterceptor])),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: {
            queryParams: params,
            snapshot: {
              data: { type: 'logs' },
              paramMap: new Map([['entity', 'dreamfactory.log']]),
            },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfLogViewerComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const asked = http.expectOne(r => r.url.endsWith('request_log'));
    if (answer) asked.flush(answer, JSON_TYPE);
    else asked.flush({}, { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    const find = (id: string) =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll(
          `[data-testid=${id}]`
        )
      ).map(one => one.textContent?.trim());
    return { asked: asked.request.params, find, params, fixture, http };
  }
  const line = (level: string, message: string) => ({
    at: '2026-12-25 10:00:00',
    level,
    message,
  });

  it('shows only its lines, oldest first', () => {
    const { asked, find } = open(
      { call: '17' },
      {
        resource: [line('info', 'Started'), line('error', 'No table\n#0 x')],
        meta: { state: 'found', first_error: 1, more: true, id: 17 },
      }
    );
    expect(asked.get('view')).toBe('log');
    expect(asked.get('id')).toBe('17');
    const entries = find('log-entry');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toContain('Info');
    expect(entries[1]).toContain('Error');
    expect(find('log-more')).toHaveLength(1);
    expect(find('log-search')).toHaveLength(0);
  });

  it('says why there are none', () => {
    const { asked, find } = open(
      { number: 'abc' },
      { resource: [], meta: { state: 'not_recorded' } }
    );
    expect(asked.get('trace_id')).toBe('abc');
    expect(find('log-state')[0]).toContain('not_recorded');
  });

  it('says so when it could not be read', () => {
    expect(open({ call: '1' }, null).find('log-state')[0]).toContain('failed');
  });

  it('reads the whole file only when asked to', () => {
    const { params, http } = open(
      { call: '1' },
      { resource: [], meta: { state: 'none' } }
    );
    http.expectNone(r => r.url.includes('dreamfactory.log'));
    params.next({});
    http.expectOne(r => r.url.includes('logs/dreamfactory.log'));
  });
});

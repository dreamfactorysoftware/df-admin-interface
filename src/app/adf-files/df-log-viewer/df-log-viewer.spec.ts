import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfLogViewerComponent } from './df-log-viewer.component';
import { parseLog } from './log-entries';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import {
  TranslocoService,
  TranslocoTestingModule,
  provideTransloco,
} from '@ngneat/transloco';
import { TranslocoHttpLoader } from 'src/transloco-loader';
import { of } from 'rxjs';
import { ActivatedRoute } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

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
        { provide: ActivatedRoute, useValue: { data: of({ data: LOG }) } },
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

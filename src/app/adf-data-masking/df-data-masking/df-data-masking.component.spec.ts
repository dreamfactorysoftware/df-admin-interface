import { provideRealValues } from 'src/app/shared/access/real-values.fixture';
import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import {
  ActivatedRoute,
  Router,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { EMPTY, of } from 'rxjs';
import { TranslocoService } from '@ngneat/transloco';
import { DfDataMaskingComponent } from './df-data-masking.component';
import { DfPaywallComponent } from 'src/app/shared/components/df-paywall/df-paywall.component';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
import { DataMaskingStore } from '../data-masking.store';
import { DfDmColumnsComponent } from '../df-dm-columns/df-dm-columns.component';
import { dmTransloco } from '../dm-testing';
import { MaskingMode } from '../data-masking.types';

let mayOpen = true;

function fakeStore(mode: MaskingMode = 'preview') {
  return {
    overview: {
      mode,
      scan: { status: 'idle', columns: 10 },
      counts: { masked: 167, review: 20, clear: 300 },
      you: { canGrant: true, seesRealValues: false },
    } as {
      mode: MaskingMode;
      scan: { status: string; columns: number };
      counts: { masked: number; review: number; clear: number };
      you: { canGrant: boolean; seesRealValues: boolean };
    } | null,
    get mode() {
      return this.overview?.mode ?? 'off';
    },
    get counts() {
      return this.overview!.counts;
    },
    get maskedTotal() {
      return this.overview!.counts.masked + this.overview!.counts.review;
    },
    get canLower() {
      return !!this.overview?.you.canGrant;
    },
    get foundColumns() {
      const c = this.overview?.counts;
      return (
        (!!c && c.masked + c.review + c.clear > 0) ||
        (this.overview?.scan.columns ?? 0) > 0
      );
    },
    unscanned: false,
    scanned: true,
    modeSaving: false,
    failed: new Set(),
    services: ['a', 'b', 'c'].map(service => ({
      service,
      label: service,
      tables: [],
      scannedAt: '2026-10-28T00:00:00Z',
    })),
    loading: true,
    loadFailed: false,
    load: jest.fn(),
    loadPeople: jest.fn(),
    loadRuleChanges: jest.fn(),
    unchecked: 0,
    scope: null as string | null,
    allColumns: () => [],
    watchValues: jest.fn(),
    changed$: EMPTY,
    byCaller: false,
    values: null,
    impact: null,
    startWatching: jest.fn(),
    stopWatching: jest.fn(),
    madeByTurnOn: [] as string[],
    setMode: jest.fn(),
    showColumns: jest.fn(),
    showExactly: jest.fn(),
    plural: (k: string, n: number) => `${n} ${k}`,
    t: (k: string, p?: Record<string, unknown>) =>
      p ? `${k}:${JSON.stringify(p)}` : k,
  };
}

describe('DfDataMaskingComponent (mode)', () => {
  let fixture: ComponentFixture<DfDataMaskingComponent>;
  let store: ReturnType<typeof fakeStore>;
  let dialog: { open: jest.Mock };
  let closeWith: boolean | string;

  beforeEach(() => {
    store = fakeStore();
    closeWith = true;
    dialog = {
      open: jest.fn(() => ({ afterClosed: () => of(closeWith) })),
    };
    TestBed.configureTestingModule({
      imports: [
        DfDataMaskingComponent,
        NoopAnimationsModule,
        HttpClientTestingModule,
        dmTransloco(),
      ],
      providers: [
        { provide: DfMayOpenService, useValue: { mayOpen: () => mayOpen } },
        provideRealValues(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({ data: 'ok' }),
            queryParamMap: of(convertToParamMap({})),
          },
        },
      ],
    });
    TestBed.overrideComponent(DfDataMaskingComponent, {
      set: { providers: [{ provide: DataMaskingStore, useValue: store }] },
    });
    TestBed.overrideProvider(MatDialog, { useValue: dialog });
    fixture = TestBed.createComponent(DfDataMaskingComponent);
    fixture.detectChanges();
  });

  it('turning on asks first, with the total', () => {
    fixture.componentInstance.requestMode('on');
    expect(dialog.open).toHaveBeenCalledTimes(1);
    const data = dialog.open.mock.calls[0][1].data;
    // When On, review columns are covered too: the total, once.
    expect(data.message).toContain('187 columns');
    expect(data.danger).toBe(false);
    expect(store.setMode).toHaveBeenCalledWith('on');
  });

  it('the real copy is short and says admins are masked too', () => {
    const real = TestBed.inject(TranslocoService);
    const msg = real.translate('dataMasking.mode.confirmOn.message', {
      what: '187 columns in 3 databases',
    });
    expect(msg).toBe(
      '187 columns in 3 databases will be covered for apps, AI agents and admins, you included.'
    );
  });

  it('leaving On for Preview asks first (masking stops)', () => {
    store.overview!.mode = 'on';
    fixture.componentInstance.requestMode('preview');
    expect(store.setMode).toHaveBeenCalledWith('preview');
    expect(dialog.open).toHaveBeenCalledTimes(1);
    const data = dialog.open.mock.calls[0][1].data;
    expect(data.title).toBe('mode.confirmPreview.title');
    expect(data.danger).toBe(true);
  });

  it('a cancelled On to Preview changes nothing', () => {
    closeWith = false;
    store.overview!.mode = 'on';
    fixture.componentInstance.requestMode('preview');
    expect(store.setMode).not.toHaveBeenCalled();
  });

  it('Preview to Off needs no dialog (nothing was masked)', () => {
    store.overview!.mode = 'preview';
    fixture.componentInstance.requestMode('off');
    expect(dialog.open).not.toHaveBeenCalled();
    expect(store.setMode).toHaveBeenCalledWith('off');
  });

  it('the toggle never shows a mode before it is confirmed', () => {
    closeWith = false;
    const el: HTMLElement = fixture.nativeElement;
    const btn = (m: string) =>
      el.querySelector(`[data-testid="dm-mode-${m}"] button`) as HTMLElement;
    jest.useFakeTimers();
    btn('on').click();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    fixture.detectChanges();
    // Back to the mode in force while the dialog is open, and after cancel.
    expect(fixture.componentInstance.modeGroup!.value).toBe('preview');
    expect(btn('preview').getAttribute('aria-pressed')).toBe('true');
    expect(btn('on').getAttribute('aria-pressed')).toBe('false');
    expect(store.setMode).not.toHaveBeenCalled();
  });

  it('ignores mode requests while a mode change is saving', () => {
    store.modeSaving = true;
    store.overview!.mode = 'off';
    fixture.componentInstance.requestMode('preview');
    expect(store.setMode).not.toHaveBeenCalled();
  });

  it('turning off from On is a danger confirm', () => {
    store.overview!.mode = 'on';
    fixture.componentInstance.requestMode('off');
    const data = dialog.open.mock.calls[0][1].data;
    expect(data.danger).toBe(true);
    expect(store.setMode).toHaveBeenCalledWith('off');
  });

  it('Off to Preview needs no dialog', () => {
    store.overview!.mode = 'off';
    fixture.componentInstance.requestMode('preview');
    expect(dialog.open).not.toHaveBeenCalled();
    expect(store.setMode).toHaveBeenCalledWith('preview');
  });

  it('says where it stands on the first page, with the next step', () => {
    const el: HTMLElement = fixture.nativeElement;
    const status = el.querySelector('[data-testid="dm-status"]')!;
    expect(status.textContent).toContain('Check 20 columns');
    (
      status.querySelector('[data-testid="dm-next-review"]') as HTMLElement
    ).click();
    expect(store.showColumns).toHaveBeenCalledWith('review');
    store.loadFailed = true;
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="dm-status"]')).toBeTruthy();
    // A part of the settings has a next step of its own.
    fixture.componentInstance.tab = 'access';
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="dm-status"]')).toBeNull();
  });

  it('has no mode where every caller has its own switch', () => {
    store.byCaller = true;
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="dm-mode"]')).toBeNull();
    expect(el.querySelector('[data-testid="dm-status"]')).toBeTruthy();
  });

  const button = (m: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(
      `[data-testid="dm-mode-${m}"] button`
    ) as HTMLButtonElement;

  it.each([
    ['no scan', false, undefined],
    ['a scan of empty databases', true, '2026-10-28T00:00:00Z'],
  ])(
    'after %s the switch stays: Preview is open, On says what it waits for',
    (_, scanned, finishedAt) => {
      store.unscanned = !scanned;
      store.scanned = scanned;
      store.overview!.mode = 'off';
      Object.assign(store.overview!.scan, {
        status: 'idle',
        columns: 0,
        finishedAt,
      });
      store.overview!.counts = { masked: 0, review: 0, clear: 0 };
      fixture.detectChanges();
      expect(button('off').disabled).toBe(false);
      expect(button('preview').disabled).toBe(false);
      expect(button('on').disabled).toBe(true);
      expect(
        fixture.nativeElement.querySelector('[data-testid="dm-on-needs-scan"]')
      ).toBeTruthy();
      fixture.componentInstance.requestMode('on');
      expect(dialog.open).not.toHaveBeenCalled();
      expect(store.setMode).not.toHaveBeenCalled();
      // The next scan finds columns: On is offered.
      store.scanned = true;
      store.overview!.scan = { status: 'idle', columns: 12 };
      store.overview!.counts = { masked: 2, review: 0, clear: 10 };
      fixture.detectChanges();
      expect(button('on').disabled).toBe(false);
    }
  );

  it('while the first scan still runs, On waits although columns arrive', () => {
    store.unscanned = false;
    store.scanned = false;
    store.overview!.scan = { status: 'running', columns: 12 };
    fixture.detectChanges();
    expect(button('on').disabled).toBe(true);
  });

  it('with masking On, an admin who cannot lower it sees Off and Preview locked', () => {
    store.overview!.mode = 'on';
    store.overview!.you.canGrant = false;
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const btn = (m: string) =>
      el.querySelector(
        `[data-testid="dm-mode-${m}"] button`
      ) as HTMLButtonElement;
    expect(btn('off').disabled).toBe(true);
    expect(btn('preview').disabled).toBe(true);
    expect(btn('on').disabled).toBe(false);
    expect(
      el.querySelector('[data-testid="dm-mode-lock"]')!.textContent
    ).toContain('Only the super admin can lower the masking mode.');
    fixture.componentInstance.requestMode('off');
    expect(dialog.open).not.toHaveBeenCalled();
    // In Preview the same admin may raise it again.
    store.overview!.mode = 'preview';
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="dm-mode-lock"]')).toBeNull();
    expect(btn('on').disabled).toBe(false);
  });
});

describe('DfDataMaskingComponent (?filter= deep link)', () => {
  function create(
    loading: boolean,
    params: Record<string, string | string[]> = { filter: 'review' }
  ) {
    // loadFailed keeps the tab body out: this is about the shell only.
    const store = {
      ...fakeStore(),
      loading,
      loadFailed: true,
      filter: null as string | null,
      focusService: null as string | null,
    };
    TestBed.configureTestingModule({
      imports: [
        DfDataMaskingComponent,
        NoopAnimationsModule,
        HttpClientTestingModule,
        dmTransloco(),
      ],
      providers: [
        { provide: DfMayOpenService, useValue: { mayOpen: () => mayOpen } },
        provideRealValues(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({ data: 'ok' }),
            queryParamMap: of(convertToParamMap(params)),
          },
        },
      ],
    });
    TestBed.overrideComponent(DfDataMaskingComponent, {
      set: { providers: [{ provide: DataMaskingStore, useValue: store }] },
    });
    const router = TestBed.inject(Router);
    const nav = jest.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(DfDataMaskingComponent);
    fixture.detectChanges();
    return { store, nav };
  }

  it('opens Columns on the filter once loaded, then drops it from the URL', () => {
    const { store, nav } = create(false);
    expect(store.showColumns).toHaveBeenCalledWith('review', null, null);
    expect(nav).toHaveBeenCalledWith(
      [],
      expect.objectContaining({
        queryParams: {
          filter: null,
          caller: null,
          table: null,
          service: null,
          column: null,
        },
      })
    );
  });

  it('opens Columns on the database named in ?service=', () => {
    expect(
      create(false, { service: 'crm' }).store.showColumns
    ).toHaveBeenCalledWith(null, null, 'crm');
  });

  it('opens exactly the columns named in ?column=', () => {
    const column = ['crm.a.ssn', 'crm.b.mail'];
    const { store } = create(false, { column });
    expect(store.showExactly).toHaveBeenCalledWith(column);
  });

  it('hands the database to the first Columns view while loading', () => {
    const { store } = create(true, { service: 'crm' });
    expect(store.focusService).toBe('crm');
    expect(store.showColumns).not.toHaveBeenCalled();
  });

  it('hands the filter to the first Columns view while loading', () => {
    const { store } = create(true);
    expect(store.filter).toBe('review');
    expect(store.showColumns).not.toHaveBeenCalled();
  });
});

@Component({ selector: 'df-dm-columns', standalone: true, template: '' })
class StubColumnsComponent {}

describe('DfDataMaskingComponent (more)', () => {
  afterEach(() => (mayOpen = true));

  it.each([true, false])('leads to an audit where it may: %s', allowed => {
    mayOpen = allowed;
    // Neither who gets real values nor the columns: this is about the links.
    const store = { ...fakeStore(), loading: false, values: undefined };
    TestBed.configureTestingModule({
      imports: [
        DfDataMaskingComponent,
        NoopAnimationsModule,
        HttpClientTestingModule,
        dmTransloco(),
      ],
      providers: [
        { provide: DfMayOpenService, useValue: { mayOpen: () => mayOpen } },
        provideRealValues(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({ data: 'ok' }),
            queryParamMap: of(convertToParamMap({})),
          },
        },
      ],
    });
    TestBed.overrideComponent(DfDataMaskingComponent, {
      remove: {
        imports: [DfDmColumnsComponent],
        providers: [DataMaskingStore],
      },
      add: {
        imports: [StubColumnsComponent],
        providers: [{ provide: DataMaskingStore, useValue: store }],
      },
    });
    const fixture = TestBed.createComponent(DfDataMaskingComponent);
    fixture.detectChanges();
    const q = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    expect(q('dm-tab-access')).not.toBeNull();
    expect(q('dm-audit')?.getAttribute('href')).toBe(
      allowed ? '/api-security/compliance' : undefined
    );
  });
});

/** The shared paywall tracks a hit and boots Calendly: stubbed here. */
@Component({ selector: 'df-paywall', standalone: true, template: '' })
class StubPaywallComponent {
  @Input() serviceName = '';
}

describe('DfDataMaskingComponent (paywall)', () => {
  it('without the data_masking resource shows the shared paywall, on any license', () => {
    const store = fakeStore();
    TestBed.configureTestingModule({
      imports: [
        DfDataMaskingComponent,
        NoopAnimationsModule,
        HttpClientTestingModule,
        dmTransloco(),
      ],
      providers: [
        { provide: DfMayOpenService, useValue: { mayOpen: () => mayOpen } },
        provideRealValues(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({ data: 'paywall' }),
            queryParamMap: of(convertToParamMap({})),
          },
        },
      ],
    });
    TestBed.overrideComponent(DfDataMaskingComponent, {
      remove: { imports: [DfPaywallComponent], providers: [DataMaskingStore] },
      add: {
        imports: [StubPaywallComponent],
        providers: [{ provide: DataMaskingStore, useValue: store }],
      },
    });
    const fixture = TestBed.createComponent(DfDataMaskingComponent);
    fixture.detectChanges();
    const paywall = fixture.debugElement.query(
      By.directive(StubPaywallComponent)
    );
    expect(paywall).toBeTruthy();
    expect(paywall.componentInstance.serviceName).toBe('Data Masking');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.dm')).toBeNull();
    expect(store.load).not.toHaveBeenCalled();
    expect(store.startWatching).not.toHaveBeenCalled();
  });
});

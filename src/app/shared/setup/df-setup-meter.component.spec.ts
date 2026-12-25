import { signal } from '@angular/core';
import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfSetupMeterComponent } from './df-setup-meter.component';
import { DfSetupService } from './df-setup.service';
import { FinishedStep } from './goals.logic';
import { Goal, GoalStep } from './setup.types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');

const LIMIT: GoalStep = {
  id: 'limit',
  done: false,
  api: 'Claims',
  link: { path: '/api-security/rate-limiting/create' },
};

describe('DfSetupMeterComponent', () => {
  const hidden = signal(false);
  const state = signal<unknown>(null);
  const goals = signal<{ current?: Partial<Goal> } | null>(null);
  const finished = signal<FinishedStep | null>(null);
  let next: GoalStep | undefined;
  let url: string;
  let fixture: ComponentFixture<DfSetupMeterComponent>;

  beforeEach(() => {
    hidden.set(false);
    finished.set(null);
    state.set({ rows: [{}] });
    goals.set({ current: { id: 'protected', done: 1, steps: Array(4) } });
    next = LIMIT;
    url = '/api-connections/api-keys';
    TestBed.configureTestingModule({
      imports: [
        DfSetupMeterComponent,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        {
          provide: DfSetupService,
          useValue: {
            hidden,
            state,
            goals,
            finished,
            nextStep: () => next,
            revisit: jest.fn(),
          },
        },
      ],
    });
    jest
      .spyOn(TestBed.inject(Router), 'url', 'get')
      .mockImplementation(() => url);
    fixture = TestBed.createComponent(DfSetupMeterComponent);
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture.destroy();
    document.querySelectorAll('.test').forEach(e => e.remove());
  });

  const find = (id: string): HTMLElement | null => {
    fixture.detectChanges();
    return fixture.nativeElement.querySelector(`[data-testid=${id}]`);
  };
  const finish = (id: FinishedStep['id']) => {
    finished.set({ id });
    fixture.detectChanges();
    tick(1000);
  };

  it('shows the goal at hand with its own count', () => {
    const meter = find('setup-meter');
    expect(meter?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Protect 1/4');
    expect(meter?.getAttribute('aria-label')).toBe('Protected: 1 of 4 done');
  });

  it('is gone when all is done, hidden, or before the first API', () => {
    goals.set({});
    expect(find('setup-meter')).toBeNull();
    goals.set({ current: { id: 'live', done: 0, steps: [] } });
    state.set({ rows: [] });
    expect(find('setup-meter')).toBeNull();
    state.set({ rows: [{}] });
    expect(find('setup-meter')).not.toBeNull();
    hidden.set(true);
    expect(find('setup-meter')).toBeNull();
  });

  it('offers the next step once, and not again when it was closed', fakeAsync(() => {
    finish('access');
    const prompt = find('setup-prompt');
    expect(prompt?.textContent?.trim()).toBe('Limit calls to Claims');
    expect(prompt?.getAttribute('href')).toBe(LIMIT.link.path);
    fixture.nativeElement.querySelector('.prompt button').click();
    expect(find('setup-prompt')).toBeNull();
    finish('scan');
    expect(find('setup-prompt')).toBeNull();
  }));

  it('waits while someone is in the middle of something', fakeAsync(() => {
    const main = document.createElement('main');
    main.className = 'test';
    main.innerHTML = '<form class="ng-dirty"></form>';
    document.body.append(main);
    finish('access');
    expect(find('setup-prompt')).toBeNull();
    main.remove();
    tick(1000);
    expect(find('setup-prompt')).not.toBeNull();
    tick(20_000);
    expect(find('setup-prompt')).toBeNull();
  }));

  it('leaves it at that when no free moment comes', fakeAsync(() => {
    const other = document.createElement('div');
    other.className = 'test';
    other.setAttribute('data-next-step', '');
    document.body.append(other);
    finish('access');
    tick(31_000);
    other.remove();
    tick(5_000);
    expect(find('setup-prompt')).toBeNull();
  }));

  it.each([
    '/home',
    '/api-connections/api-types/database/11',
    '/api-security/rate-limiting/create',
  ])(
    'stays quiet on %s',
    fakeAsync((page: string) => {
      url = page;
      finish('access');
      expect(find('setup-prompt')).toBeNull();
    })
  );
});

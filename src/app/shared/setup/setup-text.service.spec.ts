import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfSetupService } from './df-setup.service';
import { DfSetupTextService } from './setup-text.service';
import { deriveSetup } from './setup.logic';
import { StepId } from './setup.types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');

describe('DfSetupTextService', () => {
  function create(setup: object): DfSetupTextService {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [{ provide: DfSetupService, useValue: setup }],
    });
    return TestBed.inject(DfSetupTextService);
  }

  it('names a step, and counts one column as one', () => {
    const text = create({});
    const step = (id: StepId, count?: number, api?: string) =>
      text.step({ id, count, api });
    expect(step('mask', 1)).toBe('Mask 1 column');
    expect(step('mask', 3)).toBe('Mask 3 columns');
    expect(step('scan', undefined, 'Claims')).toBe(
      'Look for personal data in Claims'
    );
    expect(step('access', undefined, 'Claims')).toBe('Give access to Claims');
    expect(step('access')).not.toMatch(/undefined|{{/);
    for (const [n, start] of [
      [1, '1 column'],
      [3, '3 columns'],
    ] as const) {
      expect(step('scan', n, 'Claims')).toContain(start);
    }
  });

  it('writes the open steps down for an agent', () => {
    const state = deriveSetup(
      {
        services: [{ id: 11, name: 'claims', type: 'pgsql', createdById: 1 }],
        groups: { pgsql: 'Database' },
        roles: [],
        apps: [],
        usage: [],
        limits: [],
        masking: null,
        baselines: null,
        mcp: [],
        admins: 2,
        catalog: null,
        channels: null,
        scripts: 0,
        tasks: 0,
        aauth: null,
        agentCalls: null,
        locked: [],
      },
      new Set()
    );
    const text = create({ state: () => state });
    expect(text.forAgent()).toContain('- [ ] Rate limit (claims): POST');
    expect(text.forAgent()).toContain('## In place\n- [x] ');
    expect(text.forAgent()).not.toContain('setup.');
  });
});

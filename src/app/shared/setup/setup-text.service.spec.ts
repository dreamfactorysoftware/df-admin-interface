import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfServerAddressService } from '../access/df-server-address.service';
import { realValues } from '../access/real-values.fixture';
import { DfSetupService } from './df-setup.service';
import { DfSetupTextService } from './setup-text.service';
import { SetupFacts, deriveSetup } from './setup.logic';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');

const facts: SetupFacts = {
  services: [{ id: 11, name: 'claims', type: 'pgsql', createdById: 1 }],
  groups: { pgsql: 'Database' },
  roles: [],
  apps: [],
  usage: [],
  limits: [],
  masking: {
    values: realValues(),
    services: { claims: { scanned: false, masked: 0 } },
  },
  baselines: [],
  mcp: [],
  admins: 2,
  catalog: 0,
  alerts: false,
  scripts: 0,
  tasks: 0,
  aauth: { enabled: false },
  locked: [],
};

describe('DfSetupTextService', () => {
  function write(
    over: Partial<SetupFacts> | null = {},
    followed: object | null = null
  ): string {
    const state = over && deriveSetup({ ...facts, ...over }, new Set());
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        {
          provide: DfSetupService,
          useValue: { state: () => state, followed: () => followed },
        },
        {
          provide: DfServerAddressService,
          useValue: { origin: () => 'https://api.example.com' },
        },
      ],
    });
    return TestBed.inject(DfSetupTextService).forAgent();
  }

  it('says nothing while nothing is known', () => {
    expect(write(null)).toBe('');
  });

  it('writes down what is there and what is not, with the call for it', () => {
    const text = write();
    expect(text).toContain('Instance: https://api.example.com/api/v2\n');
    expect(text).toContain('- [ ] Rate limit (claims): POST');
    expect(text).toContain('## In place\n- [x] First API\n- [x] Second admin');
    expect(text).toContain('| claims | 11 | pgsql | open | open | needsRole |');
    expect(text).not.toMatch(/setup\.|undefined|\{page\}/);
  });

  it('sends a person to the pages where they are now', () => {
    const text = write();
    for (const page of [
      '/alerts',
      '/api-security/compliance',
      '/api-security/aauth',
    ]) {
      expect(text).toContain(
        `at https://api.example.com${location.pathname}#${page}\n`
      );
    }
  });

  it('counts the checks that can be made', () => {
    const checks = [
      { title: 'API served over HTTPS', state: 'fail' },
      { title: 'Masked', state: 'pass' },
      { title: 'Dates', state: 'empty' },
    ];
    expect(write({}, { name: 'HIPAA', checks })).toContain(
      '## HIPAA baseline: 1 of 2 checks pass\n- [ ] API served over HTTPS\n\n'
    );
  });

  it('has names and states only, whatever else was read', () => {
    const more = { apiKey: 'value-1', config: { password: 'value-2' } };
    const text = write({
      services: [{ ...facts.services![0], ...more }],
      apps: [{ id: 9, name: 'web', roleId: 5, ...more }],
      roles: [
        {
          id: 5,
          roleServiceAccessByRoleId: [
            { serviceId: 11, verbMask: 1, component: '*' },
          ],
        },
      ],
    });
    expect(text).toContain('claims');
    expect(text).not.toContain('value-');
  });
});

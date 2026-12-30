import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfPersonReachComponent } from './df-person-reach.component';
import { ReachAccess, reachLines } from './person-reach';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const texts = require('src/assets/i18n/userManagement/en.json');

const row = (change: Partial<ReachAccess>): ReachAccess => ({
  service: 'claims',
  label: 'Claims',
  component: null,
  table: null,
  verbs: ['GET'],
  filtered: false,
  ...change,
});
const table = (name: string, verbs = ['GET']) =>
  row({ component: `_table/${name}/*`, table: name, verbs });
const person = (access: ReachAccess[], works = true) => ({
  id: 4,
  isActive: true,
  fullAccess: false,
  lastSignIn: null,
  keys: [{ appId: 7, name: 'Dashboard', roleId: 2, works }],
  roles: [{ roleId: 2, access }],
});
const keysOf = (access: ReachAccess[]) =>
  reachLines(person(access))[0].says.map(({ key }) => key);

describe('what a person can read', () => {
  it('names the tables for what can be done with them', () => {
    const [line] = reachLines(
      person([table('members'), table('notes', ['GET', 'POST'])])
    );
    expect(line.says).toEqual([
      {
        key: 'reach.read.named',
        params: { api: 'Claims', key: 'Dashboard', tables: 'members' },
      },
      {
        key: 'reach.change.named',
        params: { api: 'Claims', key: 'Dashboard', tables: 'notes' },
      },
    ]);
  });

  it('counts many, and knows a whole API and other parts', () => {
    expect(keysOf(['a', 'b', 'c', 'd'].map(name => table(name)))).toEqual([
      'reach.read.some',
    ]);
    expect(keysOf([row({ component: '*' })])).toEqual(['reach.read.api']);
    expect(keysOf([row({ component: '_table/*' })])).toEqual([
      'reach.read.tables',
    ]);
    expect(keysOf([row({ component: '_schema/*' })])).toEqual(['reach.parts']);
    expect(keysOf([])).toEqual(['reach.empty']);
    // No green light and no switch where nothing can be read.
    expect(reachLines(person([]))[0].works).toBe(false);
    expect(reachLines(person([table('a')]))[0].works).toBe(true);
  });

  it('says when a key does not work for them', () => {
    expect(reachLines(person([table('a')], false))[0].says[0].key).toBe(
      'reach.off'
    );
  });
});

describe('DfPersonReachComponent', () => {
  const open = () => {
    TestBed.configureTestingModule({
      imports: [
        DfPersonReachComponent,
        HttpClientTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { userManagement: texts } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(DfPersonReachComponent);
    fixture.componentRef.setInput('of', '/api/v2/system/user/4');
    fixture.detectChanges();
    const call = TestBed.inject(HttpTestingController).expectOne(
      '/api/v2/system/user/4/reach'
    );
    return { fixture, call, el: fixture.nativeElement as HTMLElement };
  };

  it('is a sentence with the key, and says whether they came', () => {
    const { fixture, call, el } = open();
    call.flush(person([table('members')]));
    fixture.detectChanges();
    expect(el.textContent).toContain(
      'Can read members with the key Dashboard.'
    );
    expect(el.textContent).toContain('Has never signed in.');
  });

  it('is absent where the server does not say it', () => {
    const { fixture, call, el } = open();
    call.flush(null, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    expect(el.textContent).toBe('');
  });
});

import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfPersonalDialog } from '../../access/df-personal-dialog';
import { DfPersonalColumnsService } from '../../access/df-personal-columns.service';
import { of, throwError } from 'rxjs';
import { AccessRow } from '../../access/access-rule';
import { DfAccessWordsComponent } from './df-access-words.component';
import { DfRoleAccessService } from './role-access.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const EN = require('../../../../assets/i18n/en.json');

describe('what a role gives, in words', () => {
  const saysOf = (real: string[], check: string[], callers: object[] = []) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [
        DfAccessWordsComponent,
        HttpClientTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: EN },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: DfPersonalColumnsService, useValue: {} },
        { provide: DfPersonalDialog, useValue: {} },
      ],
    });
    const { componentInstance: words } = TestBed.createComponent(
      DfAccessWordsComponent
    );
    words.roleId = 1;
    words.lines.set([
      { name: 'shop', label: 'Shop', words: { key: '' }, tables: [] },
    ]);
    const table = { service: 'shop', table: 'people', api: 'Shop' };
    words.reach.set({
      values: { present: true, callers },
      tables: [{ ...table, real: [...real, ...check], check }],
    } as never);
    return words.says();
  };

  it('counts the columns to check beside those with real values', () => {
    expect(saysOf(['name', 'mail'], ['note', 'code'])).toEqual({
      key: 'scopeMap.realCheck',
      params: { columns: 'name, mail', n: 2 },
    });
    const waiting = ['note', 'code', 'id'].map(column => ({
      service: 'shop',
      table: 'people',
      column,
    }));
    const caller = { kind: 'key', id: '4', roleId: 1, active: true, reads: [] };
    // One that no scan calls personal waits as well.
    expect(
      saysOf(['name'], ['note', 'code'], [{ ...caller, waiting }])?.params
    ).toEqual({ columns: 'name', n: 3 });
    expect(saysOf(['name'], [])?.key).toBe('scopeMap.real');
    expect(saysOf([], ['note'])?.key).toBe('scopeMap.check');
  });

  describe('of what was read', () => {
    const row = (service: string): AccessRow => ({
      service,
      component: '*',
      verbMask: 1,
      requestorMask: 3,
    });
    const shows = (rows: AccessRow[] | null) => {
      saysOf([], []);
      TestBed.resetTestingModule();
      const apis = (rows ?? [])
        .filter(({ service }) => !service?.startsWith('#'))
        .map(({ service }) => ({
          name: service,
          label: service,
          words: { key: 'access.words.readsAll' },
          tables: [],
        }));
      TestBed.configureTestingModule({
        imports: [
          DfAccessWordsComponent,
          HttpClientTestingModule,
          TranslocoTestingModule.forRoot({
            langs: { en: EN },
            translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
            preloadLangs: true,
          }),
        ],
        providers: [
          {
            provide: DfPersonalColumnsService,
            useValue: { known: () => of(null) },
          },
          { provide: DfPersonalDialog, useValue: {} },
          {
            provide: DfRoleAccessService,
            useValue: {
              read: () =>
                rows
                  ? of({ name: 'Reader', access: { rows, apis } })
                  : throwError(() => new Error('403')),
            },
          },
        ],
      });
      const fixture = TestBed.createComponent(DfAccessWordsComponent);
      fixture.componentRef.setInput('roleId', 1);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      return {
        lines: el.querySelectorAll('li').length,
        text: Array.from(el.querySelectorAll('p')).map(p =>
          p.textContent?.trim()
        ),
      };
    };

    it('says nothing only of a role without access', () => {
      expect(shows([row('claims')])).toEqual({ lines: 1, text: [] });
      expect(shows([])).toEqual({ lines: 0, text: [EN.scopeMap.emptyTitle] });
      expect(shows(null)).toEqual({ lines: 0, text: [EN.scopeMap.failed] });
    });

    it('counts the APIs that are not in the list', () => {
      expect(shows([row('#7')])).toEqual({
        lines: 0,
        text: ['This account does not see 1 API of the role.'],
      });
      expect(shows([row('claims'), row('#7'), row('#8')])).toEqual({
        lines: 1,
        text: ['This account does not see 2 APIs of the role.'],
      });
    });
  });
});

import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfPersonalDialog } from '../../access/df-personal-dialog';
import { DfPersonalColumnsService } from '../../access/df-personal-columns.service';
import { DfAccessWordsComponent } from './df-access-words.component';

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
});

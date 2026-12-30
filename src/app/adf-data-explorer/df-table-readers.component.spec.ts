import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfTableReadersComponent } from './df-table-readers.component';
import { Reader, TableReaders } from './table-readers';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN = {
  ...require('../../assets/i18n/en.json'),
  dataExplorer: require('../../assets/i18n/dataExplorer/en.json'),
};

describe('DfTableReadersComponent', () => {
  const key: Reader = {
    kind: 'key',
    id: 4,
    name: 'Billing',
    through: ['Billing'],
    ways: [],
    link: null,
    changes: false,
    someRows: false,
    sight: 'masked',
    lastUsedAt: null,
    calls: null,
    usageKnown: false,
  };
  const readers: TableReaders = {
    keys: [key],
    agents: [],
    people: [],
    admins: [],
    stopped: [],
    roleless: [],
    peopleWithoutRole: [],
    unusedRoles: [],
  };

  function create(undecided: string, list = readers) {
    TestBed.configureTestingModule({
      imports: [
        DfTableReadersComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: EN },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: DfUserDataService, useValue: { userData$: of(null) } },
      ],
    });
    const fixture = TestBed.createComponent(DfTableReadersComponent);
    fixture.componentRef.setInput('readers', list);
    fixture.componentRef.setInput('undecided', undecided);
    fixture.detectChanges();
    return fixture.nativeElement.querySelector(
      '[data-testid="readers-key"]'
    ) as HTMLElement;
  }

  it('has no mark for a key that gets everything masked', () => {
    const keys = create('');
    expect(keys.textContent).toContain('Covered');
    expect(keys.querySelector('.df-square')).toBeNull();
  });

  it('has an empty square while a column still goes out undecided', () => {
    const check = { ...key, sight: 'check' as const };
    const keys = create('patient_id', { ...readers, keys: [check] });
    expect(keys.textContent).toContain('Covered, some to check');
    expect(keys.querySelector('.df-square.un')).toBeTruthy();
  });

  it('does not call anything covered where nothing is known to be personal', () => {
    const open = { ...key, sight: 'undecided' as const };
    const keys = create('notes', { ...readers, keys: [open] });
    expect(keys.textContent).toContain('Undecided columns, as stored');
    expect(keys.textContent).not.toContain('Covered');
    expect(keys.querySelector('.df-square.un')).toBeTruthy();
  });
});

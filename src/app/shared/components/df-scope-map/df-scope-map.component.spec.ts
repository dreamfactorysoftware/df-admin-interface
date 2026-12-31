import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import {
  DfScopeService,
  ReachEntry,
} from 'src/app/shared/services/df-scope.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfScopeMapComponent } from './df-scope-map.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const EN = require('../../../../assets/i18n/en.json');

const entry = (
  serviceId: number | null,
  serviceName: string,
  source = 'explicit',
  component = '*'
) =>
  ({
    serviceId,
    serviceName,
    serviceLabel: serviceName,
    component,
    verbs: ['GET'],
    source,
  }) as unknown as ReachEntry;

describe('DfScopeMapComponent', () => {
  const loaded = jest.fn();
  const reachForRole = jest.fn();

  const show = (entries: ReachEntry[] | null, admin = false) => {
    loaded.mockClear();
    reachForRole.mockReturnValue(
      entries ? of(entries) : throwError(() => new Error('403'))
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [
        DfScopeMapComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: EN },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: DfScopeService, useValue: { reachForRole } },
        {
          provide: DfUserDataService,
          useValue: {
            userData: { isSysAdmin: true, isRootAdmin: admin, roleId: 5 },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfScopeMapComponent);
    fixture.componentInstance.loaded.subscribe(loaded);
    fixture.componentRef.setInput('roleId', 1);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const all = (what: string) =>
      Array.from(el.querySelectorAll(what)).map(one => one.textContent?.trim());
    return { apis: all('tbody th'), says: all('p') };
  };

  it('lists what the role reaches', () => {
    expect(show([entry(10, 'claims')])).toEqual({ apis: ['claims'], says: [] });
    expect(loaded).toHaveBeenCalledWith({ services: 1, entries: 1 });
  });

  it('says that a role reaches nothing only when it was read', () => {
    expect(show([])).toEqual({ apis: [], says: [EN.scopeMap.emptyTitle] });
    expect(loaded).toHaveBeenCalledWith({ services: 0, entries: 0 });
  });

  it('says that it could not be read, and counts nothing', () => {
    expect(show(null)).toEqual({ apis: [], says: [EN.scopeMap.failed] });
    expect(loaded).toHaveBeenCalledWith(null);
  });

  it('says how many APIs are not in the list, and counts them', () => {
    expect(show([entry(7, '#7')])).toEqual({
      apis: [],
      says: ['This account does not see 1 API of the role.'],
    });
    expect(loaded).toHaveBeenCalledWith({ services: 1, entries: 1 });
    expect(show([entry(10, 'claims'), entry(7, '#7'), entry(8, '#8')])).toEqual(
      {
        apis: ['claims'],
        says: ['This account does not see 2 APIs of the role.'],
      }
    );
  });

  it('lists the APIs of a right to every API for whoever sees them all', () => {
    const every = [
      entry(10, 'claims', 'inherited'),
      entry(11, 'lending', 'inherited'),
    ];
    expect(show(every, true).apis).toEqual(['claims', 'lending']);
    expect(reachForRole).toHaveBeenLastCalledWith(1, false);
    expect(loaded).toHaveBeenCalledWith({ services: 2, entries: 2 });
  });

  it('says "every API" to any other account, and counts nothing', () => {
    expect(show([entry(null, '', 'inherited')])).toEqual({
      apis: [EN.scopeMap.everyApi],
      says: [],
    });
    expect(reachForRole).toHaveBeenLastCalledWith(1, true);
    expect(loaded).toHaveBeenCalledWith(null);
  });
});

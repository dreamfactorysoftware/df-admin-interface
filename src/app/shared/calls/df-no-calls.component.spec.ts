import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { DfCallersService } from '../access/df-callers.service';
import { aCall, aCaller } from './calls-testing';
import { DfCallCountsService } from './df-call-counts.service';
import { DfCallsService } from './df-calls.service';
import { DfNoCallsComponent } from './df-no-calls.component';

const HOUR = 60 * 60 * 1000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

describe('DfNoCallsComponent', () => {
  function links(createdAt: Date | null, apiMadeAt?: Date) {
    TestBed.configureTestingModule({
      imports: [DfNoCallsComponent],
      providers: [
        provideRouter([]),
        {
          provide: DfCallsService,
          useValue: {
            calls: () => of({ rows: [aCall({ at: ago(5) })] }),
            apisMadeAfter: () =>
              of(new Map(apiMadeAt ? [['claims', apiMadeAt]] : [])),
          },
        },
        { provide: DfCallCountsService, useValue: { read: () => of(null) } },
        {
          provide: DfCallersService,
          useValue: { all: () => of([aCaller({ createdAt })]) },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfNoCallsComponent);
    const component = fixture.componentInstance;
    component.none = 'No calls';
    component.filter = {
      appId: 4,
      since: ago(1),
      ...(apiMadeAt && { service: 'claims' }),
    };
    component.ngOnChanges();
    return component.nearest().map(({ id }) => id);
  }

  it('names the last call before the time asked for', () => {
    expect(links(ago(48))).toHaveLength(1);
    TestBed.resetTestingModule();
    expect(links(null)).toHaveLength(1);
  });

  it('names no call from before the key was made', () => {
    expect(links(ago(2))).toEqual([]);
  });

  it('names no call of an older API with the same name', () => {
    expect(links(ago(48), ago(2))).toEqual([]);
    TestBed.resetTestingModule();
    expect(links(ago(48), ago(24))).toHaveLength(1);
  });
});

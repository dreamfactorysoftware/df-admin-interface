import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { TranslocoService } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { DfRehearsalSinceComponent } from './df-rehearsal-since.component';
import { DfRehearsalService } from './df-rehearsal.service';

describe('DfRehearsalSinceComponent', () => {
  const ask = (status: number) => {
    const since = jest.fn(() => throwError(() => ({ status })));
    TestBed.configureTestingModule({
      providers: [
        { provide: DfRehearsalService, useValue: { since } },
        {
          provide: TranslocoService,
          useValue: { selectTranslate: () => of('') },
        },
      ],
    }).overrideComponent(DfRehearsalSinceComponent, {
      set: { template: '', imports: [], providers: [] },
    });
    const fixture = TestBed.createComponent(DfRehearsalSinceComponent);
    fixture.componentInstance.watched = {
      at: '2026-12-01T00:00:00Z',
      callers: [{ id: 'key|4', name: 'Web' }],
    };
    fixture.componentInstance.ngOnChanges();
    tick(25_000);
    fixture.destroy();
    return since;
  };

  it('asks an older server only once', fakeAsync(() => {
    expect(ask(404)).toHaveBeenCalledTimes(1);
  }));

  it('goes on asking after an error that can pass', fakeAsync(() => {
    expect(ask(503)).toHaveBeenCalledTimes(3);
  }));
});

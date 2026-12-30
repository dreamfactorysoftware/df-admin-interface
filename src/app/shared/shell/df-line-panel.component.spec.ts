import { HttpClientTestingModule } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject, of } from 'rxjs';
import { DfLinePanelComponent } from './df-line-panel.component';
import { DfLineService } from './df-line.service';
import { LINE_READERS, Reading } from './line-readers';
import { PaletteActionsService } from './palette/palette-actions.service';
import { PaletteAnswersService } from './palette/palette-answers.service';
import type { PaletteEntry } from './palette/palette-index';
import { PaletteRecordsService } from './palette/palette-records.service';

const page: PaletteEntry = {
  id: 'page.visits',
  kind: 'page',
  label: 'reads visits without birth_date',
  path: '/visits',
};
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

describe('Enter in the line on top', () => {
  let fixture: ComponentFixture<DfLinePanelComponent>;
  let read: Subject<Reading | null>;
  let opened: jest.SpyInstance;
  const request = LINE_READERS.find(({ id }) => id === 'request')!;
  const enter = () =>
    fixture.componentInstance.keydown(
      new KeyboardEvent('keydown', { key: 'Enter' })
    );
  const type = (text: string) => {
    TestBed.inject(DfLineService).set(text);
    fixture.detectChanges();
  };

  beforeEach(() => {
    read = new Subject();
    for (const reader of LINE_READERS) {
      jest.spyOn(reader, 'load').mockResolvedValue({
        read: () => (reader === request ? read : of(null)),
      });
    }
    TestBed.configureTestingModule({
      imports: [
        DfLinePanelComponent,
        HttpClientTestingModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: {} },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        {
          provide: PaletteRecordsService,
          useValue: {
            entries: signal([]),
            tableNames: signal([]),
            readingTables: signal(false),
            refresh: () => undefined,
            readTables: () => undefined,
            readKeysUsed: () => undefined,
          },
        },
        {
          provide: PaletteActionsService,
          useValue: {
            pages: signal([page]),
            actions: signal([]),
            suggested: signal([]),
            keysToStop: signal([]),
            forCalls: () => [],
            forAddress: () => [],
          },
        },
        { provide: PaletteAnswersService, useValue: { to: () => of([]) } },
      ],
    });
    opened = jest
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    fixture = TestBed.createComponent(DfLinePanelComponent);
    fixture.detectChanges();
  });
  afterEach(() => jest.restoreAllMocks());

  it('waits for what the sentence says, and then takes that', async () => {
    const run = jest.fn();
    type('shop reads visits without birth_date');
    enter();
    await wait(200);
    fixture.detectChanges();
    // Nothing that was merely found is opened meanwhile.
    expect(opened).not.toHaveBeenCalled();
    expect(fixture.componentInstance.entered()).not.toBeNull();
    read.next({
      as: 'A rule',
      words: [],
      unknown: [],
      entries: [{ id: 'line-draft', kind: 'answer', label: 'Open', run }],
    });
    fixture.detectChanges();
    await wait(0);
    fixture.detectChanges();
    expect(run).toHaveBeenCalledTimes(1);
    expect(opened).not.toHaveBeenCalled();
  });

  it('forgets the press when somebody types on', async () => {
    type('shop reads visits');
    enter();
    await wait(200);
    type('shop reads visits and');
    await wait(0);
    fixture.detectChanges();
    expect(fixture.componentInstance.entered()).toBeNull();
  });

  it('opens a name at once', () => {
    type('visits');
    enter();
    expect(opened).toHaveBeenCalledWith(['/visits'], {
      queryParams: undefined,
    });
  });
});

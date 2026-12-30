import { signal } from '@angular/core';
import { DfDecisionsService } from './df-decisions.service';
import { Decided, NOTHING_DECIDED } from './decisions.logic';

/** Decisions for a spec; nobody decided anything unless it says so. */
export const provideDecisions = (decided: Decided = NOTHING_DECIDED) => ({
  provide: DfDecisionsService,
  useValue: {
    marks: signal(new Set<string>()),
    decided: signal(decided),
    me: signal(1),
    mark: jest.fn(),
    noteValues: jest.fn(),
    noteTakenBack: jest.fn(),
    noteOpened: jest.fn(),
    noteUnlimited: jest.fn(),
  },
});

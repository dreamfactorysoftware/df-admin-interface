import { provideDecisions } from '../decisions/decisions.fixture';
import { EMPTY, Observable, of } from 'rxjs';
import { DfRealValuesService } from './df-real-values.service';
import {
  CallerKind,
  Gets,
  ReadTable,
  RealValues,
  ValuesCaller,
} from './real-values';

/** For specs: callers and their values as the server lists them. */

/** One table with its columns: { ssn: 'masked', name: 'real' }. */
export const reads = (
  service: string,
  table: string,
  columns: Record<string, Gets>
): ReadTable => ({
  service,
  table,
  columns: Object.entries(columns).map(([name, gets]) => ({
    name,
    class: null,
    gets,
    format: null,
    example: null,
  })),
});

export const valuesCaller = (
  kind: CallerKind,
  id: string | number,
  over: Partial<ValuesCaller> = {}
): ValuesCaller => ({
  kind,
  id: `${id}`,
  name: `${kind} ${id}`,
  roleId: null,
  role: null,
  active: true,
  via: null,
  values: 'real',
  exceptRestricted: false,
  own: false,
  people: [],
  createdBy: null,
  peopleReal: null,
  reads: [],
  lastReadAt: null,
  sharedWith: [],
  ...over,
});

export const realValues = (
  callers: ValuesCaller[] = [],
  over: Partial<RealValues> = {}
): RealValues => ({
  present: true,
  newKeys: 'real',
  scripts: 'real',
  callers,
  version: '1',
  setRoles: [],
  byCaller: true,
  toolsSay: true,
  canSet: true,
  canGrant: true,
  ...over,
});

/** Stands in for the service and always has the same answer. */
export const provideRealValues = (
  values: RealValues | null = realValues(),
  over: object = {}
) => [
  provideDecisions(),
  {
    provide: DfRealValuesService,
    useValue: {
      changes$: EMPTY,
      live$: of(values),
      read: () => of(values),
      set: jest.fn(),
      takeBack: jest.fn(),
      undoLogged: (undo$: Observable<unknown>) => undo$,
      maskRole: jest.fn(),
      ...over,
    },
  },
];

import {
  reads,
  realValues,
  valuesCaller,
} from '../shared/access/real-values.fixture';
import { NEVER, firstValueFrom, of, throwError } from 'rxjs';
import {
  MaskingOverview,
  ServiceTables,
} from '../adf-data-masking/data-masking.types';
import { control } from './compliance-testing';
import { trueControl } from './compliance-truth';
import { maskingState, maybeEmpty, readDatabases } from './masking-state';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const db = (service: string, scannedAt: string | null, tables = 0) =>
  ({
    service,
    scannedAt,
    tables: Array.from({ length: tables }),
  }) as unknown as ServiceTables;

describe('masking state', () => {
  const overview = (scan: object, counts?: object) =>
    ({ mode: 'on', scan, counts }) as unknown as MaskingOverview;

  it('takes the larger count of columns', () => {
    const counts = { masked: 2, review: 1, clear: 4 };
    const columns = (scan: object, counted?: object) =>
      maskingState(overview(scan, counted), null)?.columns;
    expect(columns({ columns: 5 }, counts)).toBe(7);
    expect(columns({ columns: 9 }, counts)).toBe(9);
    expect(columns({ columns: 5 })).toBe(5);
    expect(columns({ unknown: true, columns: 0 })).toBe(-1);
  });

  it('keeps a check open while somebody it asks about gets real values', () => {
    const real = [reads('crm', 'people', { ssn: 'real' })];
    const waits = (id: string, ...callers: Parameters<typeof valuesCaller>[]) =>
      trueControl(
        control({ id, status: 'fail', code: 'waits_for_masking' }),
        maskingState(
          { ...overview({ columns: 5 }), mode: 'off' },
          null,
          realValues(callers.map(c => valuesCaller(...c)))
        )!
      ).status;
    expect(waits('access.ai', ['key', 1, { reads: real }])).toBe('inactive');
    expect(waits('access.ai', ['agent', 'a', { reads: real }])).toBe('fail');
    expect(waits('access.ai', ['agent_as_admin', 'a', { reads: real }])).toBe(
      'fail'
    );
    expect(waits('access.admins_all', ['admins', 'a', { reads: real }])).toBe(
      'fail'
    );
    expect(
      waits('access.roles_restricted', ['key', 1, { reads: real, roleId: 3 }])
    ).toBe('fail');
  });

  it('is not known without an overview', () => {
    expect(maskingState(null, null)).toBeNull();
    expect(maskingState({} as MaskingOverview, [])).toBeNull();
  });
});

describe('the databases behind the checks', () => {
  it('asks only those that no recent scan read', () => {
    const services = [
      db('claims', '2026-12-24T00:00:00Z'),
      db('db', null),
      db('old', '2026-11-01T00:00:00Z'),
      db('full', null, 2),
      { ...db('down', null), scanError: 'no answer' },
    ];
    expect(maybeEmpty(services, NOW)).toEqual(['db', 'old']);
  });

  it('is sure of an empty one only after its answer', async () => {
    const services = [db('claims', null, 3), db('db', null), db('off', null)];
    const read = await firstValueFrom(
      readDatabases(services, name =>
        name === 'db' ? of(0) : throwError(() => new Error('no answer'))
      )
    );
    expect(read?.map(d => d.empty)).toEqual([false, true, false]);
  });

  it('reads nothing when no database can be empty', async () => {
    const ask = jest.fn(() => NEVER);
    const read = readDatabases([db('claims', null, 3)], ask);
    expect(await firstValueFrom(read)).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });
});

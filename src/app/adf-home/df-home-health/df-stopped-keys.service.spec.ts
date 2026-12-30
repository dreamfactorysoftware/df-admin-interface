import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfStoppedKeysService, StoppedKeys } from './df-stopped-keys.service';

const at = new Date();
const change = (field: string, action = 'changed', more = {}) => ({
  at,
  action,
  actor: 'Noel Hart',
  changes: [{ field, old: 1, new: 0 }],
  ...more,
});

describe('DfStoppedKeysService', () => {
  const log: Record<number, unknown> = {
    1: {
      rows: [change('name'), change('is_active', 'changed', { note: 'Old' })],
    },
    // Replaced since.
    2: { rows: [change('api_key'), change('is_active')] },
    // Never was on.
    3: { rows: [change('is_active', 'created')] },
    // Started, as far as the log goes: who stopped it is not known.
    6: {
      rows: [
        change('is_active', 'changed', {
          changes: [{ field: 'is_active', old: 0, new: 1 }],
        }),
      ],
    },
    // This server does not write changes down.
    4: null,
  };
  const read = (): StoppedKeys => {
    const keys = [1, 2, 3, 4, 5, 6].map(keyId => ({
      keyId,
      name: `Key ${keyId}`,
      active: keyId === 5,
    }));
    TestBed.configureTestingModule({
      providers: [
        { provide: DfUserDataService, useValue: { userData: { id: 4 } } },
        { provide: DfCallersService, useValue: { all: () => of(keys) } },
        {
          provide: DfCallsService,
          useValue: {
            changes: ({ recordId }: { recordId: number }) => of(log[recordId]),
          },
        },
      ],
    });
    let found!: StoppedKeys;
    TestBed.inject(DfStoppedKeysService)
      .read()
      .subscribe(keys => (found = keys));
    return found;
  };

  it('names the ones nobody has dealt with since', () => {
    expect(read()).toEqual({
      more: 0,
      keys: [
        {
          id: 1,
          name: 'Key 1',
          by: { key: 'person', name: 'Noel Hart', at, note: 'Old' },
        },
        { id: 4, name: 'Key 4', by: null },
        { id: 6, name: 'Key 6', by: null },
      ],
    });
  });

  it('says "you" to whoever stopped it', () => {
    log[1] = { rows: [change('is_active', 'changed', { actorId: 4 })] };
    expect(read().keys[0].by?.key).toBe('you');
  });
});

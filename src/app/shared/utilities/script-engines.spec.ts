import { HttpErrorResponse } from '@angular/common/http';
import { ServiceType } from '../types/service';
import { normalizeError } from './app-error';
import {
  isEngineAvailable,
  offeredServiceTypes,
  scriptTypeChoices,
  scriptingOffError,
} from './script-engines';

const TYPES = [
  { label: 'Node.js', value: 'nodejs', extension: 'js' },
  { label: 'PHP', value: 'php', extension: 'php' },
  { label: 'Python', value: 'python', extension: 'py' },
  { label: 'Python3', value: 'python3', extension: 'py' },
];

const serviceType = (name: string, group: string) =>
  ({
    name,
    label: name,
    description: '',
    group,
    configSchema: [],
  }) as ServiceType;

const refusal = (message: string, status = 503) =>
  new HttpErrorResponse({
    status,
    error: { error: { code: status, context: null, message } },
  });

describe('isEngineAvailable', () => {
  it('counts every engine as available when the list is unknown', () => {
    expect(isEngineAvailable(null, 'php')).toBe(true);
  });

  it('matches names without regard to case', () => {
    expect(isEngineAvailable(['php'], 'PHP')).toBe(true);
    expect(isEngineAvailable(['nodejs'], 'php')).toBe(false);
  });

  it('treats a missing engine name as not available', () => {
    expect(isEngineAvailable(['php'], '')).toBe(false);
    expect(isEngineAvailable(['php'], null)).toBe(false);
  });
});

describe('scriptTypeChoices', () => {
  it('offers every type when the list of engines is unknown', () => {
    expect(scriptTypeChoices(TYPES, null)).toEqual(TYPES);
  });

  it('offers only the types whose engine is available', () => {
    expect(
      scriptTypeChoices(TYPES, ['nodejs', 'python3']).map(t => t.value)
    ).toEqual(['nodejs', 'python3']);
  });

  it('offers nothing when every engine is turned off', () => {
    expect(scriptTypeChoices(TYPES, [])).toEqual([]);
  });

  it('keeps the current type, marked unavailable, when its engine is off', () => {
    const choices = scriptTypeChoices(TYPES, ['nodejs'], 'php');
    expect(choices).toEqual([
      { label: 'Node.js', value: 'nodejs', extension: 'js' },
      { label: 'PHP', value: 'php', extension: 'php', unavailable: true },
    ]);
  });

  it('does not repeat the current type when its engine is available', () => {
    const choices = scriptTypeChoices(TYPES, ['nodejs', 'php'], 'php');
    expect(choices.map(t => t.value)).toEqual(['nodejs', 'php']);
    expect(choices.some(t => t.unavailable)).toBe(false);
  });

  it('lists a current type that is not a known script type by its name', () => {
    expect(scriptTypeChoices(TYPES, [], 'lua')).toEqual([
      { label: 'lua', value: 'lua', unavailable: true },
    ]);
  });
});

describe('offeredServiceTypes', () => {
  const types = [
    serviceType('nodejs', 'Script'),
    serviceType('php', 'Script'),
    serviceType('python3', 'Script'),
    serviceType('mysql', 'Database'),
  ];

  it('offers every type when the list of engines is unknown', () => {
    expect(offeredServiceTypes(types, null)).toBe(types);
  });

  it('leaves out scripted service types whose engine is turned off', () => {
    expect(offeredServiceTypes(types, ['php']).map(t => t.name)).toEqual([
      'php',
      'mysql',
    ]);
  });

  it('keeps types of other groups when every engine is turned off', () => {
    expect(offeredServiceTypes(types, []).map(t => t.name)).toEqual(['mysql']);
  });
});

describe('scriptingOffError', () => {
  it('reads the engine from a refusal for one engine', () => {
    expect(
      scriptingOffError(
        refusal('Scripting with php is disabled for this instance.')
      )
    ).toEqual({ engine: 'php' });
  });

  it('reads a refusal for every engine', () => {
    expect(
      scriptingOffError(refusal('All scripting is disabled for this instance.'))
    ).toEqual({ engine: null });
  });

  it('accepts an error the interceptor already normalized', () => {
    const appError = normalizeError(
      refusal('Scripting with nodejs is disabled for this instance.')
    );
    expect(scriptingOffError(appError)).toEqual({ engine: 'nodejs' });
  });

  it('ignores other 503 answers and the same text with another status', () => {
    expect(scriptingOffError(refusal('Service unavailable.'))).toBeNull();
    expect(
      scriptingOffError(
        refusal('Scripting with php is disabled for this instance.', 500)
      )
    ).toBeNull();
  });

  it('ignores errors without a response', () => {
    expect(scriptingOffError(new Error('boom'))).toBeNull();
  });

  describe('creating records with a resource list (Batch Error)', () => {
    // As the server answers POST system/service {"resource": [...]}.
    const batch = (...records: unknown[]) =>
      new HttpErrorResponse({
        status: 400,
        error: {
          error: {
            code: 1000,
            context: { error: [0], resource: records },
            message: 'Batch Error: Not all requested records could be created.',
            status_code: 400,
          },
        },
      });
    const refused = (message: string) => ({
      code: 503,
      context: null,
      message,
      status_code: 503,
    });

    it('reads the engine of a refused record', () => {
      expect(
        scriptingOffError(
          batch(
            refused('Scripting with python3 is disabled for this instance.')
          )
        )
      ).toEqual({ engine: 'python3' });
    });

    it('reads a refused record for every engine', () => {
      expect(
        scriptingOffError(
          batch(refused('All scripting is disabled for this instance.'))
        )
      ).toEqual({ engine: null });
    });

    it('accepts an error the interceptor already normalized', () => {
      expect(
        scriptingOffError(
          normalizeError(
            batch(refused('Scripting with php is disabled for this instance.'))
          )
        )
      ).toEqual({ engine: 'php' });
    });

    it('ignores other refused records and the same text with another code', () => {
      expect(
        scriptingOffError(
          batch({
            code: 400,
            message: 'Scripting with php is disabled for this instance.',
          })
        )
      ).toBeNull();
      expect(
        scriptingOffError(
          batch(
            { code: 400, message: 'Field name is required.' },
            refused('Service unavailable.')
          )
        )
      ).toBeNull();
    });
  });
});

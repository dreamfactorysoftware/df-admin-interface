import { ServiceType } from '../types/service';
import { normalizeError } from './app-error';

/** Service type group of scripted services (nodejs, php, python3, ...). */
export const SCRIPT_SERVICE_GROUP = 'Script';

/** A script type as listed in SCRIPT_TYPES. */
export interface ScriptTypeOption {
  label: string;
  value: string;
  extension?: string;
}

/** A script type offered in a type select. */
export interface ScriptTypeChoice extends ScriptTypeOption {
  /** Its engine is turned off on this instance. Listed only because the
   *  script being edited uses it, so the script still shows its type. */
  unavailable?: boolean;
}

/** A save the server refused because a script engine is turned off. */
export interface ScriptingOff {
  /** The engine named by the server, e.g. "php"; null when every engine is
   *  turned off. */
  engine: string | null;
}

/**
 * Whether an engine is in the list of available engines. A null list means
 * the list could not be read, and then every engine counts as available.
 */
export function isEngineAvailable(
  available: string[] | null,
  engine: string | null | undefined
): boolean {
  if (!available) {
    return true;
  }
  return !!engine && available.includes(engine.toLowerCase());
}

/**
 * The script types to offer: those whose engine is available, plus the
 * current type (marked unavailable) when its engine is turned off. With
 * `available` null every type is offered.
 */
export function scriptTypeChoices(
  types: ScriptTypeOption[],
  available: string[] | null,
  current?: string | null
): ScriptTypeChoice[] {
  if (!available) {
    return types;
  }
  const choices: ScriptTypeChoice[] = types.filter(type =>
    isEngineAvailable(available, type.value)
  );
  if (current && !isEngineAvailable(available, current)) {
    const known = types.find(type => type.value === current);
    choices.push({
      ...(known ?? { label: current, value: current }),
      unavailable: true,
    });
  }
  return choices;
}

/**
 * Service types to offer when creating a service: a scripted service type
 * only when its engine is available. With `available` null nothing is left
 * out.
 */
export function offeredServiceTypes(
  types: ServiceType[],
  available: string[] | null
): ServiceType[] {
  if (!available) {
    return types;
  }
  return types.filter(
    type =>
      type.group !== SCRIPT_SERVICE_GROUP ||
      isEngineAvailable(available, type.name)
  );
}

const ALL_ENGINES_OFF = /^All scripting is disabled for this instance\.?$/i;
const ENGINE_OFF = /^Scripting with (\S+) is disabled for this instance\.?$/i;

/**
 * Reads the 503 the server answers when a script engine is turned off
 * (DF_SCRIPTING_DISABLE); null for any other error. Creating records with
 * a `resource` list, the server answers 400 ("Batch Error") and reports the
 * 503 of each refused record in `context.resource`; those are read as well.
 */
export function scriptingOffError(err: unknown): ScriptingOff | null {
  const error = normalizeError(err);
  const messages = error.status === 503 ? [error.message] : [];
  const records = error.context?.['resource'];
  if (Array.isArray(records)) {
    for (const record of records) {
      const { code, status_code, message } = (record ?? {}) as {
        code?: unknown;
        status_code?: unknown;
        message?: unknown;
      };
      if (
        (Number(code) === 503 || Number(status_code) === 503) &&
        typeof message === 'string'
      ) {
        messages.push(message);
      }
    }
  }
  for (const text of messages) {
    const message = text.trim();
    if (ALL_ENGINES_OFF.test(message)) {
      return { engine: null };
    }
    const match = ENGINE_OFF.exec(message);
    if (match) {
      return { engine: match[1].toLowerCase() };
    }
  }
  return null;
}

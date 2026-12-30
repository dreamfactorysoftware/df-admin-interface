import { recordedWords } from 'src/app/shared/calls/call-words';
import type { Recorded } from 'src/app/shared/calls/calls.types';
import { formatDate } from '@angular/common';
import { BaselineControl } from './compliance.types';

/** A sentence as a text key under `compliance`, with its values. */
export interface Sentence {
  key: string;
  params?: Record<string, unknown>;
}

/** The server's own log of single calls, where it keeps one. */
export interface RequestLog {
  /** Start of recording; null = no call was written down yet. */
  since: Date | null;
  /** All three times: calls, refused ones and the columns of answers. */
  recorded?: Recorded;
  /** 0 = kept without end; null = the server does not say. */
  days: number | null;
  /** Answers with real values of personal columns in the last 30 days; null
   *  or missing = the server does not note that. */
  real?: { count: number; atLeast: boolean } | null;
}

/** Whom somebody asked to change a setting on the server. */
export interface Asked {
  check: string;
  /** The same check asks for different limits in different baselines. */
  title: string;
  /** Empty when nobody was named. */
  who: string;
  /** ISO time. */
  at: string;
  by: string;
}

/** What is lost for good while the check is open. */
const LOST = [
  'platform.audit',
  'platform.log_retention',
  'platform.request_log_retention',
];

/** Open checks of one level in this order: what cannot be made up for later
 *  comes first. */
const BY_HARM = [
  ...LOST,
  'platform.https',
  'platform.open_registration',
  'masking.mode',
  'access.ai',
  'access.admins_all',
  'access.roles_restricted',
  'access.grant_expiry',
  'masking.classes',
  'masking.scanned',
  'masking.review',
  'masking.undecided',
  'masking.format',
  'platform.debug',
  'platform.root_admin',
  'access.inactive_admins',
  'platform.cors',
  'platform.session_ttl',
  'platform.rate_limit',
];

export type Level = 'high' | 'medium' | 'low';

/** What an open check can lead to, not how much work it is. */
const HIGH = [
  'platform.audit',
  'platform.https',
  'platform.open_registration',
  'masking.mode',
  'access.ai',
  'access.admins_all',
  'masking.scanned',
];
const LOW = [
  'masking.format',
  'access.inactive_admins',
  'platform.cors',
  'platform.rate_limit',
];

export const levelOf = (c: BaselineControl): Level =>
  HIGH.includes(c.id) ? 'high' : LOW.includes(c.id) ? 'low' : 'medium';

/** So many checks of the highest level are open. */
export const highOpen = (controls: BaselineControl[]): number =>
  controls.filter(c => c.status === 'fail' && levelOf(c) === 'high').length;

export const LEVELS: Level[] = ['high', 'medium', 'low'];

export const isLost = (c: BaselineControl) => LOST.includes(c.id);

/** What an open check says is wrong, and any other what holds. */
export const titleOf = (c: BaselineControl): string =>
  (c.status === 'fail' && c.openTitle) || c.title;

/** The open checks by level, the highest first, and in it the most harmful
 *  first; unknown ones keep their order. */
export function openByHarm(controls: BaselineControl[]): BaselineControl[] {
  const place = (c: BaselineControl) => {
    const i = BY_HARM.indexOf(c.id);
    return i < 0 ? BY_HARM.length : i;
  };
  return controls
    .filter(c => c.status === 'fail')
    .sort(
      (a, b) =>
        LEVELS.indexOf(levelOf(a)) - LEVELS.indexOf(levelOf(b)) ||
        place(a) - place(b)
    );
}

/** The server could not tell: then nothing may be said about the matter. */
const UNKNOWN = /^Could not be checked/;
const isUnknown = (c: BaselineControl) =>
  c.code ? c.code === 'unknown' : UNKNOWN.test(c.detail ?? '');

/** The server's own sentence is about the request log. */
export const saysLog = (c: BaselineControl) =>
  c.id === 'platform.audit' && !!c.code?.startsWith('request_log');

/** How long a session can go on; 0 = without end. */
function sessionMinutes(c: BaselineControl): number {
  if (c.code === 'never_expires') return 0;
  if (c.code && c.params) {
    return Math.max(
      Number(c.params['tokenMinutes']) || 0,
      Number(c.params['renewMinutes']) || 0
    );
  }
  const text = c.detail ?? '';
  if (/never expire|no time limit/.test(text)) return 0;
  return Math.max(
    0,
    ...[...text.matchAll(/(\d+) minutes/g)].map(found => +found[1])
  );
}

/** 20160 -> 14 days, 90 -> 90 minutes: only whole units. */
function span(min: number): { unit: string; count: number } {
  if (min % 1440 === 0) return { unit: 'days', count: min / 1440 };
  if (min % 60 === 0) return { unit: 'hours', count: min / 60 };
  return { unit: 'minutes', count: min };
}

/**
 * What an open check means, where the server only names its settings. Null when
 * the server's sentence already says it.
 */
export function plainWords(
  c: BaselineControl,
  log: RequestLog | null,
  locale = 'en'
): Sentence | null {
  const said = c.detail ?? '';
  if (c.status !== 'fail' || isUnknown(c)) return null;
  // It names who gets them.
  if (c.code === 'real_without_reason') return null;
  if (saysLog(c)) {
    return c.code === 'request_log_inside'
      ? { key: 'plain.auditInside' }
      : null;
  }
  switch (c.id) {
    case 'platform.audit':
      return log ? logWords(log, locale) : { key: 'plain.audit' };
    case 'platform.log_retention': {
      const days = c.params?.['days'] ?? /after (\d+) days/.exec(said)?.[1];
      return days ? { key: 'plain.retention', params: { days } } : null;
    }
    case 'platform.request_log_retention': {
      const { days, minDays } = c.params ?? {};
      return days && minDays
        ? { key: 'plain.requestLogRetention', params: { days, minDays } }
        : null;
    }
    case 'platform.session_ttl': {
      const longest = sessionMinutes(c);
      if (!longest) return { key: 'plain.sessionForever' };
      const { unit, count } = span(longest);
      return { key: `plain.session.${unit}`, params: { count } };
    }
    case 'masking.undecided':
      // Its number is another one than that of the columns to decide about.
      return { key: 'plain.undecided' };
    case 'masking.mode':
    case 'masking.scanned':
    case 'masking.review':
    case 'masking.classes':
    case 'masking.format':
      return { key: `plain.${c.id.replace('.', '_')}` };
    case 'access.ai':
    case 'access.admins_all':
    case 'access.grant_expiry':
    case 'access.roles_restricted':
    case 'access.inactive_admins':
      return { key: `plain.${c.id.replace('.', '_')}` };
    case 'platform.https':
    case 'platform.debug':
    case 'platform.cors':
    case 'platform.rate_limit':
    case 'platform.root_admin':
    case 'platform.open_registration':
      return { key: `plain.${c.id.slice('platform.'.length)}` };
    default:
      return null;
  }
}

/** Since when single calls are written down and for how long they stay. */
export function logWords(log: RequestLog, locale = 'en'): Sentence {
  if (!log.since) return { key: 'requestLog.empty' };
  const recorded = recordedWords(log.recorded ?? { since: log.since }, date =>
    formatDate(date, 'MMM d, y, HH:mm', locale)
  );
  return log.days === null
    ? { key: 'requestLog.since', params: { recorded } }
    : log.days === 0
      ? { key: 'requestLog.forever', params: { recorded } }
      : { key: 'requestLog.days', params: { recorded, days: log.days } };
}

/** "Dec 25, 20:41"; with the year once it is not this one, or when asked. */
export function stamp(iso: string, withYear = false): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const thisYear = at.getFullYear() === new Date().getFullYear();
  const day = thisYear && !withYear ? 'MMM d' : 'MMM d, y';
  return formatDate(at, `${day}, HH:mm`, 'en');
}

/** The note about a check, or null when nobody was asked. */
export function askedAbout(asked: Asked[], c: BaselineControl): Asked | null {
  return asked.find(a => a.check === c.id && a.title === c.title) ?? null;
}

/** `asked` with the note about one check replaced, or removed. */
export function withAsked(
  asked: Asked[],
  c: Pick<BaselineControl, 'id' | 'title'>,
  note: Asked | null
): Asked[] {
  const rest = asked.filter(a => a.check !== c.id || a.title !== c.title);
  return note ? [...rest, note] : rest;
}

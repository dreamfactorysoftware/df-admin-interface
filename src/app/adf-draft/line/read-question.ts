/** What somebody asks. A question is answered; it never becomes a rule. */

const START =
  /^(?:(?:hi|hello|hey|ok|okay|so|and|but|please|btw)\b[\s,]*)*(.*)$/i;
/** "tell me who", "check whether" */
const ASKED_FOR =
  /^(?:(?:i )?(?:want to|need to|would like to) (?:know|see)|i wonder|(?:can|could) you (?:tell|show) (?:me|us)|tell(?: me| us)?|show(?: me| us)?|list|check|find out|find|see|know)\s+(?:all\s+)?(?=(?:who|which|what|whether|if|how|where|when|why)\b)/i;
const QUESTION =
  /^(?:who|whom|whose|which|what|when|where|why|how|whether|if|can|could|may|might|does|do|did|is|are|am|was|were|has|have|should|shall|will|would|can't|cannot|doesn't|isn't)\b/i;
/** Asks somebody to do it: "can you give Kiosk access to claims". */
const REQUEST =
  /^(?:can|could|would|will) (?:you|we|somebody|someone)(?: please)? (?:give|allow|let|grant|add|make|create|open|connect|set)\b/i;
/** "May reads claims": a name, as no question goes on like this. */
const NAME =
  /^(?:may|will)\s+(?:reads|writes|gets|sees|adds|changes|deletes|needs|wants)\b/i;

export function isQuestion(text: string): boolean {
  const said = (START.exec(text.trim())?.[1] ?? '').trim();
  if (!said) return false;
  if (REQUEST.test(said)) return false;
  // The "?" of an address has no space behind it.
  if (/\?["')]*(?:\s|$)/.test(said)) return true;
  if (NAME.test(said)) return false;
  return QUESTION.test(said.replace(ASKED_FOR, ''));
}

/** A time somebody names. */
export interface Asked {
  since: Date | null;
  until: Date | null;
  /** As it stands in the text: "since yesterday". */
  words: string;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const UNIT: Record<string, number> = {
  minute: 60_000,
  hour: HOUR,
  day: DAY,
  week: 7 * DAY,
};
const WEEK = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

const midnight = (now: Date, daysBack = 0): Date =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack);

/** The time in a question, in the time of whoever asks. */
function timeIn(text: string, now: Date): Asked | null {
  const at = (
    match: RegExpExecArray,
    since: Date,
    until: Date | null = null
  ): Asked => ({ since, until, words: match[0].trim().toLowerCase() });
  let match = /\bsince yesterday\b/i.exec(text);
  if (match) return at(match, midnight(now, 1));
  match = /\b(?:last night|overnight)\b/i.exec(text);
  if (match) return at(match, new Date(+midnight(now) - 6 * HOUR));
  match = /\byesterday\b/i.exec(text);
  if (match) return at(match, midnight(now, 1), midnight(now));
  match = /\b(?:since )?(?:today|this morning)\b/i.exec(text);
  if (match) return at(match, midnight(now));
  match = /\b(?:since )?this week\b/i.exec(text);
  if (match) return at(match, midnight(now, (now.getDay() + 6) % 7));
  match =
    /\b(?:in |within |since )?(?:the )?(?:last|past) (?:(\d{1,3}) )?(minute|hour|day|week)s?\b/i.exec(
      text
    );
  if (match) {
    const ms = Number(match[1] ?? 1) * UNIT[match[2].toLowerCase()];
    return at(match, new Date(+now - ms));
  }
  match = new RegExp(`\\bsince (?:last )?(${WEEK.join('|')})\\b`, 'i').exec(
    text
  );
  if (match) {
    const back =
      (now.getDay() - WEEK.indexOf(match[1].toLowerCase()) + 7) % 7 || 7;
    return at(match, midnight(now, back));
  }
  match = /\bsince (\d{4})-(\d\d)-(\d\d)\b/i.exec(text);
  if (match) return at(match, new Date(+match[1], +match[2] - 1, +match[3]));
  match = /\bsince (\d{1,2})(?::(\d\d))? ?(am|pm)?\b/i.exec(text);
  if (match && +match[1] < 24) {
    const [, hour, minute = '0', half = ''] = match;
    const since = midnight(now);
    since.setHours(
      half ? (+hour % 12) + (/pm/i.test(half) ? 12 : 0) : +hour,
      +minute
    );
    // "Since 17:00" in the morning was yesterday.
    if (since > now) since.setDate(since.getDate() - 1);
    return at(match, since);
  }
  return null;
}

/** "what changed since yesterday": the time, or that none was named. Null
 *  where nobody asks what happened. */
export function changesAsked(text: string, now = new Date()): Asked | null {
  const past = /\b(?:changed|happened)\b/i.test(text);
  if (!past && !/\bchanges?\b[^?]*\bsince\b/i.test(text)) return null;
  const time = timeIn(text, now);
  if (time) return time;
  return isQuestion(text) ? { since: null, until: null, words: '' } : null;
}

/** "what does status mean", "column meaning" */
export const meaningAsked = (text: string): boolean =>
  /\b(?:mean|means|meanings?|glossary|descriptions?|column comments?)\b/i.test(
    text
  );

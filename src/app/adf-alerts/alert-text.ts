/** The words for alert events and results, on the Alerts and Agents pages. */

export type Light = 'ok' | 'open' | 'idle';
export interface EventOption {
  label: string;
  pattern: string;
}
export interface SentAlert {
  event_name: string;
  payload_sent: string | null;
  status: string;
  response_code: number | null;
  error_message: string | null;
  created_at: string;
}

export const ALERT_STATES: Record<string, [label: string, light: Light]> = {
  sent: ['Sent', 'ok'],
  skipped: ['Not sent', 'open'],
  failed: ['Failed', 'open'],
  throttled: ['Held back', 'idle'],
};
const CHANGES: Record<string, string> = {
  modified: 'edited',
};

export function alertState(status: string): [label: string, light: Light] {
  return ALERT_STATES[status] ?? [status, 'idle'];
}

export function eventLabel(
  pattern: string,
  events: EventOption[] = []
): string {
  const known = events.find(e => e.pattern === pattern);
  if (known) {
    return known.label;
  }
  // Events without a label of their own, such as system.agent.*
  const m = /^system\.(\w+)\.(\w+|\*)$/.exec(pattern);
  if (!m) {
    return pattern;
  }
  const what = m[1] === 'service' ? 'API' : m[1].replace(/_/g, ' ');
  return m[2] === '*'
    ? `Any ${what} event`
    : `${what[0].toUpperCase()}${what.slice(1)} ${
        CHANGES[m[2]] ?? m[2].replace(/_/g, ' ')
      }`;
}

/** "Role — created" as "Role created", "Role — any change" as "Any role
 *  change". */
export function tidyLabel(label: string): string {
  const [name, change] = label.split(' — ');
  if (!change) {
    return label;
  }
  const what = name === 'Service' ? 'API' : name;
  return change === 'any change'
    ? `Any ${what === 'API' ? what : what.toLowerCase()} change`
    : `${what} ${change}`;
}

/** The role, service or user an alert was about. */
export function subjectOf(payload: string | null): string {
  try {
    const p = JSON.parse(payload ?? '{}');
    return String(p.role_name ?? p.service ?? p.email ?? '');
  } catch {
    return '';
  }
}

export function reasonOf(row: SentAlert): string {
  switch (row.status) {
    case 'skipped':
      return 'channel off or without URL';
    case 'throttled':
      return 'rate limit';
    case 'failed':
      return [
        row.response_code ? `HTTP ${row.response_code}` : '',
        row.error_message ?? '',
      ]
        .filter(Boolean)
        .join(', ');
    default:
      return '';
  }
}

/** Events the server sends and does not list. */
export const MORE_EVENTS: EventOption[] = [
  { label: 'Agent asks for access', pattern: 'system.agent.access_requested' },
  { label: 'Agent stopped', pattern: 'system.agent.deactivated' },
  { label: 'Agent started again', pattern: 'system.agent.reactivated' },
  { label: 'Any agent event', pattern: 'system.agent.*' },
  { label: 'Everything above', pattern: 'system.*' },
];

/** Which of the known events a pattern covers, by the server's rule. */
export function eventsMatching(
  pattern: string,
  events: EventOption[]
): string[] {
  const escaped = pattern
    .trim()
    .split('*')
    .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const rule = new RegExp(`^${escaped.join('.*')}$`);
  return events
    .filter(e => !e.pattern.includes('*') && rule.test(e.pattern))
    .map(e => e.label);
}

export interface ChannelType {
  value: string;
  label: string;
  /** What the address is called there, and how it looks. */
  field: string;
  example: string;
  hint?: string;
}

/** Every type gets the same message: a POST with { "text": "…" }. */
export const CHANNEL_TYPES: ChannelType[] = [
  {
    value: 'slack',
    label: 'Slack',
    field: 'Slack webhook URL',
    example: 'https://hooks.slack.com/services/…',
  },
  {
    value: 'teams',
    label: 'Teams',
    field: 'Teams webhook URL',
    example: 'https://example.webhook.office.com/webhookb2/…',
  },
  {
    value: 'pagerduty',
    label: 'PagerDuty',
    field: 'PagerDuty integration URL',
    example: 'https://events.pagerduty.com/integration/…/enqueue',
    hint: 'From an integration of the type "Custom Event Transformer". It receives { "text": "…" }.',
  },
  {
    value: 'webhook',
    label: 'Webhook',
    field: 'Webhook URL',
    example: 'https://example.org/alerts',
    hint: 'Receives a POST with { "text": "…" }',
  },
];

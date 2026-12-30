import type { RecordType } from './news.types';

/** What each kind of record is called and where it opens. */
export const RECORDS: Record<
  RecordType,
  { one: string; many: string; path?: string }
> = {
  api: { one: 'API', many: 'APIs' },
  role: {
    one: 'role',
    many: 'roles',
    path: '/api-connections/role-based-access',
  },
  key: { one: 'key', many: 'keys', path: '/api-connections/api-keys' },
  limit: {
    one: 'rate limit',
    many: 'rate limits',
    path: '/api-security/rate-limiting',
  },
  user: { one: 'user', many: 'users', path: '/admin-settings/users' },
  admin: { one: 'admin', many: 'admins', path: '/admin-settings/admins' },
  script: {
    one: 'event script',
    many: 'event scripts',
    path: '/api-connections/event-scripts',
  },
  task: {
    one: 'scheduled task',
    many: 'scheduled tasks',
    path: '/system-settings/scheduler',
  },
  cors: {
    one: 'CORS entry',
    many: 'CORS entries',
    path: '/system-settings/config/cors',
  },
  lookup: { one: 'lookup key', many: 'lookup keys' },
  template: {
    one: 'email template',
    many: 'email templates',
    path: '/system-settings/config/email-templates',
  },
  agent: { one: 'agent', many: 'agents' },
  masking: { one: 'masking setting', many: 'masking settings' },
  mcp: { one: 'MCP server', many: 'MCP servers', path: '/ai/mcp' },
  setting: { one: 'server setting', many: 'server settings' },
  alert_channel: { one: 'alert channel', many: 'alert channels' },
  alert_rule: { one: 'alert', many: 'alerts' },
};

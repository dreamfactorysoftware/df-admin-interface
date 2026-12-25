import { ROUTES } from '../../types/routes';

/**
 * What people call a page in other products or in their own work, by the last
 * part of its address. Matching only, never shown. Phrases are separated by
 * commas; "s" at the end of a word does not matter.
 */
export const PAGE_WORDS: Partial<Record<string, string>> = {
  [ROUTES.HOME]: 'dashboard, start, overview, news, what is new, setup, goals',
  [ROUTES.ACTIVITY]:
    'traffic, requests, calls, analytics, metrics, statistics, usage, last used, used today, denied, refused, failed, errors, 401, 403, 429, unauthorized, forbidden, changes, recent changes, who changed, history, audit, audit log, audit trail, logs, monitoring, health, status',
  [ROUTES.API_CONNECTIONS]: 'services, endpoints, backend',
  [ROUTES.API_TYPES]:
    'services, apis, connections, health, status, connected, down, uptime',
  [ROUTES.DATABASE]:
    'sql, mysql, mariadb, postgres, postgresql, sql server, mssql, oracle, sqlite, snowflake, mongodb, db2, data source, connect database, connection string, instant api',
  [ROUTES.SCRIPTING]:
    'php, python, nodejs, node.js, javascript, custom code, function, lambda, serverless, edge function',
  [ROUTES.NETWORK]:
    'http, rest, soap, wsdl, remote, web service, proxy, upstream, backend, gateway service, route, import openapi, graphql',
  [ROUTES.FILE]:
    'storage, bucket, s3, azure blob, sftp, ftp, local storage, upload, excel, csv, spreadsheet, sharepoint',
  [ROUTES.UTILITY]:
    'email, smtp, cache, redis, notification, push, github, gitlab, mqtt, iot',
  [ROUTES.API_BUILDER]:
    'custom endpoint, compose, join, aggregate, view, combine, orchestration',
  [ROUTES.API_DOCS]:
    'swagger, swagger ui, openapi, open api, postman, insomnia, collection, curl, spec, specification, sdk, playground, console, test call, try it, explorer, reference, documentation, developer portal, graphiql, hand over, share',
  [ROUTES.DATA_EXPLORER]:
    'browse, rows, records, tables, query, table editor, customer data, view data',
  [ROUTES.SCHEMA]:
    'tables, columns, fields, relationships, foreign key, ddl, metadata, introspect, introspection, track tables, reload schema, refresh schema, data model, migration',
  [ROUTES.EVENT_SCRIPTS]:
    'webhook, hook, trigger, function, plugin, middleware, transform, transformation, pre process, post process, lifecycle, before, after, interceptor',
  [ROUTES.FILES]: 'browse files, upload, folder, storage, file manager',
  [ROUTES.API_KEYS]:
    'api keys, apps, app, applications, client, client id, client secret, consumer, subscription, contract, credential, token, secret, anon key, service_role, publishable key, bearer, x-api-key, developer portal, last used, revoke, rotate, leaked',
  [ROUTES.ROLE_BASED_ACCESS]:
    'permissions, permission, policy, policies, rbac, rls, row level security, row filter, acl, grant, privilege, authorization, scopes, entitlement, consumer group, group, product, access control, who can read, 403, 401, denied, refused, unauthorized, forbidden',
  [ROUTES.USERS]: 'accounts, people, members, team, invite, login, password',
  [ROUTES.ADMINS]:
    'administrators, team, colleague, invite, second admin, owner, superuser',
  [ROUTES.AUTHENTICATION]:
    'sso, oauth, oauth2, oidc, openid connect, saml, ldap, active directory, ad, okta, entra, entra id, azure ad, auth0, keycloak, google, identity provider, idp, jwt, sign in, login, log in, authentication',
  [ROUTES.AAUTH]:
    'aauth, agent authentication, agent auth, agent identity, delegation, consent, grants, http message signatures, jwks, person server',
  [ROUTES.CORS]:
    'cross origin, origin, cross domain, browser, preflight, access-control-allow-origin, blocked by cors, localhost, options',
  [ROUTES.API_SECURITY]: 'security, secure, governance',
  [ROUTES.ADMIN_SETTINGS]: 'admin, permissions, sign in',
  [ROUTES.DATA_MASKING]:
    'mask, masking, pii, phi, pci, redact, redaction, anonymize, obfuscate, hide column, hidden column, column permission, field permission, column privilege, column level security, sensitive data, personal data, privacy, classification, tokenize, dynamic data masking, customer data, ssn, scan',
  [ROUTES.COMPLIANCE]:
    'hipaa, gdpr, pci dss, pci, phi, pii, soc 2, soc2, iso 27001, glba, cjis, baseline, evidence, auditor, audit, policy, regulation, report',
  [ROUTES.RATE_LIMITING]:
    'rate limiting, throttle, throttling, quota, 429, too many requests, usage plan, burst, sla, tier, spike arrest, policy',
  [ROUTES.SCHEMA_CONTRACTS]:
    'drift, breaking change, versioning, api version, lock schema, snapshot',
  [ROUTES.AI]: 'artificial intelligence, llm, agents',
  [ROUTES.AI_MCP]:
    'claude, claude code, chatgpt, cursor, copilot, vs code, windsurf, gemini, model context protocol, connector, tools, toolkit, agent gateway, virtual server',
  [ROUTES.AGENTS]: 'ai agents, bot, agent identity, service account',
  [ROUTES.AI_CONNECTIONS]:
    'llm, model, models, openai, anthropic, ollama, bedrock, azure openai, provider, model provider, ai key',
  [ROUTES.AI_SEMANTIC_CATALOG]:
    'glossary, dictionary, data dictionary, definitions, business terms, metric definition, kpi, synonyms, verified queries, describe data, column description',
  [ROUTES.AI_CHAT_UI]: 'chat, ask, assistant, prompt, talk to data',
  [ROUTES.AI_CHAT_SERVICES]: 'chat, assistant, chatbot',
  [ROUTES.AI_USAGE]: 'ai usage, tokens, token usage, spend, cost, billing',
  [ROUTES.AI_BUDGETS]: 'ai budget, spend limit, token limit, cost cap',
  [ROUTES.SYSTEM_SETTINGS]: 'settings, configuration, config',
  [ROUTES.SYSTEM_INFO]:
    'version, license, licence, about, php, server, upgrade, update, support, status, health, installed packages',
  [ROUTES.SERVER_SETTINGS]:
    'env, environment, environment variables, configuration, app url, session length, log level, token lifetime',
  [ROUTES.ALERTS]:
    'notifications, notify, email alert, slack, teams, pagerduty, webhook, channel, on call, monitoring, tell me',
  [ROUTES.FILE_LOGS]:
    'log, log files, error log, debug, trace, stack trace, errors, exception, laravel log',
  [ROUTES.REPORTING]:
    'report, audit, audit log, history, who changed, service changes, changes',
  [ROUTES.LOGS]: 'elk, elasticsearch, siem, splunk, log shipping, forward logs',
  [ROUTES.SCHEDULER]:
    'cron, cronjob, job, task, schedule, scheduled task, timer',
  [ROUTES.CACHE]: 'clear cache, flush, redis, memcached, stale',
  [ROUTES.EMAIL_TEMPLATES]: 'mail, email, invite text, reset password email',
  [ROUTES.GLOBAL_LOOKUP_KEYS]:
    'variables, secrets, placeholders, environment variables, lookups',
  [ROUTES.CONFIG_PACKAGE]:
    'export, import, backup, restore, migrate, migration, package, move to production, staging, promote, copy instance',
  [ROUTES.DF_PLATFORM_APIS]: 'system api, user api, built in',
  [ROUTES.INTERCOM]: 'support chat, help widget',
};

/** Words that mean a page as plainly as its own name does. */
export const PAGE_NAMES: Partial<Record<string, string[]>> = {
  [ROUTES.ACTIVITY]: ['Usage', 'Traffic', 'Requests', 'Logs', 'Audit log'],
  [ROUTES.API_TYPES]: ['Health', 'Status'],
  [ROUTES.API_KEYS]: ['API key', 'App', 'Application', 'Consumer', 'Client'],
  [ROUTES.ROLE_BASED_ACCESS]: ['Permission', 'Policy'],
};

export const DOCS_URL = 'https://docs.dreamfactory.com';

import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@ngneat/transloco';
import { DfSetupService } from './df-setup.service';
import { API_PORTS, ApiPort, ApiRow, PortCell, SetupItem } from './setup.types';

/** The words for setup items, and the plain-text version for agents. */
@Injectable({ providedIn: 'root' })
export class DfSetupTextService {
  private transloco = inject(TranslocoService);
  private setup = inject(DfSetupService);

  /** "Health claims has no rate limit" */
  headline(item: SetupItem): string {
    const key =
      item.id !== 'mask' || (item.count ?? 0) > 1
        ? item.id
        : item.count
          ? 'maskOne'
          : 'maskUnscanned';
    return this.t(`setup.headline.${key}`, { api: item.api, n: item.count });
  }

  /** "Create rate limit" */
  action({
    id,
    count,
    link,
  }: Pick<SetupItem, 'id' | 'count'> &
    Partial<Pick<SetupItem, 'link'>>): string {
    const key =
      id === 'mask' && !count
        ? 'maskUnscanned'
        : id === 'mcp' && link && !link.path.endsWith('/create')
          ? 'mcpAdd'
          : id;
    return this.t(`setup.action.${key}`);
  }

  name(id: string): string {
    return this.t(`setup.name.${id}`);
  }

  /** "Health claims, rate limit: to do" for tooltips and screen readers. */
  cell(row: ApiRow, port: ApiPort): string {
    return this.t('setup.cell', {
      api: row.label,
      port: lowerFirst(this.name(port)),
      state: lowerFirst(this.status(port, row.ports[port])),
    });
  }

  /** "3 columns masked" */
  status(port: ApiPort, cell: PortCell): string {
    const state = cell.idle
      ? `setup.idle.${cell.idle}`
      : cell.warn
        ? 'setup.state.wide'
        : port === 'mask' && cell.count
          ? cell.state === 'ok'
            ? 'setup.state.masked'
            : 'setup.state.unmasked'
          : `setup.state.${cell.state}`;
    const one = port === 'mask' && cell.count === 1 && !cell.idle && !cell.warn;
    return this.t(one ? `${state}One` : state, { n: cell.count });
  }

  /** The setup state as markdown, with the calls that finish each step. */
  forAgent(): string {
    const state = this.setup.state();
    if (!state) return '';
    const origin = window.location.origin;
    const lines = [
      `# DreamFactory setup: ${state.done} of ${state.total} in place`,
      '',
      `Instance: ${origin}/api/v2`,
      'Auth: header X-DreamFactory-Session-Token (POST /api/v2/system/admin/session)',
      '',
      '## Open',
    ];
    for (const item of state.items.filter(i => i.state === 'open')) {
      const apis = state.rows
        .filter(row => item.id in row.ports)
        .filter(row => row.ports[item.id as ApiPort].state === 'open')
        .map(row => row.name);
      const on = apis.length ? ` (${apis.join(', ')})` : '';
      lines.push(`- [ ] ${this.name(item.id)}${on}: ${AGENT_CALLS[item.id]}`);
    }
    lines.push('', '## In place');
    for (const item of state.items.filter(i => i.state === 'ok')) {
      lines.push(`- [x] ${this.name(item.id)}`);
    }
    if (state.rows.length) {
      lines.push(
        '',
        '## APIs',
        `| API | id | type | ${API_PORTS.map(p => this.name(p)).join(' | ')} |`,
        `|${' --- |'.repeat(3 + API_PORTS.length)}`,
        ...state.rows.map((row: ApiRow) => {
          const cells = API_PORTS.map(
            p => row.ports[p].idle ?? row.ports[p].state
          );
          return `| ${row.name} | ${row.id} | ${row.type} | ${cells.join(' | ')} |`;
        })
      );
    }
    return lines.join('\n') + '\n';
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(key, params);
  }
}

/** Inside a sentence; abbreviations such as MCP keep their capitals. */
function lowerFirst(text: string): string {
  return /^\p{Lu}\p{Lu}/u.test(text)
    ? text
    : text.charAt(0).toLocaleLowerCase() + text.slice(1);
}

/** Reference for agents, not interface copy, so it is not translated. */
const AGENT_CALLS: Record<SetupItem['id'], string> = {
  api: 'POST /api/v2/system/service {"resource":[{name,label,type,is_active,config}]}; types: GET /api/v2/system/service_type',
  call: 'GET /api/v2/{api}/_table with header X-DreamFactory-API-Key',
  role: 'POST /api/v2/system/role?related=role_service_access_by_role_id',
  key: 'POST /api/v2/system/app {"resource":[{name,type:0,role_id,is_active}]}',
  limit:
    'POST /api/v2/system/limit {"resource":[{name,type:"instance.service",service_id,rate,period,is_active}]}',
  mask: 'POST /api/v2/system/data_masking/scan, then PATCH /api/v2/system/data_masking {"mode":"on"}',
  baseline:
    'GET /api/v2/system/security_baseline to compare; a person adopts one on the Compliance page',
  mcp: 'POST /api/v2/system/service with type "mcp" and config.exposed_services',
  ai: 'POST /api/v2/system/service with type "ai_connection"',
  catalog: 'POST /api/v2/system/semantic',
  sso: 'POST /api/v2/system/service with an OAuth, OIDC, SAML or LDAP type',
  admin: 'POST /api/v2/system/admin',
  alert: 'Alerts page: add a channel',
  script: 'POST /api/v2/system/event_script/{event}',
  task: 'POST /api/v2/system/scheduler',
  aauth: 'AAuth page: turn on and add a scope',
};

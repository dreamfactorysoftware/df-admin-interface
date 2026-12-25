import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@ngneat/transloco';
import { DfSetupService } from './df-setup.service';
import {
  API_PORTS,
  ApiPort,
  ApiRow,
  GoalStep,
  SetupItem,
  StepId,
} from './setup.types';

/** The words for setup items, and the plain-text version for agents. */
@Injectable({ providedIn: 'root' })
export class DfSetupTextService {
  private transloco = inject(TranslocoService);
  private setup = inject(DfSetupService);

  /** What to do: "Limit calls to Health claims" */
  step({ id, api, count }: Pick<GoalStep, 'id' | 'api' | 'count'>): string {
    const key =
      id === 'scan' && count
        ? 'scanReview'
        : id === 'access' && !api
          ? 'accessAny'
          : id;
    const one = (key === 'scanReview' || key === 'mask') && count === 1;
    return this.t(`setup.step.${key}${one ? 'One' : ''}`, { api, n: count });
  }

  /** What is in place once it is done: "Rate limit" */
  stepDone(id: StepId): string {
    return this.t(`setup.done.${id}`);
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

  /** The setup state as markdown, with the calls that finish each step. */
  forAgent(): string {
    const state = this.setup.state();
    if (!state) return '';
    const origin = window.location.origin;
    const lines = [
      '# DreamFactory setup',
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

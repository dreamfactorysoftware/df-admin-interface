import { Injectable, Injector, inject } from '@angular/core';
import { TranslocoService } from '@ngneat/transloco';
import { DfServerAddressService } from '../access/df-server-address.service';
import { DfSetupService } from './df-setup.service';
import { SETUP_NAV } from './setup.logic';
import { API_PORTS, ApiPort, ApiRow, SetupItem } from './setup.types';

/** What is set up here as plain text, to hand to an AI agent. */
@Injectable({ providedIn: 'root' })
export class DfSetupTextService {
  private transloco = inject(TranslocoService);
  private setup = inject(DfSetupService);
  private injector = inject(Injector);

  /** The setup state as markdown, with the calls that go on from there. Names
   *  and states only: no key, no password, no connection. '' while unknown. */
  forAgent(): string {
    const state = this.setup.state();
    if (!state) return '';
    const origin = this.injector.get(DfServerAddressService).origin();
    const page = (path: string) => `${origin}${location.pathname}#${path}`;
    const lines = [
      '# DreamFactory setup',
      '',
      `Instance: ${origin}/api/v2`,
      'Auth: header X-DreamFactory-Session-Token (POST /api/v2/system/admin/session)',
      'All system calls: GET /api/v2/api_docs/system (OpenAPI)',
      '',
      '## Not set up',
    ];
    for (const item of state.items.filter(i => i.state === 'open')) {
      const apis = state.rows
        .filter(row => item.id in row.ports)
        .filter(row => row.ports[item.id as ApiPort].state === 'open')
        .map(row => row.name);
      const on = apis.length ? ` (${apis.join(', ')})` : '';
      const how = AGENT_CALLS[item.id].replace(
        '{page}',
        page(SETUP_NAV[item.id])
      );
      lines.push(`- [ ] ${this.name(item.id)}${on}: ${how}`);
    }
    lines.push('', '## In place');
    for (const item of state.items.filter(i => i.state === 'ok')) {
      lines.push(`- [x] ${this.name(item.id)}`);
    }
    const { name, id, checks } = this.setup.followed() ?? {};
    // What has nothing to check yet is neither met nor open.
    const counted = checks?.filter(check => check.state !== 'empty') ?? [];
    if (counted.length) {
      const open = counted.filter(check => check.state !== 'pass');
      lines.push(
        '',
        `## ${name ?? id} baseline: ${counted.length - open.length} of ${counted.length} checks pass`,
        ...open.map(check => `- [ ] ${check.title}`)
      );
    }
    if (state.rows.length) {
      lines.push(
        '',
        '## APIs',
        'ok = in place, open = not set up, needsRole = needs a role first, decided = left like this on purpose, dismissed = marked as not needed, na = does not apply, unknown = could not be read',
        '',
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

  private name(id: string): string {
    return this.transloco.translate(`setup.name.${id}`);
  }
}

/** Reference for agents, not interface copy, so it is not translated. */
const AGENT_CALLS: Record<SetupItem['id'], string> = {
  api: 'POST /api/v2/system/service {"resource":[{name,label,type,is_active,config}]}; types: GET /api/v2/system/service_type',
  call: 'GET /api/v2/{api}/_table for a database, else GET /api/v2/{api}, with header X-DreamFactory-API-Key',
  role: 'POST /api/v2/system/role?related=role_service_access_by_role_id',
  key: 'POST /api/v2/system/app {"resource":[{name,type:0,role_id,is_active}]}',
  limit:
    'POST /api/v2/system/limit {"resource":[{name,type:"instance.service",service_id,rate,period,is_active}]}',
  mask: 'POST /api/v2/system/data_masking/scan, then PATCH /api/v2/system/data_masking/callers {"changes":[{kind,id,values:"masked"}],"new_keys":"masked"}; who gets what: GET the same',
  baseline:
    'GET /api/v2/system/security_baseline to compare; a person chooses one at {page}',
  mcp: 'POST /api/v2/system/service with type "mcp" and config.exposed_services',
  ai: 'POST /api/v2/system/service with type "ai_connection"',
  catalog:
    'POST /api/v2/system/semantic/{api}, then POST /api/v2/system/semantic/{api}/{id}/approve',
  sso: 'POST /api/v2/system/service with an OAuth, OIDC, SAML or LDAP type',
  admin: 'POST /api/v2/system/admin',
  alert: 'a person adds a channel and what it tells of at {page}',
  script: 'POST /api/v2/system/event_script/{event}',
  task: 'POST /api/v2/system/scheduler',
  aauth: 'a person turns it on at {page}',
};

import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { map } from 'rxjs';
import {
  DfSectionLandingComponent,
  SectionLandingAction,
  SectionLandingGroup,
  SectionLandingNote,
} from '../shared/components/df-section-landing/df-section-landing.component';
import { ROUTES } from '../shared/types/routes';
import { DfAiAliasesComponent } from '../adf-ai-budgets/df-ai-aliases.component';
import { SemanticAvailabilityService } from '../adf-semantic-catalog/semantic-availability.service';

const SEMANTIC_CATALOG = `/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`;

@Component({
  selector: 'df-ai-setup',
  standalone: true,
  imports: [CommonModule, DfSectionLandingComponent, DfAiAliasesComponent],
  templateUrl: './df-ai-setup.component.html',
  styleUrls: ['./df-ai-setup.component.scss'],
})
export class DfAiSetupComponent {
  readonly routes = ROUTES;

  readonly actions: SectionLandingAction[] = [
    {
      label: 'Create connection',
      route: `/${ROUTES.AI}/${ROUTES.AI_CONNECTIONS}/${ROUTES.CREATE}`,
      icon: 'add_link',
      primary: true,
    },
    {
      label: 'Usage',
      route: `/${ROUTES.AI}/${ROUTES.AI_USAGE}`,
      icon: 'monitoring',
    },
  ];

  private readonly groups: SectionLandingGroup[] = [
    {
      title: 'AI gateway setup',
      cards: [
        {
          icon: 'hub',
          title: 'Connections',
          text: 'Connect model providers or OpenAI-compatible gateways, configure credentials, choose defaults, and test before wiring AI into apps.',
          route: `/${ROUTES.AI}/${ROUTES.AI_CONNECTIONS}`,
          action: 'Manage connections',
          category: 'ai',
        },
        {
          icon: 'admin_panel_settings',
          title: 'Role-Based Access',
          text: 'Create least-privilege DreamFactory roles so AI tool calls can reach only the data and services they should.',
          route: `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}`,
          action: 'Manage roles',
          category: 'security',
        },
        {
          icon: 'chat',
          title: 'Chat Configuration',
          text: 'Bind model connections to AI roles, default services, tool limits, and system prompts for governed in-DF chat.',
          route: `/${ROUTES.AI}/${ROUTES.AI_CHAT_SERVICES}`,
          action: 'Configure chat',
          category: 'ai',
        },
        {
          icon: 'forum',
          title: 'Conversations',
          text: 'Test chat workflows, verify the service reaches the right data, and confirm permissions block anything outside scope.',
          route: `/${ROUTES.AI}/${ROUTES.AI_CHAT_UI}`,
          action: 'Open conversations',
          category: 'ai',
        },
        {
          icon: 'menu_book',
          title: 'Semantic Catalog',
          text: 'Tell agents what your data means.',
          route: SEMANTIC_CATALOG,
          action: 'Open catalog',
          category: 'ai',
        },
        {
          icon: 'account_tree',
          title: 'MCP',
          text: 'Expose governed DreamFactory tools to external AI clients when agent workflows need controlled data access.',
          route: `/${ROUTES.AI}/${ROUTES.AI_MCP}`,
          action: 'Manage MCP',
          category: 'ai',
        },
        {
          icon: 'monitoring',
          title: 'Usage',
          text: 'Track requests, token burn, provider mix, MCP activity, expensive calls, and budget pressure before it surprises anyone.',
          route: `/${ROUTES.AI}/${ROUTES.AI_USAGE}`,
          action: 'View usage',
          category: 'docs',
        },
      ],
    },
  ];

  /** The catalog's card shows only where its nav entry does. */
  readonly groups$ = inject(SemanticAvailabilityService).available$.pipe(
    map(available =>
      available
        ? this.groups
        : this.groups.map(group => ({
            ...group,
            cards: group.cards.filter(card => card.route !== SEMANTIC_CATALOG),
          }))
    )
  );

  readonly notes: SectionLandingNote[] = [
    {
      icon: 'verified_user',
      title: 'Permission model',
      text: 'The AI sees only what the selected role can see. Use dedicated roles instead of administrator roles.',
    },
    {
      icon: 'price_check',
      title: 'Cost control',
      text: 'Set provider rates and budgets on AI Connections, then track spend from the Usage page.',
    },
    {
      icon: 'manage_search',
      title: 'Audit trail',
      text: 'Prompt logs, request logs, and MCP usage views help review who asked for what and which tools ran.',
    },
  ];
}

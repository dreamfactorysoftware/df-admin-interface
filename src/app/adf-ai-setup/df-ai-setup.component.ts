import { Component, computed, inject } from '@angular/core';
import { TranslocoService } from '@ngneat/transloco';
import { toSignal } from '@angular/core/rxjs-interop';
import { AiBudgetsAvailabilityService } from '../adf-ai-budgets/ai-budgets-availability.service';
import { DfAiAliasesComponent } from '../adf-ai-budgets/df-ai-aliases.component';
import {
  DfSectionListComponent,
  SectionGroup,
  injectCounts,
  injectNavLabel,
  injectSetupStatus,
} from '../adf-section-overviews/df-section-list.component';
import { SemanticAvailabilityService } from '../adf-semantic-catalog/semantic-availability.service';
import { SetupId } from '../shared/setup/setup.types';
import { SERVICE_GROUPS } from '../shared/constants/serviceGroups';
import { ROUTES } from '../shared/types/routes';

const AI = `/${ROUTES.AI}`;
const CONNECTIONS = `${AI}/${ROUTES.AI_CONNECTIONS}`;
const BUDGETS = `${AI}/${ROUTES.AI_BUDGETS}`;
const SEMANTIC_CATALOG = `${AI}/${ROUTES.AI_SEMANTIC_CATALOG}`;
const CHAT_SERVICES = `${AI}/${ROUTES.AI_CHAT_SERVICES}`;
const AGENTS = `/${ROUTES.AGENTS}`;
/** Pages that hold no records of their own. */
const ABOUT: Record<string, string> = {
  [`${AI}/${ROUTES.AI_USAGE}`]: 'aiUsage',
  [`${AI}/${ROUTES.AI_CHAT_UI}`]: 'aiChat',
};
const PAGES: Array<{ route: string; setup?: SetupId }> = [
  { route: CONNECTIONS, setup: 'ai' },
  { route: `${AI}/${ROUTES.AI_USAGE}` },
  { route: BUDGETS },
  { route: `${AI}/${ROUTES.AI_CHAT_UI}` },
  { route: SEMANTIC_CATALOG, setup: 'catalog' },
  { route: `${AI}/${ROUTES.AI_MCP}`, setup: 'mcp' },
  { route: CHAT_SERVICES },
  { route: AGENTS },
  {
    route: `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}`,
    setup: 'role',
  },
];

/** /ai */
@Component({
  selector: 'df-ai-setup',
  standalone: true,
  imports: [DfSectionListComponent, DfAiAliasesComponent],
  template: `
    <df-section-list [groups]="groups()"></df-section-list>
    <df-ai-aliases></df-ai-aliases>
  `,
})
export class DfAiSetupComponent {
  private status = injectSetupStatus();
  private label = injectNavLabel();
  private transloco = inject(TranslocoService);
  private counts = injectCounts();
  private agents = this.counts.records('agents/agents');
  private budgets = toSignal(inject(AiBudgetsAvailabilityService).available$);
  private catalog = toSignal(inject(SemanticAvailabilityService).available$);

  // Budgets and the catalog show only where their sidebar entries do.
  readonly groups = computed<SectionGroup[]>(() => [
    {
      cards: PAGES.filter(
        ({ route }) =>
          (route !== BUDGETS || this.budgets()) &&
          (route !== SEMANTIC_CATALOG || this.catalog())
      ).map(({ route, setup }) => ({
        title: this.label(route),
        route,
        ...(ABOUT[route] && {
          meta: this.transloco.translate(
            `sectionOverviews.about.${ABOUT[route]}`
          ),
        }),
        ...(setup && this.status(setup)),
        // Whether a model answers is known only from a test, so: how many.
        ...(route === CONNECTIONS &&
          this.counts.services(SERVICE_GROUPS[ROUTES.AI_CONNECTIONS])),
        ...(route === AGENTS && this.agents()),
        ...(route === CHAT_SERVICES &&
          this.counts.services(SERVICE_GROUPS[ROUTES.AI_CHAT_SERVICES])),
      })),
    },
  ]);
}

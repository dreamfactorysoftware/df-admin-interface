import { AsyncPipe, NgClass, NgFor, NgIf, formatDate } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import { Component, OnInit } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { UntilDestroy } from '@ngneat/until-destroy';
import { DfSecretComponent } from 'src/app/shared/components/df-secret/df-secret.component';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { CheckResponse } from 'src/app/shared/types/check';
import { DfLicenseCheckService } from 'src/app/shared/services/df-license-check.service';
import { trialFromEnvironment } from 'src/app/shared/utilities/trial';
import { DfServerSettingsService } from 'src/app/shared/services/df-server-settings.service';
import { ROUTES } from 'src/app/shared/types/routes';

interface Fact {
  label: string;
  value: string;
  /** The value is a translation key, not text from the server. */
  isKey?: boolean;
  testId?: string;
  secret?: boolean;
  changeLink?: string;
}

interface Section {
  heading: string;
  listClass: string;
  facts: Fact[];
}

const INSTANCE = 'systemInfo.instance.';
const SERVER = 'systemInfo.server.';
const CLIENT = 'systemInfo.client.';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-system-info',
  templateUrl: './df-system-info.component.html',
  styleUrls: ['./df-system-info.component.scss'],
  standalone: true,
  imports: [
    AsyncPipe,
    DfSecretComponent,
    MatButtonModule,
    MatIconModule,
    NgClass,
    NgFor,
    NgIf,
    RouterLink,
    TranslocoPipe,
  ],
})
export class DfSystemInfoComponent implements OnInit {
  private readonly environment = this.systemConfigDataService.environment;
  readonly packages = this.environment.platform?.packages ?? [];
  sections: Section[] = [];
  copied = false;

  constructor(
    private systemConfigDataService: DfSystemConfigDataService,
    private licenseCheckService: DfLicenseCheckService,
    private serverSettingsService: DfServerSettingsService,
    private clipboard: Clipboard,
    private translate: TranslocoService
  ) {}

  // One boolean is all this page needs: may this user open Server Settings
  // on this backend. Same rule as the nav entry and the overview card.
  canEditServerSettings$ = this.serverSettingsService.canOpen$;

  trackByHeading = (_: number, section: Section) => section.heading;
  trackByLabel = (_: number, fact: Fact) => fact.label;
  trackByName = (_: number, item: { name: string }) => item.name;

  ngOnInit() {
    // Use the existing license check result instead of triggering a new one
    this.licenseCheckService.licenseCheck$.subscribe(
      status => (this.sections = this.build(status))
    );
  }

  copyAll(): void {
    const text = (key: string) => this.translate.translate(key);
    const lines = this.sections.flatMap(section => [
      text(section.heading),
      ...section.facts.map(
        ({ label, value, isKey }) =>
          `${text(label)}: ${isKey ? text(value) : value}`
      ),
      '',
    ]);
    if (this.packages.length) {
      lines.push(
        text('systemInfo.packages'),
        ...this.packages.map(item => `${item.name} ${item.version}`)
      );
    }
    this.copied = this.clipboard.copy(lines.join('\n').trim());
    setTimeout(() => (this.copied = false), 2000);
  }

  private build(status: CheckResponse | null): Section[] {
    const { platform, server, php, client } = this.environment;
    const trial = trialFromEnvironment(this.environment);
    const date = (iso?: string | null) =>
      iso ? formatDate(iso, 'MMM d, y, HH:mm', 'en') : null;
    return [
      {
        heading: `${INSTANCE}instance`,
        listClass: 'system-info-platform',
        facts: facts([
          [`${INSTANCE}version`, platform?.version],
          [
            `${INSTANCE}licenseLevel`,
            trial ? `${INSTANCE}licenseLevelTrial` : platform?.license,
            { testId: 'system-info-license-level', isKey: !!trial },
          ],
          [`${INSTANCE}licenseKey`, platform?.licenseKey, { secret: true }],
          [`${INSTANCE}subscriptionStatus`, status?.msg],
          [`${INSTANCE}subscriptionExpirationDate`, status?.renewalDate],
          [`${INSTANCE}instanceId`, platform?.dfInstanceId],
          [`${INSTANCE}systemDatabase`, platform?.dbDriver],
          [`${INSTANCE}cacheDriver`, platform?.cacheDriver],
          [`${INSTANCE}installPath`, platform?.installPath],
          [`${INSTANCE}logPath`, platform?.logPath],
          [`${INSTANCE}logMode`, platform?.logMode],
          [
            `${INSTANCE}logLevel`,
            platform?.logLevel,
            {
              changeLink: `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CONFIG}/${ROUTES.SERVER_SETTINGS}`,
            },
          ],
          [
            `${INSTANCE}installType`,
            platform?.installType,
            { testId: 'system-info-install-type' },
          ],
          [`${INSTANCE}demo`, platform?.isTrial && 'yes', { isKey: true }],
          [
            `${INSTANCE}trialStatus`,
            trial && `${INSTANCE}trialStatusValue.${trial.status}`,
            { testId: 'system-info-trial-status', isKey: true },
          ],
          [
            `${INSTANCE}trialStarted`,
            date(trial?.startedAt),
            { testId: 'system-info-trial-started' },
          ],
          [
            `${INSTANCE}trialExpires`,
            date(trial?.expiresAt),
            { testId: 'system-info-trial-expires' },
          ],
          [
            `${INSTANCE}trialDaysRemaining`,
            trial?.daysRemaining,
            { testId: 'system-info-trial-days-remaining' },
          ],
          [
            `${INSTANCE}trialId`,
            trial?.trialId,
            { testId: 'system-info-trial-id' },
          ],
        ]),
      },
      {
        heading: `${SERVER}heading`,
        listClass: 'system-info-server',
        facts: facts([
          [`${SERVER}host`, server?.host],
          [`${SERVER}os`, server?.serverOs],
          [`${SERVER}release`, server?.release],
          [`${SERVER}build`, server?.version],
          [`${SERVER}machine`, server?.machine],
          [`${SERVER}phpVersion`, php?.core?.phpVersion],
          [`${SERVER}serverApi`, php?.general?.serverApi],
        ]),
      },
      {
        heading: `${CLIENT}heading`,
        listClass: 'system-info-client',
        facts: facts([
          [`${CLIENT}userAgent`, client?.userAgent],
          [`${CLIENT}ipAddress`, client?.ipAddress],
          [`${CLIENT}Locale`, client?.locale],
        ]),
      },
    ].filter(section => section.facts.length);
  }
}

type FactRow = [
  label: string,
  value: unknown,
  options?: Omit<Fact, 'label' | 'value'>,
];

/** Lines the server sent no value for are left out; 0 is a value. */
function facts(rows: FactRow[]): Fact[] {
  return rows
    .filter(([, value]) => value || value === 0)
    .map(([label, value, options]) => ({
      label,
      value: String(value),
      ...options,
    }));
}

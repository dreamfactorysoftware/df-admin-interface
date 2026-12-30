import { NgIf } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { ROUTES } from '../types/routes';
import { DfStatusCodesService } from './df-status-codes.service';

/**
 * Where to choose other status codes, for whoever may. In a tab of its own:
 * what is explained beside it is often a dialog with work in it.
 */
@Component({
  selector: 'df-codes-link',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, RouterLink, TranslocoPipe],
  template: `
    <a
      *ngIf="codes.canChange()"
      target="_blank"
      data-testid="status-codes-setting"
      [routerLink]="route"
      >{{ 'giveAccess.codes.change' | transloco }}</a
    >
  `,
})
export class DfCodesLinkComponent {
  readonly codes = inject(DfStatusCodesService);
  readonly route = [
    '/',
    ROUTES.SYSTEM_SETTINGS,
    ROUTES.CONFIG,
    ROUTES.SERVER_SETTINGS,
  ];
}

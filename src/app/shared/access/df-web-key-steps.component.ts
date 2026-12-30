import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Output,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { ROUTES } from '../types/routes';

/** How a web page that others open gets its data: the key in it only names the
 *  page, and whoever signs in there brings the rights. */
@Component({
  selector: 'df-web-key-steps',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TranslocoPipe],
  template: `
    {{ 'giveAccess.texts.webSteps.why' | transloco }}
    <ol>
      <li>
        <a [routerLink]="key" (click)="left.emit()">{{
          'giveAccess.texts.webSteps.key' | transloco
        }}</a>
        {{ 'giveAccess.texts.webSteps.keyDoes' | transloco }}
      </li>
      <li>
        <a [routerLink]="person" (click)="left.emit()">{{
          'giveAccess.texts.webSteps.person' | transloco
        }}</a>
        {{ 'giveAccess.texts.webSteps.personDoes' | transloco }}
      </li>
    </ol>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      ol {
        margin: var(--df-gap-word) 0 0;
        padding-left: 1.5em;
      }
    `,
  ],
})
export class DfWebKeyStepsComponent {
  /** A link leads away from here. */
  @Output() left = new EventEmitter<void>();

  readonly key = ['/', ROUTES.API_CONNECTIONS, ROUTES.API_KEYS, ROUTES.CREATE];
  readonly person = ['/', ROUTES.ADMIN_SETTINGS, ROUTES.USERS, ROUTES.CREATE];
}

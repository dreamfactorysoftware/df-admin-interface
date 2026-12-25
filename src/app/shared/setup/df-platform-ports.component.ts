import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfPortComponent } from './df-port.component';
import { DfSetupService } from './df-setup.service';
import { DfSetupTextService } from './setup-text.service';
import { PLATFORM_PORTS, SetupItem } from './setup.types';

/** The things set up once for the whole instance, as one strip of ports. */
@Component({
  selector: 'df-platform-ports',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    MatIconModule,
    MatMenuModule,
    TranslocoPipe,
    DfPortComponent,
  ],
  template: `
    <ul>
      <li *ngFor="let item of items(); trackBy: trackItem">
        <a
          *ngIf="item.state !== 'open' && !item.dismissed"
          class="hit"
          [routerLink]="item.link.path"
          [attr.data-testid]="'port-' + item.id"
          [attr.data-state]="item.locked ? 'locked' : item.state">
          <df-port [state]="item.state"></df-port>
          <span>
            {{ text.name(item.id) }}
            <span class="cdk-visually-hidden">{{
              (item.locked ? 'shell.locked' : 'setup.state.' + item.state)
                | transloco
            }}</span>
          </span>
          <mat-icon *ngIf="item.locked" svgIcon="lock"></mat-icon>
        </a>
        <ng-container *ngIf="item.state === 'open' || item.dismissed">
          <button
            type="button"
            class="hit"
            [matMenuTriggerFor]="menu"
            [attr.data-testid]="'port-' + item.id"
            [attr.data-state]="item.state">
            <df-port [state]="item.state"></df-port>
            <span>
              {{ text.name(item.id) }}
              <span class="cdk-visually-hidden">{{
                (item.dismissed ? 'setup.idle.dismissed' : 'setup.state.open')
                  | transloco
              }}</span>
            </span>
          </button>
          <mat-menu #menu="matMenu">
            <a mat-menu-item [routerLink]="item.link.path">{{
              text.action(item)
            }}</a>
            <button
              mat-menu-item
              (click)="setup.setDismissed(item.id, !item.dismissed)">
              {{
                (item.dismissed ? 'setup.needed' : 'setup.notNeeded')
                  | transloco
              }}
            </button>
          </mat-menu>
        </ng-container>
      </li>
    </ul>
  `,
  styles: [
    `
      ul {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        gap: 1px;
        margin: 0;
        padding: 0;
        list-style: none;
        border: 1px solid var(--df-border);
        border-radius: var(--df-radius);
        background: var(--df-surface);
        overflow: hidden;
      }
      li {
        box-shadow: 0 0 0 1px var(--df-border-2);
      }
      .hit {
        display: flex;
        align-items: center;
        gap: 16px;
        width: 100%;
        min-height: 64px;
        padding: 0 24px;
        border: 0;
        background: none;
        color: inherit;
        font: 400 var(--df-font-size-md) var(--df-font);
        text-align: left;
        text-decoration: none;
        cursor: pointer;
      }
      .hit:hover {
        background: var(--df-hover);
      }
      .hit:focus-visible {
        outline-offset: -2px;
      }
      .hit > span {
        flex: 1;
      }
      .mat-icon {
        width: 14px;
        height: 14px;
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfPlatformPortsComponent {
  readonly setup = inject(DfSetupService);
  readonly text = inject(DfSetupTextService);
  readonly items = computed(() =>
    (this.setup.state()?.items ?? []).filter(item =>
      (PLATFORM_PORTS as readonly string[]).includes(item.id)
    )
  );
  trackItem = (_: number, item: SetupItem) => item.id;
}

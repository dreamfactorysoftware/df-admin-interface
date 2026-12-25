import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfPortComponent } from './df-port.component';
import { DfSetupService } from './df-setup.service';
import { DfSetupTextService } from './setup-text.service';
import { SetupItem } from './setup.types';

/** Every step in order, from any page. */
@Component({
  selector: 'df-setup-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    TranslocoPipe,
    DfPortComponent,
  ],
  template: `
    <ng-container *ngIf="setup.state() as s">
      <header>
        <h2 tabindex="-1">
          {{ 'setup.meter' | transloco: { done: s.done, total: s.total } }}
        </h2>
        <button
          mat-icon-button
          mat-dialog-close
          type="button"
          [aria-label]="'close' | transloco">
          <mat-icon svgIcon="close"></mat-icon>
        </button>
      </header>
      <ol data-testid="setup-list">
        <li
          *ngFor="let item of s.items; trackBy: trackItem"
          [attr.data-testid]="'setup-' + item.id"
          [attr.data-state]="item.locked ? 'locked' : item.state">
          <a
            [routerLink]="item.link.path"
            [queryParams]="item.link.query"
            (click)="ref.close()">
            <df-port [state]="item.state"></df-port>
            <span class="name">
              {{ text.name(item.id) }}
              <span class="cdk-visually-hidden">{{
                (item.locked
                  ? 'shell.locked'
                  : item.dismissed
                    ? 'setup.idle.dismissed'
                    : 'setup.state.' + item.state
                ) | transloco
              }}</span>
            </span>
            <mat-icon *ngIf="item.locked" svgIcon="lock"></mat-icon>
          </a>
          <button
            *ngIf="canDismiss(item)"
            type="button"
            class="dismiss"
            [attr.aria-label]="
              ((item.dismissed ? 'setup.needed' : 'setup.notNeeded')
                | transloco) +
              ': ' +
              text.name(item.id)
            "
            (click)="setup.setDismissed(item.id, !item.dismissed)">
            {{
              (item.dismissed ? 'setup.needed' : 'setup.notNeeded') | transloco
            }}
          </button>
          <span class="count" *ngIf="item.of && !item.dismissed"
            >{{ item.done }}/{{ item.of }}</span
          >
        </li>
      </ol>
      <footer>
        <button
          mat-stroked-button
          type="button"
          data-testid="setup-copy-agent"
          (click)="copy()">
          <mat-icon [svgIcon]="copied() ? 'check' : 'content_copy'"></mat-icon>
          {{ (copied() ? 'errors.copied' : 'setup.copyForAgent') | transloco }}
        </button>
        <button mat-button type="button" (click)="hide()">
          {{ 'setup.hide' | transloco }}
        </button>
      </footer>
    </ng-container>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 20px 16px 16px 24px;
      }
      h2 {
        margin: 0;
        font-size: var(--df-font-size-xl);
        outline: none;
      }
      ol {
        flex: 1;
        margin: 0;
        padding: 0;
        overflow-y: auto;
        list-style: none;
        border-top: 1px solid var(--df-border-2);
      }
      li {
        display: flex;
        align-items: center;
        border-bottom: 1px solid var(--df-border-2);
      }
      li:hover {
        background: var(--df-hover);
      }
      a {
        flex: 1;
        display: flex;
        align-items: center;
        gap: 16px;
        min-height: 47px;
        padding: 0 16px 0 24px;
        text-decoration: none;
        font-size: var(--df-font-size-md);
      }
      a:focus-visible {
        outline-offset: -2px;
      }
      .name {
        flex: 1;
      }
      li:not([data-state='open']) .name {
        color: var(--df-text-2);
      }
      .count {
        padding-right: 24px;
        font: 400 var(--df-font-size-xs) var(--df-font-mono);
        color: var(--df-text-2);
      }
      a .mat-icon {
        width: 14px;
        height: 14px;
        color: var(--df-text-2);
      }
      .dismiss {
        margin-right: 8px;
        padding: 8px;
        border: 0;
        background: none;
        color: var(--df-text-2);
        font: 400 var(--df-font-size-xs) var(--df-font);
        text-decoration: underline;
        text-underline-offset: 3px;
        cursor: pointer;
      }
      .dismiss:hover {
        color: var(--df-text);
      }
      @media (pointer: coarse), (max-width: 599px) {
        a {
          min-height: 54px;
        }
        .dismiss {
          min-height: 44px;
        }
      }
      @media (hover: hover) {
        li:not(:hover):not(:focus-within) .dismiss {
          opacity: 0;
        }
      }
      footer {
        display: flex;
        justify-content: space-between;
        padding: 16px 24px;
        border-top: 1px solid var(--df-border);
      }
    `,
  ],
})
export class DfSetupSheetComponent {
  readonly setup = inject(DfSetupService);
  readonly text = inject(DfSetupTextService);
  readonly ref = inject(MatDialogRef<DfSetupSheetComponent>);
  private clipboard = inject(Clipboard);
  readonly copied = signal(false);

  trackItem = (_: number, item: SetupItem) => item.id;

  canDismiss(item: SetupItem): boolean {
    return (
      item.id !== 'api' &&
      !item.locked &&
      (item.dismissed || item.state === 'open')
    );
  }

  copy(): void {
    this.copied.set(this.clipboard.copy(this.text.forAgent()));
    setTimeout(() => this.copied.set(false), 2000);
  }

  hide(): void {
    this.setup.setHidden(true);
    this.ref.close();
  }
}

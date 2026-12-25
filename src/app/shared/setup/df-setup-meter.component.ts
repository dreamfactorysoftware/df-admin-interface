import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  effect,
  inject,
  signal,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfPortComponent } from './df-port.component';
import { DfSetupService } from './df-setup.service';
import { DfSetupTextService } from './setup-text.service';
import { SetupItem } from './setup.types';

const NUDGE_MS = 12000;

/**
 * "7/16" in the top bar. Opens the full list from any page. When a step is
 * finished it says what comes next, once, without blocking anything.
 */
@Component({
  selector: 'df-setup-meter',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    RouterLink,
    MatDialogModule,
    MatIconModule,
    TranslocoPipe,
    DfPortComponent,
  ],
  template: `
    <ng-container *ngIf="!setup.hidden() && setup.state() as s">
      <button
        type="button"
        class="meter"
        data-testid="setup-meter"
        aria-haspopup="dialog"
        [attr.data-open]="s.total - s.done"
        [attr.aria-label]="
          'setup.meter' | transloco: { done: s.done, total: s.total }
        "
        (click)="open()">
        <span class="port" [attr.data-st]="s.next ? 'open' : 'ok'"
          ><i class="lk"></i><i class="ac"></i
        ></span>
        {{ s.done }}/{{ s.total }}
      </button>
      <div class="nudge" role="status" *ngIf="nudge() as n">
        <p><df-port state="ok"></df-port>{{ text.name(n.done.id) }}</p>
        <a
          *ngIf="n.next as next"
          [routerLink]="next.link.path"
          [queryParams]="next.link.query"
          (click)="nudge.set(null)"
          ><df-port state="open"></df-port>{{ text.headline(next)
          }}<mat-icon svgIcon="arrow_forward"></mat-icon
        ></a>
        <button
          type="button"
          [attr.aria-label]="'close' | transloco"
          (click)="nudge.set(null)">
          <mat-icon svgIcon="close"></mat-icon>
        </button>
      </div>
    </ng-container>
  `,
  styles: [
    `
      :host {
        position: relative;
      }
      .meter {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 32px;
        padding: 0 10px;
        border: 1px solid var(--df-border);
        border-radius: var(--df-radius-sm);
        background: none;
        color: var(--df-text);
        font: 400 var(--df-font-size-xs) var(--df-font-mono);
        cursor: pointer;
      }
      .meter:hover {
        border-color: var(--df-border-strong);
      }
      .nudge {
        /* Clear of the page's heading, its save bar and the chat button. */
        position: fixed;
        right: 24px;
        bottom: 88px;
        z-index: 2;
        width: 320px;
        border: 1px solid var(--df-border);
        border-radius: var(--df-radius);
        background: var(--df-field);
        box-shadow: var(--df-shadow-overlay);
        font-size: var(--df-font-size-sm);
        line-height: 1.35;
        white-space: normal;
        animation: drop var(--df-duration-standard) var(--df-ease-standard);
      }
      p,
      a {
        display: flex;
        align-items: center;
        gap: 14px;
        margin: 0;
        padding: 14px 16px;
        text-decoration: none;
      }
      p {
        color: var(--df-text-2);
      }
      a {
        border-top: 1px solid var(--df-border-2);
      }
      a:hover {
        background: var(--df-hover);
      }
      a .mat-icon {
        margin-left: auto;
      }
      .mat-icon {
        flex: none;
        width: 16px;
        height: 16px;
      }
      .nudge button {
        position: absolute;
        top: 8px;
        right: 8px;
        padding: 6px;
        border: 0;
        background: none;
        color: var(--df-text-2);
        line-height: 0;
        cursor: pointer;
      }
      @media (pointer: coarse), (max-width: 599px) {
        .meter {
          position: relative;
        }
        .meter::before {
          position: absolute;
          inset: -7px;
          content: '';
        }
        .nudge button {
          top: 0;
          right: 0;
          padding: 14px;
        }
      }
      @media (max-width: 600px) {
        .nudge {
          right: 16px;
          left: 16px;
          width: auto;
        }
      }
      @keyframes drop {
        from {
          opacity: 0;
          transform: translateY(6px);
        }
      }
    `,
  ],
})
export class DfSetupMeterComponent implements OnDestroy {
  readonly setup = inject(DfSetupService);
  readonly text = inject(DfSetupTextService);
  private dialog = inject(MatDialog);
  private router = inject(Router);
  readonly nudge = signal<{ done: SetupItem; next?: SetupItem } | null>(null);
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(
      () => {
        const finished = this.setup.finished();
        // Home already leads with the next step.
        if (!finished || this.router.url.startsWith('/home')) return;
        this.nudge.set({ done: finished, next: this.setup.nextStep() });
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.nudge.set(null), NUDGE_MS);
      },
      { allowSignalWrites: true }
    );
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }

  async open(): Promise<void> {
    this.nudge.set(null);
    this.setup.revisit();
    const { DfSetupSheetComponent } =
      await import('./df-setup-sheet.component');
    this.dialog.open(DfSetupSheetComponent, {
      position: { top: '0', right: '0' },
      width: '420px',
      maxWidth: '100vw',
      height: '100vh',
      panelClass: 'df-sheet',
      autoFocus: 'first-heading',
    });
  }
}

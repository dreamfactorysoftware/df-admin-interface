import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfSetupService } from './df-setup.service';
import { DfSetupTextService } from './setup-text.service';
import { FinishedStep } from './goals.logic';
import { openSetupSheet } from './open-setup-sheet';
import { GoalStep } from './setup.types';

/** How long a finished step waits for a free moment, and how long it shows. */
const WAIT_MS = 30_000;
const SHOW_MS = 20_000;
const LOOK_MS = 700;

/** Someone types, chooses or has not saved yet. */
const BUSY = [
  '.mat-mdc-dialog-container',
  '.mat-mdc-menu-panel',
  '.mat-mdc-select-panel',
  'main form.ng-dirty',
  'main input:focus',
  'main textarea:focus',
  'main select:focus',
  'main [contenteditable="true"]:focus',
  // A page that offers its own next step marks it with this.
  '[data-next-step]',
].join(',');

/** Home and the page of an API show what comes next themselves. */
const OWN_NEXT = /^\/home$|^\/api-connections\/api-types\/[^/]+\/\d+$/;

/**
 * "Protect 1/4" in the top bar: the goal at hand, and its steps from any page.
 * Once a step is finished it offers the next one beside it, in the bar, where
 * it covers nothing.
 */
@Component({
  selector: 'df-setup-meter',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, RouterLink, MatDialogModule, MatIconModule, TranslocoPipe],
  template: `
    <div class="prompt" role="status">
      <ng-container *ngIf="prompt() as p">
        <span class="done"
          ><i aria-hidden="true"></i>{{ text.stepDone(p.done.id)
          }}<span class="cdk-visually-hidden">{{
            'setup.state.ok' | transloco
          }}</span></span
        >
        <a
          data-testid="setup-prompt"
          [routerLink]="p.next.link.path"
          [queryParams]="p.next.link.query"
          (click)="prompt.set(null)"
          >{{ text.step(p.next) }}<mat-icon svgIcon="arrow_forward"></mat-icon
        ></a>
        <button
          type="button"
          [attr.aria-label]="'close' | transloco"
          (click)="refuse(p.next)">
          <mat-icon svgIcon="close"></mat-icon>
        </button>
      </ng-container>
    </div>
    <button
      *ngIf="goal() as g"
      type="button"
      class="meter"
      data-testid="setup-meter"
      aria-haspopup="dialog"
      [attr.data-goal]="g.id"
      [attr.aria-label]="
        'setup.goalProgress'
          | transloco
            : {
                goal: 'setup.goal.' + g.id | transloco,
                done: g.done,
                total: g.steps.length,
              }
      "
      (click)="open()">
      {{ 'setup.goalShort.' + g.id | transloco }}
      <span>{{ g.done }}/{{ g.steps.length }}</span>
    </button>
  `,
  styles: [
    `
      :host {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }
      .meter {
        position: relative;
        display: var(--goal-display, flex);
        flex: none;
        align-items: center;
        gap: 8px;
        height: 32px;
        padding: 0 12px;
        border: 1px solid var(--df-border);
        border-radius: var(--df-radius-sm);
        background: none;
        color: var(--df-text);
        font: 400 var(--df-font-size-xs) var(--df-font-mono);
        text-transform: uppercase;
        white-space: nowrap;
        cursor: pointer;
      }
      .meter span {
        color: var(--df-text-2);
      }
      .meter:hover {
        border-color: var(--df-border-strong);
      }
      .prompt {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
        font-size: var(--df-font-size-sm);
        letter-spacing: normal;
        white-space: nowrap;
      }
      .prompt > * {
        animation: arrive var(--df-duration-standard) var(--df-ease-standard);
      }
      .done {
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--df-text-2);
      }
      .done i {
        width: 9px;
        height: 9px;
        background: var(--df-led-on);
      }
      .prompt a {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .mat-icon {
        flex: none;
        width: 16px;
        height: 16px;
      }
      .prompt button {
        flex: none;
        margin-left: -6px;
        padding: 6px;
        border: 0;
        background: none;
        color: var(--df-text-2);
        line-height: 0;
        cursor: pointer;
      }
      @media (pointer: coarse), (max-width: 720px) {
        .meter::before {
          position: absolute;
          inset: -7px 0;
          content: '';
        }
      }
      /* No room in the bar, and nowhere else it would not be in the way. */
      @media (max-width: 1023px) {
        .prompt {
          display: none;
        }
      }
      @keyframes arrive {
        from {
          opacity: 0;
        }
      }
    `,
  ],
})
export class DfSetupMeterComponent {
  readonly setup = inject(DfSetupService);
  readonly text = inject(DfSetupTextService);
  private dialog = inject(MatDialog);
  private router = inject(Router);

  /** Nothing before the first API: a count at zero reads as a debt. */
  readonly goal = computed(() =>
    !this.setup.hidden() && this.setup.state()?.rows.length
      ? this.setup.goals()?.current
      : undefined
  );
  readonly prompt = signal<{ done: FinishedStep; next: GoalStep } | null>(null);

  private waiting?: { done: FinishedStep; until: number };
  private timer?: ReturnType<typeof setTimeout>;
  /** Closed by hand, so not offered again in this visit. */
  private refused = new Set<string>();

  constructor() {
    effect(
      () => {
        const done = this.setup.finished();
        if (!done) return;
        this.waiting = { done, until: Date.now() + WAIT_MS };
        this.prompt.set(null);
        this.look();
      },
      { allowSignalWrites: true }
    );
    const pages = this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) this.prompt.set(null);
    });
    inject(DestroyRef).onDestroy(() => {
      pages.unsubscribe();
      clearTimeout(this.timer);
    });
  }

  /** Shows the prompt at the first moment that interrupts nobody. */
  private look(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (!this.waiting) return;
      if (Date.now() > this.waiting.until) {
        this.waiting = undefined;
      } else if (document.querySelector(BUSY)) {
        this.look();
      } else {
        this.offer(this.waiting.done);
        this.waiting = undefined;
      }
    }, LOOK_MS);
  }

  private offer(done: FinishedStep): void {
    const next = this.setup.nextStep();
    if (!next || this.setup.hidden() || !this.wanted(next)) return;
    this.prompt.set({ done, next });
    this.timer = setTimeout(() => this.prompt.set(null), SHOW_MS);
  }

  private wanted(next: GoalStep): boolean {
    const here = this.router.url.split('?')[0];
    return (
      !OWN_NEXT.test(here) &&
      here !== next.link.path &&
      !this.refused.has(key(next))
    );
  }

  refuse(next: GoalStep): void {
    this.refused.add(key(next));
    this.prompt.set(null);
  }

  open(): void {
    this.prompt.set(null);
    this.setup.revisit();
    openSetupSheet(this.dialog);
  }
}

const key = (step: GoalStep) => `${step.id}:${step.api ?? ''}`;

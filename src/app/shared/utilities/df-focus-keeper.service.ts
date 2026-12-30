import { DOCUMENT } from '@angular/common';
import { Injectable, NgZone, inject } from '@angular/core';
import { MatDialog, MatDialogState } from '@angular/material/dialog';

/** When to look whether the pressed control is still there. */
const LOOKS_MS = [0, 150, 600, 1500, 3000, 6000];
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

/** Where a control was, to find what is next to it once it is gone. */
interface Place {
  element: HTMLElement;
  /** Everything around it, from the inside out. */
  around: HTMLElement[];
  /** Its number among what takes the focus in each of them. */
  index: number[];
  /** The page it was on; another one has its own beginning. */
  page: string;
}

/**
 * Keeps the place of people who work with the keyboard: a menu that closes
 * does not take the focus out of the dialog it opened, and what goes away or
 * is switched off by pressing it hands the focus to its neighbour.
 */
@Injectable({ providedIn: 'root' })
export class DfFocusKeeperService {
  private document = inject(DOCUMENT);
  private dialog = inject(MatDialog);
  private zone = inject(NgZone);
  private started = false;
  private inDialog: HTMLElement | null = null;
  /** What was last pressed on the page itself, under any dialog or menu. */
  private onPage: Place | null = null;
  private timers: Array<ReturnType<typeof setTimeout>> = [];

  start(): void {
    if (this.started) return;
    this.started = true;
    this.zone.runOutsideAngular(() => {
      this.document.addEventListener('focusin', this.onFocus);
      this.document.addEventListener('click', this.onPress, true);
    });
  }

  private onFocus = ({ target }: FocusEvent): void => {
    const element = target as HTMLElement;
    if (element.closest?.('.cdk-overlay-container')) {
      this.inDialog = element.closest('mat-dialog-container') ? element : null;
      return;
    }
    // What is copied goes through a field of its own for a moment.
    if (element.matches?.('body > textarea[aria-hidden]')) return;
    const top = this.dialog.openDialogs[this.dialog.openDialogs.length - 1];
    // One that closes gives the focus back itself.
    if (top?.getState() !== MatDialogState.OPEN) return;
    const container = this.document.getElementById(top.id);
    if (!container) return;
    const back =
      this.inDialog && container.contains(this.inDialog)
        ? this.inDialog
        : container;
    back.focus();
  };

  private onPress = (): void => {
    this.timers.forEach(clearTimeout);
    const element = this.document.activeElement as HTMLElement | null;
    if (!element || element === this.document.body) return;
    const place = placeOf(element, this.document.body);
    if (!element.closest('.cdk-overlay-container')) this.onPage = place;
    this.timers = LOOKS_MS.map(ms => setTimeout(() => this.keep(place), ms));
  };

  private keep(place: Place): void {
    const { activeElement, body } = this.document;
    if (activeElement !== body && activeElement !== null) return;
    const { element, around, index, page } = place;
    if (page !== pageOf(this.document)) return;
    if (element.isConnected) {
      // Switched off while it saves, it comes back when that is done.
      element.focus({ preventScroll: true });
      return;
    }
    const inside = (e: HTMLElement) =>
      Array.from(e.querySelectorAll<HTMLElement>(FOCUSABLE));
    // Its row may stay without anything to press.
    const at = around.findIndex(e => e.isConnected && inside(e).length);
    if (at < 0) {
      // The dialog is gone, and what opened it may be as well.
      const { onPage } = this;
      if (onPage && onPage !== place && !this.dialog.openDialogs.length) {
        this.keep(onPage);
      }
      return;
    }
    // Somebody else has a better place, such as a dialog that opens.
    if (
      this.dialog.openDialogs.length &&
      !around[at].closest('mat-dialog-container')
    ) {
      return;
    }
    const near = inside(around[at]);
    const next = near[Math.min(index[at], near.length - 1)];
    next?.focus({ preventScroll: true });
  }
}

function placeOf(element: HTMLElement, end: HTMLElement): Place {
  const around: HTMLElement[] = [];
  const index: number[] = [];
  for (let e = element.parentElement; e && e !== end; e = e.parentElement) {
    // Dialogs, menus and toasts in it have nothing to do with each other.
    if (e.classList.contains('cdk-overlay-container')) break;
    around.push(e);
    index.push(
      Array.from(e.querySelectorAll<HTMLElement>(FOCUSABLE)).indexOf(element)
    );
  }
  return { element, around, index, page: pageOf(element.ownerDocument) };
}

const pageOf = ({ location }: Document): string =>
  `${location.pathname}${location.hash}`.split('?')[0];

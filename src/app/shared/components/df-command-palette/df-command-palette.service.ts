import { Injectable, inject } from '@angular/core';
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { DfUserDataService } from '../../services/df-user-data.service';
import { DfCommandPaletteComponent } from './df-command-palette.component';
import { visitAddress } from './palette-index';

const RECENT_MAX = 12;

/**
 * Owns the one Ctrl/Cmd-K overlay, and remembers which pages this person
 * opened, however they got there.
 */
@Injectable({ providedIn: 'root' })
export class DfCommandPaletteService {
  private overlay = inject(Overlay);
  private router = inject(Router);
  private user = inject(DfUserDataService);
  private ref?: OverlayRef;

  constructor() {
    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => this.noteVisit(this.router.url));
  }

  /** Addresses, newest first. */
  recent(): string[] {
    try {
      const saved = JSON.parse(localStorage.getItem(this.recentKey) ?? '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

  private get recentKey(): string {
    return `searchRecent.${this.user.userData?.id ?? 0}`;
  }

  private noteVisit(url: string): void {
    if (!this.user.userData) return;
    const address = visitAddress(url);
    try {
      localStorage.setItem(
        this.recentKey,
        JSON.stringify(
          [address, ...this.recent().filter(a => a !== address)].slice(
            0,
            RECENT_MAX
          )
        )
      );
    } catch {
      // Storage is full or blocked; the list is only a shortcut.
    }
  }

  toggle(): void {
    if (this.ref) {
      this.close();
    } else {
      this.open();
    }
  }

  open(): void {
    if (this.ref) {
      return;
    }
    const focused = document.activeElement as HTMLElement | null;
    const positionStrategy = this.overlay
      .position()
      .global()
      .centerHorizontally()
      .top('12vh');

    const ref = this.overlay.create({
      positionStrategy,
      scrollStrategy: this.overlay.scrollStrategies.block(),
      hasBackdrop: true,
      panelClass: 'df-palette-panel',
      disposeOnNavigation: true,
    });
    this.ref = ref;

    const componentRef = ref.attach(
      new ComponentPortal(DfCommandPaletteComponent)
    );
    componentRef.instance.overlayRef = ref;
    componentRef.instance.recent = this.recent();
    componentRef.instance.currentUrl = this.router.url;

    ref.backdropClick().subscribe(() => this.close());
    ref.detachments().subscribe(() => {
      this.ref = undefined;
      focused?.focus();
    });
  }

  close(): void {
    this.ref?.dispose();
    this.ref = undefined;
  }
}

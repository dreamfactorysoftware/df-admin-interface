import {
  Directive,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
} from '@angular/core';

/**
 * Set on <html> while a banner is shown: its height in px. The 100% tall app
 * shell shrinks by it, so a banner takes real space and never covers the page.
 */
export const TRIAL_BANNER_HEIGHT_VAR = '--df-trial-banner-height';

/** Mirrors the height of its element into the property above. */
@Directive({ selector: '[dfBannerHeight]', standalone: true })
export class DfBannerHeightDirective implements OnInit, OnDestroy {
  private observer?: ResizeObserver;
  private readonly sync = () => {
    // The exact fraction: rounded, the page would be a hair too tall.
    const { height } = this.host.nativeElement.getBoundingClientRect();
    if (height > 0) {
      this.root.style.setProperty(TRIAL_BANNER_HEIGHT_VAR, `${height}px`);
    } else {
      this.root.style.removeProperty(TRIAL_BANNER_HEIGHT_VAR);
    }
  };

  constructor(
    private host: ElementRef<HTMLElement>,
    private zone: NgZone
  ) {}

  private get root(): HTMLElement {
    return this.host.nativeElement.ownerDocument.documentElement;
  }

  ngOnInit(): void {
    this.zone.runOutsideAngular(() => {
      if (window.ResizeObserver) {
        this.observer = new ResizeObserver(this.sync);
        this.observer.observe(this.host.nativeElement);
      } else {
        window.addEventListener('resize', this.sync);
      }
    });
    this.sync();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    window.removeEventListener('resize', this.sync);
    this.root.style.removeProperty(TRIAL_BANNER_HEIGHT_VAR);
  }
}

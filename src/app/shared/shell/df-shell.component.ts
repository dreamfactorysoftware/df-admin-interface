import { AsyncPipe, NgComponentOutlet, NgIf } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ComponentRef,
  DestroyRef,
  ElementRef,
  HostListener,
  Injector,
  NgZone,
  Type,
  ViewChild,
  ViewContainerRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { map } from 'rxjs';
import { DfLogoComponent } from '../components/df-logo/df-logo.component';
import { DfBreakpointService } from '../services/df-breakpoint.service';
import { DfLicenseCheckService } from '../services/df-license-check.service';
import { DfPresentationService } from '../services/df-presentation.service';
import { DfTrialService } from '../services/df-trial.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { hasNoAdminAppRole } from '../utilities/app-role';
import { DfFocusKeeperService } from '../utilities/df-focus-keeper.service';
import type { DfAccountMenuComponent } from './df-account-menu.component';
import { DfEmptyServerService } from './df-empty-server.service';
import { DfLineComponent } from './df-line.component';
import { DfLineService } from './df-line.service';
import { DfPageHeadComponent } from './df-page-head.component';
import { DfPageNameService } from './df-page-name.service';
import { DfShellMenuComponent } from './df-shell-menu.component';
import { keepScroll } from './scroll';

const GO: Record<string, [path: string, query?: Record<string, string>]> = {
  r: ['/home'],
  c: ['/activity'],
  h: ['/activity', { view: 'changes' }],
  e: ['/everything'],
};
/** After `g`, for so long. */
const GO_MS = 1500;
/** A touch: the click comes a little after the finger is gone. */
const AFTER_PRESS_MS = 300;

/**
 * The frame around every page: logo, the line, four words and the name, and
 * below them the one box that scrolls. On a phone the words stand at the
 * bottom.
 */
@Component({
  selector: 'df-shell',
  standalone: true,
  imports: [
    AsyncPipe,
    DfLineComponent,
    DfLogoComponent,
    DfPageHeadComponent,
    DfShellMenuComponent,
    NgComponentOutlet,
    NgIf,
    RouterLink,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-shell.component.html',
  styleUrls: ['./df-shell.component.scss'],
})
export class DfShellComponent implements AfterViewInit {
  private router = inject(Router);
  private users = inject(DfUserDataService);
  private breakpoints = inject(DfBreakpointService);
  private injector = inject(Injector);
  private line = inject(DfLineService);
  private server = inject(DfEmptyServerService);
  readonly presentation = inject(DfPresentationService);

  readonly user = toSignal(this.users.userData$, { initialValue: null });
  readonly signedIn = toSignal(this.users.isLoggedIn$, { initialValue: false });
  /** Signed in, no administrator and no role: pages cannot load anything. */
  readonly noRole$ = this.users.userData$.pipe(map(hasNoAdminAppRole));
  readonly license$ = inject(DfLicenseCheckService).licenseCheck$;
  /** Not null on a trial, which says the same in its own banner. */
  readonly trial$ = inject(DfTrialService).trial$;
  readonly phone = toSignal(this.breakpoints.isXSmallScreen, {
    initialValue: false,
  });
  /** An empty server has nothing to find; its first page asks for the paste. */
  readonly hasLine = computed(() => this.server.empty() !== true);
  readonly typing = signal(false);
  private pressing = false;
  private barBack?: ReturnType<typeof setTimeout>;

  readonly name = computed(() => {
    const user = this.user();
    return user?.name || user?.email || '';
  });

  @ViewChild('main', { static: true }) private main!: ElementRef<HTMLElement>;
  @ViewChild('accountSlot', { read: ViewContainerRef })
  private accountSlot?: ViewContainerRef;
  private account: ComponentRef<DfAccountMenuComponent> | null = null;
  readonly accountOpen = signal(false);

  /** The other half of the sign-in page: only for who is signed out. */
  readonly signInArt = signal<Type<unknown> | null>(null);

  /** How wide the scrollbar of the page is. The header stands beside it. */
  readonly scrollbar = signal('0px');
  private zone = inject(NgZone);
  private destroyed = inject(DestroyRef);

  private went = 0;

  constructor() {
    // Names the tab from the start, also where the page shows no headline.
    inject(DfPageNameService);
    inject(DfFocusKeeperService).start();
    this.router.events.subscribe(event => {
      if (event instanceof NavigationStart) this.closeAccount();
    });
    keepScroll(this.router, () => this.main?.nativeElement);
    this.users.isLoggedIn$.subscribe(loggedIn => {
      if (loggedIn || this.signInArt()) return;
      void import('../components/df-auth-panel/df-auth-panel.component').then(
        m => this.signInArt.set(m.DfAuthPanelComponent)
      );
    });
  }

  ngAfterViewInit(): void {
    if (typeof ResizeObserver === 'undefined') return;
    const box = this.main.nativeElement;
    // Zoom, another mouse or signing in can change it.
    const seen = new ResizeObserver(() => {
      const width = `${box.offsetWidth - box.clientWidth}px`;
      if (width !== this.scrollbar()) {
        this.zone.run(() => this.scrollbar.set(width));
      }
    });
    seen.observe(box);
    this.destroyed.onDestroy(() => seen.disconnect());
  }

  async toggleAccount(button: HTMLElement): Promise<void> {
    if (this.accountOpen()) {
      this.closeAccount();
      return;
    }
    this.accountOpen.set(true);
    const { DfAccountMenuComponent } =
      await import('./df-account-menu.component');
    if (!this.accountOpen() || this.account || !this.accountSlot) return;
    this.account = this.accountSlot.createComponent(DfAccountMenuComponent, {
      injector: this.injector,
    });
    this.account.instance.closed.subscribe(() => {
      this.closeAccount();
      button.focus();
    });
    this.account.changeDetectorRef.detectChanges();
  }

  closeAccount(): void {
    this.accountOpen.set(false);
    this.account?.destroy();
    this.account = null;
  }

  @HostListener('document:pointerdown', ['$event.target', 'true'])
  @HostListener('document:focusin', ['$event.target'])
  outside(target: EventTarget | null, pressing = this.pressing): void {
    const element = target as HTMLElement | null;
    this.makeRoom(element, pressing);
    if (this.accountOpen() && !element?.closest?.('.account')) {
      this.closeAccount();
    }
  }

  /** The bar at the bottom would stand on the on-screen keyboard. It comes back
   *  after a press, not under it: what is pressed must not move away. */
  @HostListener('document:pointerup', ['null', 'false'])
  @HostListener('document:pointercancel', ['null', 'false'])
  makeRoom(element: HTMLElement | null, pressing: boolean): void {
    this.pressing = pressing;
    clearTimeout(this.barBack);
    const typesIn = (one: Element | null) =>
      !!this.phone() && isText(one as HTMLElement | null);
    if (typesIn(element)) this.typing.set(true);
    else if (!pressing && this.typing()) {
      this.barBack = setTimeout(
        () => this.typing.set(typesIn(document.activeElement)),
        AFTER_PRESS_MS
      );
    }
  }

  /** Letters only go somewhere. None of them works in a field, in a dialog, or
   *  for somebody who switched them off. */
  @HostListener('document:keydown', ['$event'])
  key(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.accountOpen()) {
      this.closeAccount();
      document.querySelector<HTMLElement>('.account > button')?.focus();
      return;
    }
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      !this.signedIn() ||
      isText(event.target as HTMLElement) ||
      localStorage.getItem('ui_letters') === 'off' ||
      document.querySelector('.cdk-overlay-container [role="dialog"]')
    ) {
      return;
    }
    if (event.key === '/' && this.hasLine()) {
      event.preventDefault();
      this.line.open();
      return;
    }
    const now = Date.now();
    const to = now - this.went < GO_MS ? GO[event.key.toLowerCase()] : null;
    this.went = event.key === 'g' ? now : 0;
    if (to) {
      event.preventDefault();
      void this.router.navigate([to[0]], { queryParams: to[1] });
    }
  }
}

const isText = (element: HTMLElement | null): boolean =>
  !!element?.closest?.(
    'input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select, [contenteditable=""], [contenteditable="true"], .ace_editor'
  );

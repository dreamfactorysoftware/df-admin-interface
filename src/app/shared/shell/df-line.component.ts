import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ComponentRef,
  DestroyRef,
  ElementRef,
  HostListener,
  ViewChild,
  ViewContainerRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationStart,
  Router,
} from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  Subscription,
  filter,
  switchMap,
  take,
  takeUntil,
  takeWhile,
  timer,
} from 'rxjs';
import type { DfLinePanelComponent } from './df-line-panel.component';
import { DfLineService } from './df-line.service';
import { showIn } from './line-text';

/** A page is loaded when it is opened: how often its headline is looked for. */
const LOOK_MS = 100;
const LOOKS = 50;
const LEAVES_MS = 10_000;

/**
 * The one line on top for finding, asking and pasting. Only the input is there
 * from the start; what opens below it is loaded with the first focus.
 */
@Component({
  selector: 'df-line',
  standalone: true,
  imports: [NgIf, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="line" [class.on]="open()" role="search">
      <input
        #input
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-controls="palette-list"
        aria-keyshortcuts="/ Control+K Meta+K"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        data-testid="line"
        [attr.aria-expanded]="open()"
        [attr.aria-activedescendant]="active()"
        [attr.aria-label]="'shell.line.label' | transloco"
        [placeholder]="
          (line.ofKeys() ? 'commandPalette.keyName' : 'shell.line.placeholder')
            | transloco
        "
        [value]="line.shown()"
        (focus)="show()"
        (input)="typed(input.value)"
        (paste)="pasted($event)"
        (keydown)="keydown($event)" />
      <kbd *ngIf="!open()" aria-hidden="true">/</kbd>
      <button
        *ngIf="open()"
        type="button"
        tabindex="-1"
        [attr.aria-label]="'close' | transloco"
        (click)="close(true)">
        <kbd aria-hidden="true">Esc</kbd>
        <span class="word" aria-hidden="true">{{ 'close' | transloco }}</span>
      </button>
    </div>
    <div class="panel" [hidden]="!open()">
      <ng-container #panel></ng-container>
    </div>
  `,
  styleUrls: ['./df-line.component.scss'],
})
export class DfLineComponent {
  readonly line = inject(DfLineService);
  private host: HTMLElement = inject(ElementRef).nativeElement;

  @ViewChild('input', { static: true })
  private input!: ElementRef<HTMLInputElement>;
  @ViewChild('panel', { static: true, read: ViewContainerRef })
  private place!: ViewContainerRef;

  readonly open = signal(false);
  private panel = signal<ComponentRef<DfLinePanelComponent> | null>(null);
  /** What had the focus before the line took it by a key. */
  private before: HTMLElement | null = null;
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private leading?: Subscription;

  constructor() {
    this.line.focus$.pipe(takeUntilDestroyed()).subscribe(() => {
      const now = document.activeElement as HTMLElement | null;
      if (now !== this.input.nativeElement) this.before = now;
      this.input.nativeElement.focus();
      void this.show();
    });
    this.router.events
      .pipe(
        filter(event => event instanceof NavigationStart),
        takeUntilDestroyed()
      )
      .subscribe(() => this.close());
  }

  active(): string | null {
    const panel = this.open() ? this.panel()?.instance : null;
    const item = panel?.active();
    return panel && item ? panel.optionId(item) : null;
  }

  async show(): Promise<void> {
    if (this.open()) return;
    this.open.set(true);
    const { DfLinePanelComponent } = await import('./df-line-panel.component');
    // Closed again while it was loaded.
    if (!this.open() || this.panel()) return;
    const panel = this.place.createComponent(DfLinePanelComponent);
    panel.instance.closed.subscribe(() => this.leave());
    this.panel.set(panel);
  }

  /** `back`: to where the focus was. */
  close(back = false): void {
    if (!this.open()) return;
    this.open.set(false);
    this.panel()?.destroy();
    this.panel.set(null);
    this.line.clear();
    this.input.nativeElement.value = '';
    const before = this.before;
    this.before = null;
    if (back && before?.isConnected && before !== document.body) before.focus();
    else if (document.activeElement === this.input.nativeElement) {
      this.input.nativeElement.blur();
    }
  }

  /** Something was chosen: the page has the focus from here on, first as a
   *  whole and then at its headline. The line must not keep it, it would open
   *  again. */
  private leave(): void {
    this.close();
    const page = document.getElementById('main');
    if (!page) return;
    page.focus({ preventScroll: true });
    let head: HTMLElement | null = null;
    this.leading?.unsubscribe();
    this.leading = this.router.events
      .pipe(
        filter(
          event =>
            event instanceof NavigationEnd ||
            event instanceof NavigationSkipped ||
            event instanceof NavigationError
        ),
        take(1),
        // Not every choice opens a page.
        takeUntil(timer(LEAVES_MS)),
        switchMap(() => timer(0, LOOK_MS)),
        take(LOOKS),
        // Whoever went on, or a page with a better place, keeps the focus.
        takeWhile(() =>
          [page, head, document.body, null].includes(
            document.activeElement as HTMLElement | null
          )
        ),
        // The headline can change while the page still reads.
        filter(() => !head || document.activeElement !== head),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {
        head = page.querySelector<HTMLElement>('h1');
        if (!head) return;
        if (!head.hasAttribute('tabindex')) head.tabIndex = -1;
        head.focus({ preventScroll: true });
      });
  }

  typed(value: string): void {
    void this.show();
    this.line.set(value);
    this.showShown();
  }

  /** Several lines are kept as they are; the input would join them. */
  pasted(event: ClipboardEvent): void {
    const text = event.clipboardData?.getData('text/plain');
    if (!text || !/[\r\n]/.test(text.trim())) return;
    event.preventDefault();
    void this.show();
    this.line.set(text.trim());
    this.showShown();
  }

  /** A password is covered before anybody can read it. */
  private showShown(): void {
    const { nativeElement: input } = this.input;
    if (this.line.secret() || this.line.text().includes('\n')) {
      showIn(input, this.line.shown());
    }
  }

  keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    } else {
      this.panel()?.instance.keydown(event);
    }
  }

  @HostListener('document:pointerdown', ['$event.target'])
  @HostListener('document:focusin', ['$event.target'])
  outside(target: EventTarget | null): void {
    if (this.open() && !this.host.contains(target as Node)) this.close();
  }
}

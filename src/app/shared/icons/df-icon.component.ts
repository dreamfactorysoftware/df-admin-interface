import {
  ChangeDetectionStrategy,
  Component,
  HostBinding,
  Input,
  inject,
} from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

/** An outline icon from icons.ts: inner SVG markup on a 24 grid. */
export interface DfIcon {
  iconName: string;
  svg: string;
}

/**
 * A filled icon in Font Awesome's data format. Only the sign-in provider
 * logos (@fortawesome/free-brands-svg-icons) still use it.
 */
export interface DfGlyph {
  iconName: string;
  icon: [number, number, unknown, unknown, string | string[]];
}

export type IconDefinition = DfIcon | DfGlyph;
export type IconProp = IconDefinition;
export type IconSize = 'xs' | 'sm' | 'lg' | 'xl' | '2xl' | '2x';

const SIZES: Record<IconSize, string> = {
  xs: '0.9em',
  sm: '1em',
  lg: '1.35em',
  xl: '1.5em',
  '2xl': '1.9em',
  '2x': '2em',
};

/** Outline SVG used everywhere, so stroke and caps are set in one place. */
export function outlineSvg(inner: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
}

function glyphSvg({ icon: [width, height, , , path] }: DfGlyph): string {
  const paths = (Array.isArray(path) ? path : [path])
    .map(d => `<path d="${d}"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="100%" fill="currentColor" aria-hidden="true" focusable="false">${paths}</svg>`;
}

/**
 * The app's icon element: `<fa-icon [icon]="faPlus">`. Decorative, so the
 * control around it carries the accessible name.
 */
@Component({
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'fa-icon',
  standalone: true,
  template: '',
  styles: [
    `
      :host {
        display: inline-block;
        flex: none;
        width: 1.2em;
        height: 1.2em;
        line-height: 0;
        vertical-align: -0.2em;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FaIconComponent {
  private readonly sanitizer = inject(DomSanitizer);
  private current?: IconDefinition;

  @HostBinding('innerHTML') markup: SafeHtml = '';
  @HostBinding('attr.data-icon') name: string | null = null;
  @HostBinding('style.width') width: string | null = null;
  @HostBinding('style.height') height: string | null = null;

  @Input() set icon(icon: IconDefinition | null | undefined) {
    if (icon === this.current) {
      return;
    }
    this.current = icon ?? undefined;
    this.name = icon?.iconName ?? null;
    // Constant geometry shipped with the app, never user input.
    this.markup = icon
      ? this.sanitizer.bypassSecurityTrustHtml(
          'svg' in icon ? outlineSvg(icon.svg) : glyphSvg(icon)
        )
      : '';
  }

  @Input() set size(size: IconSize | null | undefined) {
    this.width = this.height = size ? SIZES[size] : null;
  }
}

/** Import target for components that render `<fa-icon>`. */
export const FontAwesomeModule = FaIconComponent;

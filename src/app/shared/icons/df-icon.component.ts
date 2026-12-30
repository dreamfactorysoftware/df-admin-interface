import {
  ChangeDetectionStrategy,
  Component,
  HostBinding,
  Input,
  inject,
} from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

/** Outline SVG for `<mat-icon>`, so caps and joins are set in one place. */
export function outlineSvg(inner: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
}

/** The logo of a sign-in provider, in the data format of
 *  @fortawesome/free-brands-svg-icons. */
export interface IconDefinition {
  iconName: string;
  icon: [number, number, unknown, unknown, string | string[]];
}

function logoSvg({ icon: [width, height, , , path] }: IconDefinition): string {
  const paths = (Array.isArray(path) ? path : [path])
    .map(d => `<path d="${d}"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="100%" fill="currentColor" aria-hidden="true" focusable="false">${paths}</svg>`;
}

/** Shows such a logo. Decorative: the button around it names the provider. */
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

  @HostBinding('innerHTML') markup: SafeHtml = '';
  @HostBinding('attr.data-icon') name: string | null = null;

  @Input() set icon(icon: IconDefinition | null | undefined) {
    this.name = icon?.iconName ?? null;
    // Constant geometry shipped with the app, never user input.
    this.markup = icon
      ? this.sanitizer.bypassSecurityTrustHtml(logoSvg(icon))
      : '';
  }
}

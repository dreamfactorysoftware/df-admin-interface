import { Injectable } from '@angular/core';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { outlineSvg } from './df-icon.component';
import { DRAWINGS } from './icon-data';

/**
 * Registers the bundled outline set for `<mat-icon [svgIcon]>`. Nothing
 * is fetched, so icons also render on installs without internet access.
 */
@Injectable({ providedIn: 'root' })
export class DfIconRegistryService {
  constructor(registry: MatIconRegistry, sanitizer: DomSanitizer) {
    for (const [name, inner] of Object.entries(DRAWINGS)) {
      registry.addSvgIconLiteral(
        name,
        sanitizer.bypassSecurityTrustHtml(outlineSvg(inner))
      );
    }
  }
}

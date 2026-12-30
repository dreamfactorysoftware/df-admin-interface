import 'jest-preset-angular/setup-jest';
import { MatIconRegistry } from '@angular/material/icon';
import { of } from 'rxjs';

// The app registers its icons at startup (DfIconRegistryService). Specs build
// single components, so every svgIcon name resolves to an empty svg here.
MatIconRegistry.prototype.getNamedSvgIcon = () =>
  of(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));

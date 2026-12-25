import { Injectable } from '@angular/core';
import { Translation, TranslocoLoader } from '@ngneat/transloco';

/**
 * Loads translations as build chunks instead of plain assets. Their file names
 * carry a content hash like the rest of the app, so a browser can cache them
 * for good and never pairs new code with old text after an upgrade.
 */
@Injectable({ providedIn: 'root' })
export class TranslocoBundleLoader implements TranslocoLoader {
  async getTranslation(path: string): Promise<Translation> {
    const file = await import(
      /* webpackChunkName: "i18n-[request]" */ `./assets/i18n/${path}.json`
    );
    return file.default ?? file;
  }
}

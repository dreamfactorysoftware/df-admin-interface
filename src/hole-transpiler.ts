import { Injectable } from '@angular/core';
import { DefaultTranspiler, HashMap, Translation } from '@ngneat/transloco';

/** A parameter that is not given leaves a hole in the sentence. In development
 *  the console names it. */
@Injectable()
export class DfHoleTranspiler extends DefaultTranspiler {
  private told = new Set<string>();

  constructor() {
    super();
  }

  override transpile(
    value: unknown,
    params: HashMap | undefined,
    translation: Translation,
    key: string
  ): any {
    if (typeof value === 'string') {
      for (const [, name] of value.matchAll(/{{\s*([^{}]+?)\s*}}/g)) {
        const id = `${key}: ${name}`;
        if (
          (params?.[name] ?? translation?.[name] ?? null) === null &&
          !this.told.has(id)
        ) {
          this.told.add(id);
          console.error(`Nothing given for {{${name}}} in "${key}"`);
        }
      }
    }
    return super.transpile(value, params, translation, key);
  }
}

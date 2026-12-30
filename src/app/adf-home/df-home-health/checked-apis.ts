import { Signal, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { DfNewsService } from 'src/app/shared/news/df-news.service';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
import type { CheckedApi } from './df-api-health.service';

export interface CheckedApis {
  /** Where the page of an API is, by its name. Null while that is read. */
  links: Signal<((name: string) => string | null) | null>;
  /** What a check calls. */
  rows: Signal<CheckedApi[]>;
}

/** The APIs a check is about, the same for every page that starts one. Its
 *  part of the address says how to ask an API. */
export function injectCheckedApis(): CheckedApis {
  const rules = inject(DfRulesService);
  const may = inject(DfMayOpenService);
  const links = toSignal(
    inject(DfNewsService)
      .apiLinks()
      .pipe(catchError(() => of(null))),
    { initialValue: null }
  );
  const rows = computed<CheckedApi[]>(() => {
    const known = links();
    // With fewer rights a refusal would look like something that is broken.
    if (!known || may.who() !== 'admin') return [];
    return rules.apis().flatMap(({ id, name, label, on, charged }) => {
      const link = known(name);
      return link && on
        ? { id, name, label, link, ...(charged && { charged: true }) }
        : [];
    });
  });
  return { links, rows };
}

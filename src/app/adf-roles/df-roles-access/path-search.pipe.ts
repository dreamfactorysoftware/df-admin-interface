import { Pipe, PipeTransform } from '@angular/core';
import { DfSearchPipe } from 'src/app/shared/components/df-select-search/df-select-search.component';

/** `_table/claims/*` is called claims. */
const nameOf = (path: string) =>
  path
    .replace(/^_\w+\//, '')
    .replace(/\/?\*?$/, '')
    .toLowerCase();

/**
 * `dfSearch` keeps wildcards listed whatever the query. Here the list is
 * empty when no path matches. `texts` holds what a path shows beside itself.
 * A table that is called just like the query comes before others.
 */
@Pipe({ name: 'pathSearch', standalone: true })
export class PathSearchPipe implements PipeTransform {
  transform(
    paths: string[],
    query: string,
    type: string,
    texts: Record<string, string>
  ): string[] {
    const found = new DfSearchPipe().transform(paths, query, type);
    const q = query.trim().toLowerCase();
    if (
      !found.some(path =>
        `${path} ${texts[path] ?? ''}`.toLowerCase().includes(q)
      )
    ) {
      return [];
    }
    if (!q) return found;
    const order = (path: string) => {
      const name = nameOf(path);
      if (!name) return 0;
      return name === q ? 1 : name.startsWith(q) ? 2 : 3;
    };
    // Sorting is stable: tables stay ahead of their structure.
    return [...found].sort((a, b) => order(a) - order(b));
  }
}

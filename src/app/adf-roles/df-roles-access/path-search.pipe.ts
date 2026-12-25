import { Pipe, PipeTransform } from '@angular/core';
import { DfSearchPipe } from 'src/app/shared/components/df-select-search/df-select-search.component';

/**
 * `dfSearch` keeps wildcards listed whatever the query. Here the list is
 * empty when no path matches. `texts` holds what a path shows beside itself.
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
    return found.some(path =>
      `${path} ${texts[path] ?? ''}`.toLowerCase().includes(q)
    )
      ? found
      : [];
  }
}

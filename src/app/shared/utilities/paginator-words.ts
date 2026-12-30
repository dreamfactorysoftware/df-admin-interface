import { inject } from '@angular/core';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { TranslocoService } from '@ngneat/transloco';

/** Gives the page buttons of every table their words; the styles show the names
 *  in place of the drawings. Call it where a paginator is built (injection
 *  context), so that the first load does not carry it. */
export function paginatorWords(): void {
  const words = inject(MatPaginatorIntl);
  const transloco = inject(TranslocoService);
  words.firstPageLabel = transloco.translate('pages.first');
  words.previousPageLabel = transloco.translate('pages.previous');
  words.nextPageLabel = transloco.translate('pages.next');
  words.lastPageLabel = transloco.translate('pages.last');
  words.itemsPerPageLabel = transloco.translate('pages.rows');
}

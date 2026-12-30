import { provideTranslocoScope } from '@ngneat/transloco';
import { textsGuard } from '../guards/texts.guard';

/** The translation scopes of a page, loaded before it opens. */
export const withTexts = (...scopes: string[]) => ({
  providers: scopes.map(scope => provideTranslocoScope(scope)),
  canActivate: [textsGuard(...scopes)],
});

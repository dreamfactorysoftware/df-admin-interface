import { ROUTES } from '../types/routes';

const PAGE = new RegExp(`^/(${ROUTES.KEY_LINK}|${ROUTES.ASK})(/|$)`);

/** The address of a page for people without an account: it shows a key once, or
 *  asks one question. It needs no session, and its address is kept nowhere. */
export const isKeyLink = (url = window.location.hash.slice(1)): boolean =>
  PAGE.test(url);

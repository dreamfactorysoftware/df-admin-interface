import { NavigationEnd, NavigationStart, Router } from '@angular/router';

/** A page that still loads is too short at first; whoever scrolls wins.
 *  Gives what ends it. */
function scrollWhenReady(box: HTMLElement, top: number): () => void {
  const hands = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
  const stop = () => {
    grown.disconnect();
    clearTimeout(timer);
    hands.forEach(type => box.removeEventListener(type, stop));
  };
  // Parts that arrive later move the rest, so once is not enough.
  const go = () => (box.scrollTop = top);
  const grown = new ResizeObserver(go);
  const timer = setTimeout(stop, 2000);
  hands.forEach(type => box.addEventListener(type, stop, { passive: true }));
  if (box.firstElementChild) grown.observe(box.firstElementChild);
  go();
  return stop;
}

/** A page opens at its top. Back and Forward go to where it was left. */
export function keepScroll(
  router: Router,
  boxOf: () => HTMLElement | undefined
): void {
  const left = new Map<number, number>();
  const pathOf = (url: string) => url.split(/[?#]/)[0];
  let [shown, path] = [0, pathOf(router.url)];
  let back: number | undefined;
  let settle: (() => void) | undefined;
  router.events.subscribe(event => {
    const box = boxOf();
    if (!box) return;
    if (event instanceof NavigationStart) {
      settle?.();
      left.set(shown, box.scrollTop);
      back =
        event.navigationTrigger === 'imperative'
          ? undefined
          : left.get(event.restoredState?.navigationId ?? -1);
    } else if (event instanceof NavigationEnd) {
      const same = path === pathOf(event.urlAfterRedirects);
      [shown, path] = [event.id, pathOf(event.urlAfterRedirects)];
      // Filters and tabs in the address belong to the same page.
      if (back !== undefined) settle = scrollWhenReady(box, back);
      else if (!same) box.scrollTop = 0;
    }
  });
}

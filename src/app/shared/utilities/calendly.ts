import { URLS } from '../constants/urls';

type Calendly = { initInlineWidget(options: Record<string, unknown>): void };
let loading: Promise<Calendly | null> | undefined;

/**
 * Loads the booking widget the first time a page needs it, so other pages
 * never contact Calendly. Resolves to null when it cannot be reached; the
 * page's phone and email links still work.
 */
export function loadCalendly(): Promise<Calendly | null> {
  loading ??= new Promise(resolve => {
    const page = window as unknown as { Calendly?: Calendly };
    const ready = () => resolve(page.Calendly ?? null);
    if (page.Calendly) return ready();
    const script = document.createElement('script');
    script.src = URLS.CALENDLY;
    script.async = true;
    script.onload = ready;
    script.onerror = () => {
      loading = undefined;
      resolve(null);
    };
    document.head.appendChild(script);
  });
  return loading;
}

export async function showBooking(parentElement: HTMLElement): Promise<void> {
  const calendly = await loadCalendly();
  calendly?.initInlineWidget({
    url: 'https://calendly.com/dreamfactory-platform/unlock-all-features',
    parentElement,
    autoLoad: false,
  });
  parentElement.hidden = !calendly;
}

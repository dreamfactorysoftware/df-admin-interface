import { Observable, fromEvent, merge, take, timer } from 'rxjs';

const RETRY_MS = 3000;

/** Shows the waiting text of index.html; emits when it is time to ask again. */
export function waitForServer(document: Document): Observable<unknown> {
  document.getElementById('boot-wait')?.removeAttribute('hidden');
  const button = document.getElementById('boot-retry');
  return merge(
    timer(RETRY_MS),
    ...(button ? [fromEvent(button, 'click')] : [])
  ).pipe(take(1));
}

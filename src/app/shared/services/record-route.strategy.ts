import {
  ActivatedRouteSnapshot,
  BaseRouteReuseStrategy,
} from '@angular/router';

/**
 * Another record is another page: a detail page starts anew when the id in its
 * address changes, as when search leads from one role to the next. A page that
 * follows its address by itself says so with `data: { followsAddress: true }`.
 */
export class RecordRouteStrategy extends BaseRouteReuseStrategy {
  override shouldReuseRoute(
    future: ActivatedRouteSnapshot,
    current: ActivatedRouteSnapshot
  ): boolean {
    if (!super.shouldReuseRoute(future, current)) return false;
    if (future.data?.['followsAddress']) return true;
    const keys = Object.keys(future.params);
    return (
      keys.length === Object.keys(current.params).length &&
      keys.every(key => future.params[key] === current.params[key])
    );
  }
}

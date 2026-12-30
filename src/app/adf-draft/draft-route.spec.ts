import { HomeRoutes } from '../adf-home/routes';
import { ROUTES } from '../shared/types/routes';

describe('the page of a draft', () => {
  it('is left without a question, because it is kept for whoever comes back', () => {
    const all = [
      ...HomeRoutes,
      ...HomeRoutes.flatMap(({ children = [] }) => children),
    ];
    const draft = all.filter(
      ({ path, canMatch }) => path === ROUTES.DRAFT && !canMatch
    );
    expect(draft.length).toBeGreaterThan(0);
    for (const { canDeactivate } of draft) {
      expect(canDeactivate).toBeUndefined();
    }
  });

  it('is not offered to somebody who sees no rules', () => {
    const [first] = HomeRoutes.filter(({ path }) => path === ROUTES.DRAFT);
    expect(first.canMatch).toHaveLength(1);
  });
});

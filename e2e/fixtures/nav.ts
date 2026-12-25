import { Page, expect } from '@playwright/test';

/**
 * Page object for the admin sidebar. Assumes df-side-nav.component.html
 * now emits `data-testid="nav-<path>"` on leaf items and
 * `data-testid="nav-group-<path>"` on expansion panel headers.
 *
 * Use route paths (e.g. '/api-connections/event-scripts', '/admin-settings/admins')
 * — the same paths the router uses. Path is normalized by stripping the
 * leading slash and replacing '/' with '-' to form the test ID.
 */
export class NavPage {
  constructor(private page: Page) {}

  private testId(path: string, prefix: 'nav' | 'nav-group' = 'nav') {
    const norm = path.replace(/^\/+/, '').replace(/\//g, '-') || 'root';
    return `${prefix}-${norm}`;
  }

  /** Expand a parent category (e.g. 'api-connections'). */
  async expandGroup(path: string) {
    const header = this.page.getByTestId(this.testId(path, 'nav-group'));
    await header.scrollIntoViewIfNeeded();
    // Only click if it's collapsed. Material expansion panel headers
    // set aria-expanded="true" when open.
    const expanded = await header.getAttribute('aria-expanded');
    if (expanded !== 'true') {
      await header.click();
    }
  }

  /**
   * Navigate to a leaf route. Expands sections until its link shows. Returns once the page.url() matches #<path>.
   */
  async goto(path: string) {
    // The section is the one that lists the page, whatever its address says.
    const link = this.page.getByTestId(this.testId(path));
    await expect(link).toHaveCount(1);
    for (const group of await this.page.getByTestId(/^nav-group-/).all()) {
      if (await link.isVisible()) break;
      if ((await group.getAttribute('aria-expanded')) !== 'true') {
        await group.click();
      }
    }
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(this.page).toHaveURL(new RegExp(`#${path}$`), {
      timeout: 8_000,
    });
  }
}

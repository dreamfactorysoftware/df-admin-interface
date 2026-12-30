import { Page, expect } from '@playwright/test';

/**
 * Goes to a page the way a person does: through Everything, where each page
 * stands once with `data-testid="nav-<path>"`.
 *
 * Use route paths (e.g. '/api-connections/event-scripts'), the ones the router
 * uses: without the first slash and with '-' for each other one they are the
 * test id.
 */
export class NavPage {
  constructor(private page: Page) {}

  private testId(path: string) {
    return `nav-${path.replace(/^\/+/, '').replace(/\//g, '-')}`;
  }

  /** The list of every page this person may open. */
  async everything() {
    await this.page.getByTestId('menu-everything').click();
    await expect(this.page).toHaveURL(/#\/everything$/);
  }

  /** The link to a page, on Everything. */
  link(path: string) {
    return this.page.getByTestId(this.testId(path));
  }

  /** Returns once the address is the one of the page. */
  async goto(path: string) {
    await this.everything();
    const link = this.link(path);
    await expect(link).toHaveCount(1);
    const target = (await link.getAttribute('href')) ?? `#${path}`;
    await link.click();
    await expect(this.page).toHaveURL(url => url.hash === target, {
      timeout: 8_000,
    });
  }
}

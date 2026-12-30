import { test, expect } from './support/test';
import { loginAsRoot, waitForShell } from './support/login';
import { openRoute, pageHeading, routeOf } from './support/system';
import { content } from './support/ui';

/** The old address of the AI setup page (`/ai/setup`) opens Everything, and
 *  every AI page there opens a page that renders. */
test.describe.configure({ timeout: 900_000 });

const CARDS: { name: string; route: string; opens?: string; shows: RegExp }[] =
  [
    {
      name: 'Model connections',
      route: '/ai/connections',
      shows: /connection/i,
    },
    { name: 'Chat services', route: '/ai/chat-services', shows: /chat/i },
    { name: 'Conversations', route: '/ai/chat', shows: /Conversations/ },
    {
      name: 'Agents',
      route: '/ai/mcp',
      opens: '/agents',
      shows: /^\s*Agents\s*$/,
    },
    { name: 'AI usage', route: '/ai/usage', shows: /usage/i },
  ];

test('AI pages: every row leads to its page, and Back returns to the list', async ({
  page,
}) => {
  await loginAsRoot(page);
  await openRoute(page, '/ai/setup');
  const c = content(page);
  const title = pageHeading(page);
  await expect(title).toHaveText(/^\s*Everything\s*$/, { timeout: 30_000 });

  for (const card of CARDS) {
    await test.step(card.name, async () => {
      const link = c.getByTestId(`nav${card.route.replace(/\//g, '-')}`);
      await expect(link).toHaveAttribute(
        'href',
        `#${card.opens ?? card.route}`
      );
      await link.click();
      await page.waitForURL(u => routeOf(u) === (card.opens ?? card.route));
      await waitForShell(page);
      await expect(title).toHaveText(card.shows, { timeout: 60_000 });
      await page.goBack();
      await page.waitForURL(u => routeOf(u) === '/ai/setup');
      await expect(title).toHaveText(/^\s*Everything\s*$/);
    });
  }
});

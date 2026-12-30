import { test, expect, type Page } from '@playwright/test';

/**
 * A question that somebody answers by a link: no account, no menu, no list of
 * the server, and nothing is asked of it before a press. The server's part is
 * played here, so no record is made.
 */

const PAGE = '/dreamfactory/dist/#/ask/T0ken';
const QUESTION = {
  for: 'Ada',
  asked_by: 'Dana',
  server: null,
  api: 'Shop',
  what_for: 'Letters',
  asked_at: '2026-12-28T01:00:00Z',
  answer_by: '2027-01-04',
  items: [
    {
      item: 1,
      caller: 'Mailer',
      callers: ['Mailer'],
      more_callers: 0,
      kind: 'person_name',
      columns: [{ table: 'people', column: 'name' }],
      today: 'covered',
      ask: 'real',
      answers: [
        { answer: 'real', example: 'Jane Doe' },
        { answer: 'format:initial', example: 'J••• D••' },
        { answer: 'covered', example: '••••••••' },
      ],
      calls_7_days: 12,
    },
  ],
  asked_again: '2027-12-28',
};

/** Every call to the server, by its path. */
function calls(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (pathname.includes('/api/v2/')) {
      seen.push(pathname.replace(/^.*\/api\/v2\//, ''));
    }
  });
  return seen;
}
const plays = (page: Page, what: string, status: number, json: object) =>
  page.route(`**/system/data_decision/${what}`, route =>
    route.fulfill({ status, json })
  );

test('is answered without an account, and loads no list', async ({ page }) => {
  const seen = calls(page);
  await plays(page, 'open', 200, QUESTION);
  await plays(page, 'answer', 200, {
    applied: false,
    waits_for: 'administrator',
    items: [{ item: 1, from: 'covered', to: 'real', applied: false }],
    asked_again: '2027-12-28',
  });
  await page.goto(PAGE);
  await expect(page.getByTestId('ask-open')).toBeVisible();
  expect(seen.filter(path => path.includes('data_decision'))).toEqual([]);
  await expect(page.locator('nav')).toHaveCount(0);

  await page.getByTestId('ask-open').click();
  await expect(page.getByTestId('ask-title')).toHaveText(
    /May Mailer see real names of Shop\?/
  );
  await page.getByTestId('ask-1-real').click();
  await page.getByTestId('ask-send').click();
  // Real values need a reason: the field for it has the focus.
  await expect(page.getByTestId('ask-why-1')).toBeFocused();
  await page.getByTestId('ask-why-1').fill('Letters have a name');
  const sent = page.waitForRequest('**/system/data_decision/answer');
  await page.getByTestId('ask-send').click();
  expect((await sent).postDataJSON()).toEqual({
    token: 'T0ken',
    answers: [
      {
        item: 1,
        answer: 'real',
        why: 'Letters have a name',
        until: '2027-12-28',
      },
    ],
  });
  await expect(page.getByTestId('ask-done')).toContainText(
    'waits for an administrator'
  );
  expect(
    seen.filter(path => !/^system\/(environment|data_decision)/.test(path))
  ).toEqual([]);
});

for (const [code, status, said] of [
  ['answered', 410, 'Ada answered it'],
  ['expired', 410, 'has passed'],
  ['withdrawn', 410, 'taken back'],
  ['none', 404, 'no such link'],
] as const) {
  test(`says that a link is ${code}`, async ({ page }) => {
    await plays(page, 'open', status, {
      error: {
        code: status,
        message: '',
        context: { code, by: 'Ada', at: '2026-12-28T01:00:00Z' },
      },
    });
    await page.goto(PAGE);
    await page.getByTestId('ask-open').click();
    await expect(page.getByTestId('ask-wrong')).toContainText(said);
    await expect(page.getByTestId('ask-send')).toHaveCount(0);
  });
}

import type { Page } from '@playwright/test';
import {
  RULE_FIXTURES,
  type RuleFixtureName,
} from '../../src/app/shared/rules/rules.fixture';

/** As the server writes it: keys with underscores. */
function snake(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(snake);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => [
      key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase(),
      snake(one),
    ])
  );
}

/** An API is on this server, whatever the real one has: an empty one shows
 *  its first page, and no line to search in. */
export async function mockNotEmpty(page: Page): Promise<void> {
  await page.route(
    url =>
      url.pathname.endsWith('/api/v2/system/service') &&
      url.searchParams.get('fields') === 'name,type,created_by_id',
    route =>
      route.fulfill({
        json: {
          resource: [{ name: 'orders', type: 'mysql', created_by_id: 1 }],
        },
      })
  );
}

/**
 * A server with one of the rule fixtures behind it: everything the table reads
 * is answered here, everything else goes to the server of the test. Call it
 * before the page opens, then go to `/home?find=` or any other view of Rules.
 */
export async function mockRules(
  page: Page,
  name: RuleFixtureName = 'small'
): Promise<void> {
  const { sheet, data, week, tries, limits } = RULE_FIXTURES[name];
  const answer = (path: string, body: unknown) =>
    page.route(
      url => url.pathname.endsWith(`/api/v2/system/${path}`),
      route =>
        route.request().method() === 'GET'
          ? body
            ? route.fulfill({ json: snake(body) as object })
            : route.fulfill({
                status: 404,
                json: { error: { code: 404, message: 'Not found.' } },
              })
          : route.fallback()
    );
  await page.route(
    url => url.pathname.endsWith('/api/v2/system/environment'),
    async route => {
      const response = await route.fetch();
      const body = await response.json();
      body.platform = {
        ...body.platform,
        rules: {
          sheet: true,
          contacts: true,
          draft: true,
          tries: !!tries,
          daily_tries: '06:00',
          replace_key: true,
          receiver_page: true,
          config_compare: true,
          mail: 'ready',
        },
      };
      await route.fulfill({ response, json: body });
    }
  );
  await answer('rule_sheet', sheet);
  await answer('data_sheet', data);
  await answer('data_masking', data && { features: ['data_sheet'] });
  await answer('rule_try', tries);
  await answer('limit', {
    resource: limits.map(([roleId, limit], id) => ({
      ...limit,
      id: id + 1,
      type: 'instance.role',
      roleId,
      isActive: true,
    })),
  });
  await mockNotEmpty(page);
  await page.route(
    url =>
      url.pathname.endsWith('/system/request_log') &&
      url.searchParams.get('view') === 'week',
    route =>
      week
        ? route.fulfill({ json: snake(week) as object })
        : route.fulfill({ status: 404, json: {} })
  );
}

import { test, expect } from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginAsAdmin,
  waitForAppReady,
} from './fixtures/admin-login';

/**
 * df-admin-interface#606/#607: a rule on a service root (empty Component)
 * reads back as component null. It must load as "(service root)" and save
 * as component '' without "Component is required".
 */
test.describe.configure({ timeout: 90_000 });

test('Roles: a service root rule loads and saves as component ""', async ({
  page,
  request,
}) => {
  const auth = await request.post('/api/v2/system/admin/session', {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  const headers = {
    'X-DreamFactory-Session-Token': (await auth.json()).session_token,
  };
  const system = (
    await (
      await request.get('/api/v2/system/service?filter=name%3Dsystem', {
        headers,
      })
    ).json()
  ).resource[0].id;
  const res = await request.post('/api/v2/system/role', {
    headers,
    data: {
      resource: [
        {
          name: `e2e-role-root-${Date.now()}`,
          is_active: true,
          role_service_access_by_role_id: [
            {
              service_id: system,
              component: '',
              verb_mask: 1,
              requestor_mask: 1,
            },
          ],
        },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const id: number = (await res.json()).resource[0].id;

  try {
    await loginAsAdmin(page);
    await waitForAppReady(page);
    await page.goto(
      `/dreamfactory/dist/#/api-connections/role-based-access/${id}`
    );
    const component = page.locator('mat-select[formcontrolname="component"]');
    await expect(component).toHaveText(/\(service root\)/, {
      timeout: 15_000,
    });

    const saved = page.waitForRequest(
      r =>
        r.url().includes(`/system/role/${id}`) &&
        ['PUT', 'PATCH'].includes(r.method())
    );
    await page.getByRole('button', { name: /^(update|save)$/i }).click();
    const body = (await saved).postDataJSON();
    expect(body.role_service_access_by_role_id[0].component).toBe('');
    await page.waitForURL(
      url => !/role-based-access\/\d+/.test(url.toString())
    );
    await expect(page.getByText('Component is required')).toHaveCount(0);
  } finally {
    await request.delete(`/api/v2/system/role/${id}`, { headers });
  }
});

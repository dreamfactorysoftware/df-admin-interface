import { expect, type Page } from '@playwright/test';

/** The columns that come as stored for somebody, as the page of a table says. */
export async function realSaid(page: Page, caller: string): Promise<string[]> {
  const table = page.locator('df-table-page table');
  await expect(table.locator('tbody tr').first()).toBeVisible({
    timeout: 25_000,
  });
  const found: string[] = [];
  for (const row of await table.locator('tbody tr').all()) {
    const cells = row.locator('td');
    for (const cell of await cells.all()) {
      const who = (await cell.getAttribute('data-who')) ?? '';
      if (!who.includes(caller)) continue;
      const said = await cell.innerText();
      // Undecided columns are no real values.
      if (/as stored/.test(said) && !/undecided/.test(said)) {
        found.push((await row.locator('th').innerText()).trim().split(/\s/)[0]);
      }
    }
  }
  return found.sort();
}

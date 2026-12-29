import { appendFileSync, cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { boot, startPreview } from './helpers';

let server: Awaited<ReturnType<typeof startPreview>> | undefined;
test.afterEach(() => server?.stop());

test('Offline Test: the game starts with the server gone', async ({ page }) => {
  server = await startPreview(4174);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await expect(page.getByText('Offline Ready')).toBeVisible({ timeout: 30_000 });
  await server.stop();
  await expect(fetch(server.url)).rejects.toThrow();

  await page.reload();
  await page.waitForFunction(() => window.__kgl?.ready);
  // The World Pack came from the precache.
  expect((await page.evaluate(() => window.__kgl!.world())).buildings).toBeGreaterThan(4_000);
  await page.getByRole('button', { name: 'Credits' }).tap();
  await expect(page.getByText('OpenStreetMap contributors')).toBeVisible();
  // A query string still opens the app: the Debug HUD must work in airplane mode.
  await boot(page, `${server.url}/?e2e=1&hd=0&debug=1`);
  await expect(page.locator('.debug-hud')).toContainText('GPU');
});

test('Offline Test: HD 3D, the default, starts with the server gone once its pack is downloaded', async ({
  page,
}) => {
  test.setTimeout(120_000);
  server = await startPreview(4174);
  await boot(page, `${server.url}/?e2e=1`);
  expect(await page.evaluate(() => window.__kgl!.graphics())).toBe('hd');
  await expect(page.getByText('Offline Ready')).toBeVisible({ timeout: 30_000 });
  await server.stop();
  await expect(fetch(server.url)).rejects.toThrow();

  await page.reload();
  await page.waitForFunction(() => window.__kgl?.ready, null, { timeout: 90_000 });
  expect(await page.evaluate(() => window.__kgl!.graphics())).toBe('hd');
});

test('Update Prompt: a new version waits for a tap', async ({ page }) => {
  // Change a copy of dist/, never the folder that gets deployed.
  const copy = mkdtempSync(join(tmpdir(), 'kgl-'));
  cpSync('dist', copy, { recursive: true });
  server = await startPreview(4175, copy);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await expect(page.getByText('Offline Ready')).toBeVisible({ timeout: 30_000 });

  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  appendFileSync(join(copy, 'sw.js'), '\n// next version\n');
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
  const update = page.getByRole('button', { name: 'Update' });
  await expect(update).toBeVisible();
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);

  await Promise.all([page.waitForEvent('load'), update.tap()]);
  await page.waitForFunction(() => window.__kgl?.ready);
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(false);
});

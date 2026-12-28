import { expect, test } from '@playwright/test';
import { POSES, type PoseName } from '../../src/render/poses';
import { boot, collectErrors, startPreview } from './helpers';

let server: Awaited<ReturnType<typeof startPreview>>;
test.beforeAll(async () => {
  server = await startPreview(4173);
});
test.afterAll(() => server.stop());

test('starts from Tap to Start and stays within budget', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&debug=1`);
  await page.getByRole('button', { name: 'Tap to Start' }).tap();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();

  const stats = await page.evaluate(() => window.__kgl!.stats());
  expect(stats.calls).toBeGreaterThan(0);
  expect(stats.calls).toBeLessThanOrEqual(25);
  expect(stats.triangles).toBeLessThanOrEqual(200_000);
  const [sky, ground] = await page.evaluate(() => window.__kgl!.probe());
  expect(sky).not.toEqual(ground);
  await expect(page.locator('.debug-hud')).toContainText('GPU');
  await expect(page.locator('.debug-hud')).toContainText('p95');
  await expect(page.locator('.debug-hud')).toContainText('buildings');
  await expect(page.locator('.debug-hud')).toContainText('look:');
  expect(errors).toEqual([]);
});

test('the World Pack loads and every Spawn Point is free to stand on', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1`);
  const world = await page.evaluate(() => window.__kgl!.world());
  expect(world.buildings).toBeGreaterThan(4_000);
  expect(world.spawns).toBeGreaterThan(500);
  expect(world.blockedSpawns).toBe(0);
  expect(errors).toEqual([]);
});

for (const pack of ['world-pack.bin', 'render-pack.glb']) {
  test(`a missing ${pack} shows an error instead of Tap to Start`, async ({ browser }) => {
    // Without the service worker, so the request reaches the network and can be refused.
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.route(`**/packs/${pack}`, (route) => route.fulfill({ status: 404 }));
    await page.goto(`${server.url}/?e2e=1`);
    await expect(page.getByText('The map could not be loaded')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tap to Start' })).toBeHidden();
    await context.close();
  });
}

for (const name of Object.keys(POSES) as PoseName[]) {
  test(`CI Pose ${name} draws as before and stays within budget`, async ({ page }) => {
    const errors = collectErrors(page);
    await boot(page, `${server.url}/?e2e=1`);
    // Only the city: the overlays above it are covered by their own tests.
    await page.addStyleTag({ content: '#ui { display: none !important }' });
    const stats = await page.evaluate((pose) => window.__kgl!.setPose(pose), name);
    expect(stats.calls).toBeLessThanOrEqual(25);
    expect(stats.triangles).toBeGreaterThan(1_000);
    expect(stats.triangles).toBeLessThanOrEqual(200_000);
    await expect(page).toHaveScreenshot(`pose-${name}.png`);
    expect(errors).toEqual([]);
  });
}

test('Back Guard pauses instead of leaving; Credits Screen opens from Pause', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1`);
  await page.getByRole('button', { name: 'Tap to Start' }).tap();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  expect(page.url()).toContain('?e2e=1');

  await page.getByRole('button', { name: 'Credits' }).tap();
  await expect(page.getByText('OpenStreetMap contributors')).toBeVisible();
  await expect(page.getByText('Microsoft Global ML Building Footprints')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).tap();
  await page.getByRole('button', { name: 'Resume' }).tap();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Context Resume: a lost context pauses and the restored one redraws', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1`);
  await page.getByRole('button', { name: 'Tap to Start' }).tap();
  await page.evaluate(() => window.__kgl!.loseContext());
  const resume = page.getByRole('button', { name: 'Resume' });
  await expect(resume).toBeDisabled();
  await page.evaluate(() => window.__kgl!.restoreContext());
  await expect(resume).toBeEnabled();
  await resume.tap();

  const [sky, ground] = await page.evaluate(() => window.__kgl!.probe());
  expect(sky).not.toEqual(ground);
  expect(errors).toEqual([]);
});

test('Pixel Cap holds a high-density screen near one megapixel', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 915, height: 412 },
    deviceScaleFactor: 2.625,
    hasTouch: true,
  });
  const page = await context.newPage();
  await boot(page, `${server.url}/?e2e=1`);
  const { width, height } = await page.evaluate(() => window.__kgl!.stats());
  expect(width * height).toBeGreaterThan(990_000);
  expect(width * height).toBeLessThanOrEqual(1_000_000);
  await context.close();
});

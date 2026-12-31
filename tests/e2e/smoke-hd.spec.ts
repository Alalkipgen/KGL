// HD 3D: it boots by default, stays within budget, the Settings Screen downloads it and switches back,
// and it is compared with Classic on the same third-person views and on the same moment of a battle.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { toWorld as station, YAW_IN } from '../../src/world/tamu-police-compound';
import { toWorld } from '../../src/world/tamu-outpost';
import { boot, collectErrors, startMode, startPreview } from './helpers';

let server: Awaited<ReturnType<typeof startPreview>>;
test.beforeAll(async () => {
  server = await startPreview(4176);
});
test.afterAll(() => server.stop());

const VIEWS = ['spawn', 'busy', 'market', 'alley'] as const;
/** Whether the canvas itself is multisampled. */
const smoothed = (page: Page) =>
  page.evaluate(() => document.querySelector('canvas')!.getContext('webgl2')!.getContextAttributes()!.antialias);
/** AGENTS.md budgets of one frame in each mode; HD 3D counts its shadow and bloom passes. */
const BUDGET = {
  classic: { calls: 25, triangles: 200_000 },
  hd: { calls: 60, triangles: 500_000 },
  /** HD 3D round the South Checkpoint or the Police Station, with the compound, garrison and Squad in view. */
  compound: { calls: 85, triangles: 700_000 },
};

test('HD 3D boots by default and stays within budget', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1`);
  expect(await page.evaluate(() => window.__kgl!.graphics())).toBe('hd');
  // HD 3D smooths its own render target, so the canvas is not multisampled as well.
  expect(await smoothed(page)).toBe(false);
  for (const name of VIEWS) {
    const stats = await page.evaluate((view) => window.__kgl!.stand(view), name);
    expect(stats.calls).toBeLessThanOrEqual(BUDGET.hd.calls);
    expect(stats.triangles).toBeGreaterThan(1_000);
    expect(stats.triangles).toBeLessThanOrEqual(BUDGET.hd.triangles);
  }
  const [sky, ground] = await page.evaluate(() => window.__kgl!.probe());
  expect(sky).not.toEqual(ground);

  // Context Resume re-uploads the textures and redraws the shadows.
  await startMode(page, 'Free Walk');
  await page.evaluate(() => window.__kgl!.loseContext());
  const resume = page.getByRole('button', { name: 'Resume' });
  await expect(resume).toBeDisabled();
  await page.evaluate(() => window.__kgl!.restoreContext());
  await expect(resume).toBeEnabled();
  const [skyAfter, groundAfter] = await page.evaluate(() => window.__kgl!.probe());
  expect(skyAfter).not.toEqual(groundAfter);
  expect(errors).toEqual([]);
});

test('the Outpost story stays within its HD 3D budget round the South Checkpoint', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1`);
  // The frame loop is held, so only these sim steps run.
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await page.getByRole('tab', { name: 'Outpost', exact: true }).tap();
  await startMode(page, 'Hard');
  // The start, the west of the yard looking across it, and the yard's far west corner looking East.
  const views = [
    { at: null, yaw: 0 },
    { at: toWorld(-12, 2), yaw: 0 },
    { at: toWorld(-20, -6), yaw: -Math.PI / 2 },
  ];
  for (const { at, yaw } of views) {
    if (at) await page.evaluate(([x, z, yaw]) => window.__kgl!.warp(x, z, yaw), [at.x, at.z, yaw] as const);
    await page.evaluate(() => window.__kgl!.step(12));
    // A model is read when first drawn, and shows from a later frame.
    await page.waitForTimeout(500);
    const stats = await page.evaluate(() => {
      window.__kgl!.step(1);
      return window.__kgl!.stats();
    });
    expect(stats.calls).toBeLessThanOrEqual(BUDGET.compound.calls);
    expect(stats.triangles).toBeGreaterThan(1_000);
    expect(stats.triangles).toBeLessThanOrEqual(BUDGET.compound.triangles);
  }
  expect(errors).toEqual([]);
});

test('the Rescue story holds DeDee captive and stays within its HD 3D budget', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1`);
  const choice = (name: string) => page.getByRole('button', { name, exact: true });
  await choice('DeDee').tap();
  await page.getByRole('tab', { name: 'Rescue', exact: true }).tap();
  // DeDee is held: her card says so, and John takes over.
  const captive = page.getByRole('button', { name: /DeDee/ });
  await expect(captive).toBeDisabled();
  await expect(captive).toContainText('CAPTIVE');
  await expect(choice('John')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('DeDee is captive — switched to John')).toBeVisible();
  // The frame loop is held, so only these sim steps run.
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await startMode(page, 'Hard');
  // The start, the gate looking in, and the yard's right side looking across to the lockup.
  const views = [
    { at: null, yaw: 0 },
    { at: station(0, 21), yaw: YAW_IN },
    { at: station(12, 4), yaw: Math.atan2(station(12, 4).x - station(-17, -4).x, station(12, 4).z - station(-17, -4).z) },
  ];
  for (const { at, yaw } of views) {
    if (at) await page.evaluate(([x, z, yaw]) => window.__kgl!.warp(x, z, yaw), [at.x, at.z, yaw] as const);
    await page.evaluate(() => window.__kgl!.step(12));
    // A model is read when first drawn, and shows from a later frame.
    await page.waitForTimeout(500);
    const stats = await page.evaluate(() => {
      window.__kgl!.step(1);
      return window.__kgl!.stats();
    });
    expect(stats.calls).toBeLessThanOrEqual(BUDGET.compound.calls);
    expect(stats.triangles).toBeGreaterThan(1_000);
    expect(stats.triangles).toBeLessThanOrEqual(BUDGET.compound.triangles);
  }
  expect(errors).toEqual([]);
});

test('Character Select switches the Playable Character and keeps the choice', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  page.on('console', (message) => message.type() === 'warning' && errors.push(message.text()));
  const models = new Set<string>();
  page.on('response', (response) => {
    const [, name] = response.url().match(/characters\/(\w+)\.glb$/) ?? [];
    if (name && response.ok()) models.add(name);
  });
  await boot(page, `${server.url}/?e2e=1`);
  expect([...models].sort()).toEqual(['BotA', 'BotB', 'BotC', 'DeDee', 'John', 'Peter', 'Samuel']);

  const choice = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(choice('John')).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['Peter', 'Samuel', 'DeDee']) {
    await choice(name).tap();
    await expect(choice(name)).toHaveAttribute('aria-pressed', 'true');
    await expect(choice('John')).toHaveAttribute('aria-pressed', 'false');
    // The figure behind the start screen is the one chosen, once its model is read.
    await page.evaluate(() => new Promise((done) => setTimeout(done, 1500)));
    const stats = await page.evaluate(() => window.__kgl!.stand('market'));
    expect(stats.triangles).toBeLessThanOrEqual(BUDGET.hd.triangles);
  }
  await boot(page, `${server.url}/?e2e=1`);
  await expect(choice('DeDee')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('every Weapon and throwable is drawn from the HD Pack with no warnings', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  page.on('console', (message) => message.type() === 'warning' && errors.push(message.text()));
  const models = new Set<string>();
  page.on('response', (response) => {
    const [, name] = response.url().match(/weapons\/(\w+)\.glb$/) ?? [];
    if (name && response.ok()) models.add(name);
  });
  // The first-person view draws the Weapon in hand.
  await page.addInitScript(() => localStorage.setItem('kgl.settings', JSON.stringify({ firstPerson: true })));
  await boot(page, `${server.url}/?e2e=1`);
  const { files } = JSON.parse(readFileSync('dist/hd-pack/v2/manifest.json', 'utf8')) as {
    files: { path: string }[];
  };
  const listed = files.flatMap(({ path }) => path.match(/^models\/weapons\/(\w+)\.glb$/)?.[1] ?? []);
  expect([...models].sort()).toEqual(listed.sort());

  // The frame loop is held, so the Bots cannot close in while the models are read.
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await startMode(page, 'Easy');
  const draw = async (steps: number) => {
    await page.evaluate((n) => window.__kgl!.step(n), steps);
    // A model is read when first drawn, and shows from a later frame.
    await page.waitForTimeout(500);
    return page.evaluate(() => {
      window.__kgl!.step(1);
      return window.__kgl!.stats();
    });
  };
  const choices = page.locator('.hud-choice');
  const count = await choices.count();
  expect(count).toBe(14);
  for (let i = 0; i < count; i++) {
    await page.getByRole('button', { name: 'Weapons', exact: true }).tap();
    await choices.nth(i).tap();
    const stats = await draw(2);
    expect(stats.calls).toBeLessThanOrEqual(BUDGET.hd.calls);
    expect(stats.triangles).toBeLessThanOrEqual(BUDGET.hd.triangles);
    const battle = await page.evaluate(() => window.__kgl!.battle());
    expect(battle).toMatchObject({ weapon: i, third: false });
  }
  for (let kind = 0; kind < 3; kind++) {
    await page.getByRole('button', { name: 'Throw', exact: true }).tap();
    const stats = await draw(30);
    expect(stats.triangles).toBeLessThanOrEqual(BUDGET.hd.triangles);
    await page.evaluate(() => window.__kgl!.step(60));
    await page.getByRole('button', { name: 'Change throwable' }).tap();
    await page.evaluate(() => window.__kgl!.step(1));
  }
  expect(errors).toEqual([]);
});

test('HD 3D plays on with the soldier when the character models are missing', async ({ browser }) => {
  test.setTimeout(180_000);
  // Routes are not seen by a service worker's requests, so there is none here.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const crashes: string[] = [];
  page.on('pageerror', (error) => crashes.push(error.message));
  await page.route('**/models/characters/*', (route) => route.fulfill({ status: 404 }));
  await boot(page, `${server.url}/?e2e=1`);
  expect(await page.evaluate(() => window.__kgl!.graphics())).toBe('hd');
  await expect(page.getByRole('button', { name: 'John', exact: true })).toBeHidden();
  const battle = await toBattle(page);
  expect(battle.calls).toBeLessThanOrEqual(BUDGET.hd.calls);
  expect(battle.triangles).toBeLessThanOrEqual(BUDGET.hd.triangles);
  expect(crashes).toEqual([]);
  await context.close();
});

test('an HD Pack that cannot load leaves a smoothed Classic, and HD 3D is tried again next time', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  // Routes are not seen by a service worker's requests, so there is none here.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.route('**/hd-pack/v2/textures/**', (route) => route.fulfill({ status: 404 }));
  await page.goto(`${server.url}/?e2e=1`);
  await expect(page.getByText('HD 3D could not load, so this is Classic.')).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => window.__kgl?.ready);
  expect(await page.evaluate(() => window.__kgl!.graphics())).toBe('classic');
  expect(await smoothed(page)).toBe(true);

  await page.unroute('**/hd-pack/v2/textures/**');
  await boot(page, `${server.url}/?e2e=1`);
  expect(await page.evaluate(() => window.__kgl!.graphics())).toBe('hd');
  await context.close();
});

test('Classic downloads nothing of the HD Pack until it is asked for', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const asked: string[] = [];
  page.on('request', (request) => request.url().includes('/hd-pack/') && asked.push(request.url()));
  // A player who chose Classic in Settings, seeded once so the choices made below are kept.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', 'yes');
    localStorage.setItem('kgl.settings', JSON.stringify({ graphics: 'classic', graphicsChosen: true }));
  });
  await boot(page, `${server.url}/?e2e=1`);
  expect(await page.evaluate(() => window.__kgl!.graphics())).toBe('classic');
  expect(await smoothed(page)).toBe(true);
  expect(asked).toEqual([]);

  await page.getByRole('button', { name: 'Settings' }).tap();
  const download = page.getByRole('button', { name: /^Download HD \(\d+\.\d MB\)$/ });
  await expect(download).toBeVisible();
  await download.tap();
  await page.waitForFunction(() => window.__kgl?.graphics() === 'hd', null, { timeout: 90_000 });

  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.getByRole('button', { name: 'Classic' }).tap();
  await page.waitForFunction(() => window.__kgl?.graphics() === 'classic', null, { timeout: 90_000 });

  // The pack stays on the phone, so HD 3D is one tap away.
  await page.getByRole('button', { name: 'Settings' }).tap();
  await expect(page.getByRole('button', { name: 'HD 3D' })).toBeVisible();
  expect(errors).toEqual([]);
});
/** Seconds of Bench Walk timed in each mode for the comparison. */
const BENCH = 10;

/** Bytes the service worker precaches and bytes of the HD Pack, read from the build. */
function sizes() {
  const worker = readFileSync('dist/sw.js', 'utf8');
  const precached = new Set([...worker.matchAll(/url:"([^"]+)"/g)].map((match) => match[1]));
  const precache = [...precached].reduce((sum, file) => sum + statSync(join('dist', file)).size, 0);
  const pack = JSON.parse(readFileSync('dist/hd-pack/v2/manifest.json', 'utf8')) as { bytes: number };
  return { precache, pack: pack.bytes };
}

/**
 * A wave under way, stopped where the Bots have closed in. The frame loop is held, so only these sim steps
 * run and the Bots stand on the same spots in both modes. Returns what drawing it cost.
 */
async function toBattle(page: Page) {
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await startMode(page, 'Easy');
  for (let k = 0; k < 40; k++) {
    await page.evaluate(() => window.__kgl!.step(120));
    const battle = await page.evaluate(() => window.__kgl!.battle());
    if ((battle.nearest?.away ?? Infinity) < 15) break;
  }
  expect(await page.evaluate(() => window.__kgl!.face())).toBeLessThan(15);
  return page.evaluate(() => {
    window.__kgl!.step(1);
    return window.__kgl!.stats();
  });
}

const label = (text: string) =>
  Buffer.from(
    `<svg width="180" height="44"><rect width="180" height="44" rx="8" fill="#000" fill-opacity="0.6"/>` +
      `<text x="90" y="30" font-family="sans-serif" font-size="22" fill="#fff" text-anchor="middle">${text}</text></svg>`,
  );

// Writes compare-report/: the same views and battle side by side, and what each mode costs.
test('Classic and HD 3D side by side, with their costs', async ({ browser }) => {
  test.setTimeout(360_000);
  mkdirSync('compare-report', { recursive: true });
  const shots: Record<string, Buffer[]> = {};
  const costs: { calls: number[]; triangles: number[]; p50: number; p95: number }[] = [];
  for (const hd of [0, 1]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = collectErrors(page);
    await boot(page, `${server.url}/?e2e=1&hd=${hd}`);
    await page.addStyleTag({ content: '#ui { display: none !important }' });
    const cost = { calls: [] as number[], triangles: [] as number[], p50: 0, p95: 0 };
    for (const name of VIEWS) {
      const stats = await page.evaluate((view) => window.__kgl!.stand(view), name);
      cost.calls.push(stats.calls);
      cost.triangles.push(stats.triangles);
      (shots[name] ??= []).push(await page.screenshot());
    }
    await boot(page, `${server.url}/?e2e=1&hd=${hd}`);
    const battle = await toBattle(page);
    cost.calls.push(battle.calls);
    cost.triangles.push(battle.triangles);
    // A full third-person view of a battle holds the budgets too.
    const budget = hd ? BUDGET.hd : BUDGET.classic;
    expect(battle.calls).toBeLessThanOrEqual(budget.calls);
    expect(battle.triangles).toBeLessThanOrEqual(budget.triangles);
    await page.addStyleTag({ content: '#ui { display: none !important }' });
    (shots.battle ??= []).push(await page.screenshot());
    await boot(page, `${server.url}/?e2e=1&hd=${hd}&bench=1&benchSeconds=${BENCH}`);
    await page.getByRole('button', { name: 'Tap to Start' }).tap();
    await expect(page.getByRole('heading', { name: 'Bench Walk done' })).toBeVisible({ timeout: 90_000 });
    const result = JSON.parse(await page.getByRole('textbox').inputValue());
    Object.assign(cost, { p50: result.frameMs.p50, p95: result.frameMs.p95 });
    costs.push(cost);
    expect(errors).toEqual([]);
    await context.close();
  }

  for (const [name, [classic, hd]] of Object.entries(shots)) {
    const { width = 915, height = 412 } = await sharp(classic).metadata();
    await sharp({ create: { width: width * 2 + 6, height, channels: 3, background: '#ffffff' } })
      .composite([
        { input: classic, left: 0, top: 0 },
        { input: hd, left: width + 6, top: 0 },
        { input: label('Classic'), left: 10, top: 10 },
        { input: label('HD 3D'), left: width + 16, top: 10 },
      ])
      .png()
      .toFile(`compare-report/${name}.png`);
  }
  const mb = (bytes: number) => `${(bytes / 1e6).toFixed(2)} MB`;
  const { precache, pack } = sizes();
  const [classic, hd] = costs;
  writeFileSync(
    'compare-report/compare.md',
    [
      `| | Classic | HD 3D |`,
      `|---|---|---|`,
      `| Download | ${mb(precache)} precache | + ${mb(pack)} HD Pack, on the first visit |`,
      `| Draw calls (${[...VIEWS, 'battle'].join(', ')}) | ${classic.calls.join(', ')} | ${hd.calls.join(', ')} |`,
      `| Triangles | ${classic.triangles.join(', ')} | ${hd.triangles.join(', ')} |`,
      `| Bench Walk frame p50 / p95 | ${classic.p50} / ${classic.p95} ms | ${hd.p50} / ${hd.p95} ms |`,
      ``,
      `Frame times are from SwiftShader on the runner's CPU: compare the two, not the numbers to a phone.`,
      `Draw calls and triangles include the HD 3D shadow pass.`,
      ``,
    ].join('\n'),
  );
});

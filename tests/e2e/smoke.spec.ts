import { expect, test, type Page } from '@playwright/test';
import { POSES, type PoseName } from '../../src/render/poses';
import { CELL_DOOR, EXTRACTION, toWorld as station } from '../../src/world/tamu-police-compound';
import { FLAG, GATE } from '../../src/world/tamu-outpost';
import { boot, collectErrors, startMode, startPreview } from './helpers';

let server: Awaited<ReturnType<typeof startPreview>>;
test.beforeAll(async () => {
  server = await startPreview(4173);
});
test.afterAll(() => server.stop());

test('starts a Free Walk and stays within budget', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0&debug=1`);
  await startMode(page, 'Free Walk');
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
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  const world = await page.evaluate(() => window.__kgl!.world());
  expect(world.buildings).toBeGreaterThan(4_000);
  expect(world.spawns).toBeGreaterThan(500);
  expect(world.blockedSpawns).toBe(0);
  expect(errors).toEqual([]);
});

for (const pack of ['world-pack.bin', 'render-pack.glb']) {
  test(`a missing ${pack} shows an error instead of the start screen`, async ({ browser }) => {
    // Without the service worker, so the request reaches the network and can be refused.
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.route(`**/packs/${pack}`, (route) => route.fulfill({ status: 404 }));
    await page.goto(`${server.url}/?e2e=1&hd=0`);
    await expect(page.getByText('The map could not be loaded')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Free Walk' })).toBeHidden();
    await context.close();
  });
}

for (const name of Object.keys(POSES) as PoseName[]) {
  test(`CI Pose ${name} draws as before and stays within budget`, async ({ page }) => {
    const errors = collectErrors(page);
    await boot(page, `${server.url}/?e2e=1&hd=0`);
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

const player = (page: Page) => page.evaluate(() => window.__kgl!.player());
const step = (page: Page, steps: number) => page.evaluate((n) => window.__kgl!.step(n), steps);
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
/** Real touches, one id per finger. */
async function touches(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
}

test('the Home Lobby starts the chosen mode, and Settings and Credits come back to it', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(page.getByRole('heading', { name: 'Kuki Galhang' })).toBeVisible();
  await expect(page.getByText('Tamu, Myanmar')).toHaveCount(0);
  await expect(page.locator('.lobby-status')).toContainText('Classic');
  await expect(button('Normal')).toHaveAttribute('aria-pressed', 'true');
  const stats = await page.evaluate(() => window.__kgl!.stats());
  expect(stats.triangles).toBeGreaterThan(1_000);
  expect(stats.triangles).toBeLessThanOrEqual(200_000);

  await button('Settings').tap();
  await expect(page.getByRole('slider', { name: 'Touch sensitivity' })).toBeVisible();
  await button('Back').tap();
  await button('Credits').tap();
  await expect(page.getByText('OpenStreetMap contributors')).toBeVisible();
  await button('Back').tap();

  await button('Hard').tap();
  await expect(button('Hard')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Normal')).toHaveAttribute('aria-pressed', 'false');
  await button('Play').tap();
  await expect(button('Play')).toBeHidden();
  await step(page, 1);
  expect((await battle(page)).status).not.toBe('off');

  // Back on the lobby, the choice is still there.
  await button('Pause').tap();
  await button('Menu').tap();
  await expect(button('Hard')).toHaveAttribute('aria-pressed', 'true');
  expect((await battle(page)).status).toBe('off');
  expect(errors).toEqual([]);
});

test('the keyboard walks the player, and Pause drops what is held', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await startMode(page, 'Free Walk');
  const start = await player(page);
  await page.keyboard.down('KeyW');
  await step(page, 120);
  const walked = await player(page);
  expect(apart(start, walked)).toBeGreaterThan(5);
  expect(walked.blocked).toBe(false);
  // No corner map, Tactical Map or waypoint in a Free Walk.
  await page.keyboard.press('KeyM');
  await expect(page.getByRole('dialog', { name: 'Tactical Map' })).toBeHidden();
  await expect(page.locator('.hud-waypoint')).toHaveJSProperty('hidden', true);

  await page.getByRole('button', { name: 'Pause' }).tap();
  const paused = await player(page);
  await step(page, 60);
  expect(await player(page)).toEqual(paused);
  await page.keyboard.up('KeyW');
  expect(errors).toEqual([]);
});

test('a Free Walk shows Jump and Free Look alone, and jumps by button and Space', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  // The frame loop is held, so only these sim steps run.
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await startMode(page, 'Free Walk');
  const jump = page.getByRole('button', { name: 'Jump', exact: true });
  const freeLook = page.getByRole('button', { name: 'Free look', exact: true });
  await expect(jump).toBeVisible();
  await expect(freeLook).toBeVisible();
  for (const name of ['Fire', 'Crouch', 'Reload', 'Tactical Map']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeHidden();
  }
  await expect(page.locator('.hud-waypoint')).toBeHidden();

  const eye = async () => (await player(page)).eye;
  const ground = await eye();
  await jump.tap();
  await step(page, 20);
  expect(await eye()).toBeGreaterThan(ground + 0.7);
  await step(page, 30);
  expect(await eye()).toBe(ground);
  await page.keyboard.press('Space');
  await step(page, 20);
  expect(await eye()).toBeGreaterThan(ground + 0.7);
  await step(page, 30);
  expect(await eye()).toBe(ground);

  // With First person view there is nothing to look round, so Free Look goes.
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.locator('.setting', { hasText: 'First person view' }).getByRole('button', { name: 'On' }).tap();
  await page.getByRole('button', { name: 'Back' }).tap();
  await page.getByRole('button', { name: 'Resume' }).tap();
  await expect(jump).toBeVisible();
  await expect(freeLook).toBeHidden();
  expect(errors).toEqual([]);
});

test('the Home Lobby goes full screen and back', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await page.getByRole('button', { name: 'Full screen', exact: true }).tap();
  const exit = page.getByRole('button', { name: 'Exit full screen' });
  await expect(exit).toBeVisible();
  await exit.tap();
  await expect(page.getByRole('button', { name: 'Full screen', exact: true })).toBeVisible();
  expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  expect(errors).toEqual([]);
});

test('one thumb walks while the other looks, and a cancelled touch lets go', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await startMode(page, 'Free Walk');
  const start = await player(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchCancel', ...points: [number, number][]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

  await touch('touchStart', [200, 300]);
  await touch('touchStart', [200, 300], [650, 200]);
  await touch('touchMove', [200, 240], [700, 200]);
  await expect(page.locator('.stick')).toHaveClass(/held sprint/);
  await step(page, 60);
  const moved = await player(page);
  expect(apart(start, moved)).toBeGreaterThan(3);
  expect(moved.yaw).toBeLessThan(start.yaw - 0.1);
  expect(moved.blocked).toBe(false);

  await touch('touchCancel');
  await expect(page.locator('.stick')).not.toHaveClass(/held/);
  const released = await player(page);
  await step(page, 60);
  expect(await player(page)).toEqual(released);
  expect(errors).toEqual([]);
});

test('the touch sensitivity sets how far a thumb turns the view, and is kept', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.getByRole('slider', { name: 'Touch sensitivity' }).fill('200');
  await page.getByRole('button', { name: 'Back' }).tap();
  await startMode(page, 'Free Walk');
  const still = await player(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
  await touch('touchStart', [600, 200]);
  await touch('touchMove', [700, 200]);
  await touch('touchEnd');
  await step(page, 1);
  // 100 dp at twice 0.22° per dp, to the right.
  expect((await player(page)).yaw).toBeCloseTo(still.yaw - (44 * Math.PI) / 180, 2);

  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await page.getByRole('button', { name: 'Settings' }).tap();
  await expect(page.getByRole('slider', { name: 'Touch sensitivity' })).toHaveValue('200');
  expect(errors).toEqual([]);
});

test('turning the phone turns the view once Gyroscope is on in Settings', async ({ page }) => {
  const errors = collectErrors(page);
  // A phone in landscape, its top to the left.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 915,
    height: 412,
    deviceScaleFactor: 1,
    mobile: false,
    screenOrientation: { type: 'landscapePrimary', angle: 90 },
  });
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  const turnPhone = () =>
    page.evaluate(async () => {
      for (let i = 0; i < 4; i++) {
        const rotationRate = { alpha: 90, beta: 0, gamma: 0 };
        window.dispatchEvent(new DeviceMotionEvent('devicemotion', { rotationRate }));
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    });
  await startMode(page, 'Free Walk');
  const still = await player(page);
  await turnPhone();
  await step(page, 1);
  expect((await player(page)).yaw).toBe(still.yaw);

  await page.getByRole('button', { name: 'Pause' }).tap();
  await page.getByRole('button', { name: 'Settings' }).tap();
  const sensitivity = page.getByRole('slider', { name: 'Gyro sensitivity' });
  await expect(sensitivity).toBeDisabled();
  const gyroscope = page.locator('.setting', { hasText: 'Gyroscope' }).getByRole('button', { name: 'On' });
  await gyroscope.tap();
  await sensitivity.fill('400');
  await page.getByRole('button', { name: 'Back' }).tap();
  await page.getByRole('button', { name: 'Resume' }).tap();
  await turnPhone();
  await step(page, 1);
  const turned = await player(page);
  // Two or three 50 ms gaps at 90°/s are 9° to 14° of phone: four times that of view.
  expect(turned.yaw).toBeGreaterThan(still.yaw + 0.5);
  expect(turned.pitch).toBeCloseTo(still.pitch, 5);

  // The choice is kept for the next visit.
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await page.getByRole('button', { name: 'Settings' }).tap();
  await expect(gyroscope).toHaveAttribute('aria-pressed', 'true');
  await expect(sensitivity).toHaveValue('400');
  expect(errors).toEqual([]);
});

test('the Bench Walk walks its loop and hands over the numbers', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0&bench=1&benchSeconds=2`);
  const start = await player(page);
  // The Bench Walk has its one button and no lobby choices.
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Easy' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Tap to Start' }).tap();
  // The Bench Walk draws no buttons over the street.
  await expect(page.getByRole('button', { name: 'Jump', exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Free look', exact: true })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Bench Walk done' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Pause' })).toBeHidden();

  const json = page.getByRole('textbox');
  const result = JSON.parse(await json.inputValue());
  expect(result.run).toBe('cold');
  expect(result.frames).toBeGreaterThan(0);
  expect(result.maxDrawCalls).toBeGreaterThan(0);
  expect(result.maxTriangles).toBeGreaterThan(1_000);
  expect(result.frameMs.p95).toBeGreaterThan(0);
  expect(result.errors).toEqual([]);
  await page.getByRole('button', { name: '10 min' }).tap();
  expect(JSON.parse(await json.inputValue()).run).toBe('10 min');

  const end = await player(page);
  expect(apart(start, end)).toBeGreaterThan(1);
  expect(end.blocked).toBe(false);
  expect(errors).toEqual([]);
});

test('the screen is kept awake only while playing', async ({ page }) => {
  const errors = collectErrors(page);
  // Headless Chromium refuses a real lock, so this one records each change.
  await page.addInitScript(() => {
    const changes: string[] = [];
    Object.assign(window, { changes });
    const request = async () => {
      changes.push('held');
      const release = async () => void changes.push('released');
      return Object.assign(new EventTarget(), { released: false, release });
    };
    Object.defineProperty(navigator, 'wakeLock', { value: { request } });
  });
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  const changes = () => page.evaluate(() => (window as unknown as { changes: string[] }).changes);
  expect(await changes()).toEqual([]);
  await startMode(page, 'Free Walk');
  await expect.poll(changes).toEqual(['held']);
  await page.getByRole('button', { name: 'Pause' }).tap();
  await expect.poll(changes).toEqual(['held', 'released']);
  await page.getByRole('button', { name: 'Resume' }).tap();
  await expect.poll(changes).toEqual(['held', 'released', 'held']);
  expect(errors).toEqual([]);
});

test('Back Guard pauses instead of leaving; Credits Screen opens from Pause', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await startMode(page, 'Free Walk');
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
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await startMode(page, 'Free Walk');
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
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  const { width, height } = await page.evaluate(() => window.__kgl!.stats());
  expect(width * height).toBeGreaterThan(990_000);
  expect(width * height).toBeLessThanOrEqual(1_000_000);
  await context.close();
});

const battle = (page: Page) => page.evaluate(() => window.__kgl!.battle());

test('a battle sends Bots in, and the player fires, changes Scope and goes back to the menu', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await startMode(page, 'Easy');
  await step(page, 600);
  const fighting = await battle(page);
  expect(fighting.status).toBe('fighting');
  expect(fighting.alive).toBeGreaterThan(0);
  // The battle is watched over the shoulder, and the figure stays inside the draw budget.
  expect(fighting.third).toBe(true);
  const stats = await page.evaluate(() => window.__kgl!.stats());
  expect(stats.calls).toBeLessThanOrEqual(25);
  expect(stats.triangles).toBeLessThanOrEqual(200_000);

  const fire = (await page.getByRole('button', { name: 'Fire', exact: true }).boundingBox())!;
  await page.mouse.move(fire.x + fire.width / 2, fire.y + fire.height / 2);
  await page.mouse.down();
  await step(page, 30);
  await page.mouse.up();
  expect((await battle(page)).ammo).toBeLessThan(fighting.ammo);

  const change = page.getByRole('button', { name: 'Change scope' });
  await change.tap();
  await step(page, 1);
  await page.locator('.hud-sights').getByRole('button', { name: '6×' }).tap();
  await step(page, 1);
  await expect(change).toHaveText('6×');

  // Both Weapon slots show, and the grid opens every Weapon; the pick fills the slot in use.
  await expect(page.locator('.hud-slot')).toHaveCount(2);
  await page.getByRole('button', { name: 'Weapons' }).tap();
  await page.locator('.hud-picker').getByRole('button', { name: 'AK' }).tap();
  await step(page, 60);
  await expect(page.locator('.hud-slot.chosen')).toContainText('AK');
  await page.locator('.hud-slot').nth(1).tap();
  await step(page, 60);
  await expect(page.locator('.hud-slot.chosen')).toContainText('Pistol');
  await page.locator('.hud-slot').nth(0).tap();
  await step(page, 60);
  await expect(page.locator('.hud-slot.chosen')).toContainText('AK');

  await page.getByRole('button', { name: 'Prone' }).tap();
  await step(page, 1);
  await expect(page.getByRole('button', { name: 'Prone' })).toHaveClass(/chosen/);
  await page.getByRole('button', { name: 'Jump' }).tap();
  await step(page, 1);
  await expect(page.getByRole('button', { name: 'Prone' })).not.toHaveClass(/chosen/);
  // Once the jump has landed, Peek leans out and tapping again stands straight.
  await step(page, 60);
  const peekLeft = page.getByRole('button', { name: 'Peek left' });
  await peekLeft.tap();
  await step(page, 30);
  await expect(peekLeft).toHaveClass(/chosen/);
  await peekLeft.tap();
  await step(page, 30);
  await expect(peekLeft).not.toHaveClass(/chosen/);

  // Tapping the slot in use holsters its Weapon, and tapping it again draws it.
  const inUse = page.locator('.hud-slot').nth(0);
  await inUse.tap();
  await step(page, 30);
  await expect(page.locator('.hud-weapon')).toHaveClass(/holstered/);
  await inUse.tap();
  await step(page, 30);
  await expect(page.locator('.hud-weapon')).not.toHaveClass(/holstered/);

  // Free Look turns the camera round but not the player, and lets the crosshair back on letting go.
  const facing = (await page.evaluate(() => window.__kgl!.player())).yaw;
  const freeLook = (await page.getByRole('button', { name: 'Free look' }).boundingBox())!;
  await page.mouse.move(freeLook.x + freeLook.width / 2, freeLook.y + freeLook.height / 2);
  await page.mouse.down();
  await page.mouse.move(freeLook.x - 300, freeLook.y + freeLook.height / 2, { steps: 4 });
  await step(page, 1);
  // The crosshair is a box of no size, so ask whether it is hidden rather than whether it shows.
  await expect(page.locator('.hud-aim')).toHaveJSProperty('hidden', true);
  expect((await page.evaluate(() => window.__kgl!.player())).yaw).toBe(facing);
  await page.mouse.up();
  await step(page, 60);
  await expect(page.locator('.hud-aim')).toHaveJSProperty('hidden', false);

  await page.getByRole('button', { name: 'Scope', exact: true }).tap();
  await step(page, 30);
  await expect(page.locator('[data-sight]')).toBeVisible();
  expect((await battle(page)).third).toBe(false);

  await page.getByRole('button', { name: 'Pause' }).tap();
  await page.getByRole('button', { name: 'Menu' }).tap();
  await expect(page.getByRole('button', { name: 'Easy' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the Squad comes along, and holding REVIVE brings a DOWN squadmate back', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  // The frame loop is held, so only these sim steps run.
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await startMode(page, 'Easy');
  await step(page, 30);
  const squad = (await battle(page)).squad;
  expect(squad.map((m) => m.id)).toEqual(['peter', 'samuel', 'dedee']);
  await expect(page.locator('.hud-mate')).toHaveCount(3);
  await expect(page.locator('.hud-mate').first()).toContainText('Peter');
  const stats = await page.evaluate(() => window.__kgl!.stats());
  expect(stats.calls).toBeLessThanOrEqual(25);
  expect(stats.triangles).toBeLessThanOrEqual(200_000);

  const revive = page.getByRole('button', { name: /Hold REVIVE/ });
  await page.evaluate(() => window.__kgl!.downMate(0, true));
  await step(page, 1);
  await expect(page.locator('.hud-mate').first()).toContainText('DOWN');
  await expect(page.locator('.hud-down:visible')).toHaveCount(1);
  await expect(revive).toContainText('Peter');
  await page.keyboard.down('KeyE');
  await step(page, 200);
  await page.keyboard.up('KeyE');
  expect((await battle(page)).squad[0]).toMatchObject({ down: false, lost: false });
  await expect(revive).toBeHidden();

  await page.evaluate(() => window.__kgl!.downMate(1, true));
  await step(page, 1);
  const box = (await revive.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await step(page, 200);
  await page.mouse.up();
  const after = await battle(page);
  expect(after.squad[1].down).toBe(false);
  expect(after.revives).toBe(2);

  // A DOWN one behind the camera keeps its marker at the screen's edge toward it.
  await page.evaluate(() => window.__kgl!.downMate(2, false));
  const mate = (await battle(page)).squad[2];
  let behind = false;
  for (let k = 0; k < 8 && !behind; k++) {
    const [x, z] = [mate.x + Math.cos((k / 4) * Math.PI) * 9, mate.z + Math.sin((k / 4) * Math.PI) * 9];
    // Facing away from it, turned a little left, so it lies back and to the left.
    await page.evaluate(([x, z, yaw]) => window.__kgl!.warp(x, z, yaw), [x, z, Math.atan2(mate.x - x, mate.z - z) + 0.7]);
    behind = !(await player(page)).blocked;
  }
  expect(behind).toBe(true);
  await step(page, 2);
  const marker = page.locator('.hud-down:visible');
  await expect(marker).toHaveCount(1);
  const at = (await marker.boundingBox())!;
  expect(at.x + at.width / 2).toBeLessThan(page.viewportSize()!.width * 0.15);

  // Back through the menu, the next battle starts with everyone on their feet.
  await page.evaluate(() => window.__kgl!.downMate(2, false));
  await page.getByRole('button', { name: 'Pause' }).tap();
  await page.getByRole('button', { name: 'Menu' }).tap();
  await startMode(page, 'Hard');
  await step(page, 1);
  const fresh = await battle(page);
  expect(fresh.squad.every((m) => !m.down && m.health === 100)).toBe(true);
  expect(fresh.revives).toBe(0);
  await expect(page.locator('.hud-down:visible')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the Tactical Map opens from the corner map, zooms, takes a pin and closes without pausing', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  // The frame loop is held, so only these sim steps run.
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await startMode(page, 'Easy');
  await step(page, 30);
  const map = page.getByRole('dialog', { name: 'Tactical Map' });
  const corner = page.getByRole('button', { name: 'Tactical Map' });
  const resume = page.getByRole('button', { name: 'Resume' });
  const zoom = async () => Number(await map.getAttribute('data-zoom'));
  // The health bars over the Squad go while the map is open.
  const bars = page.locator('.hud-hp:visible');
  await expect(bars).not.toHaveCount(0);
  await corner.tap();
  await step(page, 1);
  await expect(bars).toHaveCount(0);
  await page.getByRole('button', { name: 'Close map' }).tap();
  await step(page, 1);
  await expect(bars).not.toHaveCount(0);
  // A right click, which aims, does not open it from the corner map.
  await corner.click({ button: 'right' });
  await expect(map).toBeHidden();
  await corner.tap();
  await expect(map).toBeVisible();
  await expect(map).toHaveAttribute('data-zoom', '1.00');

  // The keyboard cannot walk the player behind the map, and the fight is not paused.
  const before = await player(page);
  await page.keyboard.down('KeyW');
  await step(page, 60);
  await page.keyboard.up('KeyW');
  expect(await player(page)).toEqual(before);
  await expect(resume).toBeHidden();

  // A tap drops the pin in the middle of town, and a tap on it takes it away.
  const box = (await page.locator('.map-canvas').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.touchscreen.tap(x, y);
  const [px, pz] = (await map.getAttribute('data-pin'))!.split(',').map(Number);
  expect(Math.hypot(px, pz)).toBeLessThan(10);
  await page.touchscreen.tap(x, y);
  await expect(map).toHaveAttribute('data-pin', '');
  // A right click drops nothing.
  await page.mouse.click(x, y, { button: 'right' });
  await expect(map).toHaveAttribute('data-pin', '');
  await page.touchscreen.tap(x + 60, y - 40);
  const pin = (await map.getAttribute('data-pin'))!;
  expect(pin).not.toBe('');

  // The + button, the wheel and two fingers zoom; one finger drags without moving the pin.
  await page.getByRole('button', { name: 'Zoom in' }).tap();
  expect(await zoom()).toBeCloseTo(1.6, 1);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -300);
  await expect.poll(zoom).toBeGreaterThan(2);
  const wheeled = await zoom();
  const touch = await touches(page);
  await touch('touchStart', [x - 40, y], [x + 40, y]);
  await touch('touchMove', [x - 80, y], [x + 80, y]);
  await touch('touchEnd');
  await expect.poll(zoom).toBeGreaterThan(wheeled * 1.5);
  await touch('touchStart', [x, y]);
  await touch('touchMove', [x + 90, y + 30]);
  await touch('touchEnd');
  await expect(map).toHaveAttribute('data-pin', pin);
  await page.getByRole('button', { name: 'Center' }).tap();
  expect(await zoom()).toBeGreaterThanOrEqual(4);
  await page.getByRole('button', { name: 'Zoom out' }).tap();

  // Closed by ×, by a tap outside, and by M or Esc, never pausing.
  await page.getByRole('button', { name: 'Close map' }).tap();
  await expect(map).toBeHidden();
  await corner.tap();
  await page.mouse.click(8, 200, { button: 'right' });
  await expect(map).toBeVisible();
  await page.touchscreen.tap(8, 200);
  await expect(map).toBeHidden();
  await page.keyboard.press('KeyM');
  await expect(map).toBeVisible();
  await page.keyboard.press('KeyM');
  await expect(map).toBeHidden();
  await page.keyboard.press('KeyM');
  await page.keyboard.press('Escape');
  await expect(map).toBeHidden();
  await expect(resume).toBeHidden();

  // Pausing, as the Android back gesture does, closes it too.
  await page.keyboard.press('KeyM');
  await page.evaluate(() => history.back());
  await expect(resume).toBeVisible();
  await expect(map).toBeHidden();
  expect(errors).toEqual([]);
});

test('the fight goes on live under the Tactical Map', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await startMode(page, 'Easy');
  // Past the opening break, so Bots are out and walking.
  await step(page, 240);
  await expect.poll(async () => (await battle(page)).alive, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Tactical Map' }).tap();
  const map = page.getByRole('dialog', { name: 'Tactical Map' });
  await expect(map).toBeVisible();
  // The wheel and a pinch zoom it while the frame loop draws.
  const zoom = async () => Number(await map.getAttribute('data-zoom'));
  await expect(map).toHaveAttribute('data-zoom', '1.00');
  const box = (await page.locator('.map-canvas').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -300);
  await expect.poll(zoom).toBeGreaterThan(1.4);
  const wheeled = await zoom();
  const touch = await touches(page);
  await touch('touchStart', [x - 40, y], [x + 40, y]);
  await touch('touchMove', [x - 80, y], [x + 80, y]);
  await touch('touchEnd');
  await expect.poll(zoom).toBeGreaterThan(wheeled * 1.5);
  // With the map open the frame loop keeps running: the nearest Bot walks on.
  const where = async () => JSON.stringify((await battle(page)).nearest);
  const before = await where();
  await expect.poll(where, { timeout: 30_000 }).not.toBe(before);
  await expect(page.getByRole('button', { name: 'Resume' })).toBeHidden();
  expect(errors).toEqual([]);
});

test('buttons move where the player drags them, take finger grips, and stay there', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.getByRole('button', { name: 'Customize buttons' }).tap();
  const fire = page.locator('.hud-fire').first();
  const before = (await fire.boundingBox())!;
  const [x, y] = [before.x + before.width / 2, before.y + before.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 80, y - 30, { steps: 4 });
  await page.mouse.up();
  const moved = (await fire.boundingBox())!;
  expect(moved.x).toBeCloseTo(before.x - 80, 0);
  expect(moved.y).toBeCloseTo(before.y - 30, 0);

  const left = page.locator('[aria-label="Left fire"]');
  // The editor shows buttons that are off, faded.
  await expect(left).toHaveClass(/off/);
  await page.getByRole('button', { name: '4 Fingers' }).tap();
  await expect(left).not.toHaveClass(/off/);
  await page.getByRole('button', { name: 'Done' }).tap();

  await boot(page, `${server.url}/?e2e=1&hd=0`);
  await startMode(page, 'Easy');
  await expect(page.getByRole('button', { name: 'Left fire' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the Home Lobby tabs pick Battle, Outpost or Rescue', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  await expect(tab('Battle')).toHaveAttribute('aria-selected', 'true');
  await button('Free Walk').tap();

  // Stories are fought, so Free Walk gives way to Normal.
  await tab('Outpost').tap();
  await expect(tab('Outpost')).toHaveAttribute('aria-selected', 'true');
  await expect(tab('Battle')).toHaveAttribute('aria-selected', 'false');
  await expect(button('Free Walk')).toBeHidden();
  await expect(button('Normal')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Play')).toBeEnabled();

  await tab('Rescue').tap();
  await expect(tab('Rescue')).toHaveAttribute('aria-selected', 'true');
  await expect(button('Free Walk')).toBeHidden();
  await expect(button('Play')).toBeEnabled();

  await tab('Battle').tap();
  await expect(button('Free Walk')).toBeVisible();
  await expect(button('Play')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('the Outpost story is breached, held, captured and won', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  // The frame loop is held, so only these sim steps run.
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await page.getByRole('tab', { name: 'Outpost', exact: true }).tap();
  await startMode(page, 'Easy');
  await step(page, 30);
  const start = await battle(page);
  expect(start.mission).toEqual({ phase: 'breach', progress: 0 });
  expect(start.alive).toBe(14);
  expect(start.squad).toHaveLength(3);
  const objective = page.locator('.hud-objective');
  await expect(objective).toContainText('OBJ: BREACH THE SOUTH CHECKPOINT');
  // The mark itself has no size, so ask whether it is hidden rather than whether it shows.
  const waypoint = page.locator('.hud-waypoint');
  await expect(waypoint).toHaveText(/^BREACH CHECKPOINT · \d+m$/);
  await expect(waypoint).toHaveJSProperty('hidden', false);
  await expect(waypoint).not.toHaveClass(/away/);
  const player = await page.evaluate(() => window.__kgl!.player());
  expect(player.blocked).toBe(false);
  // Turned away from the gate, an arrow at the edge points back to it.
  await page.evaluate(([x, z, yaw]) => window.__kgl!.warp(x, z, yaw), [player.x, player.z, player.yaw + Math.PI]);
  await step(page, 1);
  await expect(waypoint).toHaveClass(/away/);
  await page.evaluate(([x, z, yaw]) => window.__kgl!.warp(x, z, yaw), [player.x, player.z, player.yaw]);
  // Under the Tactical Map the waypoint goes, and it is back once the map is closed.
  await page.keyboard.press('KeyM');
  await step(page, 1);
  await expect(waypoint).toHaveJSProperty('hidden', true);
  await page.keyboard.press('KeyM');
  await step(page, 1);
  await expect(waypoint).toHaveJSProperty('hidden', false);
  // About 45 m South of the boom gate.
  expect(apart(player, GATE)).toBeGreaterThan(35);
  expect(apart(player, GATE)).toBeLessThan(55);
  const stats = await page.evaluate(() => window.__kgl!.stats());
  expect(stats.calls).toBeLessThanOrEqual(25);
  expect(stats.triangles).toBeLessThanOrEqual(200_000);

  // Every enemy falls as it comes, until the flag can be taken.
  const fight = async (phase: string) => {
    for (let k = 0; k < 60; k++) {
      await page.evaluate(() => window.__kgl!.defeat());
      await step(page, 90);
      const now = await battle(page);
      expect(now.alive).toBeLessThanOrEqual(18);
      if (now.mission?.phase === phase) return;
    }
    throw new Error(`The story never came to ${phase}`);
  };
  await page.evaluate(() => window.__kgl!.defeat());
  await step(page, 1);
  await expect(objective).toContainText('OBJ: HOLD THE YARD');
  await expect(waypoint).toContainText('CLEAR YARD · ');
  await fight('capture');
  await expect(objective).toContainText('OBJ: CAPTURE FLAGPOLE');
  await expect(waypoint).toContainText('CAPTURE FLAG · ');
  await page.evaluate(([x, z]) => window.__kgl!.warp(x, z), [FLAG.x + 2, FLAG.z]);
  await step(page, 60);
  await expect(objective).toContainText('CAPTURING');
  for (let k = 0; k < 20 && (await battle(page)).status !== 'over'; k++) {
    await page.evaluate(() => window.__kgl!.defeat());
    await step(page, 120);
  }
  expect((await battle(page)).mission).toEqual({ phase: 'capture', progress: 1 });
  // A moment later, the Victory Screen.
  await step(page, 120);
  await expect(page.getByRole('heading', { name: 'OUTPOST CAPTURED' })).toBeVisible();
  await expect(waypoint).toHaveJSProperty('hidden', true);
  const result = page.locator('.result');
  await expect(result).toContainText('Time');
  await expect(result).toContainText('Revives');
  await expect(result).toContainText('Difficulty Easy');

  await page.getByRole('button', { name: 'Menu', exact: true }).tap();
  await expect(page.getByRole('tab', { name: 'Outpost', exact: true })).toHaveAttribute('aria-selected', 'true');
  expect((await battle(page)).status).toBe('off');
  await expect(objective).toBeHidden();
  expect(errors).toEqual([]);
});

test('the Rescue story frees DeDee from the lockup and escorts her out', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  // DeDee was last chosen, in HD 3D.
  await page.addInitScript(() => localStorage.setItem('kgl.settings', JSON.stringify({ character: 'dedee' })));
  await boot(page, `${server.url}/?e2e=1&hd=0`);
  // The frame loop is held, so only these sim steps run.
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await page.getByRole('tab', { name: 'Rescue', exact: true }).tap();
  await startMode(page, 'Easy');
  await expect(page.getByText('DeDee is captive — switched to John')).toBeVisible();
  await step(page, 30);
  const start = await battle(page);
  expect(start.mission).toEqual({ phase: 'breach', progress: 0 });
  expect(start.alive).toBe(12);
  expect(start.squad.map((mate) => mate.id)).toEqual(['peter', 'samuel']);
  const objective = page.locator('.hud-objective');
  await expect(objective).toContainText('OBJ: BREACH POLICE STATION · RESCUE DeDee');
  const waypoint = page.locator('.hud-waypoint');
  await expect(waypoint).toContainText('RESCUE DeDee · ');
  const within = async () => {
    const stats = await page.evaluate(() => window.__kgl!.stats());
    expect(stats.calls).toBeLessThanOrEqual(25);
    expect(stats.triangles).toBeLessThanOrEqual(200_000);
  };
  await within();

  // In the yard, then at the cell door, holding OPEN CELL.
  await page.evaluate(() => window.__kgl!.defeat());
  const yard = station(-6, 4);
  await page.evaluate(([x, z]) => window.__kgl!.warp(x, z), [yard.x, yard.z]);
  await step(page, 2);
  await expect(waypoint).toContainText('OPEN CELL · ');
  const door = { x: station(-12, -3.4).x, z: station(-12, -3.4).z };
  expect(apart(door, CELL_DOOR)).toBeLessThan(3);
  await page.evaluate(([x, z]) => window.__kgl!.warp(x, z, Math.atan2(x - 642.4, z + 196.6)), [door.x, door.z]);
  await step(page, 2);
  expect((await battle(page)).mission?.phase).toBe('unlock');
  await expect(objective).toContainText('OBJ: OPEN DeDee’s CELL');
  await within();
  await page.keyboard.down('e');
  await step(page, 90);
  await expect(objective).toContainText('OPENING');
  await step(page, 100);
  await page.keyboard.up('e');
  const freed = await battle(page);
  expect(freed.mission?.phase).toBe('escort');
  expect(freed.squad.map((mate) => mate.id)).toEqual(['peter', 'samuel', 'dedee']);
  await expect(objective).toContainText('OBJ: ESCORT DeDee TO EXTRACTION PICKUP');
  await expect(waypoint).toContainText('EXTRACTION PICKUP · ');
  await page.getByRole('button', { name: 'Pause' }).tap();
  await expect(waypoint).toHaveJSProperty('hidden', true);
  await page.getByRole('button', { name: 'Resume' }).tap();
  await step(page, 1);
  await expect(waypoint).toHaveJSProperty('hidden', false);

  // Both in the Extraction Zone wins it.
  await page.evaluate(([x, z]) => window.__kgl!.warp(x, z), [EXTRACTION.x, EXTRACTION.z]);
  for (let k = 0; k < 40 && (await battle(page)).status !== 'over'; k++) {
    await page.evaluate(() => window.__kgl!.defeat());
    await step(page, 60);
    expect((await battle(page)).alive).toBeLessThanOrEqual(18);
  }
  await step(page, 120);
  await expect(page.getByRole('heading', { name: 'DeDee RESCUED' })).toBeVisible();
  const result = page.locator('.result');
  await expect(result).toContainText('Revives');
  await expect(result).toContainText('DeDee HP 100');
  await expect(result).toContainText('Difficulty Easy');
  expect(errors).toEqual([]);
});

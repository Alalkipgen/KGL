import { spawn } from 'node:child_process';
import type { Page } from '@playwright/test';

/** Serves a built folder with `vite preview`; `stop` kills the server process. */
export async function startPreview(port: number, outDir = 'dist') {
  const vite = 'node_modules/vite/bin/vite.js';
  const args = [vite, 'preview', '--port', String(port), '--strictPort', '--outDir', outDir];
  // Vite allows one preview per project unless told otherwise; a failed test must not block the next.
  const child = spawn(process.execPath, [...args, '--bypass-lock'], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const url = `http://localhost:${port}`;
  for (let attempt = 0; ; attempt++) {
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    if (child.exitCode !== null || attempt > 100) throw new Error(`vite preview did not start on ${url}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return {
    url,
    stop: () =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null || child.signalCode) return resolve();
        child.once('exit', () => resolve());
        child.kill();
      }),
  };
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

export async function boot(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => window.__kgl?.ready);
}

/** Chooses a mode on the Home Lobby and starts it with Play. */
export async function startMode(page: Page, mode: 'Easy' | 'Normal' | 'Hard' | 'Free Walk') {
  await page.getByRole('button', { name: mode, exact: true }).tap();
  await page.getByRole('button', { name: 'Play', exact: true }).tap();
}

/**
 * Bench Walk (`?bench=1`): a countdown, a progress bar while the game walks its loop, then a result card
 * with Copy JSON. Nothing leaves the phone unless the owner pastes it.
 */
import { el } from './dom';
import { strings } from './strings';

const COUNTDOWN_MS = 3000;
const RUNS = ['cold', '5 min', '10 min'] as const;

export interface BenchSource {
  gpu: string;
  /** The Graphics Mode that drew the walk. */
  graphics: string;
  errors: readonly string[];
  /** Milliseconds from opening the page until the game could start. */
  loadMs: number;
  renderSize: () => [number, number];
}

export type BenchPhase = 'countdown' | 'walking' | 'done';

const round = (value: number) => Math.round(value * 10) / 10;

/** The frame rate of the screen itself, from a second of animation frames. */
function refreshRate(found: (hz: number) => void) {
  const times: number[] = [];
  const tick = (now: number) => {
    times.push(now);
    if (times.length <= 60) return void requestAnimationFrame(tick);
    const gaps = times.slice(1).map((time, i) => time - times[i]);
    found(Math.round(1000 / gaps.sort((a, b) => a - b)[gaps.length >> 1]));
  };
  requestAnimationFrame(tick);
}

export function createBench(root: HTMLElement, seconds: number, source: BenchSource) {
  // Room for every frame at the Frame Cap, and some.
  const times = new Float32Array(Math.ceil(seconds * 70) + 60);
  let count = 0;
  let countdown = COUNTDOWN_MS;
  let walked = 0;
  let percent = -1;
  let calls = 0;
  let triangles = 0;
  let losses = 0;
  let refresh = 0;
  let wake: { release: () => Promise<void> } | undefined;

  const label = el('p', { class: 'bench-count' });
  const fill = el('div');
  const overlay = el('div', { class: 'bench' }, label, el('div', { class: 'bench-bar' }, fill));
  overlay.hidden = true;
  root.append(overlay);
  // Before play, while nothing is being drawn, so it is the screen's rate and not the game's.
  refreshRate((hz) => (refresh = hz));

  function result(run: string) {
    const sorted = times.slice(0, count).sort();
    const at = (p: number) => round(sorted[Math.max(0, Math.ceil((p / 100) * count) - 1)] ?? 0);
    return {
      commit: __APP_COMMIT__,
      run,
      time: new Date().toISOString(),
      userAgent: navigator.userAgent,
      gpu: source.gpu,
      graphics: source.graphics,
      devicePixelRatio: window.devicePixelRatio,
      css: [window.innerWidth, window.innerHeight],
      render: source.renderSize(),
      refreshHz: refresh,
      loadMs: Math.round(source.loadMs),
      seconds: round(walked),
      frames: count,
      frameMs: { p50: at(50), p95: at(95), p99: at(99) },
      longFrames50: sorted.filter((ms) => ms > 50).length,
      longFrames100: sorted.filter((ms) => ms > 100).length,
      maxDrawCalls: calls,
      maxTriangles: triangles,
      contextLosses: losses,
      errors: source.errors,
    };
  }

  function showResult() {
    const summary = el('p');
    const json = el('textarea', { class: 'bench-json' });
    json.readOnly = true;
    const copy = el('button', {
      class: 'primary',
      text: strings.copyJson,
      onClick: () => {
        json.select();
        navigator.clipboard?.writeText(json.value).then(
          () => (copy.textContent = strings.copied),
          () => {},
        );
      },
    });
    const buttons = RUNS.map((run) => el('button', { text: run, onClick: () => choose(run) }));
    function choose(run: string) {
      const data = result(run);
      const { p50, p95, p99 } = data.frameMs;
      summary.textContent = `p50 ${p50}  p95 ${p95}  p99 ${p99} ms · long ${data.longFrames50}`;
      json.value = JSON.stringify(data, null, 2);
      copy.textContent = strings.copyJson;
      buttons.forEach((button, i) => button.classList.toggle('chosen', RUNS[i] === run));
    }
    choose(RUNS[0]);
    root.append(
      el(
        'section',
        { class: 'screen' },
        el('h2', { text: strings.benchDone }),
        summary,
        el('div', { class: 'row' }, ...buttons),
        json,
        copy,
      ),
    );
  }

  return {
    /** Starts the countdown, or carries on after Pause. Call inside a tap: the Wake Lock needs one. */
    start() {
      overlay.hidden = false;
      navigator.wakeLock?.request('screen').then(
        (lock) => (wake = lock),
        () => {},
      );
    },
    /** Counts one frame and says what the game does next. */
    frame(elapsedMs: number): BenchPhase {
      if (countdown > 0) {
        countdown -= elapsedMs;
        label.textContent = countdown > 0 ? String(Math.ceil(countdown / 1000)) : '';
        return 'countdown';
      }
      if (elapsedMs && count < times.length) {
        times[count++] = elapsedMs;
        walked += elapsedMs / 1000;
      }
      const done = Math.min(100, Math.floor((walked / seconds) * 100));
      if (done !== percent) fill.style.width = `${(percent = done)}%`;
      return walked >= seconds ? 'done' : 'walking';
    },
    drawn(drawCalls: number, drawnTriangles: number) {
      calls = Math.max(calls, drawCalls);
      triangles = Math.max(triangles, drawnTriangles);
    },
    contextLost() {
      losses++;
    },
    finish() {
      void wake?.release();
      overlay.hidden = true;
      showResult();
    },
  };
}

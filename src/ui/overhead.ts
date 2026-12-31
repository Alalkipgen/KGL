/**
 * Health bars over heads: the Squad's in green with their names, and enemies' in red, never through a wall,
 * for those close by or already hit. Placed by transforms alone, so a frame costs no layout.
 */
import type { ScreenPoint, View } from '../render/view';
import { MAX_BOTS, type Combat } from '../sim/combat';
import type { Actor } from '../sim/sim-loop';
import { MATE_HEALTH, MAX_SQUAD } from '../sim/squad';
import { el, placer } from './dom';
import { nameOf } from './squad-hud';

/** Enemies this close to the player, metres, show their health before they are hit. */
const CLOSE = 35;
/** Seconds between looks for which enemies are in sight. */
const LOOK_EVERY = 0.1;
/** Metres over the ground a bar floats, over one standing and one crouched. */
const HEAD = 2.05;
const LOW = 1.6;

/** One pooled bar; `draw` puts it at a projected point, or hides it for one behind or off the screen. */
function createBar(kind: string) {
  const name = el('b');
  const fill = el('i');
  const node = el('div', { class: `hud-hp ${kind}` }, name, el('span', {}, fill));
  node.hidden = true;
  const place = placer(node);
  let scaled = '';
  return {
    node,
    name,
    hide() {
      if (!node.hidden) node.hidden = true;
    },
    draw({ x, y, behind }: ScreenPoint, share: number) {
      if (behind || x < 0 || x > 100 || y < 0 || y > 100) return this.hide();
      place(x, y);
      const scale = `scaleX(${Math.max(0, share).toFixed(2)})`;
      if (scale !== scaled) fill.style.transform = scaled = scale;
      if (node.hidden) node.hidden = false;
    },
  };
}

export function createOverheadBars({ project, aim }: { project: View['project']; aim: View['aim'] }) {
  const allies = Array.from({ length: MAX_SQUAD }, () => createBar('ally'));
  const enemies = Array.from({ length: MAX_BOTS }, () => createBar('enemy'));
  const element = el('div', { class: 'hud-overhead' }, ...[...allies, ...enemies].map((b) => b.node));
  /** Which enemies get a bar, decided every LOOK_EVERY. */
  const shown = new Array<boolean>(MAX_BOTS).fill(false);
  const point: ScreenPoint = { x: 0, y: 0, behind: false };
  const eye = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
  let lookIn = 0;

  function look(combat: Combat, player: Actor) {
    aim(eye);
    combat.bots.forEach((bot, i) => {
      shown[i] =
        bot.alive &&
        (bot.health < combat.fullHealth(bot) || Math.hypot(bot.x - player.x, bot.z - player.z) <= CLOSE) &&
        combat.seen(eye.x, eye.y, eye.z, bot);
    });
  }

  return {
    element,
    hide() {
      for (const bar of [...allies, ...enemies]) bar.hide();
      shown.fill(false);
      lookIn = 0;
    },
    /** Brings the bars up to date after the camera has moved; `seconds` since the last call. */
    update(combat: Combat, player: Actor, seconds: number) {
      allies.forEach((bar, i) => {
        const mate = combat.squad[i];
        if (!mate?.active || mate.down || mate.lost || mate.captive) return bar.hide();
        if (bar.name.textContent !== nameOf(mate)) bar.name.textContent = nameOf(mate);
        bar.draw(project(mate.x, mate.crouched ? LOW : HEAD, mate.z, point), mate.health / MATE_HEALTH);
      });
      if ((lookIn -= seconds) <= 0) {
        lookIn = LOOK_EVERY;
        look(combat, player);
      }
      combat.bots.forEach((bot, i) => {
        if (!shown[i] || !bot.alive) return enemies[i].hide();
        enemies[i].draw(project(bot.x, HEAD, bot.z, point), bot.health / combat.fullHealth(bot));
      });
    },
  };
}

/**
 * The Squad in the Combat HUD: a chip for each squadmate with its name, health and DOWN count, a pulsing
 * REVIVE marker over each one DOWN, urgent over the one a story cannot lose, and the REVIVE button while one
 * is in reach. By a story's cell door, the same button holds OPEN CELL.
 */
import { CHARACTERS } from '../render/characters';
import type { ScreenPoint, View } from '../render/view';
import { EVENT, type CombatEvent } from '../sim/events';
import { MATE_HEALTH, MAX_SQUAD, REVIVE_SECONDS, type Mate } from '../sim/squad';
import { el, placer } from './dom';
import { strings } from './strings';

/** Where a REVIVE marker may sit, in percent of the screen, so it stays seen when its mate is not. */
const EDGE = { left: 6, right: 94, top: 18, bottom: 72 };
/** A marker for a mate behind within this many radians of straight back slides in from the side. */
const BACK = 0.3;

export const nameOf = (mate: Mate) => CHARACTERS.find((c) => c.id === mate.id)!.name;
const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

export interface SquadHudControls {
  addRevive: (button: HTMLElement) => void;
  project: (x: number, y: number, z: number, out: ScreenPoint) => ScreenPoint;
  aim: View['aim'];
}

export function createSquadHud({ addRevive, project, aim }: SquadHudControls) {
  const chips = Array.from({ length: MAX_SQUAD }, () => {
    const name = el('b');
    const state = el('small');
    const fill = el('i');
    return { chip: el('div', { class: 'hud-mate' }, name, state, fill), name, state, fill };
  });
  const list = el('div', { class: 'hud-squad' }, ...chips.map((c) => c.chip));
  list.setAttribute('aria-label', strings.squad);
  const markers = Array.from({ length: MAX_SQUAD }, () => {
    const count = el('span');
    const title = el('b', { text: strings.revive.toUpperCase() });
    const marker = el('div', { class: 'hud-down' }, title, el('i'), count);
    marker.hidden = true;
    return { marker, title, count, place: placer(marker) };
  });
  const label = el('span');
  const held = el('i');
  const button = el('button', { class: 'hud-revive' }, held, label);
  button.hidden = true;
  addRevive(button);
  const point: ScreenPoint = { x: 0, y: 0, behind: false };
  const look = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };

  /**
   * Puts a marker over `mate`, or at the screen's edge toward it: a mate behind the camera at the side to
   * turn to, gliding to the bottom middle as it nears straight back.
   */
  function mark(mate: Mate, place: (x: number, y: number) => void) {
    project(mate.x, 0.9, mate.z, point);
    if (!point.behind) return place(clamp(point.x, EDGE.left, EDGE.right), clamp(point.y, EDGE.top, EDGE.bottom));
    aim(look);
    const tx = mate.x - look.x;
    const tz = mate.z - look.z;
    // Right of straight ahead is positive, as for the objective's arrow.
    const bearing = Math.atan2(tz * look.dx - tx * look.dz, tx * look.dx + tz * look.dz);
    const side = bearing < 0 ? EDGE.left : EDGE.right;
    const away = Math.PI - Math.abs(bearing);
    const x = away < BACK ? 50 + (side - 50) * (away / BACK) : side;
    place(x, clamp(50 - Math.cos(bearing) * 32, EDGE.top, EDGE.bottom));
  }

  /** Writes text only when it changes, so a quiet frame costs no layout. */
  const write = (node: HTMLElement, value: string) => {
    if (node.textContent !== value) node.textContent = value;
  };
  /** The REVIVE button's label as last read out. */
  let spoken = '';

  function hide() {
    list.hidden = button.hidden = true;
    for (const { marker } of markers) marker.hidden = true;
  }

  return {
    elements: [list, ...markers.map((m) => m.marker), button],
    hide,
    /** The feed line a Squad event is worth, if any. */
    line(e: CombatEvent, mates: readonly Mate[]): string | undefined {
      const news: Partial<Record<number, string>> = {
        [EVENT.down]: strings.mateDown,
        [EVENT.revived]: strings.mateRevived,
        [EVENT.bledOut]: strings.mateBledOut,
        [EVENT.joined]: strings.mateJoined,
      };
      const said = news[e.type];
      return said && mates[e.value] ? `${nameOf(mates[e.value])} ${said}` : undefined;
    },
    /**
     * `lock` is how far the cell is opened while by its door, 0 to 1, or -1 away from it; `covered` while the
     * Tactical Map is up or once the fight is over, when no marker shows.
     */
    update(mates: readonly Mate[], revivable: number, lock = -1, covered = false) {
      let shown = false;
      for (let i = 0; i < MAX_SQUAD; i++) {
        const mate = mates[i];
        const { chip, name, state, fill } = chips[i];
        const { marker, title, count, place } = markers[i];
        chip.hidden = !mate.active;
        const down = mate.active && mate.down && !mate.lost;
        marker.hidden = !down || covered;
        if (!mate.active) continue;
        shown = true;
        const left = Math.ceil(mate.bleed);
        write(name, nameOf(mate));
        write(state, mate.lost ? strings.outTag : mate.down ? `${strings.downTag} ${left}` : '');
        chip.classList.toggle('down', down);
        chip.classList.toggle('lost', mate.lost);
        fill.style.transform = `scaleX(${(mate.down ? 0 : mate.health / MATE_HEALTH).toFixed(2)})`;
        if (!down) continue;
        // Should this one bleed out, the story is lost.
        const vital = mate.limit > 0;
        write(title, vital ? `${strings.revive.toUpperCase()} ${nameOf(mate)}` : strings.revive.toUpperCase());
        marker.classList.toggle('urgent', vital);
        write(count, `${left}s`);
        if (!covered) mark(mate, place);
      }
      list.hidden = !shown;
      const mate = mates[revivable];
      button.hidden = !mate && lock < 0;
      if (button.hidden) return;
      const says = mate ? `${strings.holdRevive} · ${nameOf(mate)}` : strings.openCell;
      write(label, mate ? says : strings.holdOpenCell);
      if (says !== spoken) button.setAttribute('aria-label', (spoken = says));
      held.style.transform = `scaleX(${(mate ? mate.revive / REVIVE_SECONDS : lock).toFixed(2)})`;
    },
  };
}

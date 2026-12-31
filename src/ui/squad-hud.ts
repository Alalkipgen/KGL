/**
 * The Squad in the Combat HUD: a chip for each squadmate with its name, health and DOWN count, a pulsing
 * REVIVE marker over each one DOWN, and the REVIVE button while one is in reach.
 */
import { CHARACTERS } from '../render/characters';
import type { ScreenPoint } from '../render/view';
import { EVENT, type CombatEvent } from '../sim/events';
import { MATE_HEALTH, MAX_SQUAD, REVIVE_SECONDS, type Mate } from '../sim/squad';
import { el } from './dom';
import { strings } from './strings';

/** Where a REVIVE marker may sit, in percent of the screen, so it stays seen when its mate is not. */
const EDGE = { left: 6, right: 94, top: 18, bottom: 72 };

const nameOf = (mate: Mate) => CHARACTERS.find((c) => c.id === mate.id)!.name;
const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

export interface SquadHudControls {
  addRevive: (button: HTMLElement) => void;
  project: (x: number, y: number, z: number, out: ScreenPoint) => ScreenPoint;
}

export function createSquadHud({ addRevive, project }: SquadHudControls) {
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
    const marker = el('div', { class: 'hud-down' }, el('b', { text: strings.revive.toUpperCase() }), el('i'), count);
    marker.hidden = true;
    return { marker, count };
  });
  const label = el('span');
  const held = el('i');
  const button = el('button', { class: 'hud-revive' }, held, label);
  button.hidden = true;
  addRevive(button);
  const point: ScreenPoint = { x: 0, y: 0, behind: false };

  /** Writes text only when it changes, so a quiet frame costs no layout. */
  const write = (node: HTMLElement, value: string) => {
    if (node.textContent !== value) node.textContent = value;
  };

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
    update(mates: readonly Mate[], revivable: number) {
      let shown = false;
      for (let i = 0; i < MAX_SQUAD; i++) {
        const mate = mates[i];
        const { chip, name, state, fill } = chips[i];
        const { marker, count } = markers[i];
        chip.hidden = !mate.active;
        const down = mate.active && mate.down && !mate.lost;
        marker.hidden = !down;
        if (!mate.active) continue;
        shown = true;
        const left = Math.ceil(mate.bleed);
        write(name, nameOf(mate));
        write(state, mate.lost ? strings.outTag : mate.down ? `${strings.downTag} ${left}` : '');
        chip.classList.toggle('down', down);
        chip.classList.toggle('lost', mate.lost);
        fill.style.transform = `scaleX(${(mate.down ? 0 : mate.health / MATE_HEALTH).toFixed(2)})`;
        if (!down) continue;
        write(count, `${left}s`);
        project(mate.x, 0.9, mate.z, point);
        marker.style.left = `${clamp(point.x, EDGE.left, EDGE.right).toFixed(1)}%`;
        marker.style.top = `${clamp(point.y, EDGE.top, EDGE.bottom).toFixed(1)}%`;
      }
      list.hidden = !shown;
      const mate = mates[revivable];
      button.hidden = !mate;
      if (!mate) return;
      write(label, `${strings.holdRevive} · ${nameOf(mate)}`);
      held.style.transform = `scaleX(${(mate.revive / REVIVE_SECONDS).toFixed(2)})`;
    },
  };
}

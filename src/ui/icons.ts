/**
 * Our own button and Weapon pictures, drawn as inline SVG in the style phone shooters use: round
 * buttons with a white picture, and a side view of each Weapon. Path data stays inside d="…".
 */
import { el } from './dom';

const SVG = 'xmlns="http://www.w3.org/2000/svg" aria-hidden="true"';
const line = (body: string) =>
  `<svg ${SVG} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const gun = (body: string) => `<svg ${SVG} viewBox="0 0 64 24" fill="currentColor">${body}</svg>`;
const solid = 'fill="currentColor"';
/** A soldier leaning out to the left of a wall; the right one is its mirror image. */
const peek = `<circle cx="7.5" cy="5.5" r="2.7" ${solid} stroke="none"/><path d="M9 9.5 13.5 15" stroke-width="3.8"/><path d="M13.5 15l-1 7M13.5 15l1.8 7" stroke-width="2.6"/><path d="M10 11 4.5 12.5 3 9" stroke-width="2"/><path d="M18.5 2v20" stroke-width="3.2"/><path d="M5.5 18H1.5M3.5 16l-2 2 2 2" stroke-width="1.6"/>`;

export const ICON = {
  // A sight crosshair with corner marks, the usual aim button.
  scope: line(
    `<circle cx="12" cy="12" r="6.5"/><path d="M12 2.5V9M12 15v6.5M2.5 12H9M15 12h6.5"/><circle cx="12" cy="12" r="1.3" ${solid}/><path d="M2 2h3.6L2 5.6zM22 2h-3.6L22 5.6zM2 22v-3.6L5.6 22zM22 22h-3.6l3.6-3.6z" ${solid} stroke="none"/>`,
  ),
  // A rifle cartridge flying up and to the right.
  fire: line(
    `<g transform="rotate(45 12 12)" stroke="none"><path d="M9.4 21.6h5.2V23H9.4zM10 20.6h4v1h-4zM9.3 10.5h5.4v10.1H9.3zM9.3 10.5l1.2-1.9h3l1.2 1.9zM10.5 7h3v1.6h-3z" ${solid}/><path d="M10.5 7c0-2.6.6-4.6 1.5-6 .9 1.4 1.5 3.4 1.5 6z" fill="#e3a062"/></g>`,
  ),
  // Three rounds inside a turning arrow.
  reload: line(
    `<path d="M20.6 9.5A9 9 0 1 0 21 13"/><path d="M21.5 4.5v5.2h-5.2"/><path d="M7.4 16.5v-6q0-2 1-3 1 1 1 3v6zM11 16.5v-6q0-2 1-3 1 1 1 3v6zM14.6 16.5v-6q0-2 1-3 1 1 1 3v6z" ${solid} stroke="none"/>`,
  ),
  // A soldier on one knee, aiming to the left.
  crouch: line(
    `<circle cx="13.5" cy="4" r="2.6" ${solid} stroke="none"/><path d="M14 8.5l.5 6" stroke-width="3.6"/><path d="M14 9.5l-4.5 2" stroke-width="2.4"/><path d="M14.5 14.5 8 14v7H5.5M14.5 14.5 16 21h5" stroke-width="2.8"/><path d="M1.5 9.5h13l3 1.5" stroke-width="1.8"/>`,
  ),
  // A soldier lying flat with the rifle forward.
  prone: line(
    `<circle cx="10" cy="11" r="2.5" ${solid} stroke="none"/><path d="M11.5 14.5 16 16.5" stroke-width="3.6"/><path d="M16 16.5l6.5 1.5M16 16.5l5 3" stroke-width="2.6"/><path d="M12 15.5l-3.5 3.5H6" stroke-width="2.2"/><path d="M1 16h9l2-2" stroke-width="1.8"/>`,
  ),
  peekLeft: line(peek),
  settings: line(
    `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 0 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 0 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 0 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 0 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>`,
  ),
  info: line(`<circle cx="12" cy="12" r="9.5"/><path d="M12 16v-4.5"/><circle cx="12" cy="8" r="0.8" ${solid}/>`),
  chevron: line(`<path d="m9 6 6 6-6 6"/>`),
  // Corners pointing out to go full screen, and in to leave it.
  fullscreen: line(`<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>`),
  exitFullscreen: line(`<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>`),
  peekRight: line(`<g transform="matrix(-1 0 0 1 24 0)">${peek}</g>`),
  jump: line(
    `<circle cx="14.5" cy="3.8" r="2.5" ${solid} stroke="none"/><path d="M13.2 8 11 13" stroke-width="3.6"/><path d="M11 13l5 2-1.5 5.5M11 13l-4 3.5-5 .5" stroke-width="2.8"/><path d="M13 9l4 2 3.5-2M13 9 8.5 8" stroke-width="2"/>`,
  ),
  Frag: line(
    `<ellipse cx="11" cy="15" rx="6.5" ry="7.5" ${solid}/><path d="M8.5 5h5v3h-5z" ${solid}/><path d="M13.5 5.5h4l1.5 7"/><circle cx="6.5" cy="4.5" r="2"/><path d="M5 13h12M5 17h12M11 8v14" stroke="#222" stroke-width="1"/>`,
  ),
  Molotov: line(
    `<path d="M10 10h4v2.5l2 2.5v7H8v-7l2-2.5z" ${solid}/><path d="M12 10V7.5"/><path d="M12 7.5C9 6 11.5 3.5 12 1c1 2 4.5 4 2 6z" ${solid} stroke="none"/>`,
  ),
  Smoke: line(
    `<path d="M8 12h8v10H8zM10 12V9h4v3" ${solid}/><circle cx="8" cy="5.5" r="2.5"/><circle cx="15" cy="4.5" r="3"/>`,
  ),
  next: line(`<path d="M5 9l7 7 7-7"/>`),
  // An open eye, the usual Free Look button.
  eye: line(
    `<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3" ${solid}/>`,
  ),
  medkit: line(
    `<path d="M5 7h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM9 7V3.5h6V7"/><path d="M12 10.5v7M8.5 14h7" stroke-width="3"/>`,
  ),
  // A curved shield wall of blocks, thrown up in front of the player.
  wall: line(`<path d="M3 21V8q9-6 18 0v13z"/><path d="M3 14.5q9-4 18 0M12 5.5v5.5M7.5 13v8M16.5 13v8"/>`),
  strike: line(
    `<path d="M12 1.5l1.7 2.5v5l8.3 5.5v2l-8.3-2.5v4.5l2.8 2.5v1.5L12 21.5l-4.5 1V21l2.8-2.5V14L2 16.5v-2L10.3 9V4z" ${solid} stroke="none"/>`,
  ),
  backpack: line(
    `<path d="M9 6V4.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 4.5V6M5 11a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M8 13.5h8V18H8zM2.8 12.5v5M21.2 12.5v5"/>`,
  ),
};

const m4 = gun(
  `<path d="M2 8h11v2h6V7h3V4h11v3h7v1h14v1h2V5h2v4h6v2h-8v2H40v1h-1l3 8h-7l-3-8h-4l-3 8h-5l2-8h-4v-2h-6l-4 3H2z"/>`,
);
const ak = gun(
  `<path d="M2 10l16-2.5V6h8V4h3v2h9V5h13v2h7V4h2v3h3v3H51v2H38v2h-1q1.5 6 6.5 9l-6.5 1.5q-6-4.5-8-10.5h-3l-2 8h-5l2-8h-3v-1L2 18z"/>`,
);

/** Side views, muzzle to the right, by Weapon name. */
export const GUN_ICON: Record<string, string> = {
  Knife: gun(`<path d="M8 10h17V6h3v3h24l9 3-9 4H28v2h-3v-4H8z"/>`),
  Pistol: gun(`<path d="M16 5h32v6h-2v2H34l-1 3h-5l-3 7h-9l4-10h-4z"/>`),
  Magnum: gun(`<path d="M15 9l3-3h3l2 1h9v1h26v4H34v3h-9l-1 1-3 8h-8l5-10-4-1z"/>`),
  SMG: gun(`<path d="M3 8h13V6h30v3h10v3H46v2H34v10h-6V14h-4l-2 8h-6l2-8h-2v-2H9v5H3z"/>`),
  Shotgun: gun(`<path d="M2 11l14-3h14V7h32v3H47v1h3v4H36v-1h-8l-3 2h-5l-5 2-13 2z"/>`),
  M4: m4,
  MK416: m4,
  AK: ak,
  'Type 81': ak,
  G3: gun(`<path d="M2 8h14v1h6V5h4v4h26V5h3v4h8v2h-8v4H40v-1h-2v8h-8v-8h-3l-2 8h-5l1-9H12l-10 4z"/>`),
  LMG: gun(
    `<path d="M2 8h14V6h18V3h14v2h-2v4h2V8h13v4H51l5 11h-2l-5-11-5 11h-2l5-11v-1H40v4h-1v8H26v-8h-2l-2 8h-5l1-8h-2v1H2z"/>`,
  ),
  Sniper: gun(
    `<path d="M2 9l18-1V7h6V6h-3v1h-5V1h5v1h18V1h5v6h-5V6h-3v1h-1v2h19V8h6v5h-6v-1H54l-2 9h-2l1-9H36v2h-3v5h-6v-5h-2l-3 7h-5l2-8h-5l-4 5H2z"/>`,
  ),
  RPG: gun(
    `<path d="M2 7l9 3h9V8h18v2h9V7h7q8 1 10 5-2 4-10 5h-7v-3h-7v7h-4v-7h-8v8h-4v-8h-3l-2-.2L2 17z"/>`,
  ),
  Mortar: gun(`<path d="M15 19 42 2l4 5-22 13 3 1v2H8v-2h6zM38 9l9 14h-4l-7-11zM36 11l-5 12h-4l6-11z"/>`),
};

/** An element showing `markup`, one of the pictures above. */
export function picture(markup: string, className = 'hud-icon') {
  const node = el('span', { class: className });
  node.innerHTML = markup;
  return node;
}

/** Weapons, throwables, Bot kinds and difficulties of Wave Survival: plain numbers, tuned in one place. */

export interface Weapon {
  name: string;
  kind: 'melee' | 'bullet' | 'rocket' | 'mortar';
  /** Health taken by one bullet or pellet, or at the centre of a blast. */
  damage: number;
  /** Seconds between shots while Fire is held. */
  interval: number;
  magazine: number;
  /** Spare rounds refilled each wave; bullets never run out. */
  reserve: number;
  reload: number;
  /** Cone of a shot from the hip, radians. */
  spread: number;
  range: number;
  /** Upward kick per shot, radians. */
  recoil: number;
  /** Blast radius of an explosive, metres. */
  blast: number;
  /** Bullets per shot. */
  pellets: number;
  /** Magnification when aiming without a Scope. */
  zoom: number;
  /** The strongest of SIGHTS it takes, −1 for none, and the one it starts with. */
  mount: number;
  sight: number;
  /** A bolt-action: it fires by itself only through its Scope, which steadies it completely. */
  bolt: boolean;
}

/** The Scopes, weakest first. The first two magnify so little that the Weapon stays in view. */
export const SIGHTS = [
  { name: 'Red Dot', label: 'Dot', zoom: 1.15 },
  { name: 'Holo', label: 'Holo', zoom: 1.15 },
  { name: '2×', label: '2×', zoom: 2 },
  { name: '3×', label: '3×', zoom: 3 },
  { name: '4×', label: '4×', zoom: 4 },
  { name: '6×', label: '6×', zoom: 6 },
  { name: '8×', label: '8×', zoom: 8 },
] as const;

const gun = {
  kind: 'bullet',
  reserve: Infinity,
  blast: 0,
  pellets: 1,
  zoom: 1,
  mount: 6,
  sight: 0,
  bolt: false,
} as const;

// prettier-ignore
export const WEAPONS: readonly Weapon[] = [
  { ...gun, kind: 'melee', name: 'Knife', damage: 90, interval: 0.5, magazine: 1, reload: 0, spread: 0, range: 2.4, recoil: 0, mount: -1, sight: -1 },
  { ...gun, name: 'Pistol', damage: 30, interval: 0.24, magazine: 12, reload: 1.1, spread: 0.012, range: 70, recoil: 0.008, mount: 1 },
  { ...gun, name: 'Magnum', damage: 75, interval: 0.55, magazine: 6, reload: 1.9, spread: 0.01, range: 90, recoil: 0.022, mount: 1 },
  { ...gun, name: 'SMG', damage: 18, interval: 0.065, magazine: 32, reload: 1.6, spread: 0.032, range: 60, recoil: 0.0025, mount: 4 },
  { ...gun, name: 'Shotgun', damage: 17, interval: 0.85, magazine: 6, reload: 2.4, spread: 0.065, range: 40, recoil: 0.025, pellets: 8, mount: 1 },
  { ...gun, name: 'M4', damage: 23, interval: 0.09, magazine: 30, reload: 1.9, spread: 0.02, range: 140, recoil: 0.004, sight: 3 },
  { ...gun, name: 'MK416', damage: 27, interval: 0.1, magazine: 30, reload: 2.2, spread: 0.013, range: 170, recoil: 0.0035, sight: 4 },
  { ...gun, name: 'AK', damage: 35, interval: 0.11, magazine: 30, reload: 2.4, spread: 0.028, range: 140, recoil: 0.007, sight: 2 },
  { ...gun, name: 'Type 81', damage: 33, interval: 0.095, magazine: 30, reload: 2.3, spread: 0.024, range: 150, recoil: 0.0055, sight: 1 },
  { ...gun, name: 'G3', damage: 46, interval: 0.14, magazine: 20, reload: 2.6, spread: 0.016, range: 220, recoil: 0.012, sight: 4 },
  { ...gun, name: 'LMG', damage: 26, interval: 0.095, magazine: 100, reload: 4.2, spread: 0.032, range: 150, recoil: 0.004, sight: 2 },
  { ...gun, name: 'Sniper', damage: 140, interval: 1.2, magazine: 5, reload: 3, spread: 0.035, range: 300, recoil: 0.035, sight: 6, bolt: true },
  { ...gun, name: 'RPG', kind: 'rocket', damage: 230, interval: 0.5, magazine: 1, reserve: 3, reload: 2.8, spread: 0, range: 200, recoil: 0.03, blast: 6, mount: -1, sight: -1, zoom: 1.3 },
  { ...gun, name: 'Mortar', kind: 'mortar', damage: 200, interval: 0.5, magazine: 1, reserve: 4, reload: 3.5, spread: 0, range: 150, recoil: 0.015, blast: 9, mount: -1, sight: -1 },
];

const slot = (name: string) => WEAPONS.findIndex((w) => w.name === name);
export const WEAPON = {
  knife: slot('Knife'),
  pistol: slot('Pistol'),
  m4: slot('M4'),
  rpg: slot('RPG'),
  mortar: slot('Mortar'),
};

/** Frag, Molotov and smoke, in the order the throw button cycles. */
export const THROWS = [
  { name: 'Frag', carried: 3, fuse: 2.2 },
  { name: 'Molotov', carried: 2, fuse: 4 },
  { name: 'Smoke', carried: 2, fuse: 1.6 },
] as const;
export const THROW_SPEED = 17;
export const FRAG = { damage: 170, blast: 7 };
export const FIRE = { radius: 3.5, seconds: 7, perSecond: 45 };
export const SMOKE = { radius: 5, seconds: 12 };
export const WALL = { carried: 3, width: 2.8, height: 1.95, seconds: 25, health: 450, ahead: 1.6 };
export const MEDKIT = { carried: 2, heal: 60, seconds: 2.5 };
export const ARMOR = { most: 50, pickup: 25, share: 0.6 };
/** Kills for a UAV sweep, and for an airstrike. */
export const STREAK = { uav: 5, uavSeconds: 20, strike: 12 };
export const AIRSTRIKE = { shells: 7, damage: 180, blast: 7, scatter: 9 };
/** The enemy's airstrike: seconds of warning, then shells falling around where the player stood. */
export const RAID = { warning: 4, shells: 6, damage: 70, blast: 7, scatter: 14 };
export const HEADSHOT = 2;

export interface BotKind {
  name: string;
  health: number;
  speed: number;
  damage: number;
  interval: number;
  accuracy: number;
  /** Distance it likes to fight from, and how far it can see. */
  keep: number;
  sight: number;
}

/** Multipliers on the difficulty. */
// prettier-ignore
export const BOT_KINDS: readonly BotKind[] = [
  { name: 'Rifle', health: 1, speed: 1, damage: 1, interval: 1, accuracy: 1, keep: 14, sight: 55 },
  { name: 'Rusher', health: 0.6, speed: 1.45, damage: 1.2, interval: 0.8, accuracy: 0.8, keep: 4, sight: 45 },
  { name: 'Heavy', health: 2.6, speed: 0.72, damage: 1.2, interval: 0.55, accuracy: 0.7, keep: 16, sight: 50 },
  { name: 'Marksman', health: 0.8, speed: 0.85, damage: 2.4, interval: 2.6, accuracy: 1.25, keep: 40, sight: 110 },
];

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface Level {
  /** Bots in the first wave, and how many more each wave after it. */
  bots: number;
  more: number;
  /** Bots alive at once. */
  alive: number;
  health: number;
  damage: number;
  /** Seconds between one bot's shots. */
  interval: number;
  /** Chance that a shot hits at 10 m; it falls with distance. */
  accuracy: number;
  /** Seconds a bot needs after first seeing the player. */
  reaction: number;
  speed: number;
  /** Cone in which the player's shots bend onto a bot, radians. */
  assist: number;
  /** Health back per second, once nothing has hit for `calm` seconds. */
  regen: number;
  calm: number;
  /** Seconds between enemy airstrikes, and the first wave that has them. */
  raid: number;
  raidFrom: number;
  /** Chance that a fallen bot drops a pickup, 0.45 unless a story sets it. */
  drops?: number;
  /** In a story, as many as this keep up their fire at once, and the rest wait their turn. */
  volley?: number;
}

// prettier-ignore
export const LEVELS: Record<Difficulty, Level> = {
  easy: { bots: 8, more: 3, alive: 10, health: 60, damage: 4, interval: 1.3, accuracy: 0.35, reaction: 1.3, speed: 2.6, assist: 0.07, regen: 8, calm: 4, raid: 75, raidFrom: 4 },
  normal: { bots: 10, more: 4, alive: 14, health: 100, damage: 7, interval: 0.95, accuracy: 0.48, reaction: 0.85, speed: 3.1, assist: 0.045, regen: 4, calm: 6, raid: 55, raidFrom: 3 },
  hard: { bots: 12, more: 5, alive: 20, health: 125, damage: 10, interval: 0.7, accuracy: 0.62, reaction: 0.45, speed: 3.7, assist: 0.02, regen: 0, calm: 0, raid: 38, raidFrom: 2 },
};

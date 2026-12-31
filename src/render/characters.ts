/** The character models of HD 3D: which file each Playable Character and Bot Variant uses. */
import type { BotVariant } from '../sim/combat';

/** Files under this folder of the HD Pack may be missing: the soldier stands in for them. */
export const CHARACTER_ROOT = 'models/characters/';

/** The Playable Characters, as Character Select offers them; the first is the default. */
export const CHARACTERS = [
  { id: 'john', name: 'John', file: `${CHARACTER_ROOT}John.glb` },
  { id: 'peter', name: 'Peter', file: `${CHARACTER_ROOT}Peter.glb` },
  { id: 'samuel', name: 'Samuel', file: `${CHARACTER_ROOT}Samuel.glb` },
  { id: 'dedee', name: 'DeDee', file: `${CHARACTER_ROOT}DeDee.glb` },
] as const;
export type CharacterId = (typeof CHARACTERS)[number]['id'];

export const BOT_FILES: Record<BotVariant, string> = {
  sac: `${CHARACTER_ROOT}BotA.glb`,
  pla: `${CHARACTER_ROOT}BotB.glb`,
  nscn: `${CHARACTER_ROOT}BotC.glb`,
};

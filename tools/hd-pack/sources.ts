/** The pinned CC0 sources of the HD Pack, fetched or unpacked once and checked against their SHA-256. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

export const OUT = 'public/hd-pack/v1';
const CACHE = join(tmpdir(), 'kgl-hd-sources');
const AGENT = 'KGL-HD-Pack-Builder (+https://github.com/Alalkipgen/KGL)';

export interface Source {
  name: string;
  page: string;
  /** Tried in order. */
  urls?: string[];
  /** Beside this builder, as base64, gzipped first when it ends in `.gz.base64`. */
  file?: string;
  sha256: string;
}
export type ModelName =
  | 'pickup' | 'car' | 'motorcycle' | 'stand' | 'drum' | 'sandbags' | 'crate'
  | 'tree' | 'shade' | 'palm' | 'banana' | 'bamboo'
  | 'pistol' | 'magnum' | 'smg' | 'shotgun' | 'm4' | 'ak' | 'type81' | 'lmg' | 'sniper' | 'rpg' | 'knife';
interface Sources {
  character: Source;
  models: Record<ModelName, Source>;
  textures: Record<string, { asset: string; sha256: string }>;
  /** SHA-256 of each character kept beside this builder, by file name. */
  characters: Record<string, string>;
  /** SHA-256 of each Weapon and throwable model kept beside this builder, by path. */
  weapons: Record<string, string>;
  /** SHA-256 of each prop, vehicle, house and tree model kept beside this builder. */
  props: Record<string, string>;
}

export const sources = JSON.parse(readFileSync('tools/hd-pack/sources.json', 'utf8')) as Sources;
export const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

/** A few tries, naming this builder, since asset hosts may turn an unnamed client away. */
async function download(url: string): Promise<Uint8Array> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { headers: { 'user-agent': AGENT } });
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
    }
  }
}

function stored(file: string): Uint8Array {
  const data = Buffer.from(readFileSync(new URL(file, import.meta.url), 'utf8'), 'base64');
  return file.endsWith('.gz.base64') ? gunzipSync(data) : data;
}

/** The source named `name`, from its stored copy or the first URL that serves it, refused unless it matches. */
export async function pinned({ urls = [], file, sha256 }: Pick<Source, 'urls' | 'file' | 'sha256'>, name: string) {
  mkdirSync(CACHE, { recursive: true });
  const path = join(CACHE, name);
  if (existsSync(path) && hash(readFileSync(path)) === sha256) return path;
  const tried = file ? [async () => stored(file)] : urls.map((url) => () => download(url));
  let failure: unknown = new Error(`${name} has no source`);
  for (const from of tried) {
    try {
      const data = await from();
      if (hash(data) !== sha256) throw new Error(`${name} has SHA-256 ${hash(data)}, not ${sha256}`);
      writeFileSync(path, data);
      return path;
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

export const model = (name: ModelName) => pinned(sources.models[name], `${name}.glb`);

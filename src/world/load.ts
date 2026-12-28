/** Loads the packs that `packs.json` describes, in the browser or in Node. */
import { FORMAT_VERSION } from './format.ts';
import { WorldPackError, parseWorldPack, type WorldData } from './world-pack.ts';

export interface PackManifest {
  format: number;
  rawManifestSha256: string;
  packs: Record<string, { bytes: number; sha256: string }>;
}

async function request(base: string, file: string, get: typeof fetch) {
  const response = await get(`${base}packs/${file}`);
  if (!response.ok) throw new WorldPackError(`${file}: HTTP ${response.status}`);
  return response;
}

/** The bytes of one pack, checked against the length `packs.json` lists. */
export async function loadPack(base: string, file: string, get: typeof fetch = fetch): Promise<ArrayBuffer> {
  const manifest = (await (await request(base, 'packs.json', get)).json()) as PackManifest;
  const entry = manifest.packs?.[file];
  if (manifest.format !== FORMAT_VERSION || !entry) {
    throw new WorldPackError(`packs.json does not describe a ${file} this build reads`);
  }
  const buffer = await (await request(base, file, get)).arrayBuffer();
  if (buffer.byteLength !== entry.bytes) {
    throw new WorldPackError(`${file} is ${buffer.byteLength} bytes, not ${entry.bytes}`);
  }
  return buffer;
}

export async function loadWorldPack(base: string, get: typeof fetch = fetch): Promise<WorldData> {
  return parseWorldPack(await loadPack(base, 'world-pack.bin', get));
}

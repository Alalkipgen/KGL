/** Loads the World Pack that `packs.json` describes, in the browser or in Node. */
import { FORMAT_VERSION } from './format.ts';
import { WorldPackError, parseWorldPack, type WorldData } from './world-pack.ts';

export interface PackManifest {
  format: number;
  rawManifestSha256: string;
  packs: Record<string, { bytes: number; sha256: string }>;
}

export async function loadWorldPack(base: string, get: typeof fetch = fetch): Promise<WorldData> {
  const request = async (file: string) => {
    const response = await get(`${base}packs/${file}`);
    if (!response.ok) throw new WorldPackError(`${file}: HTTP ${response.status}`);
    return response;
  };
  const manifest = (await (await request('packs.json')).json()) as PackManifest;
  const entry = manifest.packs?.['world-pack.bin'];
  if (manifest.format !== FORMAT_VERSION || !entry) {
    throw new WorldPackError('packs.json does not describe a World Pack this build reads');
  }
  const buffer = await (await request('world-pack.bin')).arrayBuffer();
  if (buffer.byteLength !== entry.bytes) {
    throw new WorldPackError(`world-pack.bin is ${buffer.byteLength} bytes, not ${entry.bytes}`);
  }
  return parseWorldPack(buffer);
}

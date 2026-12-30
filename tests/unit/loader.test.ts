import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Basis transcoder', () => {
  it.each(['basis_transcoder.js', 'basis_transcoder.wasm'])("ships three's own %s", (file) => {
    const shipped = readFileSync(`public/basis/${file}`);
    expect(shipped.equals(readFileSync(`node_modules/three/examples/jsm/libs/basis/${file}`))).toBe(true);
  });
});

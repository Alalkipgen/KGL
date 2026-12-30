import { describe, expect, it } from 'vitest';
import { CELL, ROWS } from '../../src/render/leaves.ts';
import { buildTemplates } from '../../src/render/props.ts';
import { ATLAS_HEIGHT, ATLAS_WIDTH, SIGN, signUv } from '../../src/render/signs.ts';
import { streetModels } from '../../src/render/street.ts';
import { PROP, SHOP_NAMES, SHOP_SIGN_WIDTHS } from '../../src/world/format.ts';
import { shopNames, SIGN_SPACING } from '../../tools/map-builder/street.ts';

describe('shop signs', () => {
  it('give every name its own board inside the atlas', () => {
    expect(SIGN.shops).toHaveLength(SHOP_NAMES);
    expect(new Set(SIGN.shops.map((s) => s.text)).size).toBe(SHOP_NAMES);
    const boards = [SIGN.gate, SIGN.welcome, ...SIGN.shops];
    for (const [i, a] of boards.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x + a.w).toBeLessThanOrEqual(ATLAS_WIDTH);
      expect(a.y).toBeGreaterThanOrEqual(256);
      expect(a.y + a.h).toBeLessThanOrEqual(ATLAS_HEIGHT);
      for (const b of boards.slice(i + 1)) {
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      }
      for (const share of signUv(a)) expect(share).toBeGreaterThan(0);
      for (const share of signUv(a)) expect(share).toBeLessThan(1);
    }
    expect(SIGN.shops.at(-1)!.y + SIGN.shops.at(-1)!.h).toBeLessThanOrEqual(1014);
  });

  it('leave every leaf in the cells it was cut from', () => {
    expect([ATLAS_WIDTH, ATLAS_HEIGHT, ROWS]).toEqual([512, 1024, 8]);
    // The banana leaf, the last cell, is in the second row: texels 128 to 256.
    const banana = buildTemplates()[PROP.banana];
    const v = banana.uvs.filter((_, i) => i % 2 === 1 && banana.uvs[i - 1] > 0);
    expect(v.length).toBeGreaterThan(0);
    const row = Math.floor(CELL.banana / 4);
    expect(Math.min(...v)).toBeGreaterThanOrEqual((row * 128) / ATLAS_HEIGHT);
    expect(Math.max(...v)).toBeLessThanOrEqual(((row + 1) * 128) / ATLAS_HEIGHT);
  });

  it('carry the name and width in one byte, above or below an awning', () => {
    const models = streetModels();
    for (const [kind, height] of [
      [PROP.shopSign, 2.62],
      [PROP.shopSignHigh, 2.98],
    ]) {
      for (let name = 0; name < SHOP_NAMES; name++) {
        for (let size = 0; size < SHOP_SIGN_WIDTHS.length; size++) {
          const variant = name * 4 + size;
          expect(variant).toBeLessThanOrEqual(255);
          const { positions, uvs } = models(kind, variant);
          const ys = positions.filter((_, i) => i % 3 === 1);
          const zs = positions.filter((_, i) => i % 3 === 2);
          expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(height);
          expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(SHOP_SIGN_WIDTHS[size]);
          const [u0, v0] = signUv(SIGN.shops[name]);
          expect([uvs[0], uvs[1]]).toEqual([u0, v0]);
        }
      }
    }
  });

  it('never repeat a name within 45 metres while another is free', () => {
    expect(SIGN_SPACING).toBe(45);
    const name = shopNames();
    // Every sign asks for the same name, packed far closer than the spacing.
    const given = Array.from({ length: SHOP_NAMES }, (_, i) => name(i * 0.5, 0, 7));
    expect(new Set(given).size).toBe(SHOP_NAMES);
    expect(given[0]).toBe(7);
    // With all taken nearby, the one whose sign is farthest away comes again.
    expect(name(22, 0, 3)).toBe(7);
    // Far enough off, the name asked for is free again.
    expect(name(500, 0, 7)).toBe(7);
  });
});

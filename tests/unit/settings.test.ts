import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSettings } from '../../src/ui/settings.ts';

const keep = (kept?: object) =>
  vi.stubGlobal('localStorage', { getItem: () => (kept ? JSON.stringify(kept) : null), setItem: () => {} });

describe('Graphics Mode setting', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is HD 3D on a first visit', () => {
    keep();
    expect(loadSettings().graphics).toBe('hd');
  });

  it('moves to HD 3D where Classic was only the old default', () => {
    keep({ graphics: 'classic' });
    expect(loadSettings().graphics).toBe('hd');
  });

  it('keeps Classic when the player picked it', () => {
    keep({ graphics: 'classic', graphicsChosen: true });
    expect(loadSettings().graphics).toBe('classic');
  });
});

describe('Character setting', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is John until another is picked', () => {
    keep();
    expect(loadSettings().character).toBe('john');
  });

  it('keeps the one picked', () => {
    keep({ character: 'samuel' });
    expect(loadSettings().character).toBe('samuel');
  });

  it('ignores a name it does not know', () => {
    keep({ character: 'nobody' });
    expect(loadSettings().character).toBe('john');
  });
});

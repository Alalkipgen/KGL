import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSettings, save } from '../../src/ui/settings.ts';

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

  it('saves DeDee when picked, and brings her back on the next open', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    });
    const settings = loadSettings();
    settings.character = 'dedee';
    save(settings);
    expect(loadSettings().character).toBe('dedee');
  });

  it('ignores a name it does not know', () => {
    keep({ character: 'nobody' });
    expect(loadSettings().character).toBe('john');
  });

  it('never keeps DeDee as the one who takes over while she is captive', () => {
    keep({ character: 'dedee', spare: 'peter' });
    expect(loadSettings().spare).toBe('peter');
    keep({ character: 'dedee', spare: 'dedee' });
    expect(loadSettings().spare).toBe('john');
  });
});

describe('aiming settings', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leave Auto Fire off and Aim Assist on for a new player', () => {
    keep();
    expect(loadSettings()).toMatchObject({ autoFire: false, aimAssist: true });
  });

  it('keep what the player chose', () => {
    keep({ autoFire: true, aimAssist: false });
    expect(loadSettings()).toMatchObject({ autoFire: true, aimAssist: false });
    keep({ autoFire: false, aimAssist: true });
    expect(loadSettings()).toMatchObject({ autoFire: false, aimAssist: true });
  });
});

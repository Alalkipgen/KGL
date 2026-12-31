/**
 * Combat sounds, synthesised with WebAudio so nothing has to be downloaded. A tap unlocks it; it sleeps
 * while the page is hidden. Sounds further away are quieter and lean to their side.
 */
import { EVENT, type CombatEvent } from '../sim/events';
import { WEAPONS } from '../sim/weapons';

/** Sounds playing at once; further ones are dropped. */
const VOICES = 24;
/** Metres at which a distant sound has faded away. */
const HEARING = 140;
/** A level at or below this is silence: the envelope starts here, and cannot ramp to zero. */
const SILENT = 0.0001;

interface Listener {
  x: number;
  z: number;
  yaw: number;
}

export function createAudio() {
  let context: AudioContext | undefined;
  let master: GainNode | undefined;
  let noise: AudioBuffer | undefined;
  let on = true;
  let voices = 0;
  const last = new Map<number, number>();

  function open(): AudioContext | undefined {
    if (context || typeof AudioContext === 'undefined') return context;
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0.55;
    master.connect(context.destination);
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return context;
  }

  /**
   * A gain that rises at once and dies away over `seconds`, panned, into the master. Its nodes are added to
   * `nodes`, to be let go once the sound is done.
   */
  function envelope(level: number, at: number, seconds: number, pan: number, nodes: AudioNode[]): GainNode {
    const gain = context!.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    nodes.push(gain);
    if (pan) {
      const panner = context!.createStereoPanner();
      panner.pan.value = pan;
      gain.connect(panner).connect(master!);
      nodes.push(panner);
    } else gain.connect(master!);
    return gain;
  }

  function play(source: AudioScheduledSourceNode, at: number, seconds: number, nodes: AudioNode[]) {
    voices++;
    source.onended = () => {
      voices--;
      source.disconnect();
      for (const node of nodes) node.disconnect();
    };
    source.start(at);
    source.stop(at + seconds);
  }

  /** Filtered noise: shots, blasts, swooshes and hisses. */
  function burst(
    level: number,
    seconds: number,
    type: BiquadFilterType,
    frequency: number,
    pan = 0,
    delay = 0,
    sweep = frequency / 3,
  ) {
    if (!(level > SILENT) || voices >= VOICES) return;
    const at = context!.currentTime + delay;
    const source = context!.createBufferSource();
    source.buffer = noise!;
    source.loop = true;
    source.loopStart = Math.random() * 0.5;
    const filter = context!.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(frequency, at);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, sweep), at + seconds);
    const nodes: AudioNode[] = [filter];
    source.connect(filter).connect(envelope(level, at, seconds, pan, nodes));
    play(source, at, seconds, nodes);
  }

  function tone(
    level: number,
    seconds: number,
    type: OscillatorType,
    from: number,
    to: number,
    pan = 0,
    delay = 0,
  ) {
    if (!(level > SILENT) || voices >= VOICES) return;
    const at = context!.currentTime + delay;
    const source = context!.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(from, at);
    source.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + seconds);
    const nodes: AudioNode[] = [];
    source.connect(envelope(level, at, seconds, pan, nodes));
    play(source, at, seconds, nodes);
  }

  /** The gun's report: heavier weapons are lower, louder and longer. */
  function report(index: number, level: number, pan: number) {
    const weapon = WEAPONS[index];
    if (weapon.kind === 'rocket') {
      burst(level, 0.7, 'bandpass', 900, pan, 0, 300);
      return tone(level * 0.6, 0.25, 'sine', 120, 40, pan);
    }
    if (weapon.kind === 'mortar') {
      tone(level, 0.3, 'sine', 180, 45, pan);
      return burst(level * 0.5, 0.25, 'lowpass', 600, pan);
    }
    const heavy = Math.min(1, weapon.damage / 80);
    const length = 0.09 + heavy * 0.22 + (weapon.pellets > 1 ? 0.15 : 0);
    burst(level, length, 'lowpass', 5200 - heavy * 3000, pan);
    tone(level * 0.7, length * 0.6, 'triangle', 240 - heavy * 120, 55, pan);
  }

  return {
    /** Call inside a tap: browsers only start sound then. */
    unlock() {
      if (on) void open()?.resume();
    },
    pause() {
      void context?.suspend();
    },
    setEnabled(enabled: boolean) {
      on = enabled;
      if (!on) void context?.suspend();
    },
    event(e: CombatEvent, ear: Listener) {
      if (!on || !context || context.state !== 'running') return;
      const dx = e.x - ear.x;
      const dz = e.z - ear.z;
      const away = Math.hypot(dx, dz);
      const near = Math.max(0, 1 - away / HEARING) ** 2;
      // Right of the listener, whose right is (cos yaw, −sin yaw).
      const pan = away > 1 ? ((dx * Math.cos(ear.yaw) - dz * Math.sin(ear.yaw)) / away) * 0.8 : 0;
      // The same kind of sound at most every few milliseconds.
      const now = context.currentTime;
      if (e.type !== EVENT.shot && now - (last.get(e.type) ?? -1) < 0.04) return;
      last.set(e.type, now);
      switch (e.type) {
        case EVENT.shot:
          // Shotgun pellets share one report.
          if (now - (last.get(-1) ?? -1) < 0.03) return;
          last.set(-1, now);
          return report(e.value, 0.45, 0);
        case EVENT.enemyShot:
          if (near > 0.01) {
            burst(0.3 * near, 0.14, 'lowpass', 2600, pan);
            tone(0.16 * near, 0.08, 'triangle', 200, 60, pan);
          }
          return;
        case EVENT.allyShot:
          if (near > 0.01) {
            burst(0.22 * near, 0.12, 'lowpass', 3400, pan);
            tone(0.12 * near, 0.07, 'triangle', 230, 70, pan);
          }
          return;
        case EVENT.down:
          tone(0.3, 0.35, 'sine', 330, 140, pan);
          return tone(0.25, 0.4, 'sine', 300, 110, pan, 0.3);
        case EVENT.revived:
          tone(0.2, 0.2, 'sine', 520, 780);
          return tone(0.18, 0.3, 'sine', 780, 1040, 0, 0.15);
        case EVENT.bledOut:
          return tone(0.3, 0.9, 'sawtooth', 180, 60, pan);
        case EVENT.joined:
          tone(0.2, 0.15, 'square', 600, 600);
          return tone(0.2, 0.2, 'square', 900, 900, 0, 0.12);
        case EVENT.hit:
          return tone(0.2, 0.05, 'square', 1700, 1400);
        case EVENT.headshot:
          tone(0.22, 0.05, 'square', 2200, 2000);
          return tone(0.2, 0.08, 'square', 2900, 2600, 0, 0.05);
        case EVENT.kill:
          // A squadmate's kill is not the player's.
          if (e.value === 2) return;
          return tone(0.25, 0.22, 'triangle', 880, 440, 0, 0.03);
        case EVENT.hurt:
          return tone(0.5, 0.2, 'sine', 140, 50, pan);
        case EVENT.explosion:
          burst(0.95 * near + 0.05, 1.1, 'lowpass', 1400, pan, away / 340, 90);
          return tone(0.8 * near, 0.6, 'sine', 90, 30, pan, away / 340);
        case EVENT.reload:
          burst(0.25, 0.05, 'highpass', 2500, 0, 0.05);
          burst(0.3, 0.06, 'highpass', 1800, 0, WEAPONS[e.value].reload * 0.6);
          return burst(0.35, 0.07, 'highpass', 1200, 0, WEAPONS[e.value].reload * 0.9);
        case EVENT.empty:
          return burst(0.2, 0.04, 'highpass', 3000);
        case EVENT.swing:
          return burst(0.3, 0.18, 'bandpass', 1800, 0, 0, 500);
        case EVENT.throw:
          return burst(0.25, 0.3, 'bandpass', 700, 0, 0, 1600);
        case EVENT.pickup:
          return tone(0.25, 0.14, 'sine', 600, 1200);
        case EVENT.heal:
          tone(0.18, 0.4, 'sine', 520, 520);
          return tone(0.16, 0.5, 'sine', 780, 780, 0, 0.18);
        case EVENT.wall:
          burst(0.35, 0.3, 'bandpass', 2200, 0, 0, 900);
          return tone(0.2, 0.25, 'triangle', 400, 160);
        case EVENT.smoke:
          return burst(0.35 * near + 0.05, 1.4, 'highpass', 2400, pan, 0, 1200);
        case EVENT.burn:
          burst(0.5 * near + 0.05, 1.6, 'bandpass', 900, pan, 0, 500);
          return burst(0.25 * near, 0.5, 'highpass', 3000, pan);
        case EVENT.wave:
        case EVENT.objective:
          tone(0.25, 0.35, 'sawtooth', 220, 220);
          return tone(0.25, 0.6, 'sawtooth', 330, 330, 0, 0.3);
        case EVENT.cleared:
        case EVENT.won:
          for (let i = 0; i < 4; i++) tone(0.2, 0.3, 'triangle', [523, 659, 784, 1047][i], 520, 0, i * 0.12);
          return;
        case EVENT.over:
          for (let i = 0; i < 3; i++) tone(0.25, 0.6, 'triangle', [392, 311, 233][i], 200, 0, i * 0.28);
          return;
        case EVENT.uav:
        case EVENT.strikeReady:
          for (let i = 0; i < 3; i++) tone(0.18, 0.09, 'square', 1200 + i * 300, 1200 + i * 300, 0, i * 0.11);
          return;
        case EVENT.incoming:
          // An air-raid siren rising and falling for the length of the warning.
          for (let i = 0; i < e.value; i++) {
            tone(0.22, 0.55, 'sawtooth', 450, 900, 0, i);
            tone(0.22, 0.5, 'sawtooth', 900, 450, 0, i + 0.5);
          }
          return burst(0.4, 3, 'bandpass', 500, 0, e.value - 1.5, 1600);
      }
    },
  };
}

export type Audio = ReturnType<typeof createAudio>;

/**
 * Painted signs, drawn with the phone's own Burmese font below the leaves in the atlas: the market gate's
 * name, the town's welcome sign and the names of real Tamu shops. Without a canvas they stay plain boards.
 */
export const ATLAS_WIDTH = 512;
export const ATLAS_HEIGHT = 1024;

export interface SignSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  back: string;
  ink: string;
}

/** Board and lettering colours as painted on Myanmar shop fronts, each pair far apart in lightness. */
const PAINT = {
  red: ['#b3261e', '#fff4d6'],
  crimson: ['#a31621', '#ffd54a'],
  maroon: ['#6e1423', '#ffd86b'],
  gold: ['#e6b93a', '#5a0f0f'],
  orange: ['#e8782a', '#2b1406'],
  brown: ['#5e3418', '#ffe7ad'],
  cream: ['#f3e8c8', '#5a2a0c'],
  white: ['#f4f2ea', '#b3261e'],
  mint: ['#f2f0e8', '#14612f'],
  paper: ['#f4f4f0', '#153a8a'],
  green: ['#1f6b43', '#fff8e0'],
  teal: ['#0f6466', '#ffffff'],
  blue: ['#1f4e9c', '#ffffff'],
  sky: ['#1565c0', '#ffe44d'],
  navy: ['#14213d', '#ffcf4a'],
  purple: ['#4b2373', '#ffffff'],
  pink: ['#f6c4d8', '#6b1040'],
  black: ['#1b1b1b', '#ffd23a'],
  night: ['#161616', '#ff8fc4'],
} as const;

/** In the order of the sign's name number; the owner lists them. */
const SHOPS: readonly (readonly [string, keyof typeof PAINT])[] = [
  ['တမူးမြို့မစျေး', 'green'],
  ['နန်းဖာလုံ ဈေး', 'maroon'],
  ['Sweet tea shop', 'brown'],
  ['ပန်းသတင်း ကဖေး', 'pink'],
  ['Htun Star Cafe', 'black'],
  ['အာရုဏ်သစ် ကဖေး', 'orange'],
  ['Tea Empire', 'cream'],
  ['Jasmine-2 Restaurant', 'mint'],
  ['ရေကမ္ဘာ', 'sky'],
  ['Shwe Eain Mat', 'gold'],
  ['Tamu', 'navy'],
  ['Paradise', 'teal'],
  ['Lamataw Restaurant', 'red'],
  ['ဇွဲမာန်', 'white'],
  ['Phone Station mobile', 'blue'],
  ['FAMOUS - Mobile', 'crimson'],
  ['Ye Htut Phone Shop', 'paper'],
  ['CHAMPION', 'black'],
  ['Zeyar Tun Mobile', 'green'],
  ['ဘာဘူ ဆန်ဆိုင်', 'cream'],
  ['Ko Aung Naing Store', 'navy'],
  ['မစမ်း ကုန်စုံဆိုင်', 'red'],
  ['UU Kam Mung & Daw Htwe Store', 'mint'],
  ['ဦးအာရ်ဂျွန်း ကုန်စုံဆိုင်', 'blue'],
  ['နဒီဦး စတိုး', 'purple'],
  ['nu nu wai', 'pink'],
  ['Kaung Htet Tar', 'teal'],
  ['SHWE LUCK MOE', 'maroon'],
  ['ဦးချစ်ဝင်း', 'paper'],
  ['Superfashion shop', 'night'],
  ['Galaxy Fashion', 'navy'],
  ['ကိုရာမူး (အထည်ဆိုင်)', 'purple'],
  ['Tourist', 'orange'],
  ['နီလာဝင်း ရွှေဆိုင်', 'crimson'],
  ['Shwe Linn Yone', 'gold'],
  ['အောင်ရွှေဆိုင်', 'maroon'],
  ['ရွှေညီကို', 'red'],
  ['မြတ်အကယ်ဒမီ ရွှေဆိုင်', 'gold'],
  ['SMK Electronic', 'white'],
  ['HeinZayar Second House', 'brown'],
  ['Sangpi', 'sky'],
];

/** Shop boards in two columns below the welcome sign. */
const BOARD = { width: 256, height: 30, top: 384 };

export const SIGN = {
  gate: { x: 0, y: 256, w: 512, h: 64, text: 'မြို့နယ်စည်ပင်သာယာဈေး တမူးမြို့', back: '#1f6b43', ink: '#fff3c4' },
  welcome: { x: 0, y: 320, w: 512, h: 64, text: 'တမူးမြို့ မှ လှိုက်လှဲစွာကြိုဆိုပါ၏', back: '#146c3c', ink: '#ffe27a' },
  /** By name number. */
  shops: SHOPS.map(
    ([text, paint], i): SignSlot => ({
      x: (i % 2) * BOARD.width,
      y: BOARD.top + Math.floor(i / 2) * BOARD.height,
      w: BOARD.width,
      h: BOARD.height,
      text,
      back: PAINT[paint][0],
      ink: PAINT[paint][1],
    }),
  ),
} satisfies { gate: SignSlot; welcome: SignSlot; shops: SignSlot[] };

/** u0, v0 (top left) and u1, v1 of a slot, half a texel in. */
export function signUv({ x, y, w, h }: SignSlot): [number, number, number, number] {
  return [(x + 1) / ATLAS_WIDTH, (y + 1) / ATLAS_HEIGHT, (x + w - 1) / ATLAS_WIDTH, (y + h - 1) / ATLAS_HEIGHT];
}

const slots = (): SignSlot[] => [SIGN.gate, SIGN.welcome, ...SIGN.shops];

/** The atlas colours are linear, so canvas pixels are converted on the way in. */
const toLinear = (byte: number) => {
  const c = byte / 255;
  return Math.round(255 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
};

function paint({ w, h, text, back, ink }: SignSlot): Uint8ClampedArray | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const context = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.fillStyle = back;
  context.fillRect(0, 0, w, h);
  context.strokeStyle = ink;
  context.lineWidth = h / 20;
  context.strokeRect(h / 10, h / 10, w - h / 5, h - h / 5);
  context.fillStyle = ink;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const font = (size: number) => `bold ${size}px "Noto Sans Myanmar", "Padauk", "Myanmar Text", sans-serif`;
  let size = Math.round(h * 0.55);
  context.font = font(size);
  const wide = context.measureText(text).width;
  if (wide > w - h / 2) size = Math.floor((size * (w - h / 2)) / wide);
  context.font = font(size);
  context.fillText(text, w / 2, h / 2 + 1);
  return context.getImageData(0, 0, w, h).data;
}

/** Writes every sign into the RGBA atlas, opaque. */
export function drawSigns(data: Uint8Array) {
  for (const slot of slots()) {
    const pixels = paint(slot);
    const flat = parseInt(slot.back.slice(1), 16);
    for (let y = 0; y < slot.h; y++) {
      for (let x = 0; x < slot.w; x++) {
        const from = (y * slot.w + x) * 4;
        const rgb = pixels
          ? [pixels[from], pixels[from + 1], pixels[from + 2]]
          : [flat >> 16, (flat >> 8) & 255, flat & 255];
        const at = ((slot.y + y) * ATLAS_WIDTH + slot.x + x) * 4;
        data.set([toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2]), 255], at);
      }
    }
  }
}

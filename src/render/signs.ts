/**
 * Painted signs, drawn with the phone's own Burmese font into the lower half of the atlas: the market
 * gate's name, the town's welcome sign and fictional shop names. Without a canvas they stay plain boards.
 */
export const ATLAS_WIDTH = 512;
export const ATLAS_HEIGHT = 512;

export interface SignSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  back: string;
  ink: string;
}

const shop = (i: number, text: string, back: string, ink: string): SignSlot => ({
  x: (i % 2) * 256,
  y: 384 + Math.floor(i / 2) * 32,
  w: 256,
  h: 32,
  text,
  back,
  ink,
});

export const SIGN = {
  gate: { x: 0, y: 256, w: 512, h: 64, text: 'မြို့နယ်စည်ပင်သာယာဈေး တမူးမြို့', back: '#1f6b43', ink: '#fff3c4' },
  welcome: { x: 0, y: 320, w: 512, h: 64, text: 'တမူးမြို့ မှ လှိုက်လှဲစွာကြိုဆိုပါ၏', back: '#146c3c', ink: '#ffe27a' },
  /** In the order of SHOP_NAMES; none is a real business. */
  shops: [
    shop(0, 'ရွှေစင် ကုန်စုံဆိုင်', '#b3261e', '#fff4d6'),
    shop(1, 'မေတ္တာ ဆေးဆိုင်', '#f2f0e8', '#1e6b3a'),
    shop(2, 'ပန်းခရေ လက်ဖက်ရည်', '#6b3f1f', '#ffe7ad'),
    shop(3, 'နွေဦး ဖုန်းဆိုင်', '#1f4e9c', '#ffffff'),
    shop(4, 'သီတာ အထည်ဆိုင်', '#8a2f6b', '#ffe9f4'),
    shop(5, 'အောင်ဇေယျ စက်ပြင်', '#222222', '#ffd23a'),
    shop(6, 'HILL VIEW CAFE', '#e6c34a', '#3a2412'),
    shop(7, 'ချမ်းမြေ့ ထမင်းဆိုင်', '#2e7d4f', '#fffbe8'),
  ],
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

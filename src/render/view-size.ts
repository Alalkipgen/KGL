/** Pixel Cap: the render size stays near one megapixel on any screen. */
export const PIXEL_BUDGET = 1_000_000;
export const HORIZONTAL_FOV = 95;

export function pixelRatio(cssWidth: number, cssHeight: number, devicePixelRatio: number): number {
  return Math.min(devicePixelRatio, Math.sqrt(PIXEL_BUDGET / (cssWidth * cssHeight)));
}

/** How much wider the ground in view gets as the camera looks up or down, for culling by direction. */
export const pitchSpread = (pitch: number) => 1 / Math.max(0.4, Math.cos(pitch));

/** Vertical FOV in degrees that keeps the horizontal FOV fixed at this aspect ratio. */
export function verticalFov(aspect: number, horizontalFov = HORIZONTAL_FOV): number {
  const half = Math.tan((horizontalFov * Math.PI) / 360) / aspect;
  return (2 * Math.atan(half) * 180) / Math.PI;
}

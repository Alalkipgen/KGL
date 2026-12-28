/** Floating Joystick: a radial dead zone, linear beyond it, and Edge Sprint at the rim. */
export const STICK_RADIUS = 60;
const DEAD_ZONE = 0.12;
const SPRINT_ON = 0.9;
const SPRINT_OFF = 0.8;
/** Edge Sprint needs a push within 45° of forward. */
const AHEAD = Math.cos(Math.PI / 4);

export interface Stick {
  right: number;
  forward: number;
  sprint: boolean;
}

/** Writes what a thumb (dx, dy) screen pixels from where it landed asks for; y grows downwards. */
export function readStick(dx: number, dy: number, out: Stick): Stick {
  const length = Math.hypot(dx, dy);
  const reach = Math.min(1, length / STICK_RADIUS);
  if (reach <= DEAD_ZONE) {
    out.right = out.forward = 0;
    out.sprint = false;
    return out;
  }
  const size = (reach - DEAD_ZONE) / (1 - DEAD_ZONE);
  out.right = (dx / length) * size;
  out.forward = (-dy / length) * size;
  out.sprint = -dy / length >= AHEAD && reach >= (out.sprint ? SPRINT_OFF : SPRINT_ON);
  return out;
}

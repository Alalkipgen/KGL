/**
 * The corner map: the Ground Raster around the player, north up, with what Wave Survival shows on it. The
 * story's objective and the Waypoint Pin beyond its reach show as arrows on its rim. A tap opens the
 * Tactical Map.
 */
import { CORE_HALF } from '../geo/areas';
import type { Bot, Combat } from '../sim/combat';
import type { Actor } from '../sim/sim-loop';
import { CAPTURE_RADIUS, FLAG } from '../world/tamu-outpost';
import { held } from './map-view';
import type { Pin } from './tactical-map';
import type { Objective } from './waypoint';

/** CSS pixels across, and metres from the player to the edge. */
const SIZE = 112;
const REACH = 75;
const SCALE = SIZE / (2 * REACH);
/** How far from the middle an arrow to something beyond the edge sits. */
const RIM = SIZE / 2 - 8;

/** Enemies the player knows of: seen or firing, all during a UAV sweep, and when only a few are left. */
export function eachSpotted(combat: Combat, show: (bot: Bot) => void) {
  const all = combat.state.uav > 0 || combat.botsLeft() <= 3;
  for (const bot of combat.bots) if (bot.alive && (all || bot.visible || bot.flash > 0)) show(bot);
}

/** The player's arrow at (x, y), turned to the heading: yaw 0 is north, positive turns west. */
export function heading(paint: CanvasRenderingContext2D, x: number, y: number, yaw: number, size: number) {
  paint.save();
  paint.translate(x, y);
  paint.rotate(-yaw);
  paint.scale(size, size);
  paint.fillStyle = '#fff';
  paint.strokeStyle = '#000';
  paint.lineWidth = 1;
  paint.beginPath();
  paint.moveTo(0, -7);
  paint.lineTo(5, 5);
  paint.lineTo(0, 2);
  paint.lineTo(-5, 5);
  paint.closePath();
  paint.fill();
  paint.stroke();
  paint.restore();
}

export function createMinimap() {
  const canvas = document.createElement('canvas');
  canvas.className = 'hud-map';
  canvas.width = canvas.height = SIZE * 2;
  const paint = canvas.getContext('2d')!;
  paint.scale(2, 2);
  let ground: CanvasImageSource | undefined;
  let groundWidth = 0;

  function ring(x: number, z: number, player: Actor, radius: number, colour: string) {
    paint.strokeStyle = colour;
    paint.lineWidth = 1.5;
    paint.beginPath();
    paint.arc(SIZE / 2 + (x - player.x) * SCALE, SIZE / 2 + (z - player.z) * SCALE, radius, 0, Math.PI * 2);
    paint.stroke();
  }

  function dot(x: number, z: number, player: Actor, radius: number, colour: string) {
    const px = SIZE / 2 + (x - player.x) * SCALE;
    const py = SIZE / 2 + (z - player.z) * SCALE;
    if (px < 0 || py < 0 || px > SIZE || py > SIZE) return;
    paint.fillStyle = colour;
    paint.beginPath();
    paint.arc(px, py, radius, 0, Math.PI * 2);
    paint.fill();
  }

  /** A mark for a spot, or an arrow on the rim toward it when it is out of reach. */
  function mark(x: number, z: number, player: Actor, colour: string, edge: string) {
    const dx = (x - player.x) * SCALE;
    const dy = (z - player.z) * SCALE;
    const at = held(dx, dy, Math.hypot(x - player.x, z - player.z) > REACH ? RIM : Infinity);
    paint.save();
    paint.translate(SIZE / 2 + at.x, SIZE / 2 + at.y);
    paint.fillStyle = colour;
    paint.strokeStyle = edge;
    paint.lineWidth = 1.5;
    paint.beginPath();
    if (at.out) {
      paint.rotate(Math.atan2(dx, -dy));
      paint.moveTo(0, -7);
      paint.lineTo(5.5, 4);
      paint.lineTo(-5.5, 4);
    } else {
      paint.moveTo(0, -5.5);
      paint.lineTo(5.5, 0);
      paint.lineTo(0, 5.5);
      paint.lineTo(-5.5, 0);
    }
    paint.closePath();
    paint.fill();
    paint.stroke();
    paint.restore();
  }

  return {
    canvas,
    setGround(image: CanvasImageSource & { width: number }) {
      ground = image;
      groundWidth = image.width;
    },
    draw(combat: Combat, player: Actor, pin: Pin | null, objective: Objective | null) {
      paint.fillStyle = '#6f7766';
      paint.fillRect(0, 0, SIZE, SIZE);
      if (ground) {
        const metre = groundWidth / (2 * CORE_HALF);
        const span = 2 * REACH * metre;
        const sx = (player.x + CORE_HALF - REACH) * metre;
        const sy = (player.z + CORE_HALF - REACH) * metre;
        paint.drawImage(ground, sx, sy, span, span, 0, 0, SIZE, SIZE);
      }
      const { state } = combat;
      const { mission } = combat;
      if (mission?.story === 'outpost') {
        // The Capture Ring round the flagpole, red while enemies stand in it.
        ring(FLAG.x, FLAG.z, player, CAPTURE_RADIUS * SCALE, mission.contested ? '#ff4a32' : '#f09c3c');
      } else if (mission) {
        // DeDee's cell, then the Extraction Zone.
        ring(mission.x, mission.z, player, 4, mission.phase === 'escort' ? '#5ee06a' : '#f09c3c');
      }
      for (const p of combat.pickups) if (p.active) dot(p.x, p.z, player, 2.5, '#8fe36a');
      for (const mate of combat.squad) {
        if (!mate.active || mate.lost) continue;
        dot(mate.x, mate.z, player, mate.down ? 4 : 3, mate.down ? '#ffb020' : '#58b8ff');
      }
      eachSpotted(combat, (bot) => dot(bot.x, bot.z, player, 3, '#ff4a32'));
      if (state.raid.warning > 0) {
        paint.strokeStyle = '#ff3020';
        paint.lineWidth = 2;
        paint.beginPath();
        const px = SIZE / 2 + (state.raid.x - player.x) * SCALE;
        const py = SIZE / 2 + (state.raid.z - player.z) * SCALE;
        paint.arc(px, py, 12 * SCALE, 0, Math.PI * 2);
        paint.stroke();
      }
      if (pin) mark(pin.x, pin.z, player, '#ff4fd8', '#fff');
      if (objective) mark(objective.x, objective.z, player, '#ffc23c', '#2f7bff');
      heading(paint, SIZE / 2, SIZE / 2, player.yaw, 1);
    },
  };
}

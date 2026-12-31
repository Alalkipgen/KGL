import { describe, expect, test } from 'vitest';
import type { MissionStatus } from '../../src/sim/combat';
import { objectiveOf, placeMark, type Mark, type Objective } from '../../src/ui/waypoint';

const mission = (story: MissionStatus['story'], phase: MissionStatus['phase']): MissionStatus => ({
  story,
  phase,
  x: 12,
  z: -34,
  progress: 0,
  contested: false,
  holding: false,
  seconds: 0,
});

describe('the objective waypoint', () => {
  test('names each step of both stories at the spot the story marks', () => {
    const out: Objective = { x: 0, y: 0, z: 0, label: '' };
    const names = (story: MissionStatus['story'], phases: MissionStatus['phase'][]) =>
      phases.map((phase) => objectiveOf(mission(story, phase), out)!.label);
    expect(names('outpost', ['breach', 'hold', 'capture'])).toEqual([
      'BREACH CHECKPOINT',
      'CLEAR YARD',
      'CAPTURE FLAG',
    ]);
    expect(names('rescue', ['breach', 'unlock', 'escort'])).toEqual([
      'RESCUE DeDee',
      'OPEN CELL',
      'EXTRACTION PICKUP',
    ]);
    expect(out).toMatchObject({ x: 12, z: -34 });
    expect(objectiveOf(null, out)).toBeNull();
  });

  test('sits over a spot in view, and points from the edge to one out of it', () => {
    const out: Mark = { x: 0, y: 0, arrow: null };
    expect(placeMark({ x: 40, y: 30, behind: false }, -0.2, out)).toEqual({
      x: 40,
      y: 30,
      arrow: null,
    });
    // High on the screen, it stays under the status lines.
    expect(placeMark({ x: 50, y: 6, behind: false }, 0, out)).toEqual({
      x: 50,
      y: 20,
      arrow: null,
    });

    // Off to the right, behind on the left, and straight behind.
    expect(placeMark({ x: 140, y: 50, behind: false }, Math.PI / 2, out)).toMatchObject({
      x: 78,
      arrow: Math.PI / 2,
    });
    placeMark({ x: 0, y: 100, behind: true }, -2.4, out);
    expect(out.x).toBeLessThan(35);
    expect(out.y).toBe(64);
    placeMark({ x: 100, y: 100, behind: true }, Math.PI, out);
    expect(out.x).toBeCloseTo(50);
    expect(out.y).toBe(64);
  });

  test('points up or down the screen to a spot above or below the view', () => {
    const out: Mark = { x: 0, y: 0, arrow: null };
    // Looking at the ground, the spot is over the top edge; looking at the sky, under the bottom one.
    expect(placeMark({ x: 50, y: -30, behind: false }, 0, out).arrow).toBeCloseTo(0);
    expect(out.y).toBeCloseTo(22);
    expect(placeMark({ x: 50, y: 130, behind: false }, 0, out).arrow).toBeCloseTo(Math.PI);
    expect(out.y).toBe(64);
    // Off the middle on a wide screen, the arrow keeps the angle seen in pixels.
    expect(placeMark({ x: 70, y: -30, behind: false }, 0, out, 2).arrow).toBeCloseTo(Math.atan2(40, 80));
    // Behind, the compass still leads.
    expect(placeMark({ x: 50, y: 130, behind: true }, 3, out).arrow).toBe(3);
  });
});

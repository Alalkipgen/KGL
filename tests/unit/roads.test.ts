import { describe, expect, it } from 'vitest';
import { buildRoadGraph, clipToSquare, markBlocked, roadWays } from '../../tools/map-builder/roads.ts';
import { box, footprint, osmWay, worldOf } from './support.ts';

describe('roadWays', () => {
  it('maps highway values to the six classes and skips the rest', () => {
    const values = [
      'trunk',
      'secondary_link',
      'tertiary',
      'unclassified',
      'service',
      'track',
      'construction',
    ];
    const ways = roadWays(
      values.map((highway, i) =>
        osmWay(
          i + 1,
          [
            [0, i],
            [10, i],
          ],
          { highway },
        ),
      ),
    );
    expect(ways.map((w) => w.roadClass)).toEqual([
      'primary',
      'secondary',
      'tertiary',
      'residential',
      'service',
      'path',
    ]);
  });
});

describe('clipToSquare', () => {
  it('returns the part inside', () => {
    expect(clipToSquare([-20, 0], [20, 0], 10)).toEqual([0.25, 0.75]);
    expect(clipToSquare([0, 0], [5, 0], 10)).toEqual([0, 1]);
    expect(clipToSquare([20, 0], [30, 0], 10)).toBeNull();
    expect(clipToSquare([0, 11], [5, 11], 10)).toBeNull();
  });
});

describe('buildRoadGraph', () => {
  it('joins ways at shared nodes, splits long segments and clips at the Core', () => {
    const graph = buildRoadGraph(
      roadWays([
        osmWay(
          1,
          [
            [-60, 0],
            [0, 0],
            [60, 0],
          ],
          { highway: 'residential' },
          [1, 2, 3],
        ),
        osmWay(
          2,
          [
            [0, 0],
            [0, 40],
          ],
          { highway: 'path' },
          [2, 4],
        ),
        osmWay(
          3,
          [
            [900, 100],
            [1100, 100],
          ],
          { highway: 'primary' },
          [5, 6],
        ),
      ]),
    );
    expect(graph.edges.every((e) => e.length <= 25 + 1e-9)).toBe(true);
    const junction = graph.nodes.findIndex((n) => n.x === 0 && n.z === 0);
    expect(graph.edges.filter((e) => e.a === junction || e.b === junction)).toHaveLength(3);
    expect(Math.max(...graph.nodes.map((n) => n.x))).toBeCloseTo(999);
    expect(new Set(graph.nodes.map((n) => n.id)).size).toBe(graph.nodes.length);
  });

  it('marks edges without 0.6 m clearance', () => {
    const { query } = worldOf([footprint(box(10, 0.5, 14, 5))]);
    const graph = buildRoadGraph(
      roadWays([
        osmWay(
          1,
          [
            [0, 0],
            [20, 0],
            [40, 0],
          ],
          { highway: 'service' },
        ),
      ]),
    );
    markBlocked(graph, query.isBlocked);
    expect(graph.edges.map((e) => e.blocked)).toEqual([true, false]);
  });
});

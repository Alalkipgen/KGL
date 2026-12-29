/** Raw Map Data and Landmark Overrides to a World Pack, in a fixed, deterministic order. */
import { lonLatToXZ } from '../../src/geo/projection.ts';
import { ROAD_CLASSES } from '../../src/world/format.ts';
import type { WorldData } from '../../src/world/world-pack.ts';
import { createWorldQuery } from '../../src/world/world-query.ts';
import { alignmentCheck, osmReferences, type Alignment, type Reference } from './align.ts';
import { buildCollisionRings, ringArrays, type CollisionStats, type Ring } from './collision.ts';
import { prepareFootprints, shiftFootprint, type Footprint, type FootprintStats } from './footprints.ts';
import { buildGrid } from './grid.ts';
import { applyLandmarks, type AppliedLandmark, type Feature, type LandmarkOverride } from './landmarks.ts';
import { neutralSitePlaces, type NeutralSite } from './neutral-sites.ts';
import { flagNeutral, nearNeutral, osmPlaces, type NeutralMatch, type Place } from './places.ts';
import type { OsmElement } from './raw.ts';
import { placeProps, trunksOf, type Prop } from './props.ts';
import { placeStreet } from './street.ts';
import { buildRoadGraph, markBlocked, roadWays, type RoadGraph, type RoadWay } from './roads.ts';
import { blockedCells, placeSpawns, walkableRegions } from './spawns.ts';
import { buildWater, type Water } from './water.ts';
import { encodeWorldPack } from './write.ts';

export interface BuildInput {
  osm: readonly OsmElement[];
  footprints: readonly [number, number][][];
}

export interface Build {
  bytes: Uint8Array<ArrayBuffer>;
  world: WorldData;
  footprints: Footprint[];
  footprintStats: FootprintStats;
  alignment: Alignment;
  references: Reference[];
  ways: RoadWay[];
  water: Water;
  rings: Ring[];
  collision: CollisionStats;
  graph: RoadGraph;
  places: Place[];
  neutral: NeutralMatch[];
  landmarks: AppliedLandmark[];
  spawnsPerSquare: number[];
  walkable: { regions: number; share: number };
  props: Prop[];
}

export function buildWorld(
  input: BuildInput,
  overrides: readonly LandmarkOverride[],
  neutralSites: readonly NeutralSite[] = [],
  features: readonly Feature[] = [],
): Build {
  const ways = roadWays(input.osm);
  const prepared = prepareFootprints(input.footprints);
  const alignment = alignmentCheck(
    prepared.footprints.map((f) => f.ring),
    ways,
  );
  const footprints = prepared.footprints.map((f) =>
    shiftFootprint(f, alignment.applied.x, alignment.applied.z),
  );
  const places = [...osmPlaces(input.osm), ...neutralSitePlaces(neutralSites)];
  const landmarks = applyLandmarks(footprints, overrides, places);
  const neutral = flagNeutral(footprints, places);
  const references = osmReferences(
    input.osm,
    footprints.map((f) => f.ring),
  );

  const water = buildWater(input.osm, ways);
  const { rings, stats: collision } = buildCollisionRings(footprints, water.area);
  const arrays = ringArrays(rings);
  const shell = { ...arrays, grid: buildGrid(arrays) };
  const query = createWorldQuery(shell);

  const graph = buildRoadGraph(ways);
  markBlocked(graph, query.isBlocked);
  const region = walkableRegions(blockedCells(shell));
  const { spawns, perSquare } = placeSpawns(graph, query.isBlocked, region.inLargest, (x, z) =>
    nearNeutral(x, z, footprints, places),
  );

  const plants = placeProps({
    footprints,
    ways,
    water,
    places,
    spawns,
    features: features.map(({ lon, lat }) => lonLatToXZ(lon, lat)),
  });
  const street = placeStreet({ footprints, ways, water, places, spawns, props: plants, features });
  const props = [...plants, ...street];

  const column = <T>(list: readonly T[], value: (item: T) => number) => list.map(value);
  const world: WorldData = {
    ...shell,
    roads: {
      x: Float32Array.from(column(graph.nodes, (n) => n.x)),
      z: Float32Array.from(column(graph.nodes, (n) => n.z)),
      id: Uint32Array.from(column(graph.nodes, (n) => n.id)),
      a: Uint32Array.from(column(graph.edges, (e) => e.a)),
      b: Uint32Array.from(column(graph.edges, (e) => e.b)),
      length: Float32Array.from(column(graph.edges, (e) => e.length)),
      roadClass: Uint8Array.from(column(graph.edges, (e) => ROAD_CLASSES.indexOf(e.roadClass))),
      blocked: Uint8Array.from(column(graph.edges, (e) => (e.blocked ? 1 : 0))),
    },
    trunks: trunksOf(props),
    spawns,
    buildings: footprints.map(({ id, height, x, z, neutral }) => ({ id, height, x, z, neutral })),
    sites: places.map((p) => ({ x: p.x, z: p.z, kind: p.kind, neutral: p.neutral !== null, name: p.name })),
  };
  return {
    bytes: encodeWorldPack(world),
    world,
    footprints,
    footprintStats: prepared.stats,
    alignment,
    references,
    ways,
    water,
    rings,
    collision,
    graph,
    places,
    neutral,
    landmarks,
    spawnsPerSquare: perSquare,
    walkable: { regions: region.regions, share: region.share },
    props,
  };
}

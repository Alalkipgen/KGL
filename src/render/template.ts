/** A prop model at scale 1 at the origin, merged into chunk meshes; +x is its front or the way wires run. */
export interface Template {
  positions: number[];
  /** Linear r, g, b from 0 to 1. */
  colours: number[];
  /** Foliage and painted signs are cut from the atlas; everything else keeps its baked colour. */
  codes: number[];
  /** Atlas coordinates of each vertex; zero off the atlas. */
  uvs: number[];
  indices: number[];
  /** Face normals of solid things, lit once the instance's heading is known; absent for plants. */
  normals?: number[];
}

export const empty = (): Template => ({ positions: [], colours: [], codes: [], uvs: [], indices: [] });

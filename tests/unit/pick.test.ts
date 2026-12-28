import { describe, expect, it } from 'vitest';
import { pickPage } from '../../tools/map-builder/pick.ts';
import { buildWorld } from '../../tools/map-builder/pipeline.ts';
import { box, osmWay, rawFootprint } from './support.ts';

describe('place picker', () => {
  it('writes the buildings and the names to choose from into one page', () => {
    const build = buildWorld(
      {
        footprints: [rawFootprint(box(0, 0, 12, 12))],
        osm: [
          osmWay(
            1,
            [
              [-50, 20],
              [50, 20],
            ],
            { highway: 'residential' },
          ),
        ],
      },
      [],
    );
    const page = pickPage(build, ['A </script> church']);
    const json = page.split('id="data">')[1].split('</script>')[0];
    const data = JSON.parse(json) as { buildings: { lat: number }[]; names: string[] };
    expect(data.buildings).toHaveLength(1);
    expect(data.names[0]).toBe('A </script> church');
  });
});

import assert from "node:assert/strict";

// Synthetic coordinates only. This read-only fixture exercises the database
// primitive without enabling booking, loading real zones, or modelling capacity.
export async function assertServiceZoneGeometry(client) {
  const pickZone = async (longitude, latitude) => {
    const { rows } = await client.query(
      `WITH fixture_zones (zone_id, priority, enabled, shape) AS (
         VALUES
           ('baseline',  1, true,  ST_GeomFromText('POLYGON((0 0, 2 0, 2 2, 0 2, 0 0))', 4326)),
           ('priority',  2, true,  ST_GeomFromText('POLYGON((1 1, 3 1, 3 3, 1 3, 1 1))', 4326)),
           ('same-rank', 2, true,  ST_GeomFromText('POLYGON((2 2, 4 2, 4 4, 2 4, 2 2))', 4326)),
           ('disabled',  9, false, ST_GeomFromText('POLYGON((0 0, 3 0, 3 3, 0 3, 0 0))', 4326))
       ), covered AS (
         SELECT zone_id, priority, max(priority) OVER () AS best
         FROM fixture_zones
         WHERE enabled
           AND ST_Covers(shape, ST_SetSRID(ST_MakePoint($1, $2), 4326))
       )
       SELECT CASE count(*) WHEN 0 THEN 'outside' WHEN 1 THEN 'covered'
                ELSE 'ambiguous' END AS outcome,
              CASE WHEN count(*) = 1 THEN min(zone_id) END AS zone
       FROM covered WHERE priority = best`,
      [longitude, latitude],
    );
    return rows;
  };

  for (const [label, point, outcome, zone] of [
    ["interior", [0.5, 0.5], "covered", "baseline"],
    ["edge", [0, 1], "covered", "baseline"],
    ["vertex", [0, 0], "covered", "baseline"],
    ["overlap ignores disabled priority", [1.5, 1.5], "covered", "priority"],
    ["equal priority does not select", [2.5, 2.5], "ambiguous", null],
    ["outside", [5, 5], "outside", null],
  ]) {
    assert.deepEqual(await pickZone(...point), [{ outcome, zone }], label);
  }
}

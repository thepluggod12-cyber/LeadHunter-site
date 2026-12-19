import assert from "node:assert/strict";
import { test } from "node:test";
import { containsPoint, isMapPoint, isTerritory, isValidPolygon } from "../src/app/territory-data.ts";

const square = [{ lat: 0, lon: 0 }, { lat: 0, lon: 2 }, { lat: 2, lon: 2 }, { lat: 2, lon: 0 }];

test("territories require valid, simple map polygons", () => {
  assert.equal(isValidPolygon(square), true);
  assert.equal(isTerritory({ id: "1", name: "North", points: square }), true);
  assert.equal(isTerritory({ id: "1", name: " ", points: square }), false);
  assert.equal(isValidPolygon(square.slice(0, 2)), false);
  assert.equal(isValidPolygon([square[0], square[2], square[1], square[3]]), false);
  assert.equal(isValidPolygon([{ lat: 0, lon: 179 }, { lat: 1, lon: -179 }, { lat: 2, lon: 179 }]), false);
  assert.equal(isMapPoint({ lat: 86, lon: 0 }), false);
});

test("coverage includes boundary points and excludes businesses outside the territory", () => {
  assert.equal(containsPoint(square, { lat: 1, lon: 1 }), true);
  assert.equal(containsPoint(square, { lat: 0, lon: 1 }), true);
  assert.equal(containsPoint(square, { lat: 3, lon: 1 }), false);
});

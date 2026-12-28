import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, esc, hours, monday, onePerDay, sportGroup, trend } from "../web/src/format.ts";
import { nearest } from "../web/src/charts.ts";

test("weeks start on Monday, also across the new year and clock changes", () => {
  assert.equal(monday("2026-12-28"), "2026-12-28");
  assert.equal(monday("2027-01-03T09:00:00"), "2026-12-28");
  assert.equal(addDays("2027-03-27", 2), "2027-03-29");
});
test("durations", () => {
  assert.equal(hours(59.6 * 60), "1 h 00");
  assert.equal(hours(1800), "30 min");
  assert.equal(hours(0), "–");
});
test("Garmin sports fall into the right group", () => {
  assert.deepEqual(["gravel_cycling", "indoor_cycling", "virtual_ride", "mountain_biking", "backcountry_skiing", "strength_training", "hiking", "kayaking"].map(sportGroup),
    ["bici", "bici", "bici", "bici", "sci", "forza", "piedi", "altro"]);
});
test("the weight line starts at the first value and moves more after a gap", () => {
  const near = trend([{ day: "2026-12-01", kg: 100 }, { day: "2026-12-02", kg: 90 }]);
  assert.deepEqual(near.map((v) => Math.round(v)), [100, 99]);
  assert.ok(trend([{ day: "2026-12-01", kg: 100 }, { day: "2026-12-21", kg: 90 }])[1]! < 92);
});
test("a weight typed by hand wins over Garmin's on the same day", () => {
  const a = { day: "2026-12-01", source: "garmin" }, b = { day: "2026-12-01", source: "manual" };
  assert.deepEqual(onePerDay([a, b]), [b]);
  assert.deepEqual(onePerDay([b, a]), [b]);
});
test("names from outside cannot become markup", () => assert.equal(esc(`<img "x">`), "&#60;img &#34;x&#34;&#62;"));
test("nearest point", () => assert.deepEqual([-1, 0.4, 0.6, 9].map((v) => nearest([0, 1, 2], v)), [0, 0, 1, 2]));

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  artworkPlacement, artworkZoomPercent, constrainArtworkTransform, zoomArtworkAt, DEFAULT_TRANSFORM, TEMPLATES,
} from "../lib/card-creator/templates";

test("zoom controls always expose an integer percentage without changing fractional render geometry", () => {
  for (const zoom of [0.8, 1, 1.02500000000001, 2.64125000000001, 4.999999999999, 5, 6]) {
    const percent = artworkZoomPercent(zoom);
    assert.ok(Number.isInteger(percent));
    assert.ok(percent >= 100 && percent <= 500);
  }
  assert.equal(artworkZoomPercent(2.64125000000001), 264);
  const zoom = 1.23456789;
  const transform = constrainArtworkTransform(TEMPLATES[0].artwork, 1000, 900, { zoom, x: 0, y: 0 });
  assert.equal(transform.zoom, zoom);
});

test("fractional crop bounds keep every template filled at all zoom levels", () => {
  for (const template of TEMPLATES) {
    for (const [width, height] of [[997, 641], [641, 997], [670, 610]]) {
      for (const zoom of [1, 1.23456789, 5]) {
        for (const direction of [-1, 1]) {
          const requested = { zoom, x: direction * 1e5, y: direction * 1e5 };
          const constrained = constrainArtworkTransform(template.artwork, width, height, requested);
          const placed = artworkPlacement(template.artwork, width, height, constrained);
          const r = template.artwork;
          assert.ok(placed.x <= r.x + 1e-8);
          assert.ok(placed.y <= r.y + 1e-8);
          assert.ok(placed.x + placed.width >= r.x + r.width - 1e-8);
          assert.ok(placed.y + placed.height >= r.y + r.height - 1e-8);
        }
      }
    }
  }
});

test("zooming preserves the image point at the cursor and moves with a pinch midpoint", () => {
  const transform = { zoom: 2, x: 18.125, y: -64.125 };
  const anchor = { x: 100, y: 60 };
  const nextAnchor = { x: 112, y: 53 };
  const next = zoomArtworkAt(transform, 3.5, anchor, nextAnchor);
  assert.equal((anchor.x - transform.x) / transform.zoom, (nextAnchor.x - next.x) / next.zoom);
  assert.equal((anchor.y - transform.y) / transform.zoom, (nextAnchor.y - next.y) / next.zoom);
  assert.deepEqual(zoomArtworkAt(DEFAULT_TRANSFORM, 0.1, anchor), DEFAULT_TRANSFORM);
  assert.equal(zoomArtworkAt(transform, 10, anchor).zoom, 5);
});

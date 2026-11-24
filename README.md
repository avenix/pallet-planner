# Pallet Planner

Plan how to load a pallet. Pick which packing boxes to buy, how many, and
where every box and object goes. Everything is one file, `index.html`. It
needs no install and no network.

## Use it

Open `index.html` in a browser. It walks you through three steps (you can jump
between them in the header). The plan recalculates by itself.

1. **What to ship**
   - **Objects to ship**: always loaded when ticked.
   - **Box capacity you need**: liters, a number of boxes, or "N × a box size".
     The boxes come on top of the objects. Objects never count toward it.
2. **Pallet & boxes**
   - **Pallet**: footprint (default 120 × 80 cm) and the max load height above the deck.
   - **Stable stacking** (on by default): every part of an item must rest on the
     layer below. The tolerance (default 5 cm) allows that much overhang and
     bridges gaps up to twice as wide.
   - **Box sizes**: the optimizer chooses how many of each. Untick to exclude.
     Min / max cap the count. ↑ keeps a box upright.
3. **Plan**: results, plus all settings in the sidebar.
   - **Optimization priorities**: reorder with ↑ ↓. Use *Strict priority* (top
     objective wins, lower ones break ties) or *Weighted mix* (sliders).
   - **Constraints**: force an item onto the bottom, top or a given layer, and
     optionally to an exact x / y (cm from the front-left corner).
     A **Stackable** constraint makes the top layer cover the same area as the
     bottom layer, so another pallet can go on top.

Click any color swatch (in the tables or the box list) to recolor an item. The
views update at once. The browser remembers your setup and your view settings
(opacity, labels, zoom, scale) between visits.

## Results

- Shopping list and key numbers (fill %, padding, load height, layers).
- 3D view: drag to rotate, scroll to zoom, explode layers. Set the opacity to see
  inside. Labels are drawn on top and never overlap (all, objects only, or none).
- Layer plans: top views at true scale, with names and sizes on each box.
- Side view from the front, at true scale.
- Alternatives: other good box mixes. Click one to view it.

## Share and export

- **Share link**: copies a URL with the whole setup in it. Send it with the file.
- **⬇ HTML**: a standalone copy of the app that opens with your setup.
- **⬇ PNG**, **⬇ CSV** (packing list + placements), **⬇ JSON** / **⬆ Import**, **Print** (or save as PDF).

## How it works

The load is built in horizontal layers. Each layer tries every useful height,
packs the footprint with a MaxRects 2D packer, stacks items that fit twice, and
pads short items up to the layer height. A local search over box counts keeps
the best plan by your priorities.

## Tests

```
node test.mjs
```

## Publish on GitHub Pages

1. Push this repo to GitHub on the `main` branch.
2. In the repo, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Each push to `main` runs the tests, then publishes `index.html`. You can also
   run the workflow by hand from the **Actions** tab.

The site lives at `https://<user>.github.io/<repo>/`.

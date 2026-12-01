# Pallet Planner

Plan how to load a pallet, a container or a van. Pallet Planner picks which boxes to use and how many. Then it shows where everything goes, in 3D and layer by layer.

**Open the app: [avenix.github.io/pallet-planner](https://avenix.github.io/pallet-planner/)**

It runs in your browser. Your setup stays on your device.

## What you can plan

- A moving pallet: your furniture and bags, plus the boxes you still need.
- How many cartons fit on a pallet, in a container or in a van.
- A household move in a 20 ft or 40 ft container.
- Any other space, such as a car boot, a shelf or a storage unit. Just enter its size.

Open **Examples** in the app to start from one of these.

## How to use it

1. **Space**: pick a pallet, a container or a van, or type a size. Switch between cm and inches.
2. **Items**: list what you must load, with sizes and quantities.
3. **Boxes**: list the box sizes you can get and how much box space you need. The optimizer picks how many of each. Choose *as many as fit* to fill the space.
4. **Rules** (optional): stable stacking, bigger items below, a flat top and fixed positions.
5. **Priorities** (optional): fewest boxes, least empty space, fewest box sizes or least padding.

The plan updates as you type. Use **⋯** on a row for more options: keep upright, which way the L side runs, nothing on top, min and max counts, duplicate and delete. Every delete can be undone.

## Features

- **Stable stacking**: each item rests on at least 80 % of its base. You can change the share.
- **Bigger items below**: nothing rests on a smaller item or box. Size is volume. On by default.
- **Flat top**: the top layer covers the bottom layer, so another pallet can go on top.
- **Nothing on top**: keeps fragile items free of load.
- **Fixed positions**: put an item on a given layer, and at an exact spot if you like.
- **Results**: boxes to get, fill rate and height, a 3D view, a side view and true-scale layer plans. Press **Another layout** at the bottom to step through other good plans. Each one uses a clearly different mix: at least a quarter of the box volume goes to other sizes.
- **Export**: image (PNG), packing list (CSV), print or PDF. Save and open setups as JSON files.
- Metric or imperial units, light or dark mode, and a layout that works on phones.

## Run it locally

Browsers block JavaScript modules on `file://` pages, so serve the folder:

```
python3 -m http.server 8000
```

Then open <http://localhost:8000>. `npm start` runs the same command.

## Tests

```
npm test
```

The tests cover the geometry, the packer, the optimizer and the setup model. They need Node 22 or newer and no packages.

## Publish on GitHub Pages

Each push to `main` runs the tests and then publishes the site. Set it up once, from `main`:

1. Create the repository and push: `gh repo create avenix/pallet-planner --public --source . --push`.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
   Or run `gh api -X POST repos/avenix/pallet-planner/pages -f build_type=workflow`.
3. Run the workflow once: `gh workflow run pages.yml`, or **Run workflow** in the **Actions** tab.
   The run from the first push fails, because Pages was still off.

The site goes live at <https://avenix.github.io/pallet-planner/>.

## How it works

The load is built in horizontal layers, from the bottom up. For each layer, the packer tries every useful height. It fills the footprint with a rectangle packer (MaxRects) and stacks identical items. Items shorter than their layer get padding, so the next layer rests flat. With stable stacking on, each item must rest on enough of the layer below. With bigger items below on, a unit never rests on a smaller one, so big things go low.

The optimizer searches over the number of boxes of each size. It keeps the best plans by your priorities. It runs in a Web Worker, so the page stays responsive.

## Project layout

- `index.html` and `css/app.css`: the page and its styles.
- `js/geometry.js`, `js/packer.js` and `js/optimizer.js`: the solver. It has no DOM code.
- `js/model.js` and `js/units.js`: setup data, presets, examples and units.
- The other files in `js/`: the user interface.
- `test/`: the test suites.

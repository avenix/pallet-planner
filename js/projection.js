const PAINTER_LIMIT = 600;

export function camera(yaw, pitch) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  return { d: [cp * cy, cp * sy, sp], r: [-sy, cy, 0], u: [-sp * cy, -sp * sy, cp] };
}

export function project(cam, p) {
  return [
    p[0] * cam.r[0] + p[1] * cam.r[1] + p[2] * cam.r[2],
    p[0] * cam.u[0] + p[1] * cam.u[1] + p[2] * cam.u[2],
  ];
}

export function faces(c, d, back) {
  const [x0, y0, z0, x1, y1, z1] = c, out = [];
  const xf = (d[0] > 0) !== back ? x1 : x0;
  const yf = (d[1] > 0) !== back ? y1 : y0;
  if (Math.abs(d[0]) > 1e-6) out.push({ p: [[xf, y0, z0], [xf, y1, z0], [xf, y1, z1], [xf, y0, z1]], f: 0.76 });
  if (Math.abs(d[1]) > 1e-6) out.push({ p: [[x0, yf, z0], [x1, yf, z0], [x1, yf, z1], [x0, yf, z1]], f: 0.9 });
  if (Math.abs(d[2]) > 1e-6) {
    const top = (d[2] > 0) !== back;
    out.push(top
      ? { p: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], f: 1.12 }
      : { p: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], f: 0.6 });
  }
  return out;
}

export function tracePolygon(g, points) {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function pointInPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function depth(box, d) {
  const [x0, y0, z0, x1, y1, z1] = box.c;
  return ((x0 + x1) * d[0] + (y0 + y1) * d[1] + (z0 + z1) * d[2]) / 2;
}

export function depthOrder(boxes, cam) {
  const d = cam.d;
  if (boxes.length > PAINTER_LIMIT) return boxes.slice().sort((a, b) => depth(a, d) - depth(b, d));
  const n = boxes.length;
  const bounds = boxes.map(b => {
    const [x0, y0, z0, x1, y1, z1] = b.c;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) {
      const [px, py] = project(cam, [x, y, z]);
      minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
    return [minX, maxX, minY, maxY, depth(b, d)];
  });
  const after = Array.from({ length: n }, () => []);
  const incoming = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const A = bounds[i], B = bounds[j];
      if (A[1] <= B[0] + 1e-6 || B[1] <= A[0] + 1e-6 || A[3] <= B[2] + 1e-6 || B[3] <= A[2] + 1e-6) continue;
      const a = boxes[i].c, b = boxes[j].c;
      let front = 0;
      for (let k = 0; k < 3 && !front; k++) {
        if (Math.abs(d[k]) < 1e-9) continue;
        if (a[k + 3] <= b[k] + 1e-6) front = d[k] > 0 ? 1 : -1;
        else if (b[k + 3] <= a[k] + 1e-6) front = d[k] > 0 ? -1 : 1;
      }
      if (front === 1) { after[i].push(j); incoming[j]++; } else if (front === -1) { after[j].push(i); incoming[i]++; }
    }
  }
  const done = new Array(n).fill(false), order = [];
  for (let step = 0; step < n; step++) {
    let pick = -1;
    for (let i = 0; i < n; i++) if (!done[i] && incoming[i] === 0 && (pick < 0 || bounds[i][4] < bounds[pick][4])) pick = i;
    if (pick < 0) for (let i = 0; i < n; i++) if (!done[i] && (pick < 0 || bounds[i][4] < bounds[pick][4])) pick = i;
    done[pick] = true;
    order.push(boxes[pick]);
    for (const j of after[pick]) incoming[j]--;
  }
  return order;
}

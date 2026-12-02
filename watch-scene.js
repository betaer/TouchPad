// Parametric exhibition model of the 49 mm Ultra and Ocean Band. The glass is
// the z=0 plane shared with the interactive HTML watchOS screen. All lengths
// use one percent of the device wrapper width; x points right and y down.
(() => {
  "use strict";

  const tau = 2 * Math.PI;
  const rad = Math.PI / 180;
  const materials = {
    titanium: [0.72, 0.695, 0.65, 0.82],
    crown: [0.66, 0.635, 0.595, 0.83],
    chamfer: [0.82, 0.805, 0.765, 0.92],
    satin: [0.61, 0.59, 0.55, 0.65],
    gasket: [0.12, 0.125, 0.12, 0.1],
    glass: [0.034, 0.047, 0.046, 0.32],
    port: [0.074, 0.075, 0.071, 0.04],
    orange: [0.99, 0.415, 0.12, 0.36],
    rubber: [0.807, 0.79, 0.757, 0.12],
    hole: [0.622, 0.613, 0.581, 0.08],
    ceramic: [0.19, 0.195, 0.19, 0.55],
    sensor: [0.19, 0.235, 0.224, 0.75],
    optic: [0.19, 0.26, 0.247, 0.89],
    ir: [0.25, 0.194, 0.204, 0.81],
  };
  const px = -0.55,
    py = -0.08;
  const trim = (x, min, max) => Math.min(max, Math.max(min, x));
  const unit = (v) => {
    const d = Math.hypot(...v) || 1;
    return v.map((x) => x / d);
  };
  const sub = (a, b) => a.map((x, k) => x - b[k]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const circle = (n, f) => Array.from({ length: n }, (_, i) => f((tau * i) / n));

  function rounded(w, h, rx, ry, segments = 9) {
    const points = [];
    for (let k = 0; k < 4; k++) {
      const cx = k === 0 || k === 3 ? w - rx : rx - w;
      const cy = k < 2 ? h - ry : ry - h;
      for (let j = 0; j <= segments; j++) {
        const angle = ((k + j / segments) * Math.PI) / 2;
        points.push([cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
      }
    }
    return points;
  }

  let mesh;
  function buildMesh() {
    if (mesh) return mesh;
    const positions = [],
      normals = [],
      finishes = [],
      indices = [],
      surfaceNormals = [];
    function vertex(point, material) {
      const i = positions.length / 3;
      positions.push(...point);
      normals.push(0, 0, 0);
      finishes.push(...material);
      return i;
    }
    function triangle(a, b, c) {
      const at = (i) => positions.slice(i * 3, i * 3 + 3);
      const n = cross(sub(at(b), at(a)), sub(at(c), at(a)));
      indices.push(a, b, c);
      for (const i of [a, b, c]) {
        normals[3 * i] += n[0];
        normals[3 * i + 1] += n[1];
        normals[3 * i + 2] += n[2];
      }
    }
    function loft(curves, material, reversed = false, capStart = false, capEnd = false) {
      const rings = curves.map((row) => row.map((p) => vertex(p, material)));
      function tri(a, b, c) {
        if (reversed) triangle(c, b, a);
        else triangle(a, b, c);
      }
      const n = rings[0].length;
      for (let row = 1; row < rings.length; row++) {
        const low = rings[row - 1],
          high = rings[row];
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          tri(low[i], low[j], high[j]);
          tri(low[i], high[j], high[i]);
        }
      }
      function cap(row, rear) {
        const c = [0, 0, 0],
          curve = curves[row];
        for (const p of curve) for (let k = 0; k < 3; k++) c[k] += p[k] / n;
        const center = vertex(c, material);
        const flat = curve.map((p) => vertex(p, material));
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          if (rear) tri(center, flat[j], flat[i]);
          else tri(center, flat[i], flat[j]);
        }
      }
      if (capStart) cap(0, true);
      if (capEnd) cap(rings.length - 1, false);
      return rings;
    }
    const outline = (spec) => {
      const [z, w, h, rx, ry] = spec;
      return rounded(w, h, rx, ry).map(([x, y]) => [x + px, y + py, z]);
    };
    const shell = (specs, mat, capStart, capEnd) => loft(specs.map(outline), mat, false, capStart, capEnd);

    // Each band of the case profile has a different radius and finish. The
    // bevel around the crystal and the rear ceramic seal are separate surfaces.
    shell(
      [
        [-25.2, 39.7, 47, 19, 20],
        [-24.6, 41.5, 49.6, 20, 21],
        [-22.9, 43, 51, 20.5, 21.5],
        [-19.7, 44.6, 52.2, 21.2, 22.4],
        [-15, 45.1, 52.7, 21.5, 22.8],
        [-7.8, 45.1, 52.7, 21.5, 22.8],
        [-4.2, 44.7, 52.3, 21.6, 22.8],
        [-2.25, 43.6, 51.6, 21.4, 22.3],
      ],
      materials.titanium,
    );
    shell(
      [
        [-2.25, 43.6, 51.6, 21.4, 22.3],
        [-1.28, 42.8, 51.0, 21.3, 22.3],
        [-0.68, 42.4, 50.65, 21.6, 22.6],
        [-0.48, 40.65, 48.8, 22.5, 22.1],
      ],
      materials.chamfer,
    );
    shell(
      [
        [-0.48, 40.65, 48.8, 22.5, 22.1],
        [-0.53, 40.1, 48.4, 22.5, 22.0],
        [-0.55, 39.9, 48.15, 22.6, 22.0],
      ],
      materials.gasket,
    );
    shell(
      [
        [-0.55, 39.9, 48.15, 22.6, 22.0],
        [-0.17, 39.78, 48, 23, 22.1],
        [0, 39.55, 47.53, 23.65, 21.85],
      ],
      materials.glass,
      false,
      true,
    );
    shell(
      [
        [-25.6, 38.6, 46.5, 17.8, 18.6],
        [-25.3, 40.0, 47.4, 18.4, 19.0],
        [-24.8, 40.6, 48.2, 18.9, 19.5],
      ],
      materials.gasket,
    );
    shell(
      [
        [-27.2, 35.8, 44.4, 16, 16.8],
        [-26.6, 37.7, 45.9, 17, 18.0],
        [-25.6, 38.6, 46.5, 17.8, 18.6],
      ],
      materials.ceramic,
      true,
    );

    function axialFace(axis, u, v, rows, material, sides = 48, flutes = 0, amplitude = 0) {
      const curves = rows.map(([s, r, flute = 1]) =>
        circle(sides, (a) => {
          const rr = r + flute * amplitude * Math.cos(a * flutes);
          const first = u + Math.cos(a) * rr,
            second = v + Math.sin(a) * rr;
          return axis === "x" ? [s, first, second] : [first, second, s];
        }),
      );
      loft(curves, material, false, true, true);
    }
    // Machined right-side crown guard, then its raised lower side button.
    function sideShape(x0, side, y0, z0, steps, mat) {
      const rings = steps.map(([dx, hy, hz, r]) =>
        rounded(hy, hz, Math.min(r, hy - 0.005), Math.min(r, hz - 0.005), 7).map(([y, z]) => [
          x0 + side * dx,
          y + y0,
          z + z0,
        ]),
      );
      loft(rings, mat, side < 0, false, true);
    }
    sideShape(
      41.1,
      1,
      2,
      -12.8,
      [
        [0, 32, 11, 8],
        [3.5, 31.7, 10.7, 7.3],
        [5.2, 30.7, 10.25, 7.2],
        [5.85, 29.1, 9.6, 7],
        [5.95, 28.7, 9.35, 7],
      ],
      materials.titanium,
    );
    sideShape(
      46.68,
      1,
      15.0,
      -12.9,
      [
        [0, 10.75, 5.95, 5.6],
        [0.64, 10.5, 5.75, 5.4],
      ],
      materials.gasket,
    );
    sideShape(
      47.17,
      1,
      15.0,
      -12.9,
      [
        [0, 10.1, 5.25, 5.15],
        [0.56, 9.8, 5.0, 4.9],
        [0.79, 9.45, 4.58, 4.45],
      ],
      materials.chamfer,
    );
    sideShape(
      47.84,
      1,
      15.0,
      -12.9,
      [
        [0, 9.55, 4.68, 4.5],
        [0.15, 9.37, 4.48, 4.3],
      ],
      materials.satin,
    );
    const crownY = -14.5,
      crownZ = -11.6;
    axialFace(
      "x",
      crownY,
      crownZ,
      [
        [44, 9.65],
        [45.5, 10.05],
        [46.1, 10.05],
      ],
      materials.gasket,
    );
    axialFace(
      "x",
      crownY,
      crownZ,
      [
        [45.4, 9.0, 0],
        [46.2, 9.65, 0.8],
        [47.1, 9.85, 1],
        [49.15, 9.7, 1],
        [49.85, 9.15, 0.7],
        [50.1, 8.68, 0],
      ],
      materials.crown,
      120,
      30,
      0.48,
    );
    axialFace(
      "x",
      crownY,
      crownZ,
      [
        [50.02, 8.72],
        [50.28, 8.45],
        [50.38, 8.08],
      ],
      materials.chamfer,
    );
    axialFace(
      "x",
      crownY,
      crownZ,
      [
        [50.31, 8.11],
        [50.42, 7.82],
        [50.45, 7.2],
      ],
      materials.orange,
    );
    axialFace(
      "x",
      crownY,
      crownZ,
      [
        [50.43, 7.21],
        [50.59, 7.02],
        [50.67, 6.65],
      ],
      materials.satin,
    );
    axialFace(
      "x",
      0.08,
      -13.5,
      [
        [46.96, 1.0],
        [47.17, 0.82],
      ],
      materials.port,
      16,
    );
    // Action button and speaker perforations occupy the opposite case wall.
    sideShape(
      -44.8,
      -1,
      8.1,
      -13.3,
      [
        [0, 12.6, 5.25, 4.6],
        [0.82, 12.14, 4.8, 4.3],
      ],
      materials.gasket,
    );
    sideShape(
      -45.1,
      -1,
      8.1,
      -13.3,
      [
        [0, 11.85, 4.67, 4.35],
        [0.9, 11.6, 4.45, 4.1],
        [1.12, 11.05, 4.08, 3.9],
      ],
      materials.orange,
    );
    for (let row = 0; row < 2; row++)
      for (let i = 0; i < 7; i++) {
        const y = -26.5 + i * 2.77,
          z = -10.4 - row * 3.05;
        axialFace(
          "x",
          y,
          z,
          [
            [-45.79, 1.01],
            [-45.45, 1.18],
          ],
          materials.port,
          12,
        );
      }
    axialFace(
      "x",
      -34,
      -14.65,
      [
        [-45.1, 1.1],
        [-44.63, 1.35],
      ],
      materials.port,
      14,
    );
    // Ceramic sensor island behind the case.
    axialFace(
      "z",
      px,
      0,
      [
        [-31.75, 20.5],
        [-31.4, 23.5],
        [-30.4, 25.55],
        [-27.1, 28],
      ],
      materials.sensor,
      72,
    );
    axialFace(
      "z",
      px,
      0,
      [
        [-32.05, 15.1],
        [-32, 19],
        [-31.73, 20.8],
      ],
      materials.ceramic,
      64,
    );
    axialFace(
      "z",
      px,
      0,
      [
        [-32.23, 6.5],
        [-32, 8.5],
      ],
      materials.sensor,
    );
    axialFace(
      "z",
      px,
      0,
      [
        [-32.36, 4.45],
        [-32.22, 5.85],
      ],
      materials.optic,
      40,
    );
    // The four optical apertures sit beneath a reflective ceramic window.
    for (let i = 0; i < 4; i++) {
      const a = Math.PI * 0.25 + i * Math.PI * 0.5;
      const x = px + 13.1 * Math.cos(a),
        y = 13.1 * Math.sin(a);
      axialFace(
        "z",
        x,
        y,
        [
          [-32.26, 3.9],
          [-32, 4.2],
        ],
        materials.glass,
        24,
      );
      axialFace(
        "z",
        x,
        y,
        [
          [-32.38, 2.1],
          [-32.26, 2.55],
        ],
        i % 2 ? materials.optic : materials.ir,
        24,
      );
    }
    for (const x of [-29.2, 28.1])
      for (const y of [-36.0, 36.0]) {
        axialFace(
          "z",
          x,
          y,
          [
            [-27.4, 2.05],
            [-27.1, 2.15],
          ],
          materials.gasket,
          20,
        );
        axialFace(
          "z",
          x,
          y,
          [
            [-27.47, 1.4],
            [-27.39, 1.55],
          ],
          materials.satin,
          12,
        );
      }

    // A continuous closed-loop band behind the watch. The path is sampled by
    // arc length so each transverse hollow tube has the same physical spacing.
    const knots = [
      [45, -11.8],
      [58, -13.7],
      [72.5, -19.2],
      [83.8, -30],
      [88, -44.5],
      [87.6, -59.5],
      [82.2, -73.7],
      [72.7, -86.4],
      [59.5, -96.2],
      [42.0, -102.1],
      [20, -105.5],
      [0, -106.0],
      [-20, -105.5],
      [-42, -102.1],
      [-59.5, -96.2],
      [-72.7, -86.4],
      [-82.2, -73.7],
      [-87.6, -59.5],
      [-88, -44.5],
      [-83.8, -30],
      [-72.5, -19.2],
      [-58, -13.7],
      [-45, -11.8],
    ];
    const samples = [{ p: knots[0], d: 0 }];
    for (let i = 0; i < knots.length - 1; i++) {
      const a = knots[Math.max(0, i - 1)],
        b = knots[i],
        c = knots[i + 1],
        d = knots[Math.min(knots.length - 1, i + 2)];
      for (let s = 1; s <= 16; s++) {
        const t = s / 16;
        const p = b.map(
          (v, k) =>
            0.5 *
            (2 * v +
              (-a[k] + c[k]) * t +
              (2 * a[k] - 5 * v + 4 * c[k] - d[k]) * t * t +
              (-a[k] + 3 * v - 3 * c[k] + d[k]) * t * t * t),
        );
        const last = samples[samples.length - 1];
        samples.push({ p, d: last.d + Math.hypot(p[0] - last.p[0], p[1] - last.p[1]) });
      }
    }
    const length = samples[samples.length - 1].d;
    function basis(distance) {
      const at = trim(distance, 0, length);
      let lo = 1,
        hi = samples.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (samples[mid].d < at) lo = mid + 1;
        else hi = mid;
      }
      const a = samples[lo - 1],
        b = samples[lo],
        k = (at - a.d) / (b.d - a.d);
      const t = unit(sub(b.p, a.p));
      return { y: a.p[0] + (b.p[0] - a.p[0]) * k, z: a.p[1] + (b.p[1] - a.p[1]) * k, t, n: [-t[1], t[0]] };
    }
    function bandPoint(frame, x, tangent, normal) {
      return [
        px + x,
        frame.y + tangent * frame.t[0] + normal * frame.n[0],
        frame.z + tangent * frame.t[1] + normal * frame.n[1],
      ];
    }
    const tubeCount = Math.round(length / 6.9),
      step = length / tubeCount;
    const strapWidth = (s) => 25.2 + 3.8 * Math.exp(-Math.min(s, length - s) / 6);
    for (let i = 0; i < tubeCount; i++) {
      const dist = (i + 0.5) * step,
        width = strapWidth(dist);
      const hasAdjustmentSlot = dist > length * 0.26 && dist < length * 0.63;
      // The Ocean Band is a single moulding. The top and underside form
      // continuous soft waves; the vertical holes between its ridges are only
      // present along the central belt-adjustment section.
      const profile = [];
      const half = step * 0.5;
      profile.push([half, 0]);
      for (let j = 0; j <= 12; j++) {
        const t = half - (step * j) / 12;
        profile.push([t, 2.42 + 0.61 * Math.cos((t * Math.PI) / half)]);
      }
      profile.push([-half, 0]);
      for (let j = 0; j <= 12; j++) {
        const t = -half + (step * j) / 12;
        profile.push([t, -2.42 - 0.61 * Math.cos((t * Math.PI) / half)]);
      }
      const f = basis(dist);
      const section = (x, edgeScale) => {
        const slotted = hasAdjustmentSlot ? 1 - 0.27 * (1 - smooth(2.1, 4.1, Math.abs(x))) : 1;
        return profile.map(([t, n]) => {
          const along = t * slotted;
          const frame = basis(dist + along);
          const minPosition = dist + along;
          // Adjacent ribs share a tangent and exactly the same end vertices.
          // Slightly round the outer long edges of the full-width moulding.
          const w = strapWidth(minPosition);
          const atX = trim(x / w, -1, 1) * w;
          return bandPoint(frame, atX, 0, n * edgeScale);
        });
      };
      const xs = [-width, -width + 0.65, -width + 1.6, -4.1, -2.1, 2.1, 4.1, width - 1.6, width - 0.65, width];
      const curves = xs.map((x, j) => section(x, j === 0 || j === 9 ? 0.9 : j === 1 || j === 8 ? 0.985 : 1));
      const rings = loft(curves, materials.rubber);
      // The web shared by two successive tubes has a continuous tangent at
      // its valley. Use the mould surface normal there, not the internal seam.
      for (let column = 0; column < xs.length; column++)
        for (let j = 0; j < profile.length; j++) {
          const [t, n] = profile[j];
          if (!n) continue;
          const at = basis(dist + t),
            slope = ((-0.61 * Math.PI) / half) * Math.sin((t * Math.PI) / half);
          const edge = column === 0 || column === 9 ? 0.62 : column === 1 || column === 8 ? 0.18 : 0;
          surfaceNormals.push([
            rings[column][j],
            unit([
              edge * Math.sign(xs[column]),
              Math.sign(n) * at.n[0] - slope * at.t[0],
              Math.sign(n) * at.n[1] - slope * at.t[1],
            ]),
          ]);
        }
      const opening = (x, rt, rn) =>
        profile.map(([t, n]) => {
          const a = Math.atan2(n / 2.9, t / half);
          return bandPoint(f, x, rt * Math.cos(a), rn * Math.sin(a));
        });
      for (const facing of [-1, 1]) {
        const end = width * facing;
        const flank = curves[facing < 0 ? 0 : curves.length - 1];
        loft(
          [flank, opening(end + 0.02 * facing, 2.22, 1.99), opening(end - 0.28 * facing, 1.76, 1.65)],
          materials.rubber,
          facing < 0,
        );
        loft(
          [
            opening(end - 0.28 * facing, 1.76, 1.65),
            opening(end - 1.65 * facing, 1.59, 1.53),
            opening(end - 7 * facing, 1.52, 1.47),
          ],
          materials.hole,
          facing < 0,
        );
      }
      loft([opening(-width + 7, 1.52, 1.47), opening(width - 7, 1.52, 1.47)], materials.hole, true);
    }

    // A pair of metal keepers hugs the band at different depths. Sweep each
    // wire around its real cross section rather than drawing a line on the band.
    function bandKeeper(distance, buckle) {
      const f = basis(distance),
        w = strapWidth(distance);
      const profile = rounded(w + 3.65, buckle ? 6.0 : 5.2, 5.2, 4.1, 7);
      const tubeRadius = buckle ? 1.9 : 1.5;
      const rings = profile.map(([x, n], i) => {
        const a = profile[(i + profile.length - 1) % profile.length],
          b = profile[(i + 1) % profile.length];
        const tangent = unit(sub(b, a)),
          dx = tangent[1],
          dn = -tangent[0];
        return circle(12, (angle) =>
          bandPoint(
            f,
            x + dx * tubeRadius * Math.cos(angle),
            tubeRadius * Math.sin(angle),
            n + dn * tubeRadius * Math.cos(angle),
          ),
        );
      });
      loft([...rings, rings[0]], materials.crown, true);
      if (buckle) {
        const pin = (t) => circle(12, (a) => bandPoint(f, 1.25 * Math.cos(a), t, 5.3 + 1.25 * Math.sin(a)));
        loft([pin(-7), pin(4)], materials.chamfer, false, true, true);
      }
    }
    bandKeeper(length * 0.76, false);
    bandKeeper(length * 0.56, true);
    // Smooth bevels and cylinders, while leaving caps crisp.
    for (let i = 0; i < normals.length; i += 3) {
      const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
      normals[i] /= len;
      normals[i + 1] /= len;
      normals[i + 2] /= len;
    }
    for (const [vertex, n] of surfaceNormals) {
      normals[3 * vertex] = n[0];
      normals[3 * vertex + 1] = n[1];
      normals[3 * vertex + 2] = n[2];
    }
    if (positions.length / 3 > 65535) throw new Error("Watch mesh exceeds 16-bit indices");
    mesh = {
      pos: new Float32Array(positions),
      normal: new Float32Array(normals),
      finish: new Float32Array(finishes),
      index: new Uint16Array(indices),
    };
    return mesh;
  }

  // Studio lighting is fixed in camera space. Reflecting light cards off the
  // satin bevel, glass and titanium gives the highlights their own motion.
  const vertexShader = `
    attribute vec3 point;
    attribute vec3 normal;
    attribute vec4 finish;
    uniform vec4 trig;
    uniform vec4 viewport;
    varying vec3 viewNormal;
    varying vec3 objectPoint;
    varying vec4 material;
    vec3 rotate(vec3 v) {
      float x=trig.x*v.x+trig.y*v.z, z=-trig.y*v.x+trig.x*v.z;
      return vec3(x,trig.z*v.y-trig.w*z,trig.w*v.y+trig.z*z);
    }
    void main() {
      vec3 p=rotate(point+vec3(0.0,0.0,48.0))-vec3(0.0,0.0,48.0);
      gl_Position=vec4(p.x*viewport.x+viewport.z,-p.y*viewport.y+viewport.w,-p.z/185.0,1.0);
      viewNormal=rotate(normal); objectPoint=point; material=finish;
    }`;
  const fragmentShader = `
    precision highp float;
    varying vec3 viewNormal;
    varying vec3 objectPoint;
    varying vec4 material;
    void main(){
      vec3 n=normalize(viewNormal);
      float key=max(0.0,dot(n,vec3(-.46,-.67,.58)));
      float fill=max(0.0,dot(n,vec3(.74,.29,.61)));
      vec3 r=2.0*n*n.z-vec3(0.0,0.0,1.0);
      float card=smoothstep(.53,.97,dot(r,vec3(-.57,-.60,.56)));
      float edge=smoothstep(.72,.94,dot(r,vec3(.87,-.33,.36)));
      float low=smoothstep(.61,.91,dot(r,vec3(.10,.91,.40)));
      float dark=smoothstep(.59,.98,dot(r,vec3(-.93,.12,.34)));
      float diff=.72+.29*key+.12*fill-.065*n.y;
      float light=.67+.21*(1.0-r.y)*.5+.37*card+.30*edge+.14*low-.23*dark;
      // A broad light card and a narrow edge strip distinguish polished hardware
      // from the diffuse fluoroelastomer. Texture stays attached to the metal.
      float grazing=pow(1.0-abs(n.z),3.0);
      float strip=1.0-smoothstep(.016,.12,abs(abs(r.x)-.73));
      strip*=smoothstep(-.7,.15,r.z);
      float grain=fract(sin(dot(floor(objectPoint*15.0),vec3(.935,4.24,8.195)))*2131.67)-.5;
      float shine=material.w*(.029*edge+.022*card+.039*strip+.026*grazing);
      shine+=grain*.018*material.w;
      float shadow=1.0-.075*clamp((-objectPoint.z-32.0)/58.0,0.0,1.0);
      vec3 color=material.rgb*mix(diff,light,material.w)*shadow+shine;
      gl_FragColor=vec4(clamp(color,0.0,1.0),1.0);
    }`;

  function makeGPU(gl, geo) {
    function shader(type, source) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    }
    const program = gl.createProgram(),
      vert = shader(gl.VERTEX_SHADER, vertexShader),
      frag = shader(gl.FRAGMENT_SHADER, fragmentShader);
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    for (const [name, data, count] of [
      ["point", geo.pos, 3],
      ["normal", geo.normal, 3],
      ["finish", geo.finish, 4],
    ]) {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const attr = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(attr);
      gl.vertexAttribPointer(attr, count, gl.FLOAT, false, 0, 0);
    }
    const triangles = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triangles);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.index, gl.STATIC_DRAW);
    const trig = gl.getUniformLocation(program, "trig"),
      viewport = gl.getUniformLocation(program, "viewport");
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0, 0, 0, 0);
    return (v) => {
      gl.viewport(0, 0, v.width, v.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform4f(trig, v.cy, v.sy, v.cx, v.sx);
      gl.uniform4f(
        viewport,
        (v.unit * 2) / v.width,
        (v.unit * 2) / v.height,
        (v.ox * 2) / v.width - 1,
        1 - (v.oy * 2) / v.height,
      );
      gl.drawElements(gl.TRIANGLES, geo.index.length, gl.UNSIGNED_SHORT, 0);
    };
  }

  function project(geo, v, out) {
    for (let i = 0; i < geo.pos.length; i += 3) {
      const x = geo.pos[i],
        y = geo.pos[i + 1],
        z = geo.pos[i + 2] + 48;
      const zx = -v.sy * x + v.cy * z;
      const xx = v.cy * x + v.sy * z,
        yy = v.cx * y - v.sx * zx,
        zz = v.sx * y + v.cx * zx - 48;
      out[i] = v.ox + xx * v.unit;
      out[i + 1] = v.oy + yy * v.unit;
      out[i + 2] = zz;
    }
    return out;
  }
  function smooth(low, high, val) {
    const t = trim((val - low) / (high - low), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function makeCPU(ctx, geo) {
    let pixels, image, depth;
    const projected = new Float32Array(geo.pos.length),
      colors = new Float32Array(geo.pos.length);
    return (v) => {
      if (!image || image.width !== v.width || image.height !== v.height) {
        image = ctx.createImageData(v.width, v.height);
        pixels = new Uint32Array(image.data.buffer);
        depth = new Float32Array(pixels.length);
      }
      pixels.fill(0);
      depth.fill(-Infinity);
      project(geo, v, projected);
      for (let i = 0, k = 0; i < colors.length; i += 3, k += 4) {
        const x = geo.normal[i],
          y = geo.normal[i + 1],
          z = geo.normal[i + 2],
          zx = -v.sy * x + v.cy * z;
        const nx = v.cy * x + v.sy * z,
          ny = v.cx * y - v.sx * zx,
          nz = v.sx * y + v.cx * zx;
        const key = Math.max(0, -0.46 * nx - 0.67 * ny + 0.58 * nz),
          fill = Math.max(0, 0.74 * nx + 0.29 * ny + 0.61 * nz);
        const rx = 2 * nx * nz,
          ry = 2 * ny * nz,
          rz = 2 * nz * nz - 1;
        const card = smooth(0.53, 0.97, -0.57 * rx - 0.6 * ry + 0.56 * rz),
          edge = smooth(0.72, 0.94, 0.87 * rx - 0.33 * ry + 0.36 * rz);
        const low = smooth(0.61, 0.91, 0.1 * rx + 0.91 * ry + 0.4 * rz),
          dark = smooth(0.59, 0.98, -0.93 * rx + 0.12 * ry + 0.34 * rz);
        const diff = 0.72 + 0.29 * key + 0.12 * fill - 0.065 * ny;
        const light = 0.67 + 0.21 * (1 - ry) * 0.5 + 0.37 * card + 0.3 * edge + 0.14 * low - 0.23 * dark;
        const m = geo.finish[k + 3],
          shine = m * (0.029 * edge + 0.022 * card);
        const shadow = 1 - 0.075 * trim((-geo.pos[i + 2] - 32) / 58, 0, 1);
        for (let j = 0; j < 3; j++)
          colors[i + j] = 255 * trim(geo.finish[k + j] * (diff + (light - diff) * m) * shadow + shine, 0, 1);
      }
      for (let f = 0; f < geo.index.length; f += 3) {
        const a = geo.index[f] * 3,
          b = geo.index[f + 1] * 3,
          c = geo.index[f + 2] * 3;
        const ax = projected[a],
          ay = projected[a + 1],
          bx = projected[b],
          by = projected[b + 1],
          cx = projected[c],
          cy = projected[c + 1];
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (Math.abs(area) < 0.018) continue;
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))),
          x1 = Math.min(v.width - 1, Math.ceil(Math.max(ax, bx, cx)));
        const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))),
          y1 = Math.min(v.height - 1, Math.ceil(Math.max(ay, by, cy)));
        const uX = (cy - ay) / area,
          uY = (ax - cx) / area,
          vX = (ay - by) / area,
          vY = (bx - ax) / area;
        for (let y = y0; y <= y1; y++) {
          let u = uX * (x0 + 0.5 - ax) + uY * (y + 0.5 - ay),
            w = vX * (x0 + 0.5 - ax) + vY * (y + 0.5 - ay);
          for (let x = x0; x <= x1; x++, u += uX, w += vX) {
            if (u < 0 || w < 0 || u + w > 1) continue;
            const weight = 1 - u - w,
              off = y * v.width + x;
            const z = weight * projected[a + 2] + u * projected[b + 2] + w * projected[c + 2];
            if (z < depth[off]) continue;
            depth[off] = z;
            const r = weight * colors[a] + u * colors[b] + w * colors[c];
            const g = weight * colors[a + 1] + u * colors[b + 1] + w * colors[c + 1];
            const blue = weight * colors[a + 2] + u * colors[b + 2] + w * colors[c + 2];
            pixels[off] = 0xff000000 | (blue << 16) | (g << 8) | r;
          }
        }
      }
      ctx.putImageData(image, 0, 0);
    };
  }

  window.createWatchScene = function createWatchScene(canvas) {
    const device = canvas.parentElement;
    let geo,
      draw,
      gl,
      frame,
      lastView,
      lost = false,
      yaw = 0,
      pitch = 0;
    let pickVertices;
    const noop = {
      setPose() {},
      hitTest() {
        return false;
      },
    };
    try {
      geo = buildMesh();
      gl = canvas.getContext("webgl", {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        depth: true,
        stencil: false,
      });
      if (gl) draw = makeGPU(gl, geo);
      else {
        const ctx = canvas.getContext("2d", { alpha: true });
        if (!ctx) throw new Error("Canvas unavailable");
        draw = makeCPU(ctx, geo);
      }
      canvas.dataset.renderer = gl ? "webgl" : "canvas2d";
    } catch (error) {
      console.warn("Watch 3D:", error.message);
      canvas.dataset.renderer = "unavailable";
      return noop;
    }
    function render() {
      frame = 0;
      if (lost || !canvas.clientWidth || !device.clientWidth) return;
      const dpr = Math.min(window.devicePixelRatio || 1, gl ? 2 : 1.35);
      const width = Math.round(canvas.clientWidth * dpr),
        height = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      // Use untransformed layout sizes. Both canvas and DOM can be inside the
      // same scaled stage, while their orthographic rotation pivots stay aligned.
      const unit = (device.clientWidth / 100) * dpr;
      const oy = (device.clientHeight * 0.5 - canvas.offsetTop) * dpr,
        ox = (device.clientWidth * 0.48 - canvas.offsetLeft) * dpr;
      lastView = {
        width,
        height,
        unit,
        ox,
        oy,
        cy: Math.cos(yaw * rad),
        sy: Math.sin(yaw * rad),
        cx: Math.cos(pitch * rad),
        sx: Math.sin(pitch * rad),
      };
      draw(lastView);
      pickVertices = null;
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(render);
    }
    new ResizeObserver(schedule).observe(canvas);
    if (gl) {
      canvas.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        lost = true;
        canvas.dataset.renderer = "unavailable";
      });
      canvas.addEventListener("webglcontextrestored", () => {
        draw = makeGPU(gl, geo);
        lost = false;
        canvas.dataset.renderer = "webgl";
        schedule();
      });
    }
    render();
    return {
      setPose(y, p) {
        if (yaw === y && pitch === p) return;
        yaw = y;
        pitch = p;
        schedule();
      },
      hitTest(clientX, clientY) {
        if (lost || !lastView) return false;
        if (!pickVertices) pickVertices = project(geo, lastView, new Float32Array(geo.pos.length));
        const rect = canvas.getBoundingClientRect(),
          x = ((clientX - rect.left) * canvas.width) / rect.width,
          y = ((clientY - rect.top) * canvas.height) / rect.height;
        if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return false;
        const p = pickVertices;
        for (let i = 0; i < geo.index.length; i += 3) {
          const a = geo.index[i] * 3,
            b = geo.index[i + 1] * 3,
            c = geo.index[i + 2] * 3;
          const ax = p[a],
            ay = p[a + 1],
            bx = p[b],
            by = p[b + 1],
            cx = p[c],
            cy = p[c + 1];
          if (
            x < Math.min(ax, bx, cx) ||
            x > Math.max(ax, bx, cx) ||
            y < Math.min(ay, by, cy) ||
            y > Math.max(ay, by, cy)
          )
            continue;
          const ba = (bx - ax) * (y - ay) - (by - ay) * (x - ax),
            cb = (cx - bx) * (y - by) - (cy - by) * (x - bx),
            ac = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
          if ((ba >= 0 && cb >= 0 && ac >= 0) || (ba <= 0 && cb <= 0 && ac <= 0)) return true;
        }
        return false;
      },
    };
  };
})();

// AirPods Pro 3. Coordinates follow the original USD model (centimetres, Y up).
(() => {
  "use strict";

  const model = window.AirPodsModel;
  const hinge = [0, 0.11512405, -0.9922344];
  const stride = 18;
  const radians = Math.PI / 180;
  const origin = [0, 0, 0];

  let decoded;

  function resources() {
    if (!decoded) {
      const bytes = Uint8Array.from(atob(model.data), (value) => value.charCodeAt(0));
      const geometry = new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
      const textures = Promise.all(
        model.textures.map(async (encoded) => {
          const image = new Image();
          image.src = "data:image/webp;base64," + encoded;
          await image.decode();
          return image;
        }),
      );
      decoded = Promise.all([geometry, textures]);
    }
    return decoded;
  }

  // Column-major matrices are shared by the GPU and the 2D software rasterizer.
  function transform(m, v) {
    return [
      m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
      m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
      m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
    ];
  }
  function multiply(a, b) {
    return [...transform(a, b.slice(0, 3)), ...transform(a, b.slice(3, 6)), ...transform(a, b.slice(6, 9))];
  }
  function rotation(x, y, z) {
    const cx = Math.cos(x),
      sx = Math.sin(x),
      cy = Math.cos(y),
      sy = Math.sin(y),
      cz = Math.cos(z),
      sz = Math.sin(z);
    return multiply(
      [cz, sz, 0, -sz, cz, 0, 0, 0, 1],
      multiply([1, 0, 0, 0, cx, sx, 0, -sx, cx], [cy, 0, -sy, 0, 1, 0, sy, 0, cy]),
    );
  }
  const sum = (a, b) => a.map((v, i) => v + b[i]);
  const subtract = (a, b) => a.map((v, i) => v - b[i]);
  const mix = (a, b, t) => a + (b - a) * t;
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

  // A rounded box closely follows the shut case. Its projected outline gives
  // us a cheap pointer target without reading GPU pixels on each mouse move.
  const outerBounds = model.bounds.slice(0, 2);
  const axisMin = [0, 1, 2].map(i => Math.min(...outerBounds.map(([min]) => min[i])));
  const axisMax = [0, 1, 2].map(i => Math.max(...outerBounds.map(([, max]) => max[i])));
  const caseCenter = axisMin.map((n, i) => (n + axisMax[i]) / 2);
  const edgeRadius = 0.93;
  const coreHalf = axisMin.map((n, i) => (axisMax[i] - n) / 2 - edgeRadius);
  const edgeNormals = Array.from({length: 16}, (_, i) => [Math.cos(i * Math.PI / 16), Math.sin(i * Math.PI / 16)]);

  function frame(pose, openness, extracted, w, h) {
    const camera = rotation(pose.pitch * radians, pose.yaw * radians, pose.roll * radians);
    const lid = rotation(-115 * openness * radians, 0, 0);
    const parts = [
      { r: camera, t: origin },
      { r: multiply(camera, lid), t: transform(camera, subtract(hinge, transform(lid, hinge))) },
    ];
    function boundsFor(index, part) {
      const [min, max] = model.bounds[index],
        low = [Infinity, Infinity],
        high = [-Infinity, -Infinity];
      for (let mask = 0; mask < 8; mask++) {
        const point = sum(
          transform(part.r, [mask & 1 ? max[0] : min[0], mask & 2 ? max[1] : min[1], mask & 4 ? max[2] : min[2]]),
          part.t,
        );
        for (let k = 0; k < 2; k++) {
          low[k] = Math.min(low[k], point[k]);
          high[k] = Math.max(high[k], point[k]);
        }
      }
      return { low, high };
    }
    const body = boundsFor(0, parts[0]),
      top = boundsFor(1, parts[1]);
    const low = body.low.map((n, i) => Math.min(n, top.low[i])),
      high = body.high.map((n, i) => Math.max(n, top.high[i]));
    const leftEdge = low[0],
      rightEdge = high[0],
      topEdge = high[1];
    // A removed bud stays beside the current silhouette, including in rear and rolled views.
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1,
        t = extracted[i];
      const r = multiply(camera, rotation(-0.18 * t, sign * 0.36 * t, sign * 0.16 * t));
      const bounds = boundsFor(i + 2, { r, t: origin });
      const park = [
        i === 0 ? leftEdge - 0.22 - bounds.high[0] : rightEdge + 0.22 - bounds.low[0],
        topEdge + 0.2 - bounds.high[1],
        1.2,
      ];
      const offset = park.map((n) => n * t);
      parts.push({ r, t: offset });
      if (t > 0 || openness > 0.001) {
        for (let k = 0; k < 2; k++) {
          low[k] = Math.min(low[k], bounds.low[k] + offset[k]);
          high[k] = Math.max(high[k], bounds.high[k] + offset[k]);
        }
      }
    }
    const width = high[0] - low[0],
      height = high[1] - low[1],
      center = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2];
    const pxPerCm = Math.min(w / (Math.max(6.6, width) * 1.1), h / (Math.max(5.65, height) * 1.11));
    return {
      parts,
      center,
      pxPerCm,
      extracted,
      visible: [true, true, openness > 0.001 || extracted[0] > 0, openness > 0.001 || extracted[1] > 0],
    };
  }

  const vertexShader = `
    attribute vec3 position;
    attribute vec3 normal;
    attribute vec2 inputUV;
    attribute vec2 inputAO;
    uniform mat3 rotation;
    uniform vec3 offset;
    uniform vec2 center;
    uniform vec2 scale;
    varying vec3 n;
    varying float localY;
    varying vec2 uv;
    varying vec2 aoUV;
    void main() {
      vec3 p=rotation*(position/4096.0)+offset;
      gl_Position=vec4((p.xy-center)*scale,-p.z/32.0,1.0);
      n=rotation*normal; localY=position.y/4096.0; uv=inputUV/8192.0; aoUV=inputAO/8192.0;
    }`;
  const fragmentShader = `
    precision mediump float;
    varying vec3 n; varying float localY; varying vec2 uv; varying vec2 aoUV;
    uniform vec3 color;
    uniform float metallic;
    uniform float coat;
    uniform float seated;
    uniform float kind;
    uniform sampler2D diffuseMap;
    uniform sampler2D aoMap;
    float softbox(vec3 r, vec3 axis, float outer, float inner) {
      return smoothstep(outer,inner,dot(r,normalize(axis)));
    }
    void main() {
      vec4 tex=texture2D(diffuseMap,uv);
      if (kind>1.5) {
        if(tex.r<0.26) discard;
        gl_FragColor=vec4(0.14,0.72+0.1*tex.r,0.44,1.0); return;
      }
      vec3 normal=normalize(n);
      vec3 ref=reflect(vec3(0.,0.,-1.),normal);
      vec3 base=kind>.5?pow(tex.rgb,vec3(2.2)):color;
      float ambient=texture2D(aoMap,aoUV).r;
      float key=max(0.,dot(normal,normalize(vec3(-.48,.85,.58))));
      float fill=max(0.,dot(normal,normalize(vec3(.65,.2,.67))));
      float contact=1.-seated*.23*(1.-smoothstep(-.7,.9,localY));
      float diffuse=(.67+.10*normal.y+.28*key+.092*fill+.07*max(0.,normal.z))*mix(.42,1.,ambient)*contact;
      float strip=softbox(ref,vec3(-.7,.62,.60),.69,.76);
      float top=softbox(ref,vec3(.6,.86,-.1),.82,.87);
      float sideStrip=(1.-smoothstep(.014,.068,abs(abs(ref.x)-.78)))*
        smoothstep(-.55,-.1,ref.y)*(1.-smoothstep(.45,.85,ref.y))*smoothstep(-.45,.10,ref.z);
      float rim=pow(1.0-abs(normal.z),3.0);
      vec3 plastic=base*diffuse + (.036*strip+.034*top+.036*rim+.16*sideStrip)*(0.42+.58*coat);
      float studio=.61+.29*clamp(ref.y*.55+.5,0.,1.)+.35*strip+.32*top;
      vec3 metal=base*studio*(.78+.22*ambient)+(.12*rim+.085*strip);
      vec3 linearColor=mix(plastic,metal,metallic);
      linearColor=min(linearColor,vec3(.82))+ .185*(1.-exp(-max(linearColor-vec3(.82),vec3(0.))/.22));
      gl_FragColor=vec4(pow(max(linearColor,vec3(.003)),vec3(1./2.2)),1.);
    }`;

  function gpuRenderer(gl, buffer, images) {
    function shader(type, source) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    }
    const program = gl.createProgram();
    const shaders = [shader(gl.VERTEX_SHADER, vertexShader), shader(gl.FRAGMENT_SHADER, fragmentShader)];
    for (const s of shaders) gl.attachShader(program, s);
    gl.linkProgram(program);
    for (const s of shaders) gl.deleteShader(s);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const attributes = {},
      uniforms = {};
    for (const key of ["position", "normal", "inputUV", "inputAO"]) {
      attributes[key] = gl.getAttribLocation(program, key);
      gl.enableVertexAttribArray(attributes[key]);
    }
    for (const key of [
      "rotation",
      "offset",
      "center",
      "scale",
      "color",
      "metallic",
      "coat",
      "seated",
      "kind",
      "diffuseMap",
      "aoMap",
    ]) {
      uniforms[key] = gl.getUniformLocation(program, key);
    }
    const vertex = gl.createBuffer(),
      indices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertex);
    gl.bufferData(gl.ARRAY_BUFFER, buffer, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, buffer, gl.STATIC_DRAW);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const textures = [null, ...images].map((image) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      else
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          1,
          1,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          new Uint8Array([255, 255, 255, 255]),
        );
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return tex;
    });
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0, 0, 0, 0);
    gl.uniform1i(uniforms.diffuseMap, 0);
    gl.uniform1i(uniforms.aoMap, 1);
    return (view, w, h) => {
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2fv(uniforms.center, view.center);
      gl.uniform2f(uniforms.scale, (2 * view.pxPerCm) / w, (2 * view.pxPerCm) / h);
      for (const mesh of model.meshes) {
        if (!view.visible[mesh.part]) continue;
        const part = view.parts[mesh.part],
          mat = model.materials[mesh.m];
        gl.uniformMatrix3fv(uniforms.rotation, false, part.r);
        gl.uniform3fv(uniforms.offset, part.t);
        gl.uniform3fv(uniforms.color, mat.color);
        gl.uniform1f(uniforms.metallic, mat.metallic);
        gl.uniform1f(uniforms.coat, mat.coat);
        gl.uniform1f(uniforms.seated, mesh.part < 2 ? 0 : 1 - view.extracted[mesh.part - 2]);
        gl.uniform1f(uniforms.kind, mat.led ? 2 : mat.map >= 0 ? 1 : 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, textures[mat.map + 1]);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, textures[mat.ao + 1]);
        gl.vertexAttribPointer(attributes.position, 3, gl.SHORT, false, stride, mesh.v);
        gl.vertexAttribPointer(attributes.normal, 3, gl.BYTE, true, stride, mesh.v + 6);
        gl.vertexAttribPointer(attributes.inputUV, 2, gl.SHORT, false, stride, mesh.v + 10);
        gl.vertexAttribPointer(attributes.inputAO, 2, gl.SHORT, false, stride, mesh.v + 14);
        gl.drawElements(gl.TRIANGLES, mesh.n, gl.UNSIGNED_SHORT, mesh.i);
      }
    };
  }

  function softwareRenderer(ctx, buffer, images) {
    const input = new DataView(buffer);
    const textures = images.map((image) => {
      const tile = document.createElement("canvas");
      tile.width = image.width;
      tile.height = image.height;
      const context = tile.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      return { pixels: context.getImageData(0, 0, tile.width, tile.height).data, w: tile.width, h: tile.height };
    });
    function texel(texture, u, v) {
      const x = Math.min(texture.w - 1, Math.floor((u - Math.floor(u)) * texture.w));
      const y = Math.min(texture.h - 1, Math.floor((1 - v + Math.floor(v)) * texture.h));
      return 4 * (y * texture.w + x);
    }
    const meshes = model.meshes.map((mesh) => {
      const count = (mesh.i - mesh.v) / stride;
      const positions = new Float32Array(3 * count),
        norms = new Float32Array(3 * count);
      const albedo = new Float32Array(3 * count),
        ao = new Float32Array(count);
      const material = model.materials[mesh.m],
        map = textures[material.map],
        ambient = textures[material.ao];
      for (let i = 0; i < count; i++) {
        const at = mesh.v + i * stride,
          k = i * 3;
        const mapAt = map
          ? texel(map, input.getInt16(at + 10, true) / 8192, input.getInt16(at + 12, true) / 8192)
          : 0;
        for (let j = 0; j < 3; j++) {
          positions[k + j] = input.getInt16(at + j * 2, true) / 4096;
          norms[k + j] = input.getInt8(at + 6 + j) / 127;
          albedo[k + j] = map ? Math.pow(map.pixels[mapAt + j] / 255, 2.2) : material.color[j];
        }
        ao[i] = ambient
          ? ambient.pixels[
              texel(ambient, input.getInt16(at + 14, true) / 8192, input.getInt16(at + 16, true) / 8192)
            ] / 255
          : 1;
      }
      return {
        ...mesh,
        positions,
        norms,
        albedo,
        ao,
        material,
        screen: new Float32Array(6 * count),
        indices: new Uint16Array(buffer, mesh.i, mesh.n),
      };
    });
    let depth, output;
    // A lookup table keeps the fallback responsive when GPU rendering is disabled.
    const srgb = Array.from({ length: 1281 }, (_, i) => {
      const linear = i / 1024;
      const exposed = Math.min(linear, 0.82) + 0.185 * (1 - Math.exp(-Math.max(linear - 0.82, 0) / 0.22));
      return 255 * Math.pow(exposed, 1 / 2.2);
    });
    const display = (linear) => srgb[Math.min(1280, Math.max(0, Math.round(linear * 1024)))];
    return (view, w, h) => {
      if (!output || output.width !== w || output.height !== h) {
        output = ctx.createImageData(w, h);
        depth = new Float32Array(w * h);
      }
      output.data.fill(0);
      depth.fill(-Infinity);
      for (const mesh of meshes) {
        if (!view.visible[mesh.part] || mesh.material.led) continue;
        const { r, t } = view.parts[mesh.part],
          { positions, norms, screen, albedo, material, ao } = mesh;
        for (let i = 0, j = 0, k = 0; i < positions.length; i += 3, j += 6, k++) {
          const x = positions[i],
            y = positions[i + 1],
            z = positions[i + 2];
          screen[j] = w / 2 + (r[0] * x + r[3] * y + r[6] * z + t[0] - view.center[0]) * view.pxPerCm;
          screen[j + 1] = h / 2 - (r[1] * x + r[4] * y + r[7] * z + t[1] - view.center[1]) * view.pxPerCm;
          screen[j + 2] = r[2] * x + r[5] * y + r[8] * z + t[2];
          const nx = norms[i],
            ny = norms[i + 1],
            nz = norms[i + 2];
          const a = r[0] * nx + r[3] * ny + r[6] * nz,
            b = r[1] * nx + r[4] * ny + r[7] * nz,
            c = r[2] * nx + r[5] * ny + r[8] * nz;
          const seating = mesh.part < 2 ? 0 : 1 - view.extracted[mesh.part - 2];
          const wellHeight = clamp((y + 0.7) / 1.6, 0, 1);
          const contact = 1 - seating * 0.23 * (1 - wellHeight * wellHeight * (3 - 2 * wellHeight));
          const lit =
            (0.67 +
              0.1 * b +
              0.28 * Math.max(0, -0.44 * a + 0.77 * b + 0.53 * c) +
              0.092 * Math.max(0, 0.68 * a + 0.21 * b + 0.7 * c) +
              0.07 * Math.max(0, c)) *
            (0.42 + 0.58 * ao[k]) *
            contact;
          const rx = 2 * c * a,
            ry = 2 * c * b,
            rz = 2 * c * c - 1;
          const strip = clamp((-0.626 * rx + 0.554 * ry + 0.536 * rz - 0.69) / 0.07, 0, 1);
          const top = clamp((0.57 * rx + 0.815 * ry - 0.095 * rz - 0.82) / 0.05, 0, 1);
          const rim = Math.max(0, 1 - Math.abs(c)) ** 3;
          const sideStrip =
            clamp((0.068 - Math.abs(Math.abs(rx) - 0.78)) / 0.054, 0, 1) *
            clamp((ry + 0.55) / 0.45, 0, 1) *
            clamp((0.85 - ry) / 0.4, 0, 1) *
            clamp((rz + 0.45) / 0.55, 0, 1);
          const gloss =
            (0.036 * strip + 0.034 * top + 0.036 * rim + 0.16 * sideStrip) * (0.42 + 0.58 * material.coat);
          const metal =
            (0.61 + 0.29 * clamp(ry * 0.55 + 0.5, 0, 1) + 0.35 * strip + 0.32 * top) * (0.78 + 0.22 * ao[k]);
          for (let channel = 0; channel < 3; channel++) {
            const color = albedo[i + channel];
            screen[j + 3 + channel] = display(
              mix(color * lit + gloss, color * metal + 0.12 * rim + 0.085 * strip, material.metallic),
            );
          }
        }
        for (let i = 0; i < mesh.indices.length; i += 3) {
          const a = mesh.indices[i] * 6,
            b = mesh.indices[i + 1] * 6,
            c = mesh.indices[i + 2] * 6;
          const ax = screen[a],
            ay = screen[a + 1],
            bx = screen[b],
            by = screen[b + 1],
            cx = screen[c],
            cy = screen[c + 1];
          const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
          if (Math.abs(den) < 0.01) continue;
          const minX = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
            maxX = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
          const minY = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)),
            maxY = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
          for (let py = minY; py <= maxY; py++) {
            let u = ((by - cy) * (minX + 0.5 - cx) + (cx - bx) * (py + 0.5 - cy)) / den;
            let v = ((cy - ay) * (minX + 0.5 - cx) + (ax - cx) * (py + 0.5 - cy)) / den;
            for (let px = minX; px <= maxX; px++, u += (by - cy) / den, v += (cy - ay) / den) {
              const s = 1 - u - v;
              if (u < -0.00001 || v < -0.00001 || s < -0.00001) continue;
              const id = py * w + px,
                z = u * screen[a + 2] + v * screen[b + 2] + s * screen[c + 2];
              if (z < depth[id]) continue;
              depth[id] = z;
              for (let j = 0; j < 3; j++)
                output.data[id * 4 + j] = u * screen[a + 3 + j] + v * screen[b + 3 + j] + s * screen[c + 3 + j];
              output.data[id * 4 + 3] = 255;
            }
          }
        }
      }
      ctx.putImageData(output, 0, 0);
      const led = sum(transform(view.parts[0].r, [0, -0.69, 1.0943]), view.parts[0].t);
      const x = w / 2 + (led[0] - view.center[0]) * view.pxPerCm,
        y = h / 2 - (led[1] - view.center[1]) * view.pxPerCm;
      if (view.parts[0].r[8] > 0.2 && led[2] + 0.03 >= depth[Math.floor(y) * w + Math.floor(x)]) {
        ctx.fillStyle = "#39bf7b";
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1, 0.04 * view.pxPerCm), 0, 2 * Math.PI);
        ctx.fill();
      }
    };
  }

  window.createAirScene = function createAirScene(canvas, { onError } = {}) {
    let targetOpen = 0,
      openness = 0,
      extracted = [0, 0],
      targetEars = [0, 0];
    let pose = { yaw: 0, pitch: 0, roll: 0 },
      render = null,
      pending = 0,
      lastTime = 0;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let lastView;
    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    const cpu = gl ? null : canvas.getContext("2d");
    const update = () => {
      if (!pending && render) pending = requestAnimationFrame(draw);
    };
    function draw(now) {
      pending = 0;
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) {
        lastTime = 0;
        return;
      }
      const pixelRatio = Math.min(devicePixelRatio || 1, gl ? 2 : 1.2);
      const width = Math.max(1, Math.round(w * pixelRatio)),
        height = Math.max(1, Math.round(h * pixelRatio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const elapsed = lastTime ? Math.max(1, Math.min(80, now - lastTime)) : 16;
      lastTime = now;
      const progress = reduced.matches ? 1 : 1 - Math.exp(-elapsed / 69);
      const toward = (a, b) => (Math.abs(a - b) < 0.007 ? b : mix(a, b, progress));
      openness = toward(openness, targetOpen);
      extracted = extracted.map((value, i) => toward(value, targetEars[i]));
      const view = frame(pose, openness, extracted, width, height);
      lastView = view;
      render(view, width, height);
      canvas.dataset.renderer = gl ? "webgl" : "canvas2d";
      if (openness !== targetOpen || extracted.some((v, i) => v !== targetEars[i])) update();
      else lastTime = 0;
    }
    const ready = resources().then(([buffer, images]) => {
      if (!gl && !cpu) throw new Error("A drawing context is unavailable");
      render = gl ? gpuRenderer(gl, buffer, images) : softwareRenderer(cpu, buffer, images);
      update();
    });
    const showError = (error) => {
      canvas.dataset.renderer = "unavailable";
      if (onError) onError(error);
    };
    ready.catch(showError);
    new ResizeObserver(update).observe(canvas);
    if (gl) {
      canvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        render = null;
        canvas.dataset.renderer = "restoring";
      });
      canvas.addEventListener("webglcontextrestored", () => {
        resources()
          .then(([buffer, images]) => {
            render = gpuRenderer(gl, buffer, images);
            update();
          })
          .catch(showError);
      });
    }
    function setPose(next) {
      for (const key of ["yaw", "pitch", "roll"]) if (Number.isFinite(next[key])) pose[key] = next[key] % 360;
      update();
    }
    return {
      ready,
      resize: update,
      getPose: () => ({ ...pose }),
      hitClosedCase(clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return false;
        const scaleX = lastView ? canvas.width : rect.width;
        const scaleY = lastView ? canvas.height : rect.height;
        const view = lastView || frame(pose, 0, [0, 0], scaleX, scaleY);
        const rot = view.parts[0].r;
        const center = transform(rot, caseCenter);
        const x = ((clientX - rect.left) / rect.width - .5) * scaleX / view.pxPerCm + view.center[0] - center[0];
        const y = (.5 - (clientY - rect.top) / rect.height) * scaleY / view.pxPerCm + view.center[1] - center[1];
        return edgeNormals.every(([nx, ny]) => {
          const reach = edgeRadius + coreHalf[0] * Math.abs(nx * rot[0] + ny * rot[1])
            + coreHalf[1] * Math.abs(nx * rot[3] + ny * rot[4])
            + coreHalf[2] * Math.abs(nx * rot[6] + ny * rot[7]);
          return Math.abs(nx * x + ny * y) <= reach;
        });
      },
      setPose,
      orbit(dx, dy) {
        setPose({ yaw: pose.yaw + dx * 0.65, pitch: pose.pitch + dy * 0.65 });
      },
      setLid(open, immediate = false) {
        targetOpen = open ? 1 : 0;
        if (immediate) openness = targetOpen;
        update();
      },
      setEar(side, inCase) {
        const index = side === "left" ? 0 : side === "right" ? 1 : -1;
        if (index < 0) return;
        targetEars[index] = inCase ? 0 : 1;
        if (openness < 0.65) extracted[index] = targetEars[index];
        update();
      },
    };
  };
})();

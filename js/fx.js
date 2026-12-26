/* Water. One WebGL2 canvas behind the page runs a small wave simulation that the mouse,
   fingers and scrolling push around. It bends the hero artwork and the name; further down
   the page the city lights shimmer on it. Also here: smooth wheel scrolling, reveals, magnetic
   buttons and the portrait distortion.
   The page works without any of this, and reduced motion gets one still frame.
   The images come from js/art.js as data: URLs, because browsers refuse to use image files
   in WebGL when index.html is opened straight from disk. */

(() => {
  const root = document.documentElement;
  const canvas = document.getElementById("water");
  if (!canvas) return;
  window.fxReady = true;

  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mix = (a, b, k) => a + (b - a) * k;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const loadImage = (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  const compile = (gl, vert, frag) => {
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog) || gl.getShaderInfoLog(gl.getAttachedShaders(prog)[1]) || "shader");
    }
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(prog, i).name;
      u[name.replace("[0]", "")] = gl.getUniformLocation(prog, name);
    }
    return { prog, u };
  };

  // ------------------------------------------------------------------ shaders
  const QUAD = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

  // r = height, g = velocity. Row 0 is the top of the screen.
  const SIM = `#version 300 es
precision highp float;
uniform sampler2D tex; uniform vec2 size, cell; uniform float shift;
uniform vec4 stroke; uniform vec2 brush; uniform vec4 drops[8];
out vec4 o;
float at(vec2 uv){ return texture(tex, uv).r; }
void main(){
  vec2 uv = gl_FragCoord.xy / size; vec2 e = 1. / size;
  vec2 s = uv + vec2(0., shift);
  vec2 hv = texture(tex, s).rg;
  if (s.y < 0. || s.y > 1.) hv = vec2(0.);
  float avg = .25 * (at(s + vec2(e.x, 0.)) + at(s - vec2(e.x, 0.)) + at(s + vec2(0., e.y)) + at(s - vec2(0., e.y)));
  hv.g += (avg - hv.r) * 1.7;
  hv.g *= .988;
  hv.r += hv.g;
  hv.r *= .9985;
  vec2 p = uv * cell; // css pixels
  vec2 ab = stroke.zw - stroke.xy, ap = p - stroke.xy;
  float k = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-3), 0., 1.);
  float d = length(ap - ab * k) / brush.x;
  hv.r -= brush.y * (1. - d * d) * exp(-d * d); // zero on average, so it leaves rings and no dent
  for (int i = 0; i < 8; i++) {
    float q = length(p - drops[i].xy) / drops[i].z;
    hv.r -= drops[i].w * (1. - q * q) * exp(-q * q);
  }
  o = vec4(clamp(hv, -3., 3.), 0., 1.);
}`;

  const SCENE = `#version 300 es
precision highp float;
uniform sampler2D sim, art, name, figure;
uniform vec2 view, simSize, mouse; uniform float px, time, light, intro, wide;
uniform vec4 artBox, nameBox, figBox; uniform vec3 bg, fg, accent;
out vec4 o;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float H(vec2 p){ // rounded sampling, otherwise the coarse grid shows as jagged edges
  vec2 c = view / simSize * .75, u = p / view, e = c / view;
  return .25 * (texture(sim, u + e).r + texture(sim, u - e).r + texture(sim, u + vec2(e.x, -e.y)).r + texture(sim, u - vec2(e.x, -e.y)).r);
}
vec3 grade(float t){
  vec3 night = mix(bg, vec3(.030, .155, .108), smoothstep(.03, .28, t));
  night = mix(night, vec3(.075, .56, .33), smoothstep(.22, .60, t));
  night = mix(night, accent, smoothstep(.52, .84, t));
  night = mix(night, vec3(.93, 1., .96), smoothstep(.86, 1., t));
  vec3 day = mix(vec3(.045, .17, .115), vec3(.13, .40, .27), smoothstep(.03, .20, t));
  day = mix(day, vec3(.36, .66, .48), smoothstep(.16, .42, t));
  day = mix(day, vec3(.70, .88, .75), smoothstep(.40, .68, t));
  day = mix(day, vec3(.97, 1., .96), smoothstep(.68, .95, t));
  return mix(night, day, light);
}
float tone(vec2 q){ vec3 c = texture(art, q).rgb; return max(max(c.r, c.g), c.b); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, view.y * px - gl_FragCoord.y) / px;
  float e = view.x / simSize.x;
  vec2 n = vec2(H(p + vec2(e, 0.)) - H(p - vec2(e, 0.)), H(p + vec2(0., e)) - H(p - vec2(0., e)));
  // a slow swell keeps the surface alive when nobody touches it
  vec2 swell = vec2(sin(p.y * .013 + time * .9) + sin((p.x + p.y) * .007 - time * .7), cos(p.x * .011 - time * .8)) * .9;
  vec2 bend = -n * 120. + swell;
  vec3 col = bg;

  // open water further down: blurred city lights lying on it as long streaks
  {
    vec2 w = p + bend * 2.2; float y = p.y - artBox.y;
    float x = w.x / view.x + sin(y * .021 + time * .8) * .004 + sin(y * .057 - time * 1.3) * .002;
    float l = max(textureLod(art, vec2(x, .60), 4.5).r, textureLod(art, vec2(x * .8 + .1, .72), 5.).r);
    // broken into flat glints, the way lights lie on a river at night
    float wob = sin(x * 23. + time * .6) * 1.6 + sin(x * 51. - time * .9 + y * .01) * .9 + bend.y * .16;
    float glint = smoothstep(-.1, .95, sin(y * .125 + wob + time * .5) * .6 + sin(y * .047 - time * .35 + x * 11.) * .6);
    float bands = (.12 + .88 * glint) * (.6 + .4 * sin(y * .0071 + x * 6. - time * .12));
    float a = smoothstep(.16, .75, l) * bands;
    col = mix(col, accent, a * mix(.30, .24, light) * smoothstep(artBox.w * .95, artBox.w * 1.35, y));
  }

  vec2 q = (p + bend - artBox.xy) / artBox.zw;
  float below = q.y - 1.;
  float show = 1.;
  if (below > 0.) { // under the waterline: a broken reflection that sinks into the dark
    q.x += (sin(below * 170. - time * 2.1) * .0022 + sin(below * 63. + time * 1.4) * .0035) * smoothstep(0., .06, below);
    q.y = 1. - below * 1.25;
    show = .62 * (1. - smoothstep(.0, .42, below)) * (1. - .8 * light);
  }
  if (q.x > 0. && q.x < 1. && q.y > 0. && show > 0.) {
    vec2 at = artBox.xy + q * artBox.zw; // same spot in page pixels, for the hacker
    q = clamp(q + mouse * mix(vec2(-.004, -.003), vec2(.002, .001), q.y), .001, .999);
    float t = tone(q);
    // a few windows flicker
    vec2 w = floor(q * vec2(330., 190.));
    float tw = hash(w);
    t *= 1. - .5 * step(.90, tw) * step(.5, t) * step(.55, fract(time * (.05 + tw * .11) + tw * 40.)) * smoothstep(.30, .40, q.y);
    // rain
    vec2 r = p + bend * .5; r.x += r.y * .16;
    vec2 g = vec2(floor(r.x / 9.), 0.);
    float fall = fract(r.y / 520. - time * (1.1 + hash(g) * .9) + hash(g + 3.));
    float rain = step(.86, hash(g + 7.)) * smoothstep(.93, 1., fall) * smoothstep(.75, .0, abs(fract(r.x / 9.) - .5) * 4.);
    t += rain * .16 * step(below, 0.);
    vec3 c = grade(clamp(t, 0., 1.));
    // keep the copy readable: calm the art behind it
    float veilW = 1. - smoothstep(.18, .66, p.x / view.x);
    float veilT = smoothstep(.62, .98, q.y) * step(below, 0.);
    float veilDay = max(1. - smoothstep(.40, .74, p.x / view.x), smoothstep(.76, .93, q.y) * step(below, 0.));
    float veil = mix(veilT, mix(veilW * .74, veilDay, light), wide);
    c = mix(c, bg, veil);
    // the hacker stands in front, moves more with the mouse and breathes
    vec2 soft = bend * -.35;
    vec2 f = (at + soft + mouse * vec2(13., 7.) - figBox.xy) / figBox.zw;
    f.y += sin(time * 1.5) * .0022 * (1. - f.y);
    if (f.x > 0. && f.x < 1. && f.y > 0. && f.y < 1.) {
      vec4 h = texture(figure, f);
      float low = mix(veilT * .9, smoothstep(mix(.86, .78, light), mix(1., .93, light), q.y) * mix(.35, 1., light), wide);
      if (below > 0.) low = mix(.5, .94, light); // his reflection stays faint, there is text on it
      c = mix(c * (1. - h.a) + h.rgb, mix(c, bg, h.a), low);
    }
    float edge = smoothstep(0., .02, q.x) * smoothstep(1., .98, q.x);
    col = mix(col, c, show * mix(1., edge, wide * step(1.001, view.x / artBox.z)) * smoothstep(0., .7, intro));
  }

  // light catching the ripples
  float lit = dot(n, vec2(-.55, -.83));
  float crest = smoothstep(.02, .30, lit), trough = smoothstep(.02, .34, -lit);
  col = mix(col, mix(mix(accent, vec3(1.), .25), vec3(1.), light), crest * mix(.34, .75, light));
  col = mix(col, mix(vec3(0.), accent, light), trough * mix(.40, .16, light));

  // the name lies in the water too
  if (nameBox.z > 0.) {
    // letters bend, but only so far that they can still be read
    vec2 b = bend * 1.15 / (1. + length(bend) / (nameBox.z * .030)) + vec2(sin(p.y * .09 + time * 3.) * 26., 0.) * (1. - smoothstep(.15, 1., intro));
    vec2 t = (p + b - nameBox.xy) / nameBox.zw;
    if (t.x > 0. && t.x < 1. && t.y > 0. && t.y < 1.) {
      float a = texture(name, t).r;
      float wipe = smoothstep(t.x - .15, t.x + .15, intro * 1.35 - .12);
      vec3 c = mix(fg, accent, clamp(crest * .85 + trough * .5, 0., 1.));
      col = mix(col, c, a * wipe);
    }
  }
  o = vec4(col, 1.);
}`;

  // ------------------------------------------------------------------ state
  let W = 1, H = 1, px = 1, quality = 1, scrollY = window.scrollY, prevScroll = scrollY;
  let time = 0, intro = 0, light = root.dataset.theme === "light" ? 1 : 0;
  const pointer = { x: 0, y: 0, lx: 0, ly: 0, fresh: true, push: 0, mx: 0, my: 0, tx: 0, ty: 0 };
  let drops = [];
  const drop = (x, y, radius, power) => {
    if (drops.length < 40) drops.push([x, y, radius, power]);
  };

  const hero = document.querySelector(".hero");
  const heroName = document.querySelector(".hero__name");
  const nameWords = $$(".hero__name .word");

  let gl = null, sim, scene, simTex = [], simFbo = [], simW = 1, simH = 1, artTex, figTex, nameTex, nameBox = null;
  let images = null;

  const texture = (filter) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };

  const setup = () => {
    gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
    if (!gl) return false;
    if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) return (gl = null), false;
    sim = compile(gl, QUAD, SIM);
    scene = compile(gl, QUAD, SCENE);
    gl.bindVertexArray(gl.createVertexArray());
    simTex = [texture(gl.LINEAR), texture(gl.LINEAR)];
    simFbo = simTex.map(() => gl.createFramebuffer());
    simW = 0;
    artTex = texture(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, images.city);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    figTex = texture(gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, images.figure);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    nameTex = texture(gl.LINEAR);
    return true;
  };

  // The name is drawn once into a texture, letter by letter so it lines up with the real <h1>
  const drawName = () => {
    if (!gl || !heroName) return;
    const box = heroName.getBoundingClientRect();
    const style = getComputedStyle(heroName);
    const size = parseFloat(style.fontSize), pad = size * 0.5, scale = Math.min(px * 1.25, 2.5);
    const c = document.createElement("canvas");
    c.width = Math.ceil((box.width + pad * 2) * scale);
    c.height = Math.ceil((box.height + pad * 2) * scale);
    const g = c.getContext("2d");
    g.scale(scale, scale);
    g.fillStyle = "#fff";
    g.font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
    for (const word of nameWords) {
      const r = word.getBoundingClientRect(), text = word.textContent;
      const m = g.measureText(text), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
      const base = r.top - box.top + pad + (r.height - up - down) / 2 + up;
      const step = r.width / text.length;
      for (let i = 0; i < text.length; i++) g.fillText(text[i], r.left - box.left + pad + i * step, base);
    }
    gl.bindTexture(gl.TEXTURE_2D, nameTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c);
    nameBox = [box.left - pad, box.top + window.scrollY - pad, box.width + pad * 2, box.height + pad * 2];
  };

  const resize = () => {
    const w = root.clientWidth, h = window.innerHeight;
    // Mobile address bars change only the height, by a little: not worth a restart
    const minor = w === W && Math.abs(h - H) < 130 && simW;
    W = w;
    H = h;
    px = Math.min(window.devicePixelRatio || 1, 1.75) * quality;
    canvas.width = Math.round(W * px);
    canvas.height = Math.round(H * px);
    if (!gl) return;
    if (!minor) {
      const cell = Math.max(W, H) > 1100 ? 4.5 : 3.5;
      simW = Math.round(W / cell);
      simH = Math.round(H / cell);
      simTex.forEach((t, i) => {
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, simW, simH, 0, gl.RGBA, gl.HALF_FLOAT, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, simFbo[i]);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      });
    }
    drawName();
    wake();
  };

  // ------------------------------------------------------------------ drawing
  const DARK = { bg: [11, 13, 12], fg: [225, 232, 227], accent: [78, 240, 142] };
  const LIGHT = { bg: [246, 247, 244], fg: [17, 26, 20], accent: [11, 122, 61] };
  const colour = (k) => DARK[k].map((v, i) => mix(v, LIGHT[k][i], light) / 255);

  const stepSim = (shift, stroke, power, batch) => {
    gl.useProgram(sim.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, simFbo[1]);
    gl.viewport(0, 0, simW, simH);
    gl.bindTexture(gl.TEXTURE_2D, simTex[0]);
    gl.uniform2f(sim.u.size, simW, simH);
    gl.uniform2f(sim.u.cell, W, H);
    gl.uniform1f(sim.u.shift, shift);
    gl.uniform4f(sim.u.stroke, ...stroke);
    gl.uniform2f(sim.u.brush, W < 760 ? 17 : 22, power);
    const flat = new Float32Array(32).fill(1);
    for (let i = 0; i < 8; i++) flat.set(batch[i] || [0, 0, 1, 0], i * 4);
    gl.uniform4fv(sim.u.drops, flat);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    simTex.reverse();
    simFbo.reverse();
  };

  // Where the artwork sits: full cover on wide screens, the hacker's side of it on phones
  const artBox = () => {
    const heroH = hero ? hero.offsetHeight : H;
    const wide = W > 900;
    const drift = wide ? scrollY * 0.72 : scrollY * 0.86;
    if (wide) {
      const s = Math.max((W * 1.04) / 1672, (Math.min(heroH, H) * 1.02) / 941);
      const w = 1672 * s, h = 941 * s;
      return { wide, box: [W - w + W * 0.02, Math.min(0, H - h) * 0.55 - H * 0.01 - drift, w, h] };
    }
    const h = Math.max(H * 0.56, W * 1.02), w = (h * 1672) / 941;
    return { wide, box: [W - w * 1.0, 40 - drift, w, h] };
  };

  const draw = () => {
    if (!gl) return;
    const { wide, box } = artBox();
    const bg = colour("bg"), fg = colour("fg"), accent = colour("accent");
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND);
    gl.useProgram(scene.prog);
    [simTex[0], artTex, nameTex, figTex].forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
    gl.activeTexture(gl.TEXTURE0);
    const u = scene.u;
    gl.uniform1i(u.sim, 0);
    gl.uniform1i(u.art, 1);
    gl.uniform1i(u.name, 2);
    gl.uniform1i(u.figure, 3);
    const k = box[2] / 1672, fw = (wide ? 800 : 690) * k;
    gl.uniform4f(u.figBox, wide ? Math.min(box[0] + 1262 * k, W - fw * 0.47) - fw / 2 : W * 0.5 - fw * 0.5, box[1] + box[3] - fw * (wide ? 1.06 : 1.02), fw, fw * 1.1);
    gl.uniform2f(u.view, W, H);
    gl.uniform2f(u.simSize, simW, simH);
    gl.uniform2f(u.mouse, pointer.mx, pointer.my);
    gl.uniform1f(u.px, canvas.height / H);
    gl.uniform1f(u.time, time % 2000);
    gl.uniform1f(u.light, light);
    gl.uniform1f(u.intro, intro);
    gl.uniform1f(u.wide, wide ? 1 : 0);
    gl.uniform4f(u.artBox, ...box);
    gl.uniform4f(u.nameBox, ...(nameBox && scrollY < H * 1.5 ? [nameBox[0], nameBox[1] - scrollY, nameBox[2], nameBox[3]] : [0, 0, 0, 0]));
    gl.uniform3f(u.bg, ...bg);
    gl.uniform3f(u.fg, ...fg);
    gl.uniform3f(u.accent, ...accent);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

  };

  // ------------------------------------------------------------------ loop
  let raf = 0, last = 0, slow = 16, frames = 0, nextRain = 0, debt = 0;
  const progress = document.querySelector(".progress");
  const ring = document.querySelector(".cursor-ring");
  const ringAt = { x: 0, y: 0, s: 1 };

  const frame = (now) => {
    raf = 0;
    const ms = last ? now - last : 16.7;
    last = now;
    const dt = Math.min(ms, 50) / 16.67;
    glide(dt);
    scrollY = window.scrollY;
    const dy = scrollY - prevScroll;
    prevScroll = scrollY;
    const wantLight = root.dataset.theme === "light" ? 1 : 0;

    if (still.matches) {
      intro = 1;
      light = wantLight;
      draw();
      return;
    }
    time += (dt * 16.67) / 1000;
    intro = Math.min(1, intro + dt * 0.011);
    light = Math.abs(wantLight - light) < 0.01 ? wantLight : mix(light, wantLight, 1 - Math.pow(0.88, dt));
    const ease = 1 - Math.pow(0.93, dt);
    pointer.mx = mix(pointer.mx, pointer.tx, ease);
    pointer.my = mix(pointer.my, pointer.ty, ease);

    if (gl) {
      // Scrolling drags the surface: a front runs in from the edge plus scattered splashes
      const v = Math.min(Math.abs(dy), 90);
      if (v > 1.5) {
        const edge = dy > 0 ? H * 0.99 : H * 0.01;
        for (let i = 0; i < 2; i++) drop(Math.random() * W, edge - Math.sign(dy) * Math.random() * H * 0.35, 16 + Math.random() * 22, (0.12 + v * 0.016) * (W < 760 ? 0.55 : 1));
      }
      // Rain on the hero
      if (time > nextRain && scrollY < H) {
        nextRain = time + 0.25 + Math.random() * 0.5;
        drop(Math.random() * W, Math.random() * H, 9 + Math.random() * 7, 0.55);
      }
      // The simulation always advances 120 steps a second, whatever the screen refresh rate
      debt = Math.min(debt + dt * 2, 6);
      const steps = Math.floor(debt);
      debt -= steps;
      const moved = Math.hypot(pointer.x - pointer.lx, pointer.y - pointer.ly);
      const power = pointer.push ? clamp(moved * 0.03, 0, 0.62) : 0;
      for (let i = 0; i < steps; i++) {
        const stroke = [pointer.lx, pointer.ly, pointer.x, pointer.y];
        stepSim(i === 0 ? dy / H : 0, stroke, i === 0 ? power : 0, i === 0 ? drops.splice(0, 8) : []);
      }
      if (steps) {
        pointer.lx = pointer.x;
        pointer.ly = pointer.y;
      }
      draw();
    }

    if (ring && finePointer) {
      const k = 1 - Math.pow(0.8, dt);
      ringAt.x = mix(ringAt.x, pointer.x, k);
      ringAt.y = mix(ringAt.y, pointer.y, k);
      ringAt.s = mix(ringAt.s, pointer.over ? 1.9 : 1, k);
      ring.style.transform = `translate(${ringAt.x}px,${ringAt.y}px) scale(${ringAt.s})`;
    }
    if (progress) progress.style.transform = `scaleX(${clamp(scrollY / Math.max(1, root.scrollHeight - H), 0, 1)})`;

    // Weak graphics: lower the resolution step by step, then stop the water altogether
    if (gl && ms < 400 && ++frames > 45) {
      slow = slow * 0.94 + ms * 0.06;
      if (slow > 27) {
        frames = 0;
        slow = 16;
        if (quality > 0.45) {
          quality *= 0.75;
          resize();
        } else if (ms > 60) {
          root.classList.add("fx-lite");
        }
      }
    }
    wake();
  };
  function wake() {
    if (raf || document.hidden) return;
    if (root.classList.contains("fx-lite")) {
      // One picture every 250 ms is enough to follow scrolling without hogging the processor
      raf = -1;
      setTimeout(() => (raf = requestAnimationFrame(frame)), 250);
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------ input
  const touchWater = (x, y) => {
    if (pointer.fresh) {
      pointer.lx = ringAt.x = x;
      pointer.ly = ringAt.y = y;
      pointer.fresh = false;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.push = 1;
  };
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    touchWater(e.clientX, e.clientY);
    pointer.tx = (e.clientX / W) * 2 - 1;
    pointer.ty = (e.clientY / H) * 2 - 1;
    pointer.over = !!e.target.closest?.("a,button");
    ring?.classList.add("is-on");
  }, { passive: true });
  root.addEventListener("pointerleave", () => {
    pointer.fresh = true;
    pointer.push = pointer.tx = pointer.ty = 0;
    ring?.classList.remove("is-on");
  });
  window.addEventListener("pointerdown", (e) => drop(e.clientX, e.clientY, 34, 2.2), { passive: true });
  // Fingers: pointermove stops as soon as the browser starts scrolling, touchmove does not
  window.addEventListener("touchstart", () => (pointer.fresh = true), { passive: true });
  window.addEventListener("touchmove", (e) => touchWater(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  window.addEventListener("touchend", () => (pointer.push = 0), { passive: true });

  // Smooth wheel scrolling. Keyboard, scrollbar, touch and anchor links stay native.
  let goal = null, at = 0;
  const glide = (dt) => {
    if (goal === null) return;
    at = mix(at, goal, 1 - Math.pow(0.885, dt));
    if (Math.abs(goal - at) < 0.5) {
      at = goal;
      goal = null;
    }
    window.scrollTo({ top: at, behavior: "instant" });
  };
  const scrollsItself = (el) => {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
    }
    return false;
  };
  if (finePointer) {
    window.addEventListener("wheel", (e) => {
      if (still.matches || e.ctrlKey || e.shiftKey || e.defaultPrevented || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (root.classList.contains("fx-lite") || scrollsItself(e.target)) return;
      e.preventDefault();
      if (goal === null) goal = at = window.scrollY;
      goal = clamp(goal + e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? H : 1), 0, root.scrollHeight - H);
      wake();
    }, { passive: false });
    for (const type of ["keydown", "pointerdown"]) window.addEventListener(type, () => (goal = null), { passive: true });
  }

  window.addEventListener("scroll", wake, { passive: true });
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => {
    last = 0;
    wake();
  });
  still.addEventListener?.("change", wake);
  new MutationObserver(wake).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  // Language changes can move the name
  new ResizeObserver(() => {
    drawName();
    wake();
  }).observe(document.body);

  // ------------------------------------------------------------------ reveals
  const typed = (el) => {
    const node = el.lastChild, full = node.textContent;
    let i = 0;
    node.textContent = " ";
    el.classList.add("is-typing");
    const id = setInterval(() => {
      node.textContent = full.slice(0, (i += 1)) || " ";
      if (i >= full.length) {
        clearInterval(id);
        el.classList.remove("is-typing");
      }
    }, 34);
  };
  const seen = new IntersectionObserver((entries) => {
    let order = 0;
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      seen.unobserve(en.target);
      en.target.style.transitionDelay = `${Math.min(order++, 5) * 80}ms`;
      en.target.classList.add("is-in");
      if (en.target.matches(".deco") && !still.matches) typed(en.target);
      // A heading surfacing makes a ring
      if (en.target.matches(".section__title")) drop(en.boundingClientRect.left + 60, Math.min(en.boundingClientRect.top, H - 30), 38, 1.3);
    }
  }, { rootMargin: "0px 0px -9% 0px" });
  $$(".deco,.section__title,.section__intro,.services li,.work__row,.review,.media li,.portrait,.about__text p,.steps li,.form,.links").forEach((el) => seen.observe(el));

  // ------------------------------------------------------------------ magnetic buttons
  if (finePointer) {
    $$(".btn,.theme-toggle").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        if (still.matches) return;
        const r = el.getBoundingClientRect();
        el.style.translate = `${((e.clientX - r.left - r.width / 2) * 0.22).toFixed(1)}px ${((e.clientY - r.top - r.height / 2) * 0.32).toFixed(1)}px`;
      });
      el.addEventListener("pointerleave", () => (el.style.translate = ""));
    });
  }

  // ------------------------------------------------------------------ portrait
  const PORTRAIT = `#version 300 es
precision highp float;
uniform sampler2D tex; uniform vec2 size, at; uniform float amp, time; uniform vec3 tint; out vec4 o;
void main(){
  vec2 uv = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size;
  vec2 d = uv - at; float l = length(d) + 1e-4;
  float w = sin(l * 46. - time * 7.) * exp(-l * 5.5) * amp;
  vec2 q = uv + d / l * w * .035;
  vec3 c = texture(tex, mix(vec2(.5), q, .97)).rgb;
  o = vec4(mix(c, tint, clamp(w, 0., 1.) * .30), 1.);
}`;
  const portrait = () => {
    const fig = document.querySelector(".portrait__view");
    if (!fig) return;
    const c = document.createElement("canvas");
    const g = c.getContext("webgl2", { antialias: false, alpha: false, depth: false });
    if (!g) return;
    c.setAttribute("aria-hidden", "true");
    c.width = c.height = 640;
    const { prog, u } = compile(g, QUAD, PORTRAIT);
    g.useProgram(prog);
    g.bindVertexArray(g.createVertexArray());
    g.bindTexture(g.TEXTURE_2D, g.createTexture());
    for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.LINEAR);
    for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, images.face);
    let x = 0.5, y = 0.5, tx = 0.5, ty = 0.5, amp = 0, over = 0, id = 0;
    const paint = (now) => {
      id = 0;
      amp = mix(amp, over, 0.07);
      x = mix(x, tx, 0.14);
      y = mix(y, ty, 0.14);
      g.viewport(0, 0, 640, 640);
      g.uniform2f(u.size, 640, 640);
      g.uniform2f(u.at, x, y);
      g.uniform1f(u.amp, amp);
      g.uniform1f(u.time, (now / 1000) % 1000);
      g.uniform3f(u.tint, 0.31, 0.94, 0.56);
      g.drawArrays(g.TRIANGLES, 0, 3);
      // Runs only while someone is touching the picture
      if (over || amp > 0.004) id = requestAnimationFrame(paint);
      else c.classList.remove("is-on");
    };
    const move = (e) => {
      if (still.matches) return;
      const r = fig.getBoundingClientRect();
      tx = (e.clientX - r.left) / r.width;
      ty = (e.clientY - r.top) / r.height;
      over = 1;
      c.classList.add("is-on");
      if (!id) id = requestAnimationFrame(paint);
    };
    fig.addEventListener("pointermove", move);
    fig.addEventListener("pointerdown", move);
    for (const type of ["pointerleave", "pointercancel"]) fig.addEventListener(type, () => (over = 0));
    fig.append(c);
  };

  // ------------------------------------------------------------------ start
  const start = async () => {
    try {
      const names = ["city", "figure", "face"];
      const loaded = await Promise.all(names.map((n) => loadImage(window.ART[n])));
      images = Object.fromEntries(names.map((n, i) => [n, loaded[i]]));
      const css = getComputedStyle(heroName);
      await Promise.race([document.fonts.load(`${css.fontWeight} 80px "IBM Plex Mono"`, "Stavro Xhardha"), new Promise((r) => setTimeout(r, 2500))]).catch(() => {});
      if (setup()) {
        root.classList.add("has-water");
        canvas.addEventListener("webglcontextlost", (e) => {
          e.preventDefault();
          gl = null;
          root.classList.remove("has-water");
        });
        canvas.addEventListener("webglcontextrestored", () => {
          if (setup()) root.classList.add("has-water");
          resize();
        });
      }
      portrait();
    } catch (err) {
      console.warn("water:", err);
      gl = null;
      root.classList.remove("has-water");
    }
    if (!gl && window.ART) {
      root.style.setProperty("--art", `url(${window.ART.city})`);
      root.style.setProperty("--figure", `url(${window.ART.figure})`);
    }
    resize();
    drop(W * 0.5, H * 0.5, 70, 2.8);
    wake();
  };
  start();
})();

"use strict";
// ฉากมีชีวิต: น้ำไหว น้ำตก พลังมังกร ตาเรือง แสงจันทร์ หมอก โคม ฟ้าแลบ และคลื่นกระแทก
// พิกัดในเชเดอร์อ้างอิงภาพฉาก 864x1536 ถ้าการ์ดจอไม่รองรับ จะเห็นภาพนิ่งตามเดิม
const SCENE = (() => {
  const canvas = document.getElementById("scene");
  const FRAME = 1000 / 30;          // 30 ภาพต่อวินาทีพอ จะได้ไม่แย่งเครื่องจากเกม
  // ถ้าการ์ดจอทำไม่ได้ (ต้องวาดด้วยซีพียู) ใช้ภาพนิ่งแทน จะได้ไม่แย่งเครื่องจากเกม
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false,
    powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
  let handle = 0, last = 0, clock = 0, ready = false, uniforms;
  let running = false, charge = 0, power = 0, heat = 0, flash = 0, flashX = .5, shock = -1, beat = -1;
  let aim = [0, 0], look = [0, 0], frames = 0, quality = 1, slow = 0, counted = 0;
  let matrix = null;
  const scenes = {};                // เชเดอร์และเท็กซ์เจอร์ของธีมที่เคยเปิดแล้ว
  let loading = 0, shownFrames = 0, started = false;

  const VERTEX = "attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}";
  // ค่าตัวเลขของแต่ละธีมถูกฝังลงในเชเดอร์ตอนคอมไพล์
  const num = (value) => value.toFixed(3);
  const vec = (values) => `vec${values.length}(${values.map(num).join(", ")})`;
  const fragment = (T) => `
precision mediump float;
varying vec2 v;
uniform sampler2D art, mask;
uniform float t, power, charge, flash, flashX, shock, beat;
uniform vec2 look;
uniform mat3 tint;
const vec2 SIZE = vec2(864., 1536.);
float hash(vec2 p){ p = fract(p * vec2(.1031, .1137)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1.)), f.x), f.y); }
float fbm(vec2 p){ return noise(p) * .55 + noise(p * 2.13) * .3 + noise(p * 4.31) * .15; }
float glow(vec2 px, vec2 at, float r){ vec2 d = (px - at) / r; return exp(-dot(d, d)); }
float lamp(vec2 px, vec2 at, float seed){
  float k = .55 + .45 * noise(vec2(t * 5.5 + seed, seed));
  return (glow(px, at, 15.) * .75 + glow(px, at, 46.) * .3) * k; }

void main(){
  // กล้องหายใจช้าๆ และเอียงตามเมาส์เล็กน้อย
  vec2 uv = (v - .5) / (1.014 + .006 * sin(t * .23)) + .5 + look / SIZE;
  vec2 px = uv * SIZE;
  vec3 m = texture2D(mask, uv).rgb;
  vec2 off = vec2(0.);

  // คลื่นกระแทกตอนรีดันเจี้ยน
  float wavefront = 0.;
  if (shock >= 0.) {
    vec2 d = px - ${vec(T.shock)};
    float r = length(d), at = shock * 1500.;
    wavefront = exp(-pow((r - at) / 48., 2.)) * max(0., 1. - shock);
    off -= d / max(r, 1.) * wavefront * 34.;
  }
  // น้ำ: ยิ่งใกล้ขอบล่างคลื่นยิ่งใหญ่
  float depth = clamp((px.y - ${num(T.water[0])}) / ${num(T.water[1])}, 0., 1.);
  float w1 = sin(px.y * (.34 - depth * .2) - t * 2.3 + noise(px * .018) * 5.);
  float w2 = noise(vec2(px.x * .016 + t * .28, px.y * .07 - t * .9)) - .5;
  off += m.r * vec2(w1 * (1.4 + depth * 5.5) + w2 * 7., w2 * (1.5 + depth * 3.));
  // มังกรขยับตัว
  off += m.b * vec2(noise(px * .011 + vec2(t * .42, 0.)) - .5, noise(px * .011 + vec2(7., t * .36)) - .5) * (6.5 + power * 3.);
  // น้ำตกไหลลง
  float fall = noise(vec2(px.x * .42, px.y * .075 ${T.rise ? "+" : "-"} t * 5.2));
  off.y += m.g * (fall - .5) * 9.;

  vec3 c = texture2D(art, uv + off / SIZE).rgb;
  float red = ${T.accent};                  // ส่วนของภาพที่เป็นสีเด่นของธีม

  // ประกายผิวน้ำ
  float spark = noise(vec2(px.x * .09 - t * .6, px.y * .33 - t * 1.7));
  c += m.r * smoothstep(.76, .96, spark) * (c * 1.5 + ${vec(T.sparkle)});
  c *= 1. + m.r * w1 * .09;
  c += m.g * smoothstep(.45, .9, fall) * ${vec(T.falls)};

  // พลังไหลรอบตัวมังกร
  vec2 moon = ${vec(T.moon)};
  vec2 q = px - moon;
  float ang = atan(q.y, q.x), rad = length(q);
  float flow = fbm(vec2(ang * 7. - t * (1.5 + power * 2.2), rad * .032 + t * .35));
  float vein = pow(smoothstep(.46, .86, flow), 2.);
  // ใกล้ถึงเวฟเป้าหมาย ฟ้ารอบตัวมืดลง มังกรเลยลุกเด่น
  c *= 1. - charge * .34 * (1. - m.b) * (1. - smoothstep(520., 760., px.y)) * smoothstep(150., 330., rad);
  c += m.b * vein * (.22 + .5 * power + .55 * charge) * ${num(T.veinPower)} * (${vec(T.vein)} * (.3 + red) + ${vec(T.veinBase)});
  // วงพลังแผ่จากดวงจันทร์
  float ripple = fract(t * (.32 + charge * .5));
  c += ${vec(T.ripple)} * exp(-pow((rad - 170. - ripple * 480.) / (10. + ripple * 26.), 2.)) * (1. - ripple) * power * (.2 + .35 * charge);
  c += m.b * red * (.07 + .07 * sin(t * 2.1)) * (.4 + power);

  // แสงจันทร์แผ่เป็นลำ และไอพลังรอบดวง
  float spoke = noise(vec2(ang * 11. + t * .22, t * .11)) * noise(vec2(ang * 23. - t * .31, 3.));
  float reach = smoothstep(190., 270., rad) * exp(-max(0., rad - 250.) / 270.);
  c += ${vec(T.spoke)} * spoke * reach * (.2 + .26 * power) * ${num(T.spokePower)} * (1. - m.b * .8);
  float smoke = fbm(vec2(ang * 3.2 + t * .3, rad * .014 - t * .75));
  c += ${vec(T.smoke)} * smoothstep(.5, .85, smoke) * exp(-pow((rad - 285.) / 85., 2.)) * (.1 + .3 * power + .3 * charge);
  c += ${vec(T.moonGlow)} * glow(px, moon, 190.) * (.045 + .035 * sin(t * .8));

  // ตามังกร
  float pulse = .62 + .38 * sin(t * (2.2 + charge * 5.));
  float blaze = (.46 + .42 * power + .34 * charge) * pulse + max(0., beat) * 1.2;
  for (int i = 0; i < 2; i++) {
    vec2 e = i == 0 ? ${vec(T.eyes[0])} : ${vec(T.eyes[1])};
    vec2 d = px - e;
    c += ${vec(T.eyeCore)} * (glow(px, e, 6.5) * 1.1 + glow(px, e, 22. + 7. * charge) * (.32 + .08 * charge)) * blaze;
    c += ${vec(T.eyeRay)} * exp(-d.y * d.y / 5.) * exp(-abs(d.x) / (24. + 44. * charge)) * blaze * (.18 + .5 * power * charge);
  }

  // โคมไฟ
  float l = ${T.lamps.map((at, i) => `lamp(px, ${vec(at)}, ${num(i + 1)})`).join(" + ")};
  c += ${vec(T.lamp)} * l * .55;
  // หน้าต่างเจดีย์วูบไหว
  float tower = glow(px, ${vec(T.tower)}, 150.);
  c *= 1. + tower * red * (.12 + .12 * sin(t * 1.9 + px.y * .02));

  // หมอกลอยสองชั้น
  float band = exp(-pow((px.y - ${num(T.band[0])}) / 66., 2.)) + .6 * exp(-pow((px.y - ${num(T.band[1])}) / 80., 2.)) * smoothstep(110., 260., abs(px.x - 432.));
  float haze = fbm(vec2(px.x * .0075 - t * .09, px.y * .018 + t * .02));
  c = mix(c, ${vec(T.haze)}, clamp(smoothstep(.42, .9, haze) * band * ${num(T.hazePower)}, 0., 1.));

  // ฟ้าแลบ
  float sky = 1. - smoothstep(420., 760., px.y);
  float side = exp(-pow((uv.x - flashX) * 2.1, 2.));
  c += flash * sky * (c * 1.7 + ${vec(T.flash)} * fbm(px * .012)) * (.35 + side);
  c += flash * m.r * side * c * .8;
  c += ${vec(T.wave)} * wavefront * .75;
  // จังหวะเต้นเมื่อเวฟเปลี่ยน
  c *= 1. + max(0., beat) * .12 * (m.b + glow(px, moon, 300.));

  gl_FragColor = vec4(clamp(tint * clamp(c, 0., 1.), 0., 1.), 1.);
}`;

  // สูตรเดียวกับ hue-rotate ของ CSS (เรียงเป็นคอลัมน์ตามที่ WebGL ต้องการ)
  function rotation(degrees) {
    const c = Math.cos(degrees * Math.PI / 180), s = Math.sin(degrees * Math.PI / 180);
    return new Float32Array([
      .213 + c * .787 - s * .213, .213 - c * .213 + s * .143, .213 - c * .213 - s * .787,
      .715 - c * .715 - s * .715, .715 + c * .285 + s * .140, .715 - c * .715 + s * .715,
      .072 - c * .072 + s * .928, .072 - c * .072 - s * .283, .072 + c * .928 + s * .072]);
  }

  async function build(theme) {
    // คอมไพล์เชเดอร์บางเครื่องใช้เวลานาน ให้การ์ดจอทำเบื้องหลัง หน้าจอจะได้ไม่ค้าง
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    const program = gl.createProgram();
    const shaders = [];
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment(theme)]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      shaders.push(shader);
    }
    gl.bindAttribLocation(program, 0, "p");
    gl.linkProgram(program);
    while (parallel && !gl.isContextLost() && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) await wait(60);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(shaders.map((s) => gl.getShaderInfoLog(s)).join("") + gl.getProgramInfoLog(program));
    }
    const found = {};
    for (const name of ["art", "mask", "t", "power", "charge", "flash", "flashX", "shock", "beat", "look", "tint"]) {
      found[name] = gl.getUniformLocation(program, name);
    }
    return { program, uniforms: found };
  }

  // เตรียมฉากของธีมที่เลือกอยู่ ระหว่างนั้นเห็นภาพนิ่งของธีมนั้นไปก่อน
  async function load() {
    const name = THEME.name, turn = ++loading;
    const stale = () => turn !== loading;
    ready = false;
    shownFrames = 0;
    canvas.classList.remove("ready");
    sync();
    try {
      if (!scenes[name]) {
        const made = await build(THEME.list[name].scene);
        const images = await Promise.all([picture("--art-plate"), picture("--art-mask")]);
        if (stale()) return;                  // ผู้ใช้เปลี่ยนธีมอีกรอบระหว่างรอ
        made.textures = images.map((image, unit) => texture(unit, image));
        scenes[name] = made;
      }
      if (stale()) return;
      const scene = scenes[name];
      gl.useProgram(scene.program);
      scene.textures.forEach((item, unit) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, item); });
      uniforms = scene.uniforms;
      gl.uniform1i(uniforms.art, 0);
      gl.uniform1i(uniforms.mask, 1);
      ready = true;
      sync();
    } catch (error) {
      console.warn("ใช้ภาพนิ่งแทน:", error);
    }
  }

  // รูปฝังอยู่ใน art.css อยู่แล้ว ดึงมาใช้เป็นเท็กซ์เจอร์ได้เลย
  function picture(name) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name);
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = value.slice(value.indexOf("data:"), value.lastIndexOf('"'));
    });
  }

  function texture(unit, image) {
    const item = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, item);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) {
      gl.texParameteri(gl.TEXTURE_2D, key, value);
    }
    return item;
  }

  function resize() {
    const box = canvas.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(240, Math.round(Math.min(720, (box.width || 480) * scale) * quality));
    const h = Math.round(w * 853 / 480);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  }

  function draw(time) {
    handle = requestAnimationFrame(draw);
    if (time - last < FRAME - 2) return;
    const dt = Math.min(.1, (time - last) / 1000 || .033);
    // เฟรมช้าติดกันหลายวินาที แปลว่าเครื่องหนัก ลดความคมของฉากลง
    slow += dt > .05 ? 1 : 0;
    counted += 1;
    if (counted >= 90) {
      if (slow > 45 && quality > .5) { quality *= .75; resize(); }
      slow = 0; counted = 0;
    }
    last = time;
    clock = (clock + dt) % 3600;
    power += ((running ? 1 : 0) - power) * Math.min(1, dt * 2.2);
    heat += (charge - heat) * Math.min(1, dt * 2.5);
    flash = Math.max(0, flash - dt * 3.4);
    beat = Math.max(-1, beat - dt * 1.7);
    if (shock >= 0) { shock += dt / 1.25; if (shock >= 1) shock = -1; }
    look = look.map((value, i) => value + (aim[i] - value) * Math.min(1, dt * 3));
    const flicker = flash > .35 && flash < .55 ? flash * .25 : flash;
    gl.uniform1f(uniforms.t, clock);
    gl.uniform1f(uniforms.power, power);
    gl.uniform1f(uniforms.charge, heat ** 2);
    gl.uniform1f(uniforms.flash, flicker);
    gl.uniform1f(uniforms.flashX, flashX);
    gl.uniform1f(uniforms.shock, shock);
    gl.uniform1f(uniforms.beat, beat);
    gl.uniform2f(uniforms.look, look[0], look[1]);
    gl.uniformMatrix3fv(uniforms.tint, false, matrix);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    frames += 1;
    shownFrames += 1;
    if (shownFrames === 2) canvas.classList.add("ready");
  }

  function sync() {
    const body = document.body.classList;
    const wanted = ready && !document.hidden && body.contains("show-main") && !body.contains("mini") && !body.contains("no-fx");
    if (wanted && !handle) { resize(); last = 0; handle = requestAnimationFrame(draw); }
    if (!wanted && handle) { cancelAnimationFrame(handle); handle = 0; shock = -1; flash = 0; }
    canvas.hidden = body.contains("no-fx");
  }

  const wait = (ms) => new Promise((done) => setTimeout(done, ms));

  async function start() {
    if (!gl) return;
    try {
      await wait(2600);                       // รอฉากเปิดเล่นจบก่อน ระหว่างนี้เห็นภาพนิ่ง
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      started = true;
      await load();
    } catch (error) {
      console.warn("ใช้ภาพนิ่งแทน:", error);
    }
  }

  THEME.onChange(() => { if (gl && started && !gl.isContextLost()) load(); });
  canvas.addEventListener("webglcontextlost", () => { loading += 1; ready = false; canvas.classList.remove("ready"); sync(); });
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("resize", () => { if (handle) resize(); });
  document.addEventListener("pointermove", (event) => {
    aim = [(event.clientX / window.innerWidth - .5) * -9, (event.clientY / window.innerHeight - .5) * -7];
  });
  document.addEventListener("pointerleave", () => { aim = [0, 0]; });
  matrix = rotation(0);
  start();

  return {
    set(state) { running = state.running; charge = state.charge; },
    hue(degrees) { matrix = rotation(degrees); },
    flash(x, strength = 1) { if (handle) { flash = strength; flashX = x; } },
    shock() { if (handle) { shock = 0; flash = .8; flashX = .5; } },
    beat() { if (handle) beat = 1; },
    active: () => Boolean(handle),
    frames: () => frames,
  };
})();

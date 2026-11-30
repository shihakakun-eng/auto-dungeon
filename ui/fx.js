"use strict";
// กลีบซากุระ ประกายไฟ และคลื่นตอนรีดันเจี้ยน วาดบน canvas ชั้นเดียว
const FX = (() => {
  const canvas = document.getElementById("fx");
  const pen = canvas.getContext("2d");
  const random = (low, high) => low + Math.random() * (high - low);
  const FRAME = 1000 / 30;          // 30 ภาพต่อวินาทีพอ จะได้ไม่แย่งเครื่องจากเกม
  let width = 0, height = 0, last = 0, handle = 0;
  let enabled = true, active = false, hue = 0;
  let petals = [], embers = [], bursts = [], rings = [];
  const layers = [];                // ชั้นวาดเพิ่มจาก epic.js

  // แปลงพิกัดภาพ 941x1672 เป็นพิกัดหน้าต่าง (สูตรเดียวกับ fit() ใน app.js)
  function view() {
    const s = Math.min(width / 941, height / 1672);
    const left = (width - 941 * s) / 2;
    return { s, x: (v) => left + v * s, y: (v) => v * s };
  }

  function petal(anywhere) {
    return {
      x: random(-20, width + 60), y: anywhere ? random(-20, height) : random(-60, -10),
      size: random(3.5, 8.5), fall: random(16, 42), drift: random(-26, -6),
      sway: random(8, 22), phase: random(0, 6.28), spin: random(-1.6, 1.6),
      angle: random(0, 6.28), flip: random(1.2, 3), light: random(58, 80), alpha: random(.5, .95),
    };
  }

  function ember(anywhere) {
    // ลอยขึ้นจากโคมบนผิวน้ำและรอบปุ่ม (พิกัดเป็นสัดส่วนของหน้าต่าง)
    const low = Math.random() < .55;
    const x = low ? random(.04, .96) : random(.22, .78);
    const y = low ? random(.72, .86) : random(.62, .8);
    return {
      x: x * width, y: y * height, size: random(.7, 2.1), rise: random(12, 40), drift: random(-8, 8),
      life: anywhere ? Math.random() : 0, span: random(2, 4.8),
    };
  }

  function resize() {
    const scale = Math.min(window.devicePixelRatio || 1, 1.5);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    petals = Array.from({ length: Math.round(height / 36) }, () => petal(true));
    embers = Array.from({ length: 38 }, () => ember(true));
  }

  function drawPetal(p, flat) {
    const s = p.size;
    pen.save();
    pen.translate(p.x, p.y);
    pen.rotate(p.angle);
    pen.scale(1, flat);
    pen.globalAlpha = p.alpha;
    const look = THEME.now.fx;
    const color = `hsl(${(look.hue + hue + 360) % 360} ${look.sat}% ${look.lightBase + p.light * look.lightScale}%)`;
    if (look.shape === "snow") { drawSnow(p, color); pen.restore(); return; }
    pen.fillStyle = color;
    pen.beginPath();
    pen.moveTo(-s, 0);
    pen.bezierCurveTo(-s * .5, -s * .8, s * .6, -s * .75, s, -s * .18);
    pen.lineTo(s * .62, 0);
    pen.lineTo(s, s * .18);
    pen.bezierCurveTo(s * .6, s * .75, -s * .5, s * .8, -s, 0);
    pen.fill();
    pen.restore();
  }

  // เกล็ดหิมะ: ชิ้นใหญ่เป็นหกแฉก ชิ้นเล็กเป็นเม็ดกลม ตอนระเบิดเป็นเศษน้ำแข็งแหลม
  function drawSnow(p, color) {
    const s = p.size * .8;
    pen.fillStyle = pen.strokeStyle = color;
    pen.beginPath();
    if (p.vx !== undefined) {
      pen.moveTo(-s * 1.5, 0); pen.lineTo(0, -s * .45); pen.lineTo(s * 1.5, 0); pen.lineTo(0, s * .45);
      pen.fill();
    } else if (p.size < 6) {
      pen.arc(0, 0, s * .45, 0, 6.29);
      pen.fill();
    } else {
      pen.lineWidth = 1;
      for (let i = 0; i < 6; i += 1) {
        const x = Math.cos(i * 1.0472), y = Math.sin(i * 1.0472);
        pen.moveTo(0, 0); pen.lineTo(x * s, y * s);
        for (const side of [-.7, .7]) {
          pen.moveTo(x * s * .55, y * s * .55);
          pen.lineTo(x * s * .55 + Math.cos(i * 1.0472 + side) * s * .35, y * s * .55 + Math.sin(i * 1.0472 + side) * s * .35);
        }
      }
      pen.stroke();
    }
  }

  function step(time) {
    handle = requestAnimationFrame(step);
    if (time - last < FRAME - 2) return;
    const dt = Math.min(.1, (time - last) / 1000 || .033);
    last = time;
    pen.clearRect(0, 0, width, height);
    const t = time / 1000;

    const main = document.body.classList.contains("show-main");
    petals.forEach((p, i) => {
      p.y += p.fall * dt;
      p.x += (p.drift + Math.sin(t * 1.3 + p.phase) * p.sway) * dt;
      p.angle += p.spin * dt;
      if (p.y > height + 20 || p.x < -40) petals[i] = petal(false);
      const flat = .35 + Math.abs(Math.sin(t * p.flip + p.phase)) * .65;
      if (main) drawPetal(p, flat);
      else if (i % 3 === 0) drawPetal({ ...p, alpha: p.alpha * .5 }, flat);     // หน้าอื่นให้อ่านง่าย
    });

    if (main) {
      pen.globalCompositeOperation = "lighter";
      embers.forEach((e, i) => {
        e.life += dt / e.span;
        e.y -= e.rise * dt * (active ? 1.5 : .7);
        e.x += e.drift * dt;
        if (e.life >= 1) { embers[i] = ember(false); return; }
        const glow = Math.sin(e.life * Math.PI) * (active ? .9 : .45);
        pen.fillStyle = `hsl(${(THEME.now.fx.ember + hue + 360) % 360} 100% 62% / ${glow * .25})`;
        pen.beginPath(); pen.arc(e.x, e.y, e.size * 3, 0, 6.29); pen.fill();
        pen.fillStyle = `hsl(${(THEME.now.fx.core + hue + 360) % 360} 100% 82% / ${glow})`;
        pen.beginPath(); pen.arc(e.x, e.y, e.size, 0, 6.29); pen.fill();
      });
      pen.globalCompositeOperation = "source-over";
    }

    if (layers.length) {
      const frame = { pen, dt, t, width, height, main, active, hue, view: view() };
      for (const layer of layers) {
        pen.save();
        layer.draw(frame);
        pen.restore();
      }
    }

    rings = rings.filter((r) => {
      r.age += dt;
      const part = r.age / .9;
      if (part >= 1) return false;
      if (part < 0) return true;
      pen.strokeStyle = `hsl(${(THEME.now.fx.ring + hue + 360) % 360} 100% 70% / ${1 - part})`;
      pen.lineWidth = 1 + 7 * (1 - part);
      pen.beginPath(); pen.arc(r.x, r.y, view().s * 110 * THEME.now.layout.size + part * r.reach, 0, 6.29); pen.stroke();
      return true;
    });

    bursts = bursts.filter((p) => {
      p.age += dt;
      p.vx *= .95; p.vy = p.vy * .95 + 120 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.angle += p.spin * 3 * dt;
      p.alpha = Math.max(0, 1 - p.age / 1.6);
      if (p.alpha <= 0) return false;
      drawPetal(p, .4 + Math.abs(Math.sin(t * p.flip * 3 + p.phase)) * .6);
      return true;
    });
  }

  function sync() {
    const wanted = enabled && !document.hidden && !document.body.classList.contains("mini");
    if (wanted && !handle) { last = 0; handle = requestAnimationFrame(step); }
    if (!wanted && handle) {
      cancelAnimationFrame(handle);
      handle = 0;
      bursts = []; rings = [];
      for (const layer of layers) layer.clear?.();
      pen.clearRect(0, 0, width, height);
    }
  }

  // จุดกลางวงเวฟ ใช้เป็นต้นกำเนิดคลื่น
  function origin() {
    const v = view(), [x, y] = THEME.now.layout.dial;
    return { x: v.x(x), y: v.y(y) };
  }

  window.addEventListener("resize", () => { resize(); });
  document.addEventListener("visibilitychange", sync);
  resize();

  return {
    layer(item) { layers.push(item); },
    running: () => Boolean(handle),
    set(options) {
      if ("enabled" in options) enabled = options.enabled;
      if ("active" in options) active = options.active;
      if ("hue" in options) { hue = options.hue; SCENE.hue(hue); }
      sync();
    },
    pulse() {
      if (!handle || !document.body.classList.contains("show-main")) return;
      SCENE.beat();
      rings.push({ ...origin(), age: 0, reach: 70 });
    },
    burst() {
      if (!handle) return;
      SCENE.shock();
      const from = document.body.classList.contains("show-main") ? origin() : { x: width / 2, y: height / 3 };
      rings.push({ ...from, age: 0, reach: width }, { ...from, age: -.18, reach: width * .7 });
      for (let i = 0; i < 90; i += 1) {
        const angle = random(0, 6.28), speed = random(80, 520);
        const start = random(70, 100);          // เริ่มนอกวง ไม่บังเลขเวฟ
        bursts.push({ ...petal(false), x: from.x + Math.cos(angle) * start,
          y: from.y + Math.sin(angle) * start, size: random(4, 11), age: 0,
          vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
      }
      const flash = document.getElementById("burst");
      flash.classList.remove("go"); void flash.offsetWidth; flash.classList.add("go");
    },
  };
})();

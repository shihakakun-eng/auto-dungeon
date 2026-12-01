"use strict";
// ชั้นความอลังการ: ซ้อนทับบนฉากเดิม ไม่แตะภาพพื้นหลังและตำแหน่งปุ่ม
// พิกัดทั้งหมดอ้างอิงภาพ 941x1672
const EPIC = (() => {
  const random = (low, high) => low + Math.random() * (high - low);
  const TAU = Math.PI * 2;
  // ปัดความสว่างและความทึบเป็นขั้น เบราว์เซอร์จะได้ใช้สีที่แปลงไว้แล้วซ้ำ
  const color = (hue, light, alpha) =>
    `hsl(${(THEME.now.epic.hue + hue + 360) % 360} 100% ${Math.round(light / 5) * 5}% / ${Math.round(Math.max(0, Math.min(1, alpha)) * 16) / 16})`;
  const white = (alpha) => `rgba(${THEME.now.epic.white},${Math.round(Math.max(0, Math.min(1, alpha)) * 16) / 16})`;

  // กรอบในภาพ ให้แสงวิ่งไปตามขอบ (แต่ละธีมวางปุ่มคนละที่ พิกัดจอ 480x852 แปลงเป็นพิกัดเสมือน)
  const K = 941 / 480;
  const measure = (spec) => {
    const frame = { ...spec, points: spec.points.map(([x, y]) => [x * K, y * K]) };
    let total = 0;
    frame.edges = frame.points.map((from, i) => {
      const to = frame.points[(i + 1) % frame.points.length];
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const edge = { from, to, start: total, length };
      total += length;
      return edge;
    });
    frame.total = total;
    return frame;
  };
  const measured = new Map();
  function frames() {
    if (!measured.has(THEME.name)) measured.set(THEME.name, THEME.now.layout.frames.map(measure));
    return measured.get(THEME.name);
  }

  function along(frame, distance) {
    const d = ((distance % frame.total) + frame.total) % frame.total;
    const edge = frame.edges.find((e) => d < e.start + e.length) || frame.edges[frame.edges.length - 1];
    const k = (d - edge.start) / edge.length;
    return [edge.from[0] + (edge.to[0] - edge.from[0]) * k, edge.from[1] + (edge.to[1] - edge.from[1]) * k];
  }

  let running = false, charge = 0, power = 0, summon = 0;
  let travel = 0, spin = 0, clock = 0;
  let arcs = [], sparks = [], waves = [], stars = [], motes = [];
  let nextStar = 1.5, nextGlint = 2.5, nextBolt = 2.8, nextLantern = .3, glint = 0, bolt = null, lanterns = [];

  function jagged(from, to, steps, spread) {
    const points = [from];
    const dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy) || 1;
    for (let i = 1; i < steps; i += 1) {
      const k = i / steps, off = random(-spread, spread);
      points.push([from[0] + dx * k - dy / length * off, from[1] + dy * k + dx / length * off]);
    }
    points.push(to);
    return points;
  }

  function stroke(pen, points, width, style) {
    pen.strokeStyle = style;
    pen.lineWidth = width;
    pen.beginPath();
    points.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
    pen.stroke();
  }

  // แสงเรืองวาดครั้งเดียวต่อสีธีม แล้วย่อขยายใช้ซ้ำ เบากว่าสร้างไล่สีใหม่ทุกเฟรม
  let sprite = null, spriteHue = null;
  function glowSprite(hue) {
    const key = THEME.now.epic.hue + hue;
    if (key === spriteHue) return sprite;
    sprite = document.createElement("canvas");
    sprite.width = sprite.height = 64;
    const pen = sprite.getContext("2d");
    const glow = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(.25, color(hue, 68, .6));
    glow.addColorStop(1, color(hue, 55, 0));
    pen.fillStyle = glow;
    pen.fillRect(0, 0, 64, 64);
    spriteHue = key;
    return sprite;
  }

  function flare(pen, x, y, size, alpha, hue) {
    if (size <= 0 || alpha <= 0) return;
    const before = pen.globalAlpha;
    pen.globalAlpha = Math.min(1, alpha);
    pen.drawImage(glowSprite(hue), x - size, y - size, size * 2, size * 2);
    pen.globalAlpha = before;
  }

  function runners({ pen, view, hue }) {
    pen.lineCap = "butt";
    const bright = .5 + power * .5;
    for (const frame of frames()) {
      if (frame.run && !running) continue;
      const base = travel / frame.period + frame.offset;
      const tail = frame.total * .15, parts = 5;
      for (let head = 0; head < frame.heads; head += 1) {
        const front = (base + head / frame.heads) * frame.total;
        for (let i = 0; i < parts; i += 1) {
          const k = (i + 1) / parts;
          const a = front - tail * (1 - i / parts), b = front - tail * (1 - k);
          const points = [along(frame, a), along(frame, (a + b) / 2), along(frame, b)]
            .map(([x, y]) => [view.x(x), view.y(y)]);
          stroke(pen, points, view.s * (1 + 2.6 * k), color(hue, 58 + 28 * k, k * k * bright));
        }
        const [x, y] = along(frame, front);
        flare(pen, view.x(x), view.y(y), view.s * 19, .75 * bright, hue);
      }
    }
  }

  // ขอบรอบแผง (เผื่อออกไปเล็กน้อย) ใช้แทนวงกลมในธีมที่หน้าเวฟเป็นสี่เหลี่ยม
  const rims = new Map();
  function rim() {
    if (!rims.has(THEME.name)) {
      const [x, y, w, h] = THEME.now.layout.panel, o = 5;
      rims.set(THEME.name, measure({ points: [[x - o, y - o], [x + w + o, y - o], [x + w + o, y + h + o], [x - o, y + h + o]] }));
    }
    return rims.get(THEME.name);
  }

  // แผงเรืองพลัง: ขีดสเกลวิ่ง มุมล็อกเป้า เส้นสแกน ไฟฟ้าตามขอบ และข้อมูลไหลเข้าแผง
  function board({ pen, view, hue, dt }) {
    const [x, y, w, h] = THEME.now.layout.panel.map((v) => v * K), s = view.s, edge = rim();
    const line = (a, b, c, d, width, style) => stroke(pen, [[view.x(a), view.y(b)], [view.x(c), view.y(d)]], width, style);
    if (summon > .01) {
      const alpha = summon * (.45 + .45 * charge);
      for (let i = 0; i < 22; i += 1) {
        const at = x + ((i * w / 22 + spin * 46) % w);
        line(at, y + h + 12, at + 10, y + h + 12, s * 3, color(hue, 66, alpha * (i % 3 ? .55 : 1)));
      }
      const out = 14 + 6 * Math.sin(clock * 3.2), arm = 38;
      for (const [cx, cy, dx, dy] of [[x - out, y - out, 1, 1], [x + w + out, y - out, -1, 1],
        [x + w + out, y + h + out, -1, -1], [x - out, y + h + out, 1, -1]]) {
        line(cx, cy, cx + arm * dx, cy, s * 3.4, color(hue, 72, alpha));
        line(cx, cy, cx, cy + arm * dy, s * 3.4, color(hue, 72, alpha));
      }
      const scan = x + 14 + ((clock * (.3 + charge * .5)) % 1) * (w - 28);
      line(scan, y + 12, scan, y + h - 12, s * 14, color(hue, 60, summon * .12));
      line(scan, y + 12, scan, y + h - 12, s * 2, color(hue, 85, summon * .4));
    }

    const hot = charge >= .9;
    const rate = running ? 2 + 7 * charge ** 3 + (hot ? 9 : 0) : 0;
    if (Math.random() < rate * dt) {
      const from = random(0, edge.total), reach = random(90, 240);
      const points = [];
      for (let i = 0; i <= 10; i += 1) {
        const [px, py] = along(edge, from + reach * i / 10);
        points.push([px + random(-9, 9), py + random(-9, 9)]);
      }
      arcs.push({ points, age: 0, span: random(.12, .24) });
    }
    arcs = arcs.filter((arc) => {
      arc.age += dt;
      if (arc.age >= arc.span) return false;
      const fade = 1 - arc.age / arc.span;
      const points = arc.points.map(([a, b]) => [view.x(a + random(-2, 2)), view.y(b + random(-2, 2))]);
      stroke(pen, points, s * 10, color(hue, 55, fade * .3));
      stroke(pen, points, s * 2.4, color(hue, 90, fade));
      return true;
    });

    if (running && Math.random() < (4 + 22 * charge ** 2) * dt) {
      motes.push({ x: x + random(0, w), far: random(90, 220), age: 0, span: random(.5, .9) });
    }
    motes = motes.filter((m) => {          // เส้นข้อมูลพุ่งขึ้นเข้าขอบล่างของแผง
      m.age += dt;
      const k = m.age / m.span;
      if (k >= 1) return false;
      const at = y + h + 8 + m.far * (1 - k * k);
      line(m.x, at, m.x, at + 10 + 28 * k, s * 3, color(hue, 78, Math.sin(k * Math.PI)));
      return true;
    });

    if (hot && running) {
      const beat = (clock * 1.6) % 1, grow = 8 + 70 * beat;
      pen.strokeStyle = color(hue, 75, (1 - beat) * .8);
      pen.lineWidth = s * (2 + 9 * (1 - beat));
      pen.strokeRect(view.x(x - grow), view.y(y - grow * .6), s * (w + grow * 2), s * (h + grow * 1.2));
    }
  }

  // แสงสองหัววิ่งไล่กันรอบแผง
  function orbit({ pen, view, hue }) {
    if (summon < .02) return;
    const s = view.s, edge = rim(), speed = 1.7 + charge * 2.2;
    for (let twin = 0; twin < 2; twin += 1) {
      const head = spin * speed * 150 + twin * edge.total / 2;
      const tint = twin ? hue + THEME.now.epic.twin : hue;
      let before = null;
      for (let i = 22; i >= 0; i -= 1) {
        const [px, py] = along(edge, head - i * 15);
        const point = [view.x(px), view.y(py)];
        const k = 1 - i / 23;
        if (before) {
          stroke(pen, [before, point], s * (3 + 15 * k), color(tint, 55, summon * k * .22));
          stroke(pen, [before, point], s * (1 + 5 * k), color(tint, 55 + 35 * k, summon * k));
        }
        before = point;
      }
      flare(pen, before[0], before[1], s * (28 + 14 * charge), summon * .95, tint);
    }
  }

  // วงเวท สายฟ้า และพลังที่ดูดเข้าวงเวฟ
  function aura(frame) {
    if (THEME.now.layout.panel) return board(frame);
    const { pen, view, hue, dt } = frame;
    const { dial: [dx, dy], size: z } = THEME.now.layout;
    const cx = view.x(dx), cy = view.y(dy), s = view.s;
    if (summon > .01) {
      const grow = summon < 1 ? 1.35 - .35 * summon : 1;
      const alpha = summon * (.26 + .34 * charge);
      pen.translate(cx, cy);
      pen.scale(s * grow * 1.22 * z, s * grow * 1.22 * z);
      pen.strokeStyle = color(hue, 66, alpha);
      pen.lineWidth = 1.6;
      pen.beginPath();
      for (let i = 0; i < 72; i += 1) {
        const a = spin * .35 + i * TAU / 72, inner = i % 6 ? 165 : 156;
        pen.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        pen.lineTo(Math.cos(a) * 172, Math.sin(a) * 172);
      }
      pen.stroke();
      for (const [turn, radius] of [[spin * -.5, 150], [spin * -.5 + Math.PI / 4, 150]]) {
        pen.beginPath();
        for (let i = 0; i <= 4; i += 1) {
          const a = turn + i * TAU / 4;
          pen[i ? "lineTo" : "moveTo"](Math.cos(a) * radius, Math.sin(a) * radius);
        }
        pen.strokeStyle = color(hue, 70, alpha * .55);
        pen.stroke();
      }
      for (let i = 0; i < 8; i += 1) {
        const a = spin * .8 + i * TAU / 8;
        pen.save();
        pen.translate(Math.cos(a) * 172, Math.sin(a) * 172);
        pen.rotate(a + Math.PI / 4);
        pen.fillStyle = color(hue, 82, alpha * 1.4);
        pen.fillRect(-4, -4, 8, 8);
        pen.restore();
      }
      pen.setTransform(pen.baseTransform);
    }

    const hot = charge >= .9;
    const rate = running ? 2 + 7 * charge ** 3 + (hot ? 9 : 0) : 0;
    if (Math.random() < rate * dt) {
      const from = random(0, TAU), sweep = random(.5, 1.3), radius = random(168, 204);
      const points = [];
      for (let i = 0; i <= 10; i += 1) {
        const a = from + sweep * i / 10, r = radius + random(-13, 13) + (hot && i % 4 === 0 ? 18 : 0);
        points.push([dx + Math.cos(a) * r * z, dy + Math.sin(a) * r * z]);
      }
      arcs.push({ points, age: 0, span: random(.12, .24) });
    }
    arcs = arcs.filter((arc) => {
      arc.age += dt;
      if (arc.age >= arc.span) return false;
      const fade = 1 - arc.age / arc.span;
      const points = arc.points.map(([x, y]) => [view.x(x + random(-2, 2)), view.y(y + random(-2, 2))]);
      stroke(pen, points, s * 11, color(hue, 55, fade * .3));
      stroke(pen, points, s * 2.6, color(hue, 90, fade));
      return true;
    });

    if (running && Math.random() < (4 + 22 * charge ** 2) * dt) {
      motes.push({ angle: random(0, TAU), radius: random(250, 330), age: 0, span: random(.6, 1.1) });
    }
    motes = motes.filter((m) => {
      m.age += dt;
      const k = m.age / m.span;
      if (k >= 1) return false;
      const r = (m.radius + (150 - m.radius) * k * k) * z, a = m.angle + k * 1.4;
      const tailR = r + 22 * k, tailA = a - .12 * k;
      stroke(pen, [[view.x(dx + Math.cos(tailA) * tailR), view.y(dy + Math.sin(tailA) * tailR)],
        [view.x(dx + Math.cos(a) * r), view.y(dy + Math.sin(a) * r)]], s * 3.2,
      color(hue, 78, Math.sin(k * Math.PI)));
      return true;
    });

    if (hot && running) {
      const beat = (clock * 1.6) % 1;
      pen.strokeStyle = color(hue, 75, (1 - beat) * .8);
      pen.lineWidth = s * (2 + 10 * (1 - beat));
      pen.beginPath(); pen.arc(cx, cy, s * (178 + 100 * beat) * z, 0, TAU); pen.stroke();
    }
  }

  // มังกรพลังสองตัววนรอบหน้าปัด
  function spirits(frame) {
    if (THEME.now.layout.panel) return orbit(frame);
    const { pen, view, hue } = frame;
    if (summon < .02) return;
    const s = view.s, speed = 1.7 + charge * 2.2;
    const { dial: [dx, dy], size: z } = THEME.now.layout;
    for (let twin = 0; twin < 2; twin += 1) {
      const head = spin * speed + twin * Math.PI;
      let before = null;
      for (let i = 22; i >= 0; i -= 1) {
        const a = head - i * .085;
        const wiggle = Math.sin(a * 5 - clock * 6) * 11 * (i / 22);
        const r = 196 + Math.sin(a * 2 + clock) * 10 + wiggle;
        const point = [view.x(dx + Math.cos(a) * r * z), view.y(dy + Math.sin(a) * r * z * .94)];
        const k = 1 - i / 23;
        if (before) {
          stroke(pen, [before, point], s * (3 + 17 * k), color(hue, 55, summon * k * .22));
          stroke(pen, [before, point], s * (1 + 6 * k), color(twin ? hue + THEME.now.epic.twin : hue, 55 + 35 * k, summon * k));
        }
        before = point;
      }
      flare(pen, before[0], before[1], s * (30 + 14 * charge), summon * .95, twin ? hue + THEME.now.epic.twin : hue);
    }
  }

  // ดาวตก ประกายตามังกร ฟ้าแลบ และโคมลอย
  function sky({ pen, view, hue, dt }) {
    const s = view.s;
    nextStar -= dt;
    if (nextStar <= 0) {
      nextStar = random(2.2, 5.5) / (running ? 1.5 : 1);
      stars.push({ x: random(520, 900), y: random(120, 230), age: 0, span: random(.55, .9), speed: random(420, 640) });
    }
    stars = stars.filter((star) => {
      star.age += dt;
      if (star.age >= star.span) return false;
      star.x -= star.speed * dt; star.y += star.speed * .38 * dt;
      const fade = Math.sin(star.age / star.span * Math.PI);
      for (let i = 0; i < 6; i += 1) {
        const a = i * 20, b = a + 22;
        stroke(pen, [[view.x(star.x + a), view.y(star.y - a * .38)], [view.x(star.x + b), view.y(star.y - b * .38)]],
          s * (4 - i * .55), white(fade * (1 - i / 6)));
      }
      flare(pen, view.x(star.x), view.y(star.y), s * 14, fade, hue);
      return true;
    });

    nextGlint -= dt;
    if (nextGlint <= 0) { nextGlint = random(4, 7); glint = .001; }
    if (glint > 0) {
      glint += dt / .8;
      if (glint >= 1) glint = 0;
      else {
        const [gx, gy] = THEME.now.epic.glint;
        const k = Math.sin(glint * Math.PI), x = view.x(gx), y = view.y(gy);
        flare(pen, x, y, s * 34 * k, .9 * k, hue);
        for (const [angle, length] of [[0, 130], [1.5708, 34]]) {
          const dx = Math.cos(angle) * length * k * s, dy = Math.sin(angle) * length * k * s;
          stroke(pen, [[x - dx, y - dy], [x + dx, y + dy]], s * 2.2, white(k * .9));
        }
      }
    }

    nextBolt -= dt;
    if (nextBolt <= 0) {
      nextBolt = random(3.5, 8) / (running ? 1.5 + charge : 1);
      const side = Math.random() < .5 ? -1 : 1;
      const from = [470 + side * random(210, 300), random(150, 380)];
      const to = [470 + side * random(400, 480), random(430, 660)];
      bolt = { points: jagged(from, to, 12, 26), fork: null, age: 0 };
      bolt.fork = jagged(bolt.points[5], [bolt.points[5][0] + side * random(20, 120), bolt.points[5][1] + random(90, 190)], 7, 16);
      SCENE.flash(side < 0 ? .18 : .82, random(.55, 1));
    }
    if (bolt) {
      bolt.age += dt;
      if (bolt.age > .36) bolt = null;
      else {
        const fade = (1 - bolt.age / .36) * (bolt.age > .1 && bolt.age < .16 ? .15 : 1);
        for (const [path, size] of [[bolt.points, 1], [bolt.fork, .55]]) {
          const points = path.map(([x, y]) => [view.x(x), view.y(y)]);
          stroke(pen, points, s * 13 * size, color(hue, 55, fade * .3));
          stroke(pen, points, s * 4.5 * size, color(hue, 75, fade * .7));
          stroke(pen, points, s * 1.8 * size, white(fade));
        }
      }
    }

    // โคมลอยขึ้นฟ้า
    nextLantern -= dt;
    if (nextLantern <= 0 && lanterns.length < 9) {
      nextLantern = random(.7, 1.8) / (running ? 1.5 : 1);
      const side = Math.random() < .5;
      lanterns.push({ x: side ? random(20, 300) : random(640, 920), y: random(900, 1120), size: random(5, 11), rise: random(22, 46), phase: random(0, TAU), age: 0, span: random(9, 15) });
    }
    lanterns = lanterns.filter((l) => {
      l.age += dt;
      if (l.age >= l.span) return false;
      l.y -= l.rise * dt;
      const fade = Math.min(1, l.age / 1.5, (l.span - l.age) / 3) * (.82 + .18 * Math.sin(l.age * 7 + l.phase));
      const size = l.size * (1 - .45 * l.age / l.span);
      const x = view.x(l.x + Math.sin(l.age * .8 + l.phase) * 14), y = view.y(l.y), w = size * s;
      if (THEME.now.epic.lantern === "soul") {           // ดวงวิญญาณสีม่วงลอยขึ้น มีหางเปลวไฟ
        flare(pen, x, y, w * 3.2, fade * .7, hue);
        const lick = Math.sin(l.age * 9 + l.phase) * w * .25;
        pen.fillStyle = color(hue, 70, fade * .55);
        pen.beginPath();
        pen.moveTo(x - w * .5, y);
        pen.quadraticCurveTo(x - w * .35, y + w * 1.1, x + lick, y + w * 2.1);
        pen.quadraticCurveTo(x + w * .35, y + w * 1.1, x + w * .5, y);
        pen.fill();
        pen.fillStyle = `rgba(245,232,255,${fade.toFixed(2)})`;
        pen.beginPath(); pen.arc(x, y, w * .34, 0, TAU); pen.fill();
        return true;
      }
      if (THEME.now.epic.lantern === "pixel") {          // ก้อนข้อมูลเรืองแสงลอยขึ้น สลับฟ้ากับชมพู
        const tint = l.phase > Math.PI ? hue + THEME.now.epic.twin : hue;
        const on = Math.sin(l.age * 13 + l.phase * 5) > -.75 ? 1 : .25;
        flare(pen, x, y, w * 2.6, fade * .5 * on, tint);
        pen.strokeStyle = color(tint, 75, fade * on);
        pen.lineWidth = s * 2.2;
        pen.strokeRect(x - w * .6, y - w * .6, w * 1.2, w * 1.2);
        pen.fillStyle = color(tint, 85, fade * on);
        pen.fillRect(x - w * .22, y - w * .22, w * .44, w * .44);
        stroke(pen, [[x, y + w], [x, y + w * 2.6]], s * 1.6, color(tint, 65, fade * .45));
        return true;
      }
      if (THEME.now.epic.lantern === "sun") {            // ดวงตะวันดวงเล็กลอยขึ้น รัศมีหมุนช้าๆ
        flare(pen, x, y, w * 3.2, fade * .65, hue);
        const turn = l.age * .9 + l.phase;
        for (let i = 0; i < 8; i += 1) {
          const a = turn + i * TAU / 8, far = w * (i % 2 ? 1 : 1.5);
          stroke(pen, [[x + Math.cos(a) * w * .55, y + Math.sin(a) * w * .55], [x + Math.cos(a) * far, y + Math.sin(a) * far]],
            s * 2, color(hue, 72, fade * .85));
        }
        pen.fillStyle = `rgba(255,244,205,${fade.toFixed(2)})`;
        pen.beginPath(); pen.arc(x, y, w * .38, 0, TAU); pen.fill();
        return true;
      }
      if (THEME.now.epic.lantern === "crystal") {        // ผลึกน้ำแข็งลอยแทนโคมกระดาษ
        flare(pen, x, y, w * 3, fade * .55, hue);
        pen.fillStyle = `rgba(150,220,255,${(fade * .8).toFixed(2)})`;
        pen.beginPath();
        pen.moveTo(x, y - w * 1.1); pen.lineTo(x + w * .45, y); pen.lineTo(x, y + w * 1.1); pen.lineTo(x - w * .45, y);
        pen.fill();
        pen.fillStyle = `rgba(240,252,255,${fade.toFixed(2)})`;
        pen.beginPath();
        pen.moveTo(x, y - w * .65); pen.lineTo(x + w * .16, y); pen.lineTo(x, y + w * .65); pen.lineTo(x - w * .16, y);
        pen.fill();
        return true;
      }
      flare(pen, x, y, w * 3.6, fade * .65, hue + 24);
      pen.fillStyle = `rgba(255,186,96,${(fade * .9).toFixed(2)})`;
      pen.beginPath();
      pen.moveTo(x - w * .62, y - w * .75); pen.lineTo(x + w * .62, y - w * .75);
      pen.lineTo(x + w * .44, y + w * .75); pen.lineTo(x - w * .44, y + w * .75);
      pen.fill();
      pen.fillStyle = `rgba(255,240,200,${fade.toFixed(2)})`;
      pen.fillRect(x - w * .25, y + w * .15, w * .5, w * .45);
      return true;
    });
  }

  // ประกายตอนกดปุ่ม และคลื่นตอนเริ่มทำงาน
  function impacts({ pen, view, hue, dt, width }) {
    sparks = sparks.filter((p) => {
      p.age += dt;
      if (p.age >= p.span) return false;
      p.vx *= .88; p.vy = p.vy * .88 + 90 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const fade = 1 - p.age / p.span;
      stroke(pen, [[p.x - p.vx * .045, p.y - p.vy * .045], [p.x, p.y]], 2.2 * fade + .4, color(hue, 60 + 35 * fade, fade));
      return true;
    });
    waves = waves.filter((w) => {
      w.age += dt;
      const k = w.age / w.span;
      if (k >= 1) return false;
      const fade = 1 - k, ease = 1 - fade ** 3;
      pen.strokeStyle = color(hue, 78, fade);
      pen.lineWidth = 1 + w.weight * fade;
      pen.beginPath();
      if (w.box) {                  // ธีมแผงสี่เหลี่ยม: คลื่นเป็นกรอบมุมตัดขยายออกจากขอบ
        const rx = w.box[0] + w.reach * ease * .5, ry = w.box[1] + w.reach * ease * .22, c = ry * .35;
        for (const [a, b] of [[-rx + c, -ry], [rx, -ry], [rx, ry - c], [rx - c, ry], [-rx, ry], [-rx, -ry + c]]) pen.lineTo(w.x + a, w.y + b);
        pen.closePath();
      } else pen.ellipse(w.x, w.y, 8 + w.reach * ease, 8 + w.reach * ease * w.flat, 0, 0, TAU);
      pen.stroke();
      if (w.beam) {
        const half = width * (.15 + ease), y = view.y(THEME.now.layout.runY);
        const light = pen.createLinearGradient(w.x - half, 0, w.x + half, 0);
        light.addColorStop(0, color(hue, 60, 0));
        light.addColorStop(.5, `rgba(255,255,255,${fade})`);
        light.addColorStop(1, color(hue, 60, 0));
        pen.fillStyle = light;
        pen.fillRect(w.x - half, y - 7 * fade, half * 2, 14 * fade);
        pen.fillStyle = color(hue, 60, fade * .16);
        pen.fillRect(w.x - half, y - 60 * fade, half * 2, 120 * fade);
      }
      return true;
    });
  }

  FX.layer({
    draw(frame) {
      const { pen, dt, main } = frame;
      clock += dt;
      power += ((running ? 1 : 0) - power) * Math.min(1, dt * 3);
      summon = Math.max(0, Math.min(1, summon + (running ? dt * 2 : -dt * 3)));
      travel += dt * (1 + power * .8);
      spin += dt * (.4 + power * (.8 + charge * 1.6));
      pen.baseTransform = pen.getTransform();
      pen.lineCap = "round";
      pen.lineJoin = "round";
      pen.globalCompositeOperation = "lighter";
      if (main) {
        for (const part of [sky, runners, aura, spirits]) { pen.save(); part(frame); pen.restore(); }
      }
      impacts(frame);
    },
    clear() { arcs = []; sparks = []; waves = []; stars = []; motes = []; lanterns = []; bolt = null; glint = 0; },
  });

  function spray(x, y, amount, force) {
    for (let i = 0; i < amount; i += 1) {
      const angle = random(0, TAU), speed = random(force * .3, force);
      sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, age: 0, span: random(.3, .65) });
    }
  }

  document.addEventListener("pointerdown", (event) => {
    if (!FX.running() || !event.target.closest("button")) return;
    spray(event.clientX, event.clientY, 22, 330);
    waves.push({ x: event.clientX, y: event.clientY, age: 0, span: .45, reach: 46, flat: 1, weight: 3 });
  });

  const $ = (q) => document.querySelector(q);
  function replay(el, name) {
    el.classList.remove(name);
    void el.offsetWidth;
    el.classList.add(name);
  }
  const still = window.matchMedia("(prefers-reduced-motion:reduce)");      // Windows ปิดภาพเคลื่อนไหว
  const allowed = () => !still.matches
    && !document.body.classList.contains("no-fx") && !document.body.classList.contains("mini");
  let known = false;

  for (const id of ["#intro", "#cutin"]) {
    $(id).addEventListener("animationend", (event) => {
      if (event.target === event.currentTarget) event.currentTarget.classList.remove("go");
    });
  }

  return {
    update(state) {
      charge = state.running ? state.charge : 0;
      if (known && state.running && !running && FX.running()) {      // เพิ่งกดเริ่ม
        const s = Math.min(window.innerWidth / 941, window.innerHeight / 1672);
        const { dial, size, runY, panel } = THEME.now.layout;
        const x = window.innerWidth / 2, y = runY * s;
        // แผงสี่เหลี่ยม: บอกครึ่งกว้างครึ่งสูงของปุ่มเริ่มกับแผง ให้คลื่นเริ่มจากขอบของมัน
        const half = (w, h) => panel && [w * K * s / 2, h * K * s / 2];
        waves.push({ x, y, age: 0, span: .8, reach: window.innerWidth * .85, flat: .34, weight: 9, beam: true, box: half(456, 66) },
          { x: x + (dial[0] - 470.5) * s, y: dial[1] * s, age: 0, span: .7, reach: 300 * size * s, flat: 1, weight: 6,
            box: panel && half(panel[2], panel[3]) });
        SCENE.shock();
        spray(x, y, 46, 620);
      }
      running = state.running;
      known = true;
      document.body.classList.toggle("charging", running && charge >= .9);
    },
    stat(el, text) {
      if (el.textContent === text) return;
      const first = !el.dataset.seen;
      el.dataset.seen = "1";
      el.textContent = text;
      if (!first) replay(el, "pop");
    },
    intro() {
      if (allowed()) replay($("#intro"), "go");
    },
    restart(wave, rounds) {
      if (!allowed() || !document.body.classList.contains("show-main")) return false;
      $("[data-cutinfo]").textContent = `เวฟ ${wave} · รอบที่ ${rounds}`;
      replay($("#cutin"), "go");
      return true;
    },
  };
})();

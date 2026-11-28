"use strict";
const $ = (q) => document.querySelector(q);
const $$ = (q) => [...document.querySelectorAll(q)];

const PHASES = {
  stopped: "หยุดอยู่", waiting: "รอหน้าต่าง Roblox", working: "กำลังทำงาน",
  cutscene: "รอคัตซีน ULT", restarting: "กำลังรีดันเจี้ยน",
};
const LIMITS = {
  wave: [1, 9999], ult_wait: [1, 60], match: [0.6, 0.96], ult_full: [0.4, 0.96],
  interval: [0.3, 5], restart_cooldown: [5, 60],
};
const PAGE_KEYS = ["on_top", "mini", "sound", "effects", "run_key", "quit_key",
  "match", "ult_full", "interval", "restart_cooldown", "accent"];

let api, settings, defaults, allowedKeys, engine;
let draft = null;            // ค่าในหน้าตั้งค่าที่ยังไม่ได้บันทึก
let capturing = null;        // ปุ่มลัดที่กำลังรอรับคีย์ใหม่
let pending = 0, lastLog = 0, lastEvent = 0, shownWave;
let mode = "full", expanded = false, toastTimer;
let updateStep = "check", updateBusy = false;   // check -> install -> restart

// ค่าของตัวควบคุม: หน้าตั้งค่าใช้ draft หน้าหลักใช้ settings
const source = (key) => (draft && PAGE_KEYS.includes(key) ? draft : settings);

function setText(selector, text) {
  $$(selector).forEach((el) => { if (el.textContent !== text) el.textContent = text; });
}

function renderSettings() {
  const view = draft || settings;
  $$("[data-toggle]").forEach((el) =>
    el.setAttribute("aria-checked", String(source(el.dataset.toggle)[el.dataset.toggle])));
  $$("[data-value]").forEach((el) => {
    const key = el.dataset.value, v = source(key)[key];
    el.textContent = key === "match" || key === "ult_full" ? v.toFixed(2)
      : key === "interval" ? v.toFixed(1) : String(v);
  });
  $$("[data-input]").forEach((el) => {
    if (document.activeElement !== el) el.value = settings[el.dataset.input];
  });
  $$("[data-slot]").forEach((el) =>
    el.setAttribute("aria-pressed", String(settings.slots[el.dataset.slot])));
  $$("[data-key]").forEach((el) => {
    el.classList.toggle("capture", capturing === el.dataset.key);
    el.textContent = capturing === el.dataset.key ? "กดคีย์…" : view[el.dataset.key];
  });
  $$("[data-color]").forEach((el) =>
    el.setAttribute("aria-pressed", String(el.dataset.color === view.accent)));
  document.documentElement.style.setProperty("--accent", view.accent);
  document.body.classList.toggle("no-fx", !view.effects);
  setText("[data-footer]", `${settings.run_key} ทำงาน/หยุด · ${settings.quit_key} ปิดโปรแกรม`);
  setText("[data-target]", settings.restart ? `จะรีเมื่อถึงเวฟ ${settings.wave}` : "ปิดการรีดันเจี้ยนอยู่");
}

function formatTime(total) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${Math.floor(total / 3600)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

function renderEngine() {
  document.body.classList.toggle("running", engine.running);
  document.body.dataset.state = engine.phase;
  setText("[data-phase]", PHASES[engine.phase] || engine.phase);
  setText("[data-runlabel]", `${engine.running ? "หยุด" : "เริ่ม"}${mode === "mini" ? "" : "ทำงาน"} (${settings.run_key})`);
  const wave = engine.wave === null ? "–" : String(engine.wave);
  if (wave !== shownWave) {
    shownWave = wave;
    $$("[data-wave]").forEach((el) => {
      el.textContent = wave;
      el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump");
    });
  }
  const part = engine.wave === null ? 0 : Math.min(1, engine.wave / settings.wave);
  $(".ring .progress").style.strokeDashoffset = 289.03 * (1 - part);
  $('[data-stat="restarts"]').textContent = engine.restarts;
  $('[data-stat="ults"]').textContent = engine.ults;
  $('[data-stat="time"]').textContent = formatTime(engine.seconds);
  $$("[data-slot]").forEach((el) =>
    el.classList.toggle("ready", engine.ready.includes(Number(el.dataset.slot) + 1)));
}

function renderLog(animate) {
  const list = $("#log");
  for (const item of engine.logs) {
    if (item.id <= lastLog) continue;
    lastLog = item.id;
    list.querySelector(".empty")?.remove();
    const row = document.createElement("li");
    const time = document.createElement("time");
    const text = document.createElement("span");
    time.textContent = item.time;
    text.textContent = item.text;
    row.append(time, text);
    if (animate) row.className = "new";
    list.prepend(row);
  }
  while (list.children.length > 40) list.lastElementChild.remove();
}

function toast(message) {
  const box = $("#toast");
  box.textContent = message;
  box.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), 2600);
}

function playEvents() {
  for (const event of engine.events) {
    if (event.id <= lastEvent) continue;
    lastEvent = event.id;
    if (event.type === "ult") {
      const slot = $(`[data-slot="${event.slot - 1}"]`);
      slot.classList.remove("flash"); void slot.offsetWidth; slot.classList.add("flash");
    } else if (event.type === "restart") {
      toast(`รีดันเจี้ยนที่เวฟ ${event.wave} แล้ว`);
    }
  }
}

async function syncWindow() {
  if (!engine.running) expanded = false;
  const wanted = settings.mini && engine.running && !expanded && !draft ? "mini" : "full";
  if (wanted === mode) return;
  mode = wanted;
  document.body.classList.toggle("mini", mode === "mini");
  renderEngine();
  await api.window_mode(mode);
}

function apply(result, animate = true) {
  engine = result.engine;
  if (!pending) settings = result.settings;
  renderSettings();
  renderEngine();
  renderLog(animate);
  if (animate) playEvents();
  syncWindow();
}

async function poll() {
  try { apply(await api.poll()); } catch (error) { console.error(error); }
  setTimeout(poll, document.hidden ? 1000 : 300);
}

async function commit(patch) {
  pending += 1;
  settings = { ...settings, ...patch };
  renderSettings();
  try {
    const result = await api.update(patch);
    if (pending === 1) settings = result.settings;
    if (result.error) toast(result.error);
    return result;
  } finally {
    pending -= 1;
    renderSettings();
  }
}

function change(key, value) {
  if (draft && PAGE_KEYS.includes(key)) {
    draft[key] = value;
    setText('[data-action="save"]', "บันทึก");
    renderSettings();
  } else {
    commit({ [key]: value });
  }
}

function stepValue(key, delta) {
  const [low, high] = LIMITS[key];
  const next = Math.round((source(key)[key] + delta) * 100) / 100;
  change(key, Math.min(high, Math.max(low, next)));
}

function endCapture() {
  if (!capturing) return;
  capturing = null;
  api.capture_keys(false);
  setText("[data-keyhint]", "กดที่ปุ่ม แล้วกดคีย์ใหม่ (F1–F12, Insert, Home, End ฯลฯ)");
  renderSettings();
}

function showSettings(show) {
  endCapture();
  draft = show ? { ...settings } : null;
  setText('[data-action="save"]', "บันทึก");
  document.body.classList.toggle("show-settings", show);
  $("#settings").inert = !show;
  $("#main").inert = show;
  renderSettings();
}

function updateView(step, status, label) {
  updateStep = step;
  setText("[data-updatestatus]", status);
  setText('[data-action="update"]', label);
}

async function runUpdate() {
  if (updateBusy) return;
  if (updateStep === "restart") { await api.restart(); return; }
  updateBusy = true;
  const button = $('[data-action="update"]');
  button.disabled = true;
  try {
    if (updateStep === "check") {
      updateView("check", "กำลังตรวจ…", "รอสักครู่");
      const found = await api.check_update();
      if (found.error) updateView("check", found.error, "ลองใหม่");
      else if (!found.newer) updateView("check", "เป็นเวอร์ชันล่าสุดแล้ว", "ตรวจอัปเดต");
      else updateView("install", `มีเวอร์ชัน ${found.latest}${found.notes ? ` · ${found.notes}` : ""}`, "ติดตั้ง");
    } else {
      updateView("install", "กำลังดาวน์โหลดและติดตั้ง…", "รอสักครู่");
      const done = await api.install_update();
      if (done.error) updateView("check", done.error, "ลองใหม่");
      else updateView("restart", `ติดตั้ง ${done.installed} แล้ว เปิดใหม่เพื่อใช้งาน`, "เปิดใหม่");
    }
  } catch (error) {
    console.error(error);
    updateView("check", "อัปเดตไม่สำเร็จ", "ลองใหม่");
  } finally {
    updateBusy = false;
    button.disabled = false;
  }
}

const actions = {
  update: runUpdate,
  run: async () => apply(await api.toggle()),
  settings: () => showSettings(true),
  back: () => showSettings(false),
  minimize: () => api.minimize(),
  close: () => api.close(),
  expand: () => { expanded = true; syncWindow(); },
  reset: () => {
    endCapture();
    for (const key of PAGE_KEYS) draft[key] = defaults[key];
    setText('[data-action="save"]', "บันทึก");
    renderSettings();
    toast("คืนค่าเริ่มต้นแล้ว กดบันทึกเพื่อใช้งาน");
  },
  save: async () => {
    endCapture();
    const patch = Object.fromEntries(PAGE_KEYS.map((key) => [key, draft[key]]));
    const result = await commit(patch);
    if (draft) draft = { ...result.settings };
    if (!result.error) setText('[data-action="save"]', "บันทึกแล้ว ✓");
    renderSettings();
  },
};

function bind() {
  document.addEventListener("click", (event) => {
    const el = event.target.closest("button");
    if (!el) return;
    const data = el.dataset;
    if (data.action) actions[data.action]();
    else if (data.toggle) change(data.toggle, !source(data.toggle)[data.toggle]);
    else if (data.step) stepValue(data.step, Number(data.delta));
    else if (data.color) change("accent", data.color);
    else if (data.slot) {
      const slots = [...settings.slots];
      slots[data.slot] = !slots[data.slot];
      commit({ slots });
    } else if (data.key) {
      capturing = data.key;
      api.capture_keys(true);
      renderSettings();
    }
  });

  $$("[data-input]").forEach((el) => {
    el.addEventListener("input", () => { el.value = el.value.replace(/\D/g, ""); });
    el.addEventListener("change", () => {
      const key = el.dataset.input, [low, high] = LIMITS[key];
      const value = el.value === "" ? settings[key] : Math.min(high, Math.max(low, Number(el.value)));
      el.value = value;
      commit({ [key]: value });
    });
    el.addEventListener("keydown", (event) => { if (event.key === "Enter") el.blur(); });
  });

  let released = null;       // คีย์ที่เพิ่งรับ รอให้ปล่อยก่อนเปิดปุ่มลัดกลับ
  document.addEventListener("keydown", (event) => {
    // กันหน้าโปรแกรมรีโหลดเอง
    if (event.key === "F5" || (event.ctrlKey && event.key.toLowerCase() === "r")) event.preventDefault();
    if (!capturing) return;
    event.preventDefault();
    if (event.key === "Escape") { endCapture(); return; }
    if (!allowedKeys.includes(event.key)) {
      setText("[data-keyhint]", "ใช้คีย์นี้ไม่ได้ ลอง F1–F12, Insert, Home, End, PageUp, PageDown");
      return;
    }
    const other = capturing === "run_key" ? "quit_key" : "run_key";
    if (draft[other] === event.key) {
      setText("[data-keyhint]", "คีย์นี้ใช้กับอีกคำสั่งแล้ว เลือกคีย์อื่น");
      return;
    }
    released = event.key;
    change(capturing, event.key);
  });
  document.addEventListener("keyup", (event) => {
    if (capturing && event.key === released) { released = null; endCapture(); }
  });
  document.addEventListener("contextmenu", (event) => event.preventDefault());
  document.addEventListener("visibilitychange", () =>
    document.body.classList.toggle("paused", document.hidden));
}

async function start() {
  api = window.pywebview.api;
  const state = await api.get_state();
  ({ settings, defaults } = state);
  allowedKeys = state.keys;
  setText("[data-version]", `เวอร์ชัน ${state.version}`);
  bind();
  apply({ settings, engine: state.engine }, false);
  lastEvent = Math.max(0, ...state.engine.events.map((e) => e.id));
  requestAnimationFrame(() => document.body.classList.remove("loading"));
  poll();
}

window.addEventListener("pywebviewready", start, { once: true });

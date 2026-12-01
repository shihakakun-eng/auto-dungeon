"use strict";
const $ = (q) => document.querySelector(q);
const $$ = (q) => [...document.querySelectorAll(q)];

const PHASES = {
  stopped: "หยุดอยู่", waiting: "รอหน้าต่าง Roblox", working: "กำลังทำงาน",
  pending: "รอคุณว่างเพื่อสลับไปกด", restarting: "กำลังรีดันเจี้ยน",
};
const LIMITS = {
  wave: [1, 9999], match: [0.6, 0.96], interval: [0.3, 5], restart_cooldown: [5, 60],
  warn_after: [15, 600], idle_wait: [1, 30], max_wait: [10, 600], size: [50, 120],
};
const PAGE_KEYS = ["afk", "loot", "on_top", "mini", "sound", "effects", "auto_check", "run_key", "quit_key",
  "idle_wait", "max_wait", "match", "interval", "restart_cooldown", "warn_after", "theme", "accent"];
const PAGES = ["main", "settings", "history", "logs"];
// สีธีม -> หมุนสีของภาพฉากจากสีแดงต้นฉบับ (องศา)
const HUES = { "#ff2d55": 0, "#b45cff": -76, "#2dd4ff": -155, "#ffb020": 52 };
const RING = 2 * Math.PI * 104;

let api, settings, defaults, allowedKeys, engine;
let draft = null;            // ค่าในหน้าตั้งค่าที่ยังไม่ได้บันทึก
let capturing = null;        // ปุ่มลัดที่กำลังรอรับคีย์ใหม่
let pending = 0, lastLog = 0, lastEvent = 0, shownWave;
let mode = "full", picked = null, toastTimer;   // picked: ขนาดที่ผู้ใช้กดเลือกเองระหว่างทำงาน
let updateStep = "check", updateBusy = false;   // check -> install -> restart
let view = "main", historyShown = -1, lootShown = -1;
let tab = "loot";              // แท็บในหน้าประวัติ: loot / rounds
let previousVersion = null, rollbackStep = "ask", clearArmed;

// ค่าของตัวควบคุม: หน้าตั้งค่าใช้ draft หน้าหลักใช้ settings
const source = (key) => (draft && PAGE_KEYS.includes(key) ? draft : settings);

function setText(selector, text) {
  $$(selector).forEach((el) => { if (el.textContent !== text) el.textContent = text; });
}

function renderSettings() {
  const shown = draft || settings;
  $$("[data-toggle]").forEach((el) =>
    el.setAttribute("aria-checked", String(source(el.dataset.toggle)[el.dataset.toggle])));
  $$("[data-value]").forEach((el) => {
    const key = el.dataset.value, v = source(key)[key];
    el.textContent = key === "size" ? `${v}%` : key === "match" ? v.toFixed(2)
      : key === "interval" ? v.toFixed(1) : String(v);
  });
  $$("[data-input]").forEach((el) => {
    if (document.activeElement !== el) el.value = settings[el.dataset.input];
  });
  $$("[data-key]").forEach((el) => {
    el.classList.toggle("capture", capturing === el.dataset.key);
    el.textContent = capturing === el.dataset.key ? "กดคีย์…" : shown[el.dataset.key];
  });
  $$("[data-color]").forEach((el) =>
    el.setAttribute("aria-pressed", String(el.dataset.color === shown.accent)));
  const theme = THEME.set(shown.theme);
  $$("[data-pick]").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.pick === THEME.name)));
  // ธีมที่เลือกชุดสีย่อยไม่ได้ ใช้สีของตัวเองและไม่หมุนสีภาพ
  const hue = theme.tintable ? HUES[shown.accent] || 0 : 0;
  document.documentElement.style.setProperty("--accent", theme.tintable ? shown.accent : theme.accent);
  // ธีมแดงคือสีของภาพอยู่แล้ว ใส่ค่าว่างไว้ จะได้ไม่เปลืองแรงเครื่องกับฟิลเตอร์ที่ไม่เปลี่ยนอะไร
  document.documentElement.style.setProperty("--tint", hue ? `hue-rotate(${hue}deg)` : " ");
  document.body.classList.toggle("no-fx", !shown.effects);
  document.body.classList.toggle("loot-on", Boolean(settings.loot));     // ช่องล่างหน้าหลักแสดงของที่ได้
  FX.set({ enabled: shown.effects, hue });
  setText("[data-footrun]", `${settings.run_key} ทำงาน/หยุด`);
  setText("[data-footquit]", `${settings.quit_key} ปิดโปรแกรม`);
  setText("[data-target]", settings.restart ? `จะรีเมื่อถึงเวฟ ${settings.wave}` : "ปิดการรีดันเจี้ยนอยู่");
}

function formatTime(total) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${Math.floor(total / 3600)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

function duration(total) {
  if (total === null || total === undefined || total <= 0) return "–";
  const text = formatTime(total);
  return total < 3600 ? text.slice(2) : text;
}

function banner(name, text) {
  const el = $(`[data-banner="${name}"]`);
  el.hidden = !text;
  if (el.textContent !== text) el.textContent = text;
}

async function loadHistory(data) {
  data = data || await api.history();
  setText('[data-history="count"]', String(data.count));
  setText('[data-history="average"]', duration(data.average));
  setText('[data-history="best"]', duration(data.best));
  $("[data-historyempty]").hidden = data.items.length > 0;
  $("#rounds").replaceChildren(...data.items.map((item) => {
    const row = document.createElement("tr");
    for (const text of [item.date, String(item.wave), duration(item.seconds) + (item.full ? "" : " *")]) {
      const cell = document.createElement("td");
      cell.textContent = text;
      row.append(cell);
    }
    return row;
  }));
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

// ป้ายระดับของ สีตามในเกม (ไม่รู้ระดับก็ไม่แสดง)
function rarityTag(group) {
  if (!group.rarity) return null;
  const tag = el("span", "rarity", group.rarity);
  tag.dataset.rarity = group.rarity;
  return tag;
}

function totalRow(group) {
  const row = document.createElement("li");
  const image = new Image();
  image.src = group.image;
  image.alt = group.name || "ชนิดของ";
  const info = el("p", "info", "");
  const title = el("span", group.name ? "itemname" : "itemname unread",
    group.name || "ยังอ่านชื่อไม่ออก");
  const tag = rarityTag(group) || (group.name ? el("span", "unread", "ไม่ทราบขั้น") : null);
  info.append(title, ...(tag ? [tag] : []), el("span", "chance", group.chance));
  row.append(image, el("b", "", `×${group.count}`), info);
  return row;
}

function lootRow(item, group, stamp) {
  const row = document.createElement("li");
  const time = document.createElement("time");
  const wave = document.createElement("span");
  const image = new Image();
  time.textContent = stamp;
  wave.className = "at";
  wave.textContent = item.wave === null ? "" : `เวฟ ${item.wave}`;
  image.src = group.image;
  image.alt = group.name || "ของที่ได้";
  const tag = rarityTag(group);
  row.append(time, wave, image, ...(tag ? [tag] : []));
  return row;
}

async function loadLoot(data) {
  data = data || await api.loot();
  const groups = new Map(data.groups.map((g) => [g.id, g]));
  setText('[data-loot="total"]', String(data.total));
  setText('[data-loot="kinds"]', String(data.kinds));
  setText('[data-loot="wave"]', data.wave === null ? "–" : String(data.wave));
  $("[data-lootlists]").hidden = data.items.length === 0;
  $("[data-lootempty]").hidden = data.items.length > 0;
  $("#loottotals").replaceChildren(...data.groups.map(totalRow));
  $("#lootitems").replaceChildren(...data.items.map((item) =>
    lootRow(item, groups.get(item.group), item.date)));
  // หน้าหลักแสดงสองชิ้นล่าสุด
  const latest = data.items.slice(0, 2).map((item) => lootRow(item, groups.get(item.group), item.time));
  if (!latest.length) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "ยังไม่ได้ของ";
    latest.push(empty);
  }
  $("#lootlog").replaceChildren(...latest);
}

function renderEngine() {
  document.body.classList.toggle("running", engine.running);
  document.body.dataset.state = engine.phase;
  const phase = PHASES[engine.phase] || engine.phase;
  setText("#main [data-phase]", phase);
  setText("#mini [data-phase]", engine.alert ? "⚠ มีปัญหา กดขยายเพื่อดู" : phase);
  document.body.classList.toggle("alert", Boolean(engine.alert));
  banner("alert", engine.alert);
  setText("[data-runlabel]", `${engine.running ? "หยุด" : "เริ่ม"}${mode === "mini" ? "" : "ทำงาน"} (${settings.run_key})`);
  FX.set({ active: engine.running });
  const wave = engine.wave === null ? "–" : String(engine.wave);
  if (wave !== shownWave) {
    if (shownWave !== undefined && engine.wave !== null) FX.pulse();
    shownWave = wave;
    $$("[data-wave]").forEach((el) => {
      el.textContent = wave;
      el.dataset.ghost = wave;
      el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump");
    });
  }
  const part = engine.wave === null ? 0 : Math.min(1, engine.wave / settings.wave);
  EPIC.update({ running: engine.running, charge: settings.restart ? part : 0 });
  SCENE.set({ running: engine.running, charge: settings.restart ? part : 0 });
  $$(".ring .progress, .miniring .progress").forEach((el) => { el.style.strokeDashoffset = RING * (1 - part); });
  $(".ring").style.setProperty("--part", part);      // ธีมที่ใช้แถบแนวนอนแทนวงกลมอ่านค่านี้
  EPIC.stat($('[data-stat="restarts"]'), String(engine.restarts));
  EPIC.stat($('[data-stat="average"]'), duration(engine.average));
  $('[data-stat="time"]').textContent = formatTime(engine.seconds);
  if (view === "history" && engine.history !== historyShown) {
    historyShown = engine.history;
    loadHistory();
  }
  if (engine.loot !== lootShown) {
    lootShown = engine.loot;
    loadLoot().catch((error) => console.error(error));
  }
}

function renderLog(animate) {
  for (const item of engine.logs) {
    if (item.id <= lastLog) continue;
    lastLog = item.id;
    for (const list of $$("#log, #logall")) {     // หน้าหลักและหน้าบันทึกเต็ม
      list.querySelector(".empty")?.remove();
      const row = document.createElement("li");
      const time = document.createElement("time");
      const text = document.createElement("span");
      time.textContent = item.time;
      text.textContent = item.text;
      row.append(time, text);
      if (animate) row.className = "new";
      list.prepend(row);
      while (list.children.length > 40) list.lastElementChild.remove();
    }
  }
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
    if (event.type !== "restart") continue;
    FX.burst();
    // หน้าหลักแสดงฉากคัตอิน ที่อื่นหรือปิดเอฟเฟกต์ใช้ข้อความแจ้งธรรมดา
    if (!EPIC.restart(event.wave, engine.restarts)) toast(`รีดันเจี้ยนที่เวฟ ${event.wave} แล้ว`);
  }
}

async function syncWindow() {
  if (!engine.running) picked = null;
  const small = picked ? picked === "mini" : settings.mini;
  const wanted = small && engine.running && !draft ? "mini" : "full";
  if (wanted === mode) return;
  mode = wanted;
  document.body.classList.toggle("mini", mode === "mini");
  FX.set({});
  renderEngine();
  await api.window_mode(mode);
  fit();                   // เผื่อหน้าต่างเปลี่ยนขนาดเสร็จก่อนเหตุการณ์ resize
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

const screenBox = () => ({
  left: window.screen.availLeft || 0, top: window.screen.availTop || 0,
  width: window.screen.availWidth, height: window.screen.availHeight,
});

// ปรับขนาดมีผลทันที ไม่ต้องกดบันทึก
async function resizeWindow(percent, save = true) {
  pending += 1;
  try {
    const result = await api.set_size(percent, save, screenBox());
    settings = result.settings;
    if (result.error) toast(result.error);
    else if (save && percent > result.largest) toast(`จอนี้ขยายได้สุด ${result.largest}%`);
  } finally {
    pending -= 1;
    renderSettings();
  }
}

// ลากมุมขวาล่างเพื่อย่อหรือขยาย ส่งทีละคำสั่ง ถ้ายังไม่เสร็จจะเก็บค่าล่าสุดไว้
function bindGrip() {
  const grip = $("#grip");
  let from = null, next = null, busy = false;
  const send = async () => {
    if (busy || !next) return;
    const [percent, save] = next;
    next = null;
    busy = true;
    try { await resizeWindow(percent, save); }
    finally { busy = false; send(); }
  };
  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    try { grip.setPointerCapture(event.pointerId); } catch (error) { console.warn(error); }
    from = { x: event.screenX, y: event.screenY, start: settings.size, last: settings.size };
  });
  const finish = () => {
    if (!from) return;
    if (from.last !== from.start) { next = [from.last, true]; send(); }
    from = null;
  };
  // ฟังที่ทั้งหน้าต่าง เพราะบางเครื่องการจับเมาส์หลุดตอนหน้าต่างเปลี่ยนขนาด
  window.addEventListener("pointermove", (event) => {
    if (!from) return;
    if (!(event.buttons & 1)) { finish(); return; }          // ปล่อยเมาส์ไปแล้วนอกหน้าต่าง
    // ฉายระยะที่ลากลงบนแนวทแยงของหน้าต่าง จะได้คงสัดส่วนเดิม
    const moved = ((event.screenX - from.x) * 480 + (event.screenY - from.y) * 852) / (480 * 480 + 852 * 852);
    const [low, high] = LIMITS.size;
    const percent = Math.min(high, Math.max(low, Math.round(from.start + moved * 100)));
    if (percent === from.last) return;
    from.last = percent;
    next = [percent, false];
    send();
  });
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
  window.addEventListener("blur", finish);
  grip.addEventListener("dblclick", () => { next = [100, true]; send(); });
}

function change(key, value) {
  if (key === "size") resizeWindow(value);
  else if (draft && PAGE_KEYS.includes(key)) {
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

function showPage(name) {
  endCapture();
  view = name;
  draft = name === "settings" ? { ...settings } : null;
  setText('[data-action="save"]', "บันทึก");
  for (const page of PAGES) {
    document.body.classList.toggle(`show-${page}`, page === name);
    $(`#${page}`).inert = page !== name;
  }
  if (name === "history") { historyShown = engine.history; loadHistory(); }
  resetRollback();
  renderSettings();
}

function resetRollback() {
  if (rollbackStep !== "ask") return;
  $("[data-rollbackrow]").hidden = !previousVersion;
  setText("[data-rollbackstatus]", previousVersion ? `มีไฟล์สำรองของเวอร์ชัน ${previousVersion}` : "");
  setText('[data-action="rollback"]', "ย้อนกลับ");
}

async function runRollback() {
  if (updateBusy) return;
  if (rollbackStep === "restart") { await api.restart(); return; }
  if (rollbackStep === "ask") {              // กดครั้งแรกเพื่อถามยืนยัน
    rollbackStep = "confirm";
    setText("[data-rollbackstatus]", `กดอีกครั้งเพื่อกลับไป ${previousVersion}`);
    setText('[data-action="rollback"]', "ยืนยัน");
    setTimeout(() => {
      if (rollbackStep === "confirm") { rollbackStep = "ask"; resetRollback(); }
    }, 5000);
    return;
  }
  updateBusy = true;
  try {
    const done = await api.rollback();
    if (done.error) {
      rollbackStep = "ask";
      resetRollback();
      toast(done.error);
    } else {
      rollbackStep = "restart";
      setText("[data-rollbackstatus]", `กู้คืน ${done.restored} แล้ว เปิดใหม่เพื่อใช้งาน`);
      setText('[data-action="rollback"]', "เปิดใหม่");
      banner("update", "");
    }
  } finally {
    updateBusy = false;
  }
}

async function autoCheck() {
  try {
    const found = await api.check_update();
    // เงียบไว้ถ้าตรวจไม่ได้ หรือผู้ใช้กดตรวจเองไปแล้ว
    if (found.error || !found.newer || updateStep !== "check" || rollbackStep === "restart") return;
    showFound(found);
    banner("update", `มีเวอร์ชันใหม่ ${found.latest} · กดเพื่อติดตั้ง`);
  } catch (error) { console.error(error); }
}

function showFound(found) {
  updateView("install", `มีเวอร์ชัน ${found.latest}${found.notes ? ` · ${found.notes}` : ""}`, "ติดตั้ง");
}

function resetClear() {
  clearTimeout(clearArmed);
  clearArmed = null;
  setText('[data-action="clearhistory"]', tab === "loot" ? "ล้างรายการของ" : "ล้างประวัติ");
}

function setTab(name) {
  tab = name;
  $("#history").dataset.view = name;
  $$("[data-tab]").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.tab === name)));
  resetClear();
}

function openHistory(name) {
  setTab(name);
  showPage("history");
}

async function clearHistory() {
  if (!clearArmed) {
    setText('[data-action="clearhistory"]', "กดอีกครั้งเพื่อยืนยันการล้าง");
    clearArmed = setTimeout(resetClear, 5000);
    return;
  }
  const wanted = tab;
  resetClear();
  const result = wanted === "loot" ? await api.clear_loot() : await api.clear_history();
  if (result.error) toast(result.error);
  else if (wanted === "loot") loadLoot(result);
  else loadHistory(result);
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
      else showFound(found);
    } else {
      updateView("install", "กำลังดาวน์โหลดและติดตั้ง…", "รอสักครู่");
      const done = await api.install_update();
      if (done.error) updateView("check", done.error, "ลองใหม่");
      else {
        updateView("restart", `ติดตั้ง ${done.installed} แล้ว เปิดใหม่เพื่อใช้งาน`, "เปิดใหม่");
        banner("update", "");
        previousVersion = null;
        resetRollback();
      }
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
  rollback: runRollback,
  clearhistory: clearHistory,
  settings: () => showPage("settings"),
  history: () => openHistory(settings.loot ? "loot" : "rounds"),
  rounds: () => openHistory("rounds"),
  seeall: () => (settings.loot ? openHistory("loot") : showPage("logs")),
  logs: () => showPage("logs"),
  back: () => showPage("main"),
  minimize: () => api.minimize(),
  close: () => api.close(),
  expand: () => { picked = "full"; syncWindow(); },
  compact: () => { picked = "mini"; syncWindow(); },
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

// ทุกหน้าวาดตามพิกัด 480x852 (แถบเล็ก 380x96) แล้วย่อ/ขยายทั้งแผ่นให้พอดีหน้าต่าง
function fit() {
  const mini = document.body.classList.contains("mini");
  const [wide, tall, name] = mini ? [380, 96, "m"] : [480, 852, "s"];
  const scale = Math.min(window.innerWidth / wide, window.innerHeight / tall);
  if (!(scale > 0)) return;
  const style = document.documentElement.style;
  style.setProperty(`--${name}`, scale.toFixed(5));
  style.setProperty(`--${name}w`, `${(window.innerWidth / scale).toFixed(2)}px`);
  style.setProperty(`--${name}h`, `${(window.innerHeight / scale).toFixed(2)}px`);
}

function bind() {
  window.addEventListener("resize", fit);
  bindGrip();
  document.addEventListener("click", (event) => {
    const el = event.target.closest("button");
    if (!el) return;
    const data = el.dataset;
    if (data.action) actions[data.action]();
    else if (data.tab) setTab(data.tab);
    else if (data.toggle) change(data.toggle, !source(data.toggle)[data.toggle]);
    else if (data.step) stepValue(data.step, Number(data.delta));
    else if (data.color) change("accent", data.color);
    else if (data.pick) change("theme", data.pick);
    else if (data.key) {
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
  // ถ้าอ่านค่าตั้งไม่ได้ อย่าปล่อยให้จอมืดค้าง
  const fallback = setTimeout(() => THEME.set(THEME.name), 5000);
  const state = await api.get_state();
  clearTimeout(fallback);
  ({ settings, defaults } = state);
  allowedKeys = state.keys;
  setText("[data-version]", `เวอร์ชัน ${state.version}`);
  previousVersion = state.previous;
  resetRollback();
  bind();
  apply({ settings, engine: state.engine }, false);
  EPIC.intro();
  lastEvent = Math.max(0, ...state.engine.events.map((e) => e.id));
  requestAnimationFrame(() => document.body.classList.remove("loading"));
  poll();
  const fitted = await api.ready(screenBox());
  if (fitted && !pending) { settings = fitted.settings; renderSettings(); }
  if (settings.auto_check) autoCheck();
}

fit();
window.addEventListener("pywebviewready", start, { once: true });

"""ลูปทำงาน: ดูหน้าจอ แล้วกด AUTO / AFK / รีดันเจี้ยน จดของที่ได้ และเตือนเมื่อมีปัญหา"""
import threading
import time
import traceback
from collections import deque

import detect
from history import History
from loot import Loot, Tracker

AUTO_COOLDOWN = 3.0
BLINK_COOLDOWN = 10.0        # โหมดแวบกลับ: เว้นระยะนานขึ้น จะได้ไม่แย่งหน้าจอถี่
AFK_COOLDOWN = 5.0
AFK_TRIES = 3                # กดแล้วยังเป็น OFF ครบกี่ครั้งจึงเตือน
AFK_BACKOFF = 60.0           # หลังจากนั้นเว้นช่วงนานขึ้น
RENDER_WAIT = 0.35           # รอให้เกมวาดภาพหลังสลับหน้าต่าง
LOOT_INTERVAL = 1.0          # จดของอยู่ ตรวจจอห่างกว่านี้ไม่ได้ (ข้อความค้างราว 3 วินาที)
WAVE_STALE = 5.0             # อ่านเวฟไม่ได้เกินนี้ให้เลิกแสดงเลขเก่า
ALERT_REPEAT = 30.0          # เตือนเรื่องเดิมซ้ำได้ไม่ถี่กว่านี้

WINDOW_PROBLEMS = {
    "missing": "ไม่พบหน้าต่าง Roblox",
    "minimized": "หน้าต่าง Roblox ถูกย่ออยู่",
    "covered": "หน้าต่าง Roblox ถูกหน้าต่างอื่นบัง",
}


class Engine:
    def __init__(self, io, settings, clock=time.monotonic, history=None, loot=None):
        self.io, self.clock = io, clock
        self.history = history if history is not None else History()
        self.loot = loot if loot is not None else Loot()
        self.lock = threading.RLock()
        self._tracker = Tracker()
        self.wake = threading.Event()
        self.running = False
        self.phase = "stopped"       # stopped / waiting / working / pending / restarting
        self.wave = None
        self.restarts = 0
        self.alerts = {}             # ชนิดปัญหา -> ข้อความ
        self._run_total, self._run_since = 0.0, None
        self._logs, self._events, self._seq = deque(maxlen=40), deque(maxlen=20), 0
        self.settings = {}
        self.trigger = detect.WaveTrigger(1)
        self._reset()
        self.apply(settings)

    # ---------- สถานะ ----------
    def _reset(self):
        self.trigger.reset()
        self._hits = 0
        self._auto_scale = self._wave_scale = self._loot_scale = None
        self._tracker = Tracker()
        self._seen_wave, self._loot_failed = None, False
        self._auto_ready = self._restart_ready = 0.0
        self._afk_hits, self._afk_scale, self._afk_ready, self._afk_presses = 0, None, 0.0, 0
        self._failed = 0
        self._pending = {}           # งานที่รอให้ผู้ใช้ว่าง -> เวลาที่เริ่มรอ
        self._unread_since = None
        self._warned = {}            # ชนิดปัญหา -> เวลาที่เตือนซ้ำได้
        self._round_since, self._round_full = None, False
        self._peak, self._drops = 0, 0
        self.alerts = {}

    def apply(self, settings):
        with self.lock:
            old = self.settings
            self.settings = dict(settings)
            detect.THRESHOLD = settings["match"]
            if old.get("wave") != settings["wave"] or old.get("restart") != settings["restart"]:
                self.trigger.target = settings["wave"]
                self.trigger.reset()
                self._pending.pop("restart", None)
                self.alerts.pop("restart", None)
            if not settings.get("loot", True):
                self._save_loot(self._tracker.flush())
            if not settings.get("auto"):
                self._pending.pop("auto", None)
            if not settings.get("afk"):
                self._pending.pop("afk", None)
                self.alerts.pop("afk", None)
        self.wake.set()

    def set_running(self, value):
        with self.lock:
            if value == self.running:
                return
            self.running = value
            if value:
                self._reset()
                self._run_since = self.clock()
                self._round_since = self._run_since
                self.phase = "waiting"
                self.log("เริ่มทำงาน")
            else:
                self._save_loot(self._tracker.flush())      # ข้อความที่ค้างอยู่ต้องไม่หาย
                self._run_total += self.clock() - self._run_since
                self._run_since = None
                self.phase = "stopped"
                self.alerts = {}
                self.log("หยุดทำงาน")
        self.wake.set()

    def toggle(self):
        with self.lock:
            self.set_running(not self.running)

    def log(self, text):
        with self.lock:
            self._seq += 1
            self._logs.append({"id": self._seq, "time": time.strftime("%H:%M:%S"), "text": text})

    def _event(self, kind, **extra):
        with self.lock:
            self._seq += 1
            self._events.append({"id": self._seq, "type": kind, **extra})

    def snapshot(self):
        with self.lock:
            seconds = self._run_total
            if self._run_since is not None:
                seconds += self.clock() - self._run_since
            return {
                "running": self.running, "phase": self.phase, "wave": self.wave,
                "restarts": self.restarts, "seconds": int(seconds),
                "average": self.history.average(), "history": self.history.revision,
                "loot": self.loot.revision,
                "alert": " · ".join(self.alerts.values()),
                "logs": list(self._logs), "events": list(self._events),
            }

    # ---------- การแจ้งเตือน ----------
    def _warn(self, kind, text):
        now = self.clock()
        with self.lock:
            if not self.running:
                return
            self.alerts[kind] = text
            if now < self._warned.get(kind, 0.0):
                return
            repeat = ALERT_REPEAT
            if kind == "wave":
                repeat = max(repeat, self.settings["warn_after"])
            self._warned[kind] = now + repeat
            self.log(text)
            self._event("warn", text=text)
            sound = self.settings["sound"]
        if sound:
            self.io.alarm()

    def _clear(self, kind):
        with self.lock:
            self.alerts.pop(kind, None)
            self._warned.pop(kind, None)

    def _unreadable(self, cfg, now, reason):
        """เรียกทุกรอบที่ยังอ่านเลขเวฟไม่ได้"""
        if self._unread_since is None:
            self._unread_since = now
        gone = now - self._unread_since
        if gone >= WAVE_STALE:
            with self.lock:
                self.wave = None
        if cfg["restart"] and gone >= cfg["warn_after"]:
            self._warn("wave", f"อ่านเลขเวฟไม่ได้มา {int(gone)} วินาที ({reason})")

    # ---------- ของที่ได้ ----------
    def _watch_loot(self, frame, now):
        """จับข้อความ You got a ... แล้วจำไว้จนกว่าจะหายจากจอ"""
        try:
            scales = detect.loot_scales(frame.shape[0], self._wave_scale, self._loot_scale)
            items, scale = detect.find_loot(frame, scales, quick=self._wave_scale is not None)
            if not items:
                return
            if max(item["score"] for item in items) >= detect.LOOT_SURE:
                self._loot_scale = scale
            with self.lock:
                if self.running:
                    self._tracker.observe(items, self._seen_wave, now)
        except Exception as error:      # จดของมีปัญหาต้องไม่ทำให้การกดอัตโนมัติหยุด
            if not self._loot_failed:
                traceback.print_exc()
                self._loot_failed = True
                self.log(f"จดของที่ได้ไม่สำเร็จ: {error}")

    def _save_loot(self, entries):
        for entry in entries:
            try:
                if self.loot.add(entry["image"], entry["mask"], entry["wave"]):
                    wave = "" if entry["wave"] is None else f" ที่เวฟ {entry['wave']}"
                    self.log(f"ได้ของ 1 ชิ้น{wave}")
            except Exception as error:
                traceback.print_exc()
                self.log(f"บันทึกของที่ได้ไม่ได้: {error}")

    # ---------- รอบการฟาร์ม ----------
    def _track_round(self, wave, now):
        """ถ้าเวฟย้อนกลับเอง (แพ้ หรือกดรีเอง) ให้เริ่มจับเวลารอบใหม่"""
        if wave >= self._peak - 3:
            self._peak, self._drops = max(self._peak, wave), 0
            return
        self._drops += 1
        if self._drops >= 2:
            self._round_since, self._round_full = now, wave <= 3
            self._peak, self._drops = wave, 0

    # ---------- โหมดแวบกลับ ----------
    def _may_switch(self, job, cfg):
        """รอจนผู้ใช้ไม่ได้กดอะไรอยู่ หรือรอนานเกินกำหนด"""
        now = self.clock()
        since = self._pending.setdefault(job, now)
        if self.io.input_held():             # กำลังกดค้างหรือลากเมาส์ ไม่แทรกเด็ดขาด
            return False
        return self.io.idle_seconds() >= cfg["idle_wait"] or now - since >= cfg["max_wait"]

    def _blink(self, work):
        """สลับไป Roblox ทำงานสั้น ๆ แล้วกลับหน้าต่างเดิม คืน None ถ้าสลับไม่ได้"""
        if not self.running:
            return None
        token = self.io.focus_roblox()
        if token is None:
            self._warn("switch", "สลับไปหน้าต่าง Roblox ไม่สำเร็จ")
            return None
        try:
            self.io.sleep(RENDER_WAIT)
            area = self.io.roblox_area()
            if area is None:
                self._warn("switch", "สลับไปหน้าต่าง Roblox ไม่สำเร็จ")
                return None
            self._clear("switch")
            return work(area)
        finally:
            self.io.restore_focus(token)

    # ---------- การทำงานหนึ่งรอบ ----------
    def step(self):
        """ตรวจหน้าจอหนึ่งครั้ง คืนจำนวนวินาทีที่ควรรอก่อนรอบถัดไป"""
        with self.lock:
            if not self.running:
                return 0.1
            cfg = dict(self.settings)
        interval = cfg["interval"]
        now = self.clock()
        with self.lock:
            self._save_loot(self._tracker.expire(now))
        area, background = self.io.roblox_area(), False
        if area is None and cfg["background"]:
            state, area = self.io.roblox_background()
            background = True
            if state != "ok":
                self._phase("waiting")
                self._lost()
                self._unreadable(cfg, now, WINDOW_PROBLEMS.get(state, "มองไม่เห็นหน้าต่าง"))
                return min(interval, 0.5)
        if area is None:                     # โหมดปกติ: ผู้ใช้สลับไปหน้าต่างอื่นเอง
            self._phase("waiting")
            self._lost()
            self._unread_since = None
            self._pending.clear()
            return min(interval, 0.5)

        frame = self._grab(area, background)
        if frame is None:
            return min(interval, 0.5)
        self._phase("working")
        delay = interval
        if cfg["loot"]:                      # ดูก่อนอย่างอื่น การรีจะได้ไม่ทำให้พลาด
            self._watch_loot(frame, now)
            delay = min(delay, LOOT_INTERVAL)

        # 1) อ่านเวฟ และรีดันเจี้ยน
        if now >= self._restart_ready:
            result = detect.read_wave(frame, self._wave_scale)
            wave = None
            if result is not None:
                wave, self._wave_scale = result
                self._seen_wave = wave
                self._unread_since = None
                self._clear("wave")
                self._track_round(wave, now)
                if wave != self.wave:
                    with self.lock:
                        self.wave = wave
                    self.log(f"เวฟ {wave}")
                if wave < cfg["wave"]:       # กลับมาต่ำกว่าเป้าแล้ว ไม่มีอะไรค้างต้องรี
                    self._pending.pop("restart", None)
                    self._clear("restart")
                    self._failed = 0
            else:
                self._unreadable(cfg, now, "ตัวเลขอาจถูกบังหรือเกมค้าง")
            if not cfg["restart"]:
                self.trigger.reset()
            elif self.trigger.feed(wave):
                if not background:
                    return self._restart(wave, cfg, area)
                if self._may_switch("restart", cfg):
                    return self._restart_blink(cfg)
                self._phase("pending")
                return min(interval, 0.4)
            if self.trigger.count:
                delay = min(delay, 0.4)

        # 2) เปิดโหมด AFK
        wait = self._watch_afk(frame, cfg, now, area, background)
        if wait is not None:
            delay = min(delay, wait)

        # 3) เปิด AUTO
        if cfg["auto"] and now >= self._auto_ready:
            found = detect.find_button(frame, self._auto_scale)
            if found is None:
                self._hits = 0
                self._pending.pop("auto", None)
            else:
                x, y, _, self._auto_scale = found
                self._hits += 1
                if self._hits < 2:                      # ต้องเจอ 2 ครั้งติดกัน
                    return 0.3
                if not background:
                    self._hits = 0
                    if self._grab(area, False) is not None:
                        self._press_auto(area, x, y)
                    self._auto_ready = self.clock() + AUTO_COOLDOWN
                elif self._may_switch("auto", cfg):
                    self._hits = 0
                    self._blink(self._auto_blink)
                    self._pending.pop("auto", None)
                    self._auto_ready = self.clock() + BLINK_COOLDOWN
                else:
                    self._phase("pending")
                    return min(interval, 0.4)
        return delay

    def _grab(self, area, background):
        """ภาพหน้าต่าง Roblox หรือ None ถ้าหยุดแล้ว หรือหน้าต่างเปลี่ยนไป"""
        if not self.running:
            return None
        if background:
            if self.io.roblox_background() != ("ok", area):
                return None
        elif self.io.roblox_area() != area:
            return None
        return self.io.grab(area)

    def _click(self, area, x, y):
        if not self.running:
            return False
        if not self.io.click(area, x, y):
            self.log("หน้าต่างโปรแกรมบังปุ่มของเกม ช่วยย้ายออก")
            return False
        return True

    def _press_auto(self, area, x, y):
        if self._click(area, x, y):
            self.log("เปิด AUTO แล้ว")
            self._event("auto")

    def _auto_blink(self, area):
        frame = self._grab(area, False)
        if frame is None:
            return False
        found = detect.find_button(frame, self._auto_scale)   # ดูซ้ำหลังสลับมาแล้ว
        if found is None:
            return False
        self._press_auto(area, found[0], found[1])
        return True

    def _watch_afk(self, frame, cfg, now, area, background):
        """กดปุ่ม AFK เมื่อเป็น OFF คืนจำนวนวินาทีที่ควรรีบดูซ้ำ หรือ None"""
        if not cfg["afk"]:
            return None
        found = detect.find_afk(frame, self._afk_scale)
        if found is None:
            self._afk_hits, self._afk_presses, self._afk_ready = 0, 0, 0.0
            self._pending.pop("afk", None)
            self._clear("afk")
            return None
        if now < self._afk_ready:
            return None
        x, y, _, self._afk_scale = found
        self._afk_hits += 1
        if self._afk_hits < 2:                          # ต้องเจอ 2 ครั้งติดกัน
            return 0.3
        if background and not self._may_switch("afk", cfg):
            self._phase("pending")
            return 0.4
        self._afk_hits = 0
        if background:
            self._blink(self._afk_blink)
            self._pending.pop("afk", None)
            cooldown = BLINK_COOLDOWN
        else:
            if self._grab(area, False) is not None:
                self._press_afk(area, x, y)
            cooldown = AFK_COOLDOWN
        if self._afk_presses >= AFK_TRIES:
            cooldown = AFK_BACKOFF
            self._warn("afk", "กดปุ่ม AFK แล้วยังเป็น OFF อยู่")
        self._afk_ready = self.clock() + cooldown
        return None

    def _press_afk(self, area, x, y):
        if self._click(area, x, y):
            self._afk_presses += 1
            self.log("เปิดโหมด AFK แล้ว")
            self._event("afk")

    def _afk_blink(self, area):
        frame = self._grab(area, False)
        if frame is None:
            return False
        found = detect.find_afk(frame, self._afk_scale)       # ดูซ้ำหลังสลับมาแล้ว
        if found is None:
            return False
        self._press_afk(area, found[0], found[1])
        return True

    def _restart_blink(self, cfg):
        def work(area):
            for _ in range(3):               # ต้องอ่านเวฟซ้ำได้ถึงเป้าก่อนรีจริง
                frame = self._grab(area, False)
                if frame is None:
                    return False
                result = detect.read_wave(frame, self._wave_scale)
                if result is not None:
                    if result[0] < cfg["wave"]:
                        return False
                    self._restart(result[0], cfg, area, blink=True)
                    return True
                self.io.sleep(0.3)
            return False

        if not self._blink(work) and self.running:
            self.log("ยืนยันเลขเวฟหลังสลับหน้าต่างไม่ได้ จะลองใหม่")
            self.trigger.reset()
            self._restart_ready = self.clock() + BLINK_COOLDOWN
        self._pending.pop("restart", None)
        return cfg["interval"]

    def _lost(self):
        self._hits = self._afk_hits = 0
        self.trigger.reset()

    def _phase(self, phase):
        with self.lock:
            if self.running:
                self.phase = phase

    def _restart(self, wave, cfg, area, blink=False):
        self._phase("restarting")
        self.log(f"ถึงเวฟ {wave} กำลังรีดันเจี้ยน")
        clicked = [False]
        started = self.clock()

        def press(x, y):
            clicked[0] = self._click(area, x, y)

        # สำเร็จเมื่อปุ่มเปลี่ยน และการกดยืนยันครั้งสุดท้ายกดลงจริง
        done = detect.restart_sequence(lambda: self._grab(area, False), press,
                                       self.io.sleep, self.log) and clicked[0]
        if done:
            seconds = started - self._round_since if self._round_since is not None else 0
            try:
                self.history.add(wave, seconds, self._round_full)
            except OSError as error:
                self.log(f"บันทึกประวัติไม่ได้: {error}")
            with self.lock:
                self.restarts += 1
                self.wave = None
            self._seen_wave = None
            self._round_since, self._round_full = self.clock(), True
            self._peak, self._drops, self._failed = 0, 0, 0
            self._unread_since = None
            self._clear("restart")
            self.log("รีดันเจี้ยนแล้ว")
            self._event("restart", wave=wave)
            if cfg["sound"]:
                self.io.beep()
            cooldown = cfg["restart_cooldown"]
        else:
            cooldown = 3
            if blink:                        # พลาดซ้ำให้เว้นนานขึ้นเรื่อย ๆ สูงสุด 1 นาที
                cooldown = min(60, BLINK_COOLDOWN * 2 ** self._failed)
            self._failed += 1
            self._warn("restart", f"รีดันเจี้ยนไม่สำเร็จ ({self._failed} ครั้ง)")
        self.trigger.reset()
        self._hits = 0
        self._restart_ready = self.clock() + cooldown
        self._phase("working")
        return cfg["interval"]

    def run(self, stop):
        while not stop.is_set():
            self.wake.clear()
            try:
                delay = self.step()
            except Exception as error:                  # ไม่ให้ลูปตายเงียบ ๆ
                traceback.print_exc()
                self._warn("error", f"เกิดข้อผิดพลาด: {error}")
                delay = 3.0
            else:
                with self.lock:
                    self.alerts.pop("error", None)
            self.wake.wait(delay)

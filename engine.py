"""ลูปทำงาน: ดูหน้าจอ แล้วกด AUTO / รีดันเจี้ยน / ใช้ ULT"""
import threading
import time
import traceback
from collections import deque

import detect

AUTO_COOLDOWN = 3.0


class Engine:
    def __init__(self, io, settings, clock=time.monotonic):
        self.io, self.clock = io, clock
        self.lock = threading.RLock()
        self.wake = threading.Event()
        self.running = False
        self.phase = "stopped"       # stopped / waiting / working / cutscene / restarting
        self.wave = None
        self.restarts = 0
        self.ults = 0
        self.ready_slots = []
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
        self._auto_scale = self._wave_scale = None
        self._auto_ready = self._ult_ready = self._restart_ready = 0.0
        self._ult_seen, self._ult_last_x = None, -1000
        self.ready_slots = []

    def apply(self, settings):
        with self.lock:
            old = self.settings
            self.settings = dict(settings)
            detect.THRESHOLD = settings["match"]
            detect.ULT_FULL = settings["ult_full"]
            if old.get("wave") != settings["wave"] or old.get("restart") != settings["restart"]:
                self.trigger.target = settings["wave"]
                self.trigger.reset()
        self.wake.set()

    def set_running(self, value):
        with self.lock:
            if value == self.running:
                return
            self.running = value
            if value:
                self._reset()
                self._run_since = self.clock()
                self.phase = "waiting"
                self.log("เริ่มทำงาน")
            else:
                self._run_total += self.clock() - self._run_since
                self._run_since = None
                self.phase = "stopped"
                self.ready_slots = []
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
                "restarts": self.restarts, "ults": self.ults, "seconds": int(seconds),
                "ready": list(self.ready_slots),
                "logs": list(self._logs), "events": list(self._events),
            }

    # ---------- การทำงานหนึ่งรอบ ----------
    def step(self):
        """ตรวจหน้าจอหนึ่งครั้ง คืนจำนวนวินาทีที่ควรรอก่อนรอบถัดไป"""
        with self.lock:
            if not self.running:
                return 0.1
            cfg = dict(self.settings)
        interval = cfg["interval"]
        area = self.io.roblox_area()
        if area is None:
            self._phase("waiting")
            self._hits, self._ult_seen = 0, None
            self.trigger.reset()
            return min(interval, 0.5)

        def grab():
            if not self.running or self.io.roblox_area() != area:
                return None
            return self.io.grab(area)

        def click(x, y):
            if self.running and not self.io.click(area, x, y):
                self.log("หน้าต่างโปรแกรมบังปุ่มของเกม ช่วยย้ายออก")
                return False
            return True

        frame = grab()
        if frame is None:
            return min(interval, 0.5)
        now = self.clock()
        self._phase("cutscene" if now < self._ult_ready else "working")
        delay = interval

        # 1) อ่านเวฟ และรีดันเจี้ยน
        if now >= self._restart_ready:
            result = detect.read_wave(frame, self._wave_scale)
            wave = None
            if result is not None:
                wave, self._wave_scale = result
                if wave != self.wave:
                    self.wave = wave
                    self.log(f"เวฟ {wave}")
            if not cfg["restart"]:
                self.trigger.reset()
            elif self.trigger.feed(wave) and now >= self._ult_ready:
                return self._restart(wave, cfg, grab, click)
            if self.trigger.count:
                delay = min(delay, 0.4)

        # 2) เปิด AUTO
        if cfg["auto"] and now >= self._auto_ready:
            found = detect.find_button(frame, self._auto_scale)
            if found is not None:
                x, y, _, self._auto_scale = found
                self._hits += 1
                if self._hits < 2:                      # ต้องเจอ 2 ครั้งติดกัน
                    return 0.3
                self._hits = 0
                if grab() is not None and click(x, y):
                    self.log("เปิด AUTO แล้ว")
                    self._event("auto")
                self._auto_ready = self.clock() + AUTO_COOLDOWN
                return delay
            self._hits = 0

        # 3) ใช้ ULT ทีละตัว
        if not cfg["ult"] or not any(cfg["slots"]):
            self.ready_slots = []
            return delay
        if self.trigger.count or now < self._ult_ready:
            return delay
        pick = None
        # เห็นปุ่ม RESTART = หน้าจอปกติ ไม่ได้อยู่ในคัตซีน
        if detect.find_restart(frame) is not None:
            badges = detect.find_ults(frame)
            self.ready_slots = [b[3] for b in badges if b[2] >= detect.ULT_FULL]
            pick = detect.next_ult([b for b in badges if cfg["slots"][b[3] - 1]],
                                   self._ult_last_x)
        if pick is None:
            self._ult_seen = None
            return delay
        if self._ult_seen != pick[3]:                   # ต้องเจอ 2 ครั้งติดกัน
            self._ult_seen = pick[3]
            return 0.3
        if grab() is None:
            return delay
        self.io.press_number(pick[3])
        with self.lock:
            self.ults += 1
        self.log(f"กดเลข {pick[3]} ใช้ ULT")
        self._event("ult", slot=pick[3])
        self._ult_last_x, self._ult_seen = pick[0], None
        self._ult_ready = self.clock() + cfg["ult_wait"]
        self.ready_slots = [s for s in self.ready_slots if s != pick[3]]
        return delay

    def _phase(self, phase):
        with self.lock:
            if self.running:
                self.phase = phase

    def _restart(self, wave, cfg, grab, click):
        self._phase("restarting")
        self.log(f"ถึงเวฟ {wave} กำลังรีดันเจี้ยน")
        clicked = [False]

        def press(x, y):
            clicked[0] = click(x, y)

        # สำเร็จเมื่อปุ่มเปลี่ยน และการกดยืนยันครั้งสุดท้ายกดลงจริง
        done = detect.restart_sequence(grab, press, self.io.sleep, self.log) and clicked[0]
        if done:
            with self.lock:
                self.restarts += 1
                self.wave = None
                self.ready_slots = []
            self.log("รีดันเจี้ยนแล้ว")
            self._event("restart", wave=wave)
            if cfg["sound"]:
                self.io.beep()
        else:
            self.log("รีไม่สำเร็จ")
        self.trigger.reset()
        self._hits, self._ult_seen = 0, None
        self._restart_ready = self.clock() + (cfg["restart_cooldown"] if done else 3)
        self._phase("working")
        return cfg["interval"]

    def run(self, stop):
        while not stop.is_set():
            self.wake.clear()
            try:
                delay = self.step()
            except Exception as error:                  # ไม่ให้ลูปตายเงียบ ๆ
                traceback.print_exc()
                self.log(f"เกิดข้อผิดพลาด: {error}")
                delay = 3.0
            self.wake.wait(delay)

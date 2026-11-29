"""Auto Dungeon - หน้าต่างโปรแกรม (pywebview)"""
import math
import sys
import threading
import traceback
from pathlib import Path

import webview

import brand
import recovery
import settings as store
import shortcut
import updater
from engine import Engine
from history import History
from loot import Loot

if sys.stderr is None:          # ไฟล์ .exe แบบไม่มีหน้าต่างคอนโซล
    _log = store.default_path().with_name("error.log")
    _log.parent.mkdir(parents=True, exist_ok=True)
    sys.stdout = sys.stderr = open(_log, "w", encoding="utf-8", buffering=1)

ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
FULL_SIZE = (480, 852)       # สัดส่วนเดียวกับภาพฉาก 941x1672
MINI_SIZE = (380, 96)
MINI_SMALLEST = 70       # แถบเล็กย่อได้ไม่เกินกี่ % จะได้ยังอ่านออก
UI_TIMEOUT = 30          # หน้าจอต้องพร้อมภายในกี่วินาที ไม่งั้นเสนอกู้คืน


def scaled(size, percent):
    return tuple(round(side * percent / 100) for side in size)


class Api:
    """ฟังก์ชันที่หน้าจอ (JavaScript) เรียกได้ ชื่อที่ขึ้นต้นด้วย _ จะไม่ถูกเปิดออกไป"""

    def __init__(self, io, settings_path):
        self._io, self._path = io, settings_path
        self._settings = store.load(settings_path)
        self._engine = Engine(io, self._settings,
                              history=History(Path(settings_path).with_name("history.json")),
                              loot=Loot(Path(settings_path).with_name("loot.json")))
        self._ready = threading.Event()
        self._window = None
        self._stop = threading.Event()
        self._capturing = False
        self._mode = "full"
        self._full_position = None
        self._screen = None                          # (ซ้าย, บน, กว้าง, สูง) ของจอที่โปรแกรมอยู่
        self._largest = store.RANGES["size"][1]      # ใหญ่สุดที่จอนี้ใส่ได้ (%)
        self._lock = threading.RLock()
        self._updating = threading.Lock()
        self._manifest = None
        self._restart = False

    # ---------- เรียกจากหน้าจอ ----------
    def get_state(self):
        return {"settings": self._settings, "defaults": store.DEFAULTS,
                "keys": list(store.KEYS), "engine": self._engine.snapshot(),
                "version": updater.local_version(ROOT), "previous": self._previous()}

    def ready(self, screen=None):
        """หน้าจอแจ้งว่าโหลดครบและใช้งานได้แล้ว พร้อมบอกขนาดจอ"""
        self._ready.set()
        with self._lock:
            if self._learn(screen) and self._settings["size"] > self._largest:
                # จอเล็กกว่าขนาดที่ตั้งไว้ ย่อให้พอดี (ยังไม่บันทึกทับค่าเดิม)
                self._settings = {**self._settings, "size": self._largest}
                self._fit_window()
            return {"settings": self._settings}

    def set_size(self, percent, save=True, screen=None):
        """ย่อหรือขยายหน้าต่าง ระหว่างลากมุมยังไม่ต้องบันทึกลงไฟล์"""
        with self._lock:
            self._learn(screen)
            low = store.RANGES["size"][0]
            if (isinstance(percent, bool) or not isinstance(percent, (int, float))
                    or not math.isfinite(percent)):
                percent = self._settings["size"]
            percent = int(round(min(self._largest, max(low, percent))))
            if percent != self._settings["size"]:
                self._settings = {**self._settings, "size": percent}   # engine ไม่ใช้ค่านี้
                self._fit_window()
            error = self._save() if save else None
            return {"settings": self._settings, "largest": self._largest, "error": error}

    def _learn(self, screen):
        """จำขนาดจอ (หน่วยเดียวกับขนาดหน้าต่าง) แล้วคำนวณว่าขยายได้สุดเท่าไร"""
        try:
            box = tuple(float(screen[key]) for key in ("left", "top", "width", "height"))
        except (KeyError, TypeError, ValueError):
            return False
        if not all(map(math.isfinite, box)) or box[2] < 200 or box[3] < 200:
            return False
        self._screen = tuple(round(value) for value in box)
        low, high = store.RANGES["size"][:2]
        # เว้นขอบจอไว้เล็กน้อย
        fits = min((box[2] - 16) / FULL_SIZE[0], (box[3] - 16) / FULL_SIZE[1])
        self._largest = max(low, min(high, math.floor(fits * 100)))
        return True

    def _window_size(self):
        percent = self._settings["size"]
        if self._mode == "mini":
            return scaled(MINI_SIZE, max(MINI_SMALLEST, percent))
        return scaled(FULL_SIZE, percent)

    def _fit_window(self):
        """ปรับหน้าต่างตามขนาดที่ตั้ง และดันกลับเข้าจอถ้าล้นขอบ"""
        if not self._window:
            return
        try:
            width, height = self._window_size()
            self._window.resize(width, height)
            if self._screen:
                left, top, wide, tall = self._screen
                x, y = self._window.x, self._window.y
                inside = (max(left, min(x, left + wide - width)),
                          max(top, min(y, top + tall - height)))
                if inside != (x, y):
                    self._window.move(*inside)
        except Exception:
            traceback.print_exc()

    def _save(self):
        try:
            store.save(self._path, self._settings)
        except OSError as exc:
            return f"บันทึกค่าลงไฟล์ไม่ได้: {exc}"
        return None

    def history(self):
        return self._engine.history.summary()

    def clear_history(self):
        try:
            self._engine.history.clear()
        except OSError as error:
            return {"error": f"ล้างประวัติไม่ได้: {error}"}
        return self.history()

    def loot(self):
        return self._engine.loot.summary()

    def clear_loot(self):
        try:
            self._engine.loot.clear()
        except OSError as error:
            return {"error": f"ล้างรายการของไม่ได้: {error}"}
        return self.loot()

    def rollback(self):
        """กลับไปใช้เวอร์ชันก่อนหน้าจากไฟล์ที่สำรองไว้"""
        with self._updating:
            version = self._previous()
            if not version:
                return {"error": "ไม่มีเวอร์ชันก่อนหน้าให้กู้คืน"}
            self._engine.set_running(False)
            try:
                recovery.restore(ROOT, version)
            except OSError as error:
                return {"error": f"กู้คืนไม่ได้: {error}"}
            self._manifest = None
            return {"restored": version}

    def _previous(self):
        return None if getattr(sys, "frozen", False) else recovery.previous(ROOT)

    def poll(self):
        return {"engine": self._engine.snapshot(), "settings": self._settings}

    def toggle(self):
        self._engine.toggle()
        return self.poll()

    def update(self, patch):
        with self._lock:
            old = self._settings
            merged = {**old, **(patch if isinstance(patch, dict) else {})}
            self._settings = store.sanitize(merged)
            self._settings["size"] = min(self._settings["size"], self._largest)
            self._engine.apply(self._settings)
            error = self._save()
            if self._window and old["on_top"] != self._settings["on_top"]:
                self._window.on_top = self._settings["on_top"]
            if old["size"] != self._settings["size"]:
                self._fit_window()
            return {"settings": self._settings, "error": error}

    def capture_keys(self, active):
        """ระหว่างตั้งปุ่มลัดใหม่ ให้ปิดปุ่มลัดเดิมชั่วคราว"""
        self._capturing = bool(active)

    def check_update(self):
        if getattr(sys, "frozen", False):
            return {"error": "ไฟล์ .exe อัปเดตเองไม่ได้ ให้เปิดด้วย start.bat"}
        with self._updating:
            try:
                found = updater.check(ROOT)
            except updater.UpdateError as error:
                return {"error": str(error)}
            self._manifest = found.pop("manifest") if found["newer"] else None
            found.pop("manifest", None)
            return found

    def install_update(self):
        with self._updating:
            if not self._manifest:
                return {"error": "กดตรวจอัปเดตก่อน"}
            self._engine.set_running(False)          # หยุดกดระหว่างเปลี่ยนไฟล์
            try:
                count = updater.install(ROOT, self._manifest)
            except updater.UpdateError as error:
                return {"error": str(error)}
            self._manifest = None
            return {"installed": updater.local_version(ROOT), "count": count}

    def restart(self):
        self._restart = True
        self.close()

    def window_mode(self, mode):
        with self._lock:
            if not self._window or mode not in ("full", "mini") or mode == self._mode:
                return
            if mode == "mini":
                self._full_position = (self._window.x, self._window.y)
            self._mode = mode
            self._window.resize(*self._window_size())
            if mode == "mini":
                self._window.move(8, 140)            # ซ้ายจอ ไม่บังปุ่มที่ต้องตรวจ
            else:
                if self._full_position:
                    self._window.move(*self._full_position)

    def minimize(self):
        if self._window:
            self._window.minimize()

    def close(self):
        self._stop.set()
        self._engine.set_running(False)
        if self._window:
            self._window.destroy()

    # ---------- เบื้องหลัง ----------
    def _hotkeys(self):
        held = {"run_key": True, "quit_key": True}   # ต้องปล่อยปุ่มก่อนจึงเริ่มนับ
        while not self._stop.wait(0.03):
            for name in held:
                down = self._io.key_down(store.KEYS[self._settings[name]])
                if down and not held[name] and not self._capturing:
                    if name == "run_key":
                        self._engine.toggle()
                    else:
                        self.close()
                        return
                held[name] = down

    def _watch_ui(self):
        """ถ้าหน้าจอไม่ขึ้น (เช่น อัปเดตแล้วพัง) ให้เสนอกู้คืนเวอร์ชันก่อน"""
        if self._ready.wait(UI_TIMEOUT) or self._stop.is_set() or not self._previous():
            return
        if recovery.offer_restore(ROOT, "หน้าจอโปรแกรมไม่ตอบสนอง"):
            self._restart = True
            self.close()

    def _start_background(self):
        for target, args in ((self._engine.run, (self._stop,)), (self._hotkeys, ()),
                             (self._watch_ui, ())):
            threading.Thread(target=target, args=args, daemon=True).start()


def create(io, settings_path):
    api = Api(io, settings_path)
    width, height = api._window_size()
    window = webview.create_window(
        "Auto Dungeon", str(ROOT / "ui" / "index.html"), js_api=api,
        x=8, y=8,            # ชิดซ้ายจอ จะได้ไม่บังปุ่มของเกม
        width=width, height=height, min_size=(200, 60),
        frameless=True, easy_drag=False, resizable=False,
        on_top=api._settings["on_top"], background_color="#0b090f")
    api._window = window

    def closed():
        api._stop.set()
        api._engine.set_running(False)
        api._engine.wake.set()

    window.events.closed += closed
    return api, window


def main():
    if sys.platform != "win32":
        sys.exit("โปรแกรมนี้ใช้ได้บน Windows เท่านั้น")
    from winio import WindowsIO
    brand.identify()
    api, _ = create(WindowsIO(), store.default_path())

    def logo():
        folder = store.default_path().parent
        brand.apply(folder)                      # ไอคอนหน้าต่างและแถบงาน
        shortcut.ensure(ROOT, folder)            # ทางลัดมีโลโก้ในโฟลเดอร์โปรแกรม

    def started():
        threading.Thread(target=logo, daemon=True).start()
        api._start_background()

    webview.start(started, gui="edgechromium")
    if api._restart:                             # เปิดตัวใหม่หลังอัปเดตหรือกู้คืน
        recovery.relaunch(ROOT)

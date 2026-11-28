"""Auto Dungeon - หน้าต่างโปรแกรม (pywebview)"""
import sys
import threading
import traceback
from pathlib import Path

import webview

import recovery
import settings as store
import updater
from engine import Engine
from history import History

if sys.stderr is None:          # ไฟล์ .exe แบบไม่มีหน้าต่างคอนโซล
    _log = store.default_path().with_name("error.log")
    _log.parent.mkdir(parents=True, exist_ok=True)
    sys.stdout = sys.stderr = open(_log, "w", encoding="utf-8", buffering=1)

ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
FULL_SIZE = (480, 852)       # สัดส่วนเดียวกับภาพฉาก 941x1672
MINI_SIZE = (380, 96)
UI_TIMEOUT = 30          # หน้าจอต้องพร้อมภายในกี่วินาที ไม่งั้นเสนอกู้คืน


class Api:
    """ฟังก์ชันที่หน้าจอ (JavaScript) เรียกได้ ชื่อที่ขึ้นต้นด้วย _ จะไม่ถูกเปิดออกไป"""

    def __init__(self, io, settings_path):
        self._io, self._path = io, settings_path
        self._settings = store.load(settings_path)
        self._engine = Engine(io, self._settings,
                              history=History(Path(settings_path).with_name("history.json")))
        self._ready = threading.Event()
        self._window = None
        self._stop = threading.Event()
        self._capturing = False
        self._mode = "full"
        self._full_position = None
        self._full_width, self._full_height = FULL_SIZE
        self._lock = threading.RLock()
        self._updating = threading.Lock()
        self._manifest = None
        self._restart = False

    # ---------- เรียกจากหน้าจอ ----------
    def get_state(self):
        return {"settings": self._settings, "defaults": store.DEFAULTS,
                "keys": list(store.KEYS), "engine": self._engine.snapshot(),
                "version": updater.local_version(ROOT), "previous": self._previous()}

    def ready(self):
        """หน้าจอแจ้งว่าโหลดครบและใช้งานได้แล้ว"""
        self._ready.set()

    def history(self):
        return self._engine.history.summary()

    def clear_history(self):
        try:
            self._engine.history.clear()
        except OSError as error:
            return {"error": f"ล้างประวัติไม่ได้: {error}"}
        return self.history()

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
            self._engine.apply(self._settings)
            error = None
            try:
                store.save(self._path, self._settings)
            except OSError as exc:
                error = f"บันทึกค่าลงไฟล์ไม่ได้: {exc}"
            if self._window and old["on_top"] != self._settings["on_top"]:
                self._window.on_top = self._settings["on_top"]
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
            self._mode = mode
            if mode == "mini":
                self._full_position = (self._window.x, self._window.y)
                self._window.resize(*MINI_SIZE)
                self._window.move(8, 140)            # ซ้ายจอ ไม่บังปุ่มที่ต้องตรวจ
            else:
                self._window.resize(self._full_width, self._full_height)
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

    def _fit_screen(self):
        """จอเตี้ยให้ย่อหน้าต่างลงโดยคงสัดส่วน (หน้าจอข้างในย่อตาม)"""
        try:
            screen = webview.screens[0]
            height = max(560, min(FULL_SIZE[1], screen.height - 64))
            if height != self._full_height:
                self._full_height = height
                self._full_width = round(FULL_SIZE[0] * height / FULL_SIZE[1])
                self._window.resize(self._full_width, height)
                self._window.move(8, 8)
        except Exception:
            traceback.print_exc()

    def _watch_ui(self):
        """ถ้าหน้าจอไม่ขึ้น (เช่น อัปเดตแล้วพัง) ให้เสนอกู้คืนเวอร์ชันก่อน"""
        if self._ready.wait(UI_TIMEOUT) or self._stop.is_set() or not self._previous():
            return
        if recovery.offer_restore(ROOT, "หน้าจอโปรแกรมไม่ตอบสนอง"):
            self._restart = True
            self.close()

    def _start_background(self):
        self._fit_screen()
        for target, args in ((self._engine.run, (self._stop,)), (self._hotkeys, ()),
                             (self._watch_ui, ())):
            threading.Thread(target=target, args=args, daemon=True).start()


def create(io, settings_path):
    api = Api(io, settings_path)
    window = webview.create_window(
        "Auto Dungeon", str(ROOT / "ui" / "index.html"), js_api=api,
        x=8, y=8,            # ชิดซ้ายจอ จะได้ไม่บังปุ่มของเกม
        width=api._full_width, height=api._full_height, min_size=(300, 90),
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
    api, _ = create(WindowsIO(), store.default_path())
    webview.start(api._start_background, gui="edgechromium")
    if api._restart:                             # เปิดตัวใหม่หลังอัปเดตหรือกู้คืน
        recovery.relaunch(ROOT)

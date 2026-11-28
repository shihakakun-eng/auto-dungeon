"""ส่วนที่คุยกับ Windows: หาหน้าต่าง Roblox, จับภาพ, คลิก, กดปุ่ม"""
import ctypes
import os
import threading
import time
from ctypes import wintypes

import numpy as np

WINDOW_TITLE = "Roblox"
GAME_CLASS = "WINDOWSCLIENT"          # ชนิดหน้าต่างของตัวเกม
FOLDER_CLASS = "CabinetWClass"        # โฟลเดอร์ใน Explorer ที่ชื่อ Roblox ไม่ใช่เกม

# ปุ่มเมาส์และคีย์บอร์ดที่ใช้พิมพ์หรือเล่นเกมทั่วไป
HELD_KEYS = (1, 2, 4, 5, 6, 8, 9, 13, 16, 17, 18, 27, 32, *range(33, 47), *range(48, 58),
             *range(65, 94), *range(96, 112), *range(186, 193), *range(219, 224))

# จุดตัวอย่าง (สัดส่วนของหน้าต่าง) ใช้ดูว่าส่วนที่ต้องอ่านถูกบังไหม
SAMPLES = [(x, y) for y in (0.05, 0.14, 0.74) for x in (0.3, 0.45, 0.55, 0.7)] + [(0.92, 0.06)]


class LASTINPUTINFO(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.UINT), ("dwTime", wintypes.DWORD)]


class WindowsIO:
    def __init__(self):
        import mss
        self._mss = getattr(mss, "MSS", None) or mss.mss
        self._local = threading.local()
        u = self.user32 = ctypes.WinDLL("user32", use_last_error=True)
        u.GetForegroundWindow.restype = wintypes.HWND
        u.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
        u.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        u.ClientToScreen.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.POINT)]
        u.WindowFromPoint.argtypes = [wintypes.POINT]
        u.WindowFromPoint.restype = wintypes.HWND
        u.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
        u.GetAncestor.restype = wintypes.HWND
        u.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
        u.GetWindowThreadProcessId.restype = wintypes.DWORD
        u.FindWindowExW.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR]
        u.FindWindowExW.restype = wintypes.HWND
        u.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
        for name in ("IsWindow", "IsWindowVisible", "IsIconic", "SetForegroundWindow",
                     "BringWindowToTop"):
            getattr(u, name).argtypes = [wintypes.HWND]
        u.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
        u.AttachThreadInput.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.BOOL]
        u.GetLastInputInfo.argtypes = [ctypes.POINTER(LASTINPUTINFO)]
        k = self.kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k.GetTickCount.restype = wintypes.DWORD
        k.GetCurrentThreadId.restype = wintypes.DWORD

    def _dpi(self):
        """ให้เธรดนี้ใช้พิกัดพิกเซลจริง (จอที่ซูม 125%/150%)"""
        if not getattr(self._local, "dpi", False):
            try:
                self.user32.SetThreadDpiAwarenessContext.argtypes = [ctypes.c_void_p]
                self.user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
            except AttributeError:
                pass
            self._local.dpi = True

    def _class(self, hwnd):
        name = ctypes.create_unicode_buffer(256)
        self.user32.GetClassNameW(hwnd, name, 256)
        return name.value

    def _is_game(self, hwnd):
        title = ctypes.create_unicode_buffer(256)
        self.user32.GetWindowTextW(hwnd, title, 256)
        return title.value.strip() == WINDOW_TITLE and self._class(hwnd) != FOLDER_CLASS

    def _find(self):
        """หน้าต่างเกม Roblox ที่เปิดอยู่ (ไม่ต้องถูกเลือก)"""
        u, hwnd, other = self.user32, None, None
        for _ in range(50):
            hwnd = u.FindWindowExW(None, hwnd, None, WINDOW_TITLE)
            if not hwnd:
                break
            if u.IsWindowVisible(hwnd) and self._is_game(hwnd):
                if self._class(hwnd) == GAME_CLASS:
                    return hwnd
                other = other or hwnd
        return other

    def roblox_area(self):
        """พื้นที่หน้าต่าง Roblox ถ้ากำลังใช้งานอยู่"""
        self._dpi()
        hwnd = self.user32.GetForegroundWindow()
        if not hwnd or not self._is_game(hwnd):
            return None
        return self._area(hwnd)

    def _area(self, hwnd):
        rect, origin = wintypes.RECT(), wintypes.POINT(0, 0)
        self.user32.GetClientRect(hwnd, ctypes.byref(rect))
        self.user32.ClientToScreen(hwnd, ctypes.byref(origin))
        if rect.right < 300 or rect.bottom < 200:
            return None
        return {"left": origin.x, "top": origin.y,
                "width": rect.right, "height": rect.bottom}

    def roblox_background(self):
        """ดูหน้าต่าง Roblox โดยไม่ต้องเลือก คืน (สถานะ, พื้นที่)"""
        self._dpi()
        hwnd = self._find()
        if not hwnd:
            return "missing", None
        if self.user32.IsIconic(hwnd):
            return "minimized", None
        area = self._area(hwnd)
        if area is None:
            return "missing", None
        if self._covered(hwnd, area):
            return "covered", None
        return "ok", area

    def _covered(self, hwnd, area):
        """หน้าต่างโปรแกรมอื่นบังจุดสำคัญเกินหนึ่งในสามไหม"""
        u, foreign = self.user32, 0
        for fx, fy in SAMPLES:
            point = wintypes.POINT(area["left"] + int(area["width"] * fx),
                                   area["top"] + int(area["height"] * fy))
            top = u.GetAncestor(u.WindowFromPoint(point), 2)
            if top == hwnd:
                continue
            owner = wintypes.DWORD()
            u.GetWindowThreadProcessId(top, ctypes.byref(owner))
            foreign += owner.value != os.getpid()
        return foreign * 3 > len(SAMPLES)

    def idle_seconds(self):
        """ผ่านมากี่วินาทีแล้วตั้งแต่ผู้ใช้ขยับเมาส์หรือกดคีย์ครั้งล่าสุด"""
        info = LASTINPUTINFO(ctypes.sizeof(LASTINPUTINFO), 0)
        if not self.user32.GetLastInputInfo(ctypes.byref(info)):
            return 0.0
        return ((self.kernel32.GetTickCount() - info.dwTime) & 0xFFFFFFFF) / 1000

    def input_held(self):
        return any(self.key_down(vk) for vk in HELD_KEYS)

    def _activate(self, hwnd):
        u = self.user32
        if u.IsIconic(hwnd):
            u.ShowWindow(hwnd, 9)                      # SW_RESTORE
        # Windows ยอมให้สลับหน้าต่างเมื่อโปรแกรมเป็นผู้ส่งอินพุตล่าสุด
        u.mouse_event(0x0001, 0, 0, 0, 0)
        u.SetForegroundWindow(hwnd)
        if self._wait_front(hwnd):
            return True
        front = u.GetForegroundWindow()
        theirs = u.GetWindowThreadProcessId(front, None) if front else 0
        mine = self.kernel32.GetCurrentThreadId()
        attached = bool(theirs and theirs != mine and u.AttachThreadInput(mine, theirs, True))
        try:
            u.BringWindowToTop(hwnd)
            u.SetForegroundWindow(hwnd)
        finally:
            if attached:
                u.AttachThreadInput(mine, theirs, False)
        return self._wait_front(hwnd)

    def _wait_front(self, hwnd):
        for _ in range(10):
            if self.user32.GetForegroundWindow() == hwnd:
                return True
            time.sleep(0.03)
        return False

    def focus_roblox(self):
        """สลับไป Roblox คืนข้อมูลสำหรับสลับกลับ หรือ None ถ้าสลับไม่ได้"""
        self._dpi()
        hwnd = self._find()
        if not hwnd:
            return None
        previous = self.user32.GetForegroundWindow()
        if previous != hwnd and not self._activate(hwnd):
            return None
        return previous, hwnd

    def restore_focus(self, token):
        previous, game = token
        if previous and previous != game and self.user32.IsWindow(previous):
            self._activate(previous)

    def grab(self, area):
        self._dpi()
        if not hasattr(self._local, "screen"):
            self._local.screen = self._mss()
        return np.array(self._local.screen.grab(area))[:, :, :3].copy()

    def click(self, area, x, y):
        """คลิกจุดในหน้าต่าง Roblox คืน False ถ้าหน้าต่างโปรแกรมนี้บังจุดนั้น"""
        self._dpi()
        u = self.user32
        point = wintypes.POINT(area["left"] + x, area["top"] + y)
        # ถ้าหน้าต่างของโปรแกรมนี้บังจุดที่จะกด ให้ข้าม จะได้ไม่กดตัวเอง
        owner = wintypes.DWORD()
        target = u.GetAncestor(u.WindowFromPoint(point), 2)
        u.GetWindowThreadProcessId(target, ctypes.byref(owner))
        if owner.value == os.getpid():
            return False
        old = wintypes.POINT()
        u.GetCursorPos(ctypes.byref(old))
        u.SetCursorPos(point.x, point.y)
        time.sleep(0.05)
        # Roblox ต้องเห็นเมาส์ขยับก่อน ถึงจะรับคลิก
        u.mouse_event(0x0001, 1, 1, 0, 0)
        time.sleep(0.03)
        u.mouse_event(0x0001, -1, -1, 0, 0)
        time.sleep(0.08)
        u.mouse_event(0x0002, 0, 0, 0, 0)
        time.sleep(0.06)
        u.mouse_event(0x0004, 0, 0, 0, 0)
        time.sleep(0.15)
        u.SetCursorPos(old.x, old.y)
        return True

    def key_down(self, vk):
        return bool(self.user32.GetAsyncKeyState(vk) & 0x8000)

    def sleep(self, seconds):
        time.sleep(seconds)

    def beep(self):
        import winsound
        winsound.PlaySound("SystemAsterisk", winsound.SND_ALIAS | winsound.SND_ASYNC)

    def alarm(self):
        import winsound
        winsound.PlaySound("SystemExclamation", winsound.SND_ALIAS | winsound.SND_ASYNC)

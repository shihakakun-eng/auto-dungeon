"""ส่วนที่คุยกับ Windows: หาหน้าต่าง Roblox, จับภาพ, คลิก, กดปุ่ม"""
import ctypes
import os
import threading
import time
from ctypes import wintypes

import numpy as np

WINDOW_TITLE = "Roblox"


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

    def _dpi(self):
        """ให้เธรดนี้ใช้พิกัดพิกเซลจริง (จอที่ซูม 125%/150%)"""
        if not getattr(self._local, "dpi", False):
            try:
                self.user32.SetThreadDpiAwarenessContext.argtypes = [ctypes.c_void_p]
                self.user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
            except AttributeError:
                pass
            self._local.dpi = True

    def roblox_area(self):
        """พื้นที่หน้าต่าง Roblox ถ้ากำลังใช้งานอยู่"""
        self._dpi()
        hwnd = self.user32.GetForegroundWindow()
        if not hwnd:
            return None
        title = ctypes.create_unicode_buffer(256)
        self.user32.GetWindowTextW(hwnd, title, 256)
        if title.value.strip() != WINDOW_TITLE:
            return None
        rect, origin = wintypes.RECT(), wintypes.POINT(0, 0)
        self.user32.GetClientRect(hwnd, ctypes.byref(rect))
        self.user32.ClientToScreen(hwnd, ctypes.byref(origin))
        if rect.right < 300 or rect.bottom < 200:
            return None
        return {"left": origin.x, "top": origin.y,
                "width": rect.right, "height": rect.bottom}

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

    def press_number(self, n):
        vk, scan = 0x30 + n, 0x01 + n          # ปุ่มเลข 1-4 แถวบนของคีย์บอร์ด
        self.user32.keybd_event(vk, scan, 0, 0)
        time.sleep(0.08)
        self.user32.keybd_event(vk, scan, 0x0002, 0)

    def key_down(self, vk):
        return bool(self.user32.GetAsyncKeyState(vk) & 0x8000)

    def sleep(self, seconds):
        time.sleep(seconds)

    def beep(self):
        import winsound
        winsound.PlaySound("SystemAsterisk", winsound.SND_ALIAS | winsound.SND_ASYNC)

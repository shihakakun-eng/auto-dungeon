"""ทางลัด "Auto Dungeon" ที่มีโลโก้ ในโฟลเดอร์โปรแกรม

ไฟล์ .bat ใส่ไอคอนของตัวเองไม่ได้ จึงสร้างทางลัดให้แทน
ต้องสร้างบนเครื่องผู้ใช้ เพราะในทางลัดเก็บที่อยู่ไฟล์เต็มของเครื่องนั้น
ถ้าสร้างไม่สำเร็จ โปรแกรมต้องทำงานต่อได้ตามปกติ
"""
import json
import os
import subprocess
import sys
import traceback
from pathlib import Path

import brand

NAME = "Auto Dungeon.lnk"
# ส่งค่าทั้งหมดผ่านตัวแปรสภาพแวดล้อม ที่อยู่ไฟล์จะได้ไม่ปนกับคำสั่ง
SCRIPT = """$ErrorActionPreference = 'Stop'
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:AD_LINK)
$link.TargetPath = $env:AD_TARGET
$link.Arguments = $env:AD_ARGS
$link.WorkingDirectory = $env:AD_DIR
$link.IconLocation = $env:AD_ICON + ',0'
$link.Description = 'Auto Dungeon'
$link.Save()
"""


def _powershell():
    # ระบุที่อยู่เต็ม จะได้ไม่เผลอเรียกไฟล์ชื่อซ้ำที่อยู่ในโฟลเดอร์อื่น
    system = os.environ.get("SystemRoot", r"C:\Windows")
    return os.path.join(system, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")


def plan(root, icon, python):
    """ค่าของทางลัด: เปิดด้วย pythonw (ไม่มีหน้าต่างดำ) ถ้าไม่มีก็ชี้ไป start.bat"""
    root = Path(root)
    quiet = Path(python).with_name("pythonw.exe")
    if quiet.is_file():
        target, arguments = str(quiet), f'"{root / "app.py"}"'
    else:
        target, arguments = str(root / "start.bat"), ""
    return {"AD_LINK": str(root / NAME), "AD_TARGET": target, "AD_ARGS": arguments,
            "AD_DIR": str(root), "AD_ICON": str(icon)}


def ensure(root, folder, python=None, run=subprocess.run):
    """สร้างทางลัดถ้ายังไม่มีหรือค่าเปลี่ยน (เช่น ย้ายโฟลเดอร์) คืน True ถ้ามีทางลัดพร้อมใช้"""
    try:
        if getattr(sys, "frozen", False):          # ไฟล์ .exe มีไอคอนในตัวแล้ว
            return False
        wanted = plan(root, brand.save(folder), python or sys.executable)
        stamp = Path(folder) / "shortcut.json"
        link = Path(wanted["AD_LINK"])
        try:
            made = json.loads(stamp.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            made = None
        if made == wanted and link.is_file():
            return True
        done = run([_powershell(), "-NoProfile", "-NonInteractive", "-Command", SCRIPT],
                   env={**os.environ, **wanted}, stdin=subprocess.DEVNULL, capture_output=True,
                   timeout=30, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if done.returncode != 0 or not link.is_file():
            print("สร้างทางลัดไม่ได้:", done.stderr.decode(errors="replace")[:500])
            return False
        stamp.write_text(json.dumps(wanted, ensure_ascii=False), encoding="utf-8")
        return True
    except Exception:
        traceback.print_exc()
        return False

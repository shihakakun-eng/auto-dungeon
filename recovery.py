"""เปิดโปรแกรม และกู้คืนเวอร์ชันก่อนหน้าเมื่อจำเป็น

ไฟล์นี้ใช้เฉพาะไลบรารีมาตรฐานของ Python เพื่อให้ยังทำงานได้แม้ส่วนอื่นของโปรแกรมเสีย
"""
import json
import os
import re
import subprocess
import sys
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parent
INFO = "backup-info.json"       # บอกว่าสำรองไว้ก่อนอัปเป็นเวอร์ชันไหน


def _key(text):
    if not isinstance(text, str) or not re.fullmatch(r"\d{1,6}(\.\d{1,6}){0,3}", text):
        return None
    parts = [int(p) for p in text.split(".")]
    return tuple(parts + [0] * (4 - len(parts)))


def _field(path, name):
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))[name]
    except (OSError, ValueError, KeyError, TypeError):
        return None


def previous(root):
    """เลขเวอร์ชันก่อนหน้าที่กู้คืนได้ หรือ None"""
    root = Path(root)
    current = _field(root / "version.json", "version")
    limit = _key(current)
    found = []
    try:
        folders = list((root / "backup").iterdir())
    except OSError:
        return None
    for folder in folders:
        key = _key(folder.name)
        if key is None or (limit is not None and key >= limit):
            continue
        if _field(folder / "version.json", "version") != folder.name:
            continue
        target = _field(folder / INFO, "to")          # ไม่มีในตัวอัปเดตรุ่น 1.1.0
        if target is not None and limit is not None and target != current:
            continue
        found.append((target is not None and target == current, key, folder.name))
    return max(found)[2] if found else None


def _write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".new")
    temp.write_bytes(data)
    os.replace(temp, path)


def restore(root, version):
    """คัดลอกไฟล์ที่สำรองไว้กลับมา ถ้าเขียนไม่ครบจะคืนสภาพเดิมแล้วแจ้ง OSError"""
    root = Path(root)
    folder = root / "backup" / version
    if _key(version) is None or not (folder / "version.json").is_file():
        raise OSError("ไม่พบไฟล์สำรองของเวอร์ชันนี้")
    names = sorted((p.relative_to(folder) for p in folder.rglob("*")
                    if p.is_file() and p.name != INFO and not p.name.endswith(".new")),
                   key=lambda n: (n.as_posix() == "version.json", n.as_posix()))
    fresh = [(name, (folder / name).read_bytes()) for name in names]
    old = {name: (root / name).read_bytes() for name in names if (root / name).is_file()}
    done = []
    try:
        for name, data in fresh:
            done.append(name)
            _write(root / name, data)
    except OSError:
        for name in done:
            try:
                if name in old:
                    _write(root / name, old[name])
            except OSError:
                pass
        raise
    return len(fresh)


def message(text, flags=0x10):
    """กล่องข้อความของ Windows คืนเลขปุ่มที่กด (6 = ใช่)"""
    if sys.platform != "win32":
        print(text)
        return 0
    import ctypes
    return ctypes.windll.user32.MessageBoxW(None, text, "Auto Dungeon", flags | 0x40000)


def offer_restore(root, reason):
    """ถามว่าจะกู้คืนไหม คืน True ถ้ากู้คืนสำเร็จ"""
    version = previous(root)
    if not version:
        message(f"{reason}\n\nไม่มีเวอร์ชันก่อนหน้าให้กู้คืน")
        return False
    if message(f"{reason}\n\nกลับไปใช้เวอร์ชัน {version} ไหม", 0x04 | 0x30) != 6:
        return False
    try:
        restore(root, version)
    except OSError as error:
        message(f"กู้คืนไม่ได้\n\n{error}")
        return False
    return True


def relaunch(root):
    subprocess.Popen([sys.executable, str(Path(root) / "app.py")], cwd=str(root))


def run():
    try:
        import gui
        gui.main()
    except Exception as error:
        if sys.stderr:                       # เปิดแบบไม่มีหน้าต่างดำจะไม่มีที่พิมพ์
            traceback.print_exc()
        reason = (f"เปิดโปรแกรมไม่ได้\n\n{error}\n\nถ้าเป็น Windows 10 ให้ติดตั้ง "
                  "Microsoft Edge WebView2 Runtime แล้วลองใหม่")
        if getattr(sys, "frozen", False) or not previous(ROOT):
            message(reason)
        elif offer_restore(ROOT, reason):
            relaunch(ROOT)
            sys.exit(0)
        sys.exit(1)

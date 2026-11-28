"""อัปเดตโปรแกรมจากที่เก็บโค้ดบน GitHub

ที่เก็บโค้ดต้องมีไฟล์ version.json ซึ่งบอกเลขเวอร์ชันและค่า SHA-256 ของทุกไฟล์
ไฟล์ใหม่จะถูกดาวน์โหลดและตรวจให้ครบก่อน แล้วจึงสำรองของเดิมและเขียนทับ
"""
import hashlib
import json
import os
import re
import shutil
import urllib.error
import urllib.request
from pathlib import Path

HOST = "https://raw.githubusercontent.com/"
SOURCE_FILE = "update_source.json"      # บอกว่าจะอัปเดตจากที่ไหน (ไม่ถูกอัปเดตทับ)
MANIFEST = "version.json"
ALLOWED = (".py", ".html", ".css", ".js", ".txt", ".woff2")
MAX_SIZE = 5_000_000
MAX_FILES = 100


class UpdateError(Exception):
    pass


def parse_version(text):
    if not isinstance(text, str) or not re.fullmatch(r"\d{1,6}(\.\d{1,6}){0,3}", text):
        raise UpdateError("เลขเวอร์ชันไม่ถูกต้อง")
    parts = [int(p) for p in text.split(".")]
    return tuple(parts + [0] * (4 - len(parts)))


def local_version(root):
    try:
        text = json.loads((Path(root) / MANIFEST).read_text(encoding="utf-8-sig"))["version"]
        parse_version(text)
        return text
    except (OSError, ValueError, KeyError, TypeError, UpdateError):
        return "0"


def read_source(root):
    """คืนค่า (เจ้าของ/ชื่อ repo, branch)"""
    try:
        data = json.loads((Path(root) / SOURCE_FILE).read_text(encoding="utf-8-sig"))
        repo, branch = data["repo"].strip(), data.get("branch", "main").strip()
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        repo, branch = "", "main"
    if not repo:
        raise UpdateError("ยังไม่ได้ตั้งค่าที่เก็บโค้ดในไฟล์ update_source.json")
    if (not re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9_.-]+", repo)
            or not re.fullmatch(r"[A-Za-z0-9_.-]+", branch) or ".." in repo + branch):
        raise UpdateError("ค่าในไฟล์ update_source.json ไม่ถูกต้อง")
    return repo, branch


def safe_name(name):
    """รับเฉพาะไฟล์ชนิดที่อนุญาตซึ่งอยู่ในโฟลเดอร์โปรแกรมเท่านั้น"""
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_./-]+", name):
        return False
    parts = name.split("/")
    if any(p in ("", ".", "..") or p.endswith(".") for p in parts):
        return False
    return name.endswith(ALLOWED) and parts[0].lower() != "backup"


def fetch(url):
    request = urllib.request.Request(
        url, headers={"User-Agent": "AutoDungeon-Updater", "Cache-Control": "no-cache"})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            if not response.geturl().startswith(HOST):
                raise UpdateError("ถูกส่งต่อไปยังที่อยู่อื่น จึงยกเลิก")
            data = response.read(MAX_SIZE + 1)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            raise UpdateError("ไม่พบไฟล์อัปเดตบน GitHub ตรวจชื่อ repo และต้องเป็นแบบสาธารณะ")
        raise UpdateError(f"GitHub ตอบกลับผิดพลาด ({error.code})")
    except (urllib.error.URLError, OSError) as error:
        raise UpdateError(f"ต่ออินเทอร์เน็ตไม่ได้: {getattr(error, 'reason', error)}")
    if len(data) > MAX_SIZE:
        raise UpdateError("ไฟล์ใหญ่ผิดปกติ จึงยกเลิก")
    return data


def _base(root):
    repo, branch = read_source(root)
    return f"{HOST}{repo}/{branch}/"


def check(root, get=None):
    """ดูว่ามีเวอร์ชันใหม่ไหม (ยังไม่แก้ไฟล์ใด ๆ)"""
    get = get or fetch
    base = _base(root)
    try:
        manifest = json.loads(get(base + MANIFEST).decode("utf-8-sig"))
        latest, files = manifest["version"], manifest["files"]
        notes = str(manifest.get("notes", ""))[:300]
        valid = isinstance(files, dict) and 0 < len(files) <= MAX_FILES and all(
            safe_name(n) and re.fullmatch(r"[0-9a-f]{64}", h or "") for n, h in files.items())
    except (ValueError, KeyError, TypeError, AttributeError):
        valid = False
    if not valid:
        raise UpdateError("ไฟล์ version.json บน GitHub ไม่ถูกต้อง")
    current = local_version(root)
    return {"current": current, "latest": latest, "notes": notes, "manifest": manifest,
            "newer": parse_version(latest) > parse_version(current)}


def _digest(data):
    return hashlib.sha256(data).hexdigest()


def _write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".new")
    temp.write_bytes(data)
    os.replace(temp, path)


def install(root, manifest, get=None):
    """ติดตั้งตาม manifest คืนจำนวนไฟล์ที่เปลี่ยน ถ้าผิดพลาดจะคืนของเดิม"""
    root, get = Path(root), get or fetch
    base = _base(root)

    # 1) ดาวน์โหลดและตรวจให้ครบก่อน ยังไม่แตะไฟล์ในเครื่อง
    fresh = {}
    for name, expected in manifest["files"].items():
        if not safe_name(name):
            raise UpdateError(f"ชื่อไฟล์ไม่ปลอดภัย: {name}")
        target = root / name
        if target.is_file() and _digest(target.read_bytes()) == expected:
            continue
        data = get(base + name)
        if _digest(data) != expected:
            raise UpdateError(f"ไฟล์ {name} ไม่ตรงกับที่ระบุ ลองใหม่ในอีก 5 นาที")
        if name.endswith(".py"):
            try:
                compile(data, name, "exec")
            except (SyntaxError, ValueError):
                raise UpdateError(f"ไฟล์ {name} มีโค้ดผิดพลาด จึงไม่ติดตั้ง")
        fresh[name] = data
    fresh[MANIFEST] = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

    # 2) สำรองของเดิม
    backup = root / "backup" / local_version(root)
    existed = []
    try:
        for name in fresh:
            if (root / name).is_file():
                (backup / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(root / name, backup / name)
                existed.append(name)
        backup.mkdir(parents=True, exist_ok=True)       # จดว่าสำรองไว้ก่อนอัปเป็นเวอร์ชันไหน
        (backup / "backup-info.json").write_text(
            json.dumps({"to": manifest.get("version")}), encoding="utf-8")
    except OSError as error:
        raise UpdateError(f"สำรองไฟล์เดิมไม่ได้: {error}")

    # 3) เขียนไฟล์ใหม่ (version.json เป็นไฟล์สุดท้าย)
    written = []
    try:
        for name, data in fresh.items():
            written.append(name)
            _write(root / name, data)
    except OSError as error:
        for name in written:
            try:
                if name in existed:
                    shutil.copy2(backup / name, root / name)
                else:
                    (root / name).unlink(missing_ok=True)
                (root / (name + ".new")).unlink(missing_ok=True)
            except OSError:
                pass
        raise UpdateError(f"เขียนไฟล์ไม่ได้ คืนไฟล์เดิมให้แล้ว: {error}")
    return len(fresh) - 1

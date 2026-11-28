"""สร้าง version.json ก่อนอัปโหลดเวอร์ชันใหม่ขึ้น GitHub

ใช้:  python make_release.py 1.2.0 "สิ่งที่เปลี่ยน"
"""
import hashlib
import json
import sys
from pathlib import Path

import updater

ROOT = Path(__file__).resolve().parent
SKIP = {"backup", "__pycache__", "build", "dist", ".git"}


def build(root, version, notes=""):
    updater.parse_version(version)
    files = {}
    for path in sorted(root.rglob("*")):
        name = path.relative_to(root).as_posix()
        if path.is_file() and name.split("/")[0] not in SKIP and updater.safe_name(name):
            files[name] = hashlib.sha256(path.read_bytes()).hexdigest()
    manifest = {"version": version, "notes": notes, "files": files}
    (root / updater.MANIFEST).write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    return manifest


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    result = build(ROOT, sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "")
    print(f"version.json: {result['version']} ({len(result['files'])} files)")

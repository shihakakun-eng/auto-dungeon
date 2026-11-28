"""ค่าตั้งของโปรแกรม: ค่าเริ่มต้น ตรวจความถูกต้อง โหลดและบันทึก"""
import json
import math
import os
from pathlib import Path

KEYS = {f"F{i}": 0x6F + i for i in range(1, 13)}
KEYS.update({"Insert": 0x2D, "Home": 0x24, "End": 0x23, "PageUp": 0x21,
             "PageDown": 0x22, "Pause": 0x13, "ScrollLock": 0x91})

ACCENTS = ["#6ea8ff", "#b794ff", "#4fd6c1", "#ffb454"]

DEFAULTS = {
    # หน้าหลัก
    "auto": True, "restart": True, "ult": True,
    "wave": 151, "slots": [True, True, True, True], "ult_wait": 5,
    # หน้าตั้งค่า
    "on_top": True, "mini": False, "sound": True, "effects": True,
    "run_key": "F6", "quit_key": "F9",
    "match": 0.80, "ult_full": 0.62, "interval": 1.0, "restart_cooldown": 15,
    "accent": ACCENTS[0],
}

RANGES = {
    "wave": (1, 9999, int), "ult_wait": (1, 60, int),
    "match": (0.60, 0.96, float), "ult_full": (0.40, 0.96, float),
    "interval": (0.3, 5.0, float), "restart_cooldown": (5, 60, int),
}


def sanitize(data):
    """รับค่าอะไรก็ได้ คืนค่าตั้งที่ครบและอยู่ในช่วงที่ใช้ได้เสมอ"""
    result = json.loads(json.dumps(DEFAULTS))
    if not isinstance(data, dict):
        return result
    for key, default in DEFAULTS.items():
        if key not in data:
            continue
        value = data[key]
        if isinstance(default, bool):
            if isinstance(value, bool):
                result[key] = value
        elif key in RANGES:
            low, high, kind = RANGES[key]
            if (isinstance(value, (int, float)) and not isinstance(value, bool)
                    and math.isfinite(value)):
                value = min(high, max(low, value))
                result[key] = int(round(value)) if kind is int else round(float(value), 2)
        elif key == "slots":
            if isinstance(value, list) and len(value) == 4:
                result[key] = [bool(v) for v in value]
        elif key in ("run_key", "quit_key"):
            if isinstance(value, str) and value in KEYS:
                result[key] = value
        elif key == "accent" and value in ACCENTS:
            result[key] = value
    if result["run_key"] == result["quit_key"]:
        result["run_key"], result["quit_key"] = DEFAULTS["run_key"], DEFAULTS["quit_key"]
    return result


def default_path():
    base = os.environ.get("APPDATA") or str(Path.home() / ".config")
    return Path(base) / "AutoDungeon" / "settings.json"


def load(path):
    try:
        return sanitize(json.loads(Path(path).read_text(encoding="utf-8")))
    except (OSError, ValueError):
        return sanitize({})


def save(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temp, path)

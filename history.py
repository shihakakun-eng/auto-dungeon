"""ประวัติการฟาร์ม: เก็บเวลาของแต่ละรอบที่โปรแกรมรีดันเจี้ยนให้"""
import json
import math
import os
import threading
import time
from pathlib import Path

LIMIT = 500          # เก็บรอบล่าสุดไม่เกินเท่านี้
SHOWN = 100          # แสดงในหน้าโปรแกรมไม่เกินเท่านี้


def _valid(item):
    if not isinstance(item, dict):
        return False
    numbers = (item.get("at"), item.get("wave"), item.get("seconds"))
    return (all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
                and v >= 0 for v in numbers) and isinstance(item.get("full"), bool))


class History:
    """path เป็น None ได้ (เก็บในหน่วยความจำอย่างเดียว)"""

    def __init__(self, path=None, now=time.time):
        self.path = Path(path) if path else None
        self.now = now
        self.lock = threading.RLock()
        self.revision = 0
        self.items = self._load()

    def _load(self):
        if not self.path:
            return []
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            return [item for item in data if _valid(item)][-LIMIT:]
        except (OSError, ValueError, TypeError):
            return []

    def _save(self):
        if not self.path:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp = self.path.with_suffix(".tmp")
        temp.write_text(json.dumps(self.items), encoding="utf-8")
        os.replace(temp, self.path)

    def add(self, wave, seconds, full):
        """full = จับเวลาได้ครบตั้งแต่เริ่มรอบ (รอบไม่ครบไม่นำมาคิดค่าเฉลี่ย)"""
        with self.lock:
            self.items.append({"at": int(self.now()), "wave": int(wave),
                               "seconds": int(round(seconds)), "full": bool(full)})
            del self.items[:-LIMIT]
            self.revision += 1
            self._save()

    def clear(self):
        with self.lock:
            self.items = []
            self.revision += 1
            self._save()

    def average(self):
        with self.lock:
            times = [i["seconds"] for i in self.items if i["full"]]
            return int(round(sum(times) / len(times))) if times else None

    def summary(self):
        with self.lock:
            times = [i["seconds"] for i in self.items if i["full"]]
            shown = [{**i, "date": time.strftime("%d/%m %H:%M", time.localtime(i["at"]))}
                     for i in reversed(self.items[-SHOWN:])]
            return {"items": shown, "count": len(self.items), "average": self.average(),
                    "best": min(times) if times else None}

"""ของที่ได้จากดันเจี้ยน: รวมภาพจากข้อความเดียวกัน แยกชนิด นับยอด และบันทึก"""
import base64
import json
import math
import os
import threading
import time
from pathlib import Path

import cv2
import numpy as np

import catalog
import detect

HOLD = 2.6           # ไม่เห็นข้อความนานเกินนี้ถือว่าหายไปแล้ว จึงบันทึก
LIMIT = 500          # เก็บรายการล่าสุดไม่เกินเท่านี้
KINDS = 150          # จำชนิดของไม่เกินเท่านี้
SHOWN = 100          # แสดงในหน้าโปรแกรมไม่เกินเท่านี้
SAME = 0.73          # รูปตัวอักษรเหมือนกันขั้นต่ำจึงนับเป็นชนิดเดียวกัน
SMALL = 60           # พิกเซลตัวอักษรน้อยกว่านี้ไม่ใช่ชื่อของ


# ---------- เปรียบเทียบภาพชื่อ ----------
def _bright(image):
    return (image.max(axis=2) >= 95).astype(np.uint8)


def _shift(array, shape, dx, dy):
    """ย้ายภาพ b ไปอยู่ในพิกัดของ a: ผลลัพธ์[y, x] = array[y + dy, x + dx]"""
    out = np.zeros(shape[:2] + array.shape[2:], array.dtype)
    top, left = max(-dy, 0), max(-dx, 0)
    bottom = min(shape[0], array.shape[0] - dy)
    right = min(shape[1], array.shape[1] - dx)
    if bottom > top and right > left:
        out[top:bottom, left:right] = array[top + dy:bottom + dy, left + dx:right + dx]
    return out


def _align(a, b):
    """เลื่อน b ให้ซ้อนกับ a ได้พอดีที่สุด คืนค่า (b ขนาดเท่า a, dx, dy)"""
    pad = 8
    height, width = a.shape
    room = np.zeros((max(height, b.shape[0]) + 2 * pad, max(width, b.shape[1]) + 2 * pad),
                    np.float32)
    room[pad:pad + b.shape[0], pad:pad + b.shape[1]] = b
    # ให้คะแนนจุดที่ซ้อนกัน และหักจุดที่เกินออกมา จะได้ไม่เลื่อนผิดเมื่อตัวอักษรหายบางตัว
    result = cv2.matchTemplate(room, a.astype(np.float32) * 2 - 1, cv2.TM_CCORR)
    _, _, _, (x, y) = cv2.minMaxLoc(result)
    dx, dy = x - pad, y - pad
    return _shift(b, a.shape, dx, dy), dx, dy


def likeness(a_image, a_mask, b_image, b_mask):
    """ตัวอักษรของภาพชื่อสองภาพเหมือนกันแค่ไหน (0-1) โดยดูช่วงที่ต่างกันที่สุดด้วย

    เทียบเฉพาะรอบ ๆ ตัวอักษร (ตัวอักษรสว่าง ขอบดำ) ฉากหลังและสีจึงไม่มีผล
    """
    if abs(a_image.shape[1] - b_image.shape[1]) > 8:      # ชื่อยาวไม่เท่ากัน
        return 0.0
    moved, dx, dy = _align(a_mask, b_mask)
    zone = cv2.dilate(a_mask | moved, np.ones((5, 5), np.uint8))
    a = _bright(a_image) & zone
    b = _shift(_bright(b_image), a.shape, dx, dy) & zone
    both = a & b
    total = int(a.sum()) + int(b.sum())
    if not total:
        return 0.0
    overall = 2 * int(both.sum()) / total
    windows = []
    for left in range(0, max(a.shape[1] - 23, 1), 8):
        cut = slice(left, left + 24)
        count = int(a[:, cut].sum()) + int(b[:, cut].sum())
        if count >= 60:
            windows.append(2 * int(both[:, cut].sum()) / count)
    # เฉลี่ยของช่วงที่แย่ที่สุดสองช่วง: ชื่อต่างกันแค่คำเดียวก็จับได้
    worst = sorted(windows)[:2]
    return min(overall, sum(worst) / len(worst)) if worst else overall


def colours(image, mask):
    """สัดส่วนสีของตัวอักษร: 12 ช่วงสี และช่องสุดท้ายคือสีขาว/เทา"""
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    inner = cv2.erode(mask, np.ones((2, 2), np.uint8)) > 0
    pixels = hsv[inner & (hsv[:, :, 2] > 110)]
    if not len(pixels):
        return [0.0] * 13
    pale = pixels[:, 1] < 70
    bins = np.bincount((pixels[~pale, 0] // 15).astype(int), minlength=12)[:12]
    total = len(pixels)
    return [round(float(v) / total, 4) for v in bins] + [round(float(pale.sum()) / total, 4)]


def many_colours(share):
    """ชื่อหลายสี (เช่นสีรุ้ง) ไม่มีกลุ่มสีใดเด่น"""
    hues = share[:12]
    main = max(sum(hues[(i + k) % 12] for k in range(3)) for i in range(12))
    return max(main, share[12]) < 0.7


def same_colour(a, b):
    if many_colours(a) and many_colours(b):
        return True                   # สีอาจขยับไปเรื่อย ๆ ให้ดูแค่รูปตัวอักษร
    spread = lambda s: [s[i] * 0.5 + (s[i - 1] + s[(i + 1) % 12]) * 0.25 for i in range(12)] + [s[12]]
    return sum(min(x, y) for x, y in zip(spread(a), spread(b))) >= 0.5


def picture(image, mask):
    """ภาพชื่อของพื้นใส มีขอบดำแบบในเกม (PNG) ทุกภาพสูงเท่ากัน จะได้ตัวอักษรขนาดเดียวกัน"""
    pale = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)[:, :, 1] < 70
    if pale[mask > 0].mean() < 0.2:      # ชื่อสีสด จุดขาวคือฉากหลังที่ติดมา
        mask = mask & ~pale
    columns = np.flatnonzero(mask.any(axis=0))
    cut = slice(columns[0], columns[-1] + 1)
    image, mask = (cv2.copyMakeBorder(a[2:43, cut], 2, 2, 4, 4, cv2.BORDER_CONSTANT)
                   for a in (image, mask))
    edge = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    out = np.zeros(mask.shape + (4,), np.uint8)
    out[edge > 0] = (10, 6, 10, 255)
    out[:, :, :3][mask > 0] = image[mask > 0]
    return cv2.imencode(".png", out, [cv2.IMWRITE_PNG_COMPRESSION, 9])[1].tobytes()


def _pack(data):
    return base64.b64encode(data).decode("ascii")


def identify(image, mask):
    """อ่านว่าเป็นของชิ้นไหน คืนค่า (ชื่อหรือ None, แบบที่เท่าไรหรือ None)"""
    name = catalog.read_name(mask)
    if name is None:
        return None, None
    share = colours(image, mask)
    return name, catalog.read_variant(name, share, many_colours(share))


def known(name, variant):
    """รู้แน่ว่าเป็นของชิ้นไหน (ชื่อมีแบบเดียว หรือรู้ว่าแบบไหน)"""
    return name is not None and (len(catalog.ITEMS[name]) == 1 or variant is not None)


# ---------- ติดตามข้อความบนจอ ----------
class Tracker:
    """ข้อความหนึ่งค้างหลายรอบตรวจ นับครั้งเดียว และรวมตัวอักษรจากทุกรอบให้ครบ"""

    def __init__(self):
        self.seen = []

    def observe(self, items, wave, now):
        free = list(self.seen)
        for item in items:
            mask = detect.text_mask(item["image"])
            if int(mask.sum()) < SMALL:
                continue
            best = None
            for entry in free:
                if now - entry["last"] > HOLD:
                    continue
                score = likeness(entry["image"], entry["mask"], item["image"], mask)
                close = abs(entry["y"] - item["y"]) <= 10
                # ที่เดิมและรูปยังคล้าย = ข้อความเดิม (ถูกเอฟเฟกต์บังบางส่วน หรือสีเปลี่ยน)
                if score >= SAME or (close and score >= 0.40):
                    rank = score + (0.3 if close else 0.0)
                    if best is None or rank > best[0]:
                        best = (rank, entry)
            new = {"image": item["image"].copy(), "mask": mask, "score": item["score"],
                   "y": item["y"], "wave": wave, "last": now}
            if best is None:
                self.seen.append(new)
                continue
            entry = best[1]
            free = [other for other in free if other is not entry]
            # ใช้เฟรมที่ชัดที่สุดเป็นหลัก แล้วเติมตัวอักษรที่ขาดจากอีกเฟรม
            if new["score"] > entry["score"]:
                self._merge(new, entry["image"], entry["mask"])
                entry.update(image=new["image"], mask=new["mask"], score=new["score"])
            else:
                self._merge(entry, new["image"], new["mask"])
            entry["y"], entry["last"] = item["y"], now

    @staticmethod
    def _merge(entry, image, mask):
        moved, dx, dy = _align(entry["mask"], mask)
        fresh = (moved > 0) & (entry["mask"] == 0)
        entry["image"][fresh] = _shift(image, entry["mask"].shape, dx, dy)[fresh]
        entry["mask"][fresh] = 1

    def expire(self, now):
        """คืนข้อความที่หายไปแล้ว พร้อมบันทึก"""
        done = [entry for entry in self.seen if now - entry["last"] > HOLD]
        self.seen = [entry for entry in self.seen if now - entry["last"] <= HOLD]
        return done

    def flush(self):
        done, self.seen = self.seen, []
        return done


# ---------- บันทึก ----------
def _number(value):
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value) and value >= 0)


class Loot:
    """path เป็น None ได้ (เก็บในหน่วยความจำอย่างเดียว)"""

    def __init__(self, path=None, now=time.time):
        self.path = Path(path) if path else None
        self.now = now
        self.lock = threading.RLock()
        self.revision = 0
        self.groups, self.items = self._load()

    def _load(self):
        if not self.path:
            return {}, []
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            groups = {}
            for raw in data["groups"]:
                group = self._read_group(raw)
                if group:
                    groups[group["id"]] = group
            items = [i for i in data["items"]
                     if isinstance(i, dict) and _number(i.get("at"))
                     and (i.get("wave") is None or _number(i.get("wave")))
                     and i.get("group") in groups]
            return groups, items[-LIMIT:]
        except (OSError, ValueError, TypeError, KeyError):
            return {}, []

    @staticmethod
    def _read_group(raw):
        try:
            png = base64.b64decode(raw["image"], validate=True)
            crop = cv2.imdecode(np.frombuffer(base64.b64decode(raw["crop"]), np.uint8),
                                cv2.IMREAD_COLOR)
            shape = cv2.imdecode(np.frombuffer(base64.b64decode(raw["shape"]), np.uint8),
                                 cv2.IMREAD_GRAYSCALE)
            colour = [float(v) for v in raw["colour"]]
            if (crop is None or shape is None or crop.shape[:2] != shape.shape
                    or len(colour) != 13 or not png.startswith(b"\x89PNG")
                    or not all(map(_number, (raw["id"], raw["count"], raw["last"])))):
                return None
            mask = (shape > 127).astype(np.uint8)
            if "name" in raw:
                name, variant = raw["name"], raw.get("variant")
                if name not in catalog.ITEMS:
                    name = None
                if name is None or variant not in range(len(catalog.ITEMS[name])):
                    variant = None
            else:
                name, variant = identify(crop, mask)
            return {"id": int(raw["id"]), "image": raw["image"], "crop": raw["crop"],
                    "shape": raw["shape"], "pixels": crop, "mask": mask, "colour": colour,
                    "name": name, "variant": variant,
                    "count": int(raw["count"]), "last": int(raw["last"])}
        except (ValueError, TypeError, KeyError):
            return None

    def _save(self):
        if not self.path:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp = self.path.with_suffix(".tmp")
        groups = [{k: v for k, v in g.items() if k not in ("mask", "pixels")}
                  for g in self.groups.values()]
        temp.write_text(json.dumps({"groups": groups, "items": self.items}), encoding="utf-8")
        os.replace(temp, self.path)

    def add(self, image, mask, wave):
        """บันทึกของหนึ่งชิ้น คืนค่า True ถ้าบันทึกได้"""
        if int(mask.sum()) < SMALL:
            return False
        colour = colours(image, mask)
        name, variant = identify(image, mask)
        with self.lock:
            group = self._find(image, mask, colour, name, variant)
            at = int(self.now())
            if group:
                # ภาพใหม่ครบกว่า (ตัวอักษรติดมามากกว่า) หรือเพิ่งอ่านชื่อออก ให้ใช้แทน
                learned = name is not None and group["name"] is None
                if learned or int(mask.sum()) > int(group["mask"].sum()) * 1.04:
                    self._redraw(group, image, mask, colour)
                if learned or (name == group["name"] and group["variant"] is None):
                    group["name"], group["variant"] = name, variant
                group["count"] += 1
                group["last"] = at
            else:
                number = max(self.groups, default=0) + 1
                group = {"id": number, "count": 1, "last": at,
                         "name": name, "variant": variant}
                self._redraw(group, image, mask, colour)
                self.groups[number] = group
                while len(self.groups) > KINDS:
                    old = min(self.groups.values(), key=lambda g: (g["last"], g["id"]))["id"]
                    del self.groups[old]
                    self.items = [i for i in self.items if i["group"] != old]
            self.items.append({"at": at, "wave": None if wave is None else int(wave),
                               "group": group["id"]})
            del self.items[:-LIMIT]
            self.revision += 1
            self._save()
        return True

    def _find(self, image, mask, colour, name, variant):
        """กลุ่มเดิมที่เป็นของชนิดเดียวกับภาพนี้ หรือ None"""
        if known(name, variant):
            single = len(catalog.ITEMS[name]) == 1
            for group in self.groups.values():
                # ชื่อมีแบบเดียว สีจะขยับอย่างไรก็คือชิ้นเดิม
                if group["name"] == name and (single or group["variant"] == variant):
                    return group
        best = None
        for group in self.groups.values():
            if name is not None and group["name"] is not None:
                if name != group["name"]:
                    continue
                if None not in (variant, group["variant"]) and variant != group["variant"]:
                    continue
            if not same_colour(group["colour"], colour):
                continue
            score = likeness(group["pixels"], group["mask"], image, mask)
            if score >= SAME and (best is None or score > best[0]):
                best = (score, group)
        return best[1] if best else None

    @staticmethod
    def _redraw(group, image, mask, colour):
        group["image"] = _pack(picture(image, mask))
        group["crop"] = _pack(cv2.imencode(".png", image)[1].tobytes())
        group["shape"] = _pack(cv2.imencode(".png", mask * 255)[1].tobytes())
        group["pixels"], group["mask"], group["colour"] = image.copy(), mask.copy(), colour

    def clear(self):
        with self.lock:
            self.groups, self.items = {}, []
            self.revision += 1
            self._save()

    def summary(self):
        with self.lock:
            info = {g["id"]: catalog.describe(g["name"], g["variant"])
                    or {"name": None, "rarity": None, "chance": "", "rank": None}
                    for g in self.groups.values()}
            # ของหายากขึ้นก่อน ของที่ยังไม่รู้โอกาสดรอปอยู่ท้าย
            ordered = sorted(self.groups.values(), key=lambda g: (
                info[g["id"]]["rank"] is None, info[g["id"]]["rank"] or 0,
                -g["count"], -g["last"]))
            shown = []
            for item in reversed(self.items[-SHOWN:]):
                stamp = time.localtime(item["at"])
                shown.append({**item, "date": time.strftime("%d/%m %H:%M", stamp),
                              "time": time.strftime("%H:%M:%S", stamp)})
            return {
                "revision": self.revision,
                "total": sum(g["count"] for g in self.groups.values()),
                "kinds": len(self.groups),
                "wave": self.items[-1]["wave"] if self.items else None,
                "groups": [{"id": g["id"], "count": g["count"],
                            "image": "data:image/png;base64," + g["image"],
                            **info[g["id"]]} for g in ordered],
                "items": shown,
            }

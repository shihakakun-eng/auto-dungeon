"""รายการรางวัลของแต่ละดัน และการอ่านว่าภาพชื่อบนจอคือของชิ้นไหน ขั้นอะไร

ข้อความ You got บอกแค่ชื่อ (ยาไม่มีเลขขั้น) ขั้นกับระดับของชื่อที่มีหลายแบบจึงดูจากสีตัวอักษร
ถ้าไม่มั่นใจจะตอบว่าไม่รู้ ดีกว่าบอกผิด
"""
import base64

import cv2
import numpy as np

import names

SURE = 0.91          # คะแนนขั้นต่ำที่ยอมรับว่าเป็นชื่อนั้น
MARGIN = 0.05        # ต้องชนะชื่อที่ใกล้เคียงที่สุดเท่านี้

# ลำดับระดับจากธรรมดาไปหายาก (ใช้ตั้งชื่อคลาสสีในหน้าโปรแกรม)
RARITIES = ("Rare", "Epic", "Legendary", "Mythical", "Cosmic", "Divine", "Omniversal",
            "Eternal", "Primordial", "Exclusive", "Godlike", "Absolute", "Immortal",
            "Supreme", "???")
DUNGEONS = ("DD", "IC")          # Double Dugeons, Infinity Castle

# ชื่อบนจอ -> แบบของมัน: (คำต่อท้าย, ระดับ, % ใน DD, % ใน IC)  None = ดันนั้นไม่มี
ITEMS = {}


def _add(name, rarity, dd=None, ic=None, suffix=""):
    ITEMS.setdefault(name, []).append((suffix, rarity, dd, ic))


for _name, _dd, _ic in (("Cash Potion", 55.21, 47.41), ("Speed Potion", 10, 12),
                        ("Luck Potion", 9, 10)):
    _add(_name, "Rare", _dd, _ic, "I")
for _name, _dd in (("Cash Potion", 4), ("Speed Potion", 3), ("Luck Potion", 3)):
    _add(_name, "Epic", _dd, None, "II")
for _name, _ic in (("Cash Potion", 7), ("Speed Potion", 5), ("Luck Potion", 5)):
    _add(_name, "Legendary", 0.7, _ic, "III")
for _suffix, _rarity, _both in (("", "Epic", 8), ("x2", "Legendary", 0.9),
                                ("x3", "Mythical", 0.3), ("x5", "Cosmic", 0.15)):
    _add("Gems", _rarity, _both, _both, _suffix)
for _suffix, _rarity, _both in (("x100", "Divine", 0.11), ("x250", "Eternal", 0.07),
                                ("x500", "Godlike", 0.026), ("x1000", "Absolute", 0.014)):
    _add("Lucky Spin", _rarity, _both, _both, _suffix)

_add("Essence", "Absolute", 0.022, 0.022)
_add("Golden Seal", "???", 0.004, 0.004)

for _name, _rarity, _chance in (
        ("Onosuke", "Legendary", 1), ("Gojo's Blindfold", "Legendary", 0.9),
        ("Choi Jang-In", "Mythical", 0.35), ("Red Eye Glare", "Mythical", 0.32),
        ("Yuto", "Cosmic", 0.18), ("Rengoku's Sword", "Cosmic", 0.16),
        ("Demon Spirit Fragment", "Godlike", 0.15), ("Chosa", "Divine", 0.12),
        ("Luffy's Gear 5 Cloud", "Divine", 0.1), ("Black Flame Fragment", "Absolute", 0.09),
        ("Toja", "Omniversal", 0.09), ("Painted Oni Mask", "Omniversal", 0.08),
        ("Akatsuki Hat", "Eternal", 0.065), ("Adom Smasher", "Primordial", 0.055),
        ("Itachi's Akatsuki Cloak", "Primordial", 0.05),
        ("Dark Metal Fragment", "Immortal", 0.045), ("Omno Man", "Exclusive", 0.045),
        ("Igris's Helmet", "Exclusive", 0.04), ("Gageta", "Godlike", 0.032),
        ("Perfect Susonoo", "Godlike", 0.03), ("Sanomi", "Godlike", 0.03),
        ("Rika", "Godlike", 0.028), ("Thamos Andre", "Absolute", 0.02),
        ("Vegota", "Absolute", 0.018), ("Dugeon Pack", "Absolute", 0.018),
        ("Eternal Mangekyou", "Absolute", 0.016), ("Sasuke's Susanoo", "Absolute", 0.015),
        ("Golden Angel Halo", "Absolute", 0.015), ("Mastered Dugeon Pack", "Immortal", 0.01),
        ("Gojo's White Robe", "???", 0.008), ("Void Tempest Aura", "???", 0.003),
        ("Immortal Demon Halo", "Immortal", 0.0013)):
    _add(_name, _rarity, dd=_chance)

for _name, _rarity, _chance in (
        ("Ace's Hat", "Legendary", 0.8), ("Kakashi's Mask", "Legendary", 0.7),
        ("Tanjiro's Earrings", "Legendary", 0.6), ("Kaogaku", "Mythical", 0.5),
        ("Luffy's Straw Hat", "Mythical", 0.25), ("Gyutoro", "Cosmic", 0.2),
        ("Rengoku's Haori", "Cosmic", 0.13), ("Dako", "Divine", 0.12),
        ("Zoro's Three Swords", "Divine", 0.1), ("Inosuke's Boar Mask", "Omniversal", 0.085),
        ("Jetstream Som", "Eternal", 0.08), ("Baryon Fragment", "Immortal", 0.075),
        ("Ichigo's Hollow Mask", "Eternal", 0.06),
        ("Toji's Inventory Curse", "Primordial", 0.05), ("Mutation Potion", "Primordial", 0.05),
        ("Donte", "Godlike", 0.045), ("Gems Potion", "Godlike", 0.03),
        ("Sukuna's Haori", "Godlike", 0.024), ("Madara's Gunbai", "Godlike", 0.023),
        ("Shoji Pack", "Absolute", 0.02), ("Sun God Fragment", "Supreme", 0.019),
        ("Yoriichi's Outfit", "Absolute", 0.01), ("Upper Moon Aura", "???", 0.005),
        ("[Upper Moon] Title", "???", 0.0045), ("Infinite Castle Pack", "Immortal", 0.004),
        ("Demonic Syringe", "Immortal", 0.003), ("Diavola", "Immortal", 0.002),
        ("Kurimi Tokisaki", "Immortal", 0.0015), ("The Eagle", "Supreme", 0.0005),
        ("Saitama's Hero Suit", "Supreme", 0.0003), ("Ubuyashoki", "Supreme", 0.0002),
        ("Muzon Kibutsuji", "Supreme", 0.0001)):
    _add(_name, _rarity, ic=_chance)


# ---------- อ่านชื่อ ----------
_templates = None


def _load():
    global _templates
    if _templates is None:
        data = np.frombuffer(base64.b64decode(names.SHEET), np.uint8)
        sheet = (cv2.imdecode(data, cv2.IMREAD_GRAYSCALE) > 127).astype(np.float32)
        _templates = [(name, sheet[i * names.ROWS:(i + 1) * names.ROWS, :width])
                      for i, (name, width) in enumerate(names.NAMES)]
    return _templates


def _span(mask):
    """ขอบซ้ายขวาของตัวอักษร (ไม่นับเศษเล็ก ๆ ที่ติดมาจากฉากหลัง)"""
    _, _, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
    letters = stats[1:][(stats[1:, 4] >= 40) & (stats[1:, 3] >= 10)]
    if not len(letters):
        return None
    return int(letters[:, 0].min()), int((letters[:, 0] + letters[:, 2]).max())


def _blur(array):
    return cv2.GaussianBlur(array, (0, 0), 1.1)


def _same(a, b):
    size = float(np.sqrt((a * a).sum() * (b * b).sum()))
    return float((a * b).sum()) / size if size else 0.0


def _score(full, blurred, width, template):
    """ภาพตัวอักษรบนจอเหมือนชื่อนี้แค่ไหน (0-1) ครึ่งหนึ่งมาจากช่วงที่ต่างที่สุด"""
    best = 0.0
    for stretch in (0.98, 1.0, 1.02):
        factor = width / template.shape[1] * stretch
        sized = cv2.resize(template, None, fx=factor, fy=1 + (factor - 1) * 0.5,
                           interpolation=cv2.INTER_LINEAR)
        sized = cv2.copyMakeBorder((sized > 0.5).astype(np.float32), 0,
                                   max(names.ROWS - sized.shape[0], 0), 3, 3,
                                   cv2.BORDER_CONSTANT)[:names.ROWS]
        if sized.shape[1] > full.shape[1]:
            continue
        wanted = _blur(sized)
        found = cv2.matchTemplate(blurred, wanted, cv2.TM_CCORR_NORMED)
        _, _, _, (x, y) = cv2.minMaxLoc(found)
        zone = cv2.dilate((sized > 0).astype(np.uint8), np.ones((5, 5), np.uint8))
        part = _blur(full[y:y + sized.shape[0], x:x + sized.shape[1]] * zone)
        windows = []
        for left in range(0, max(sized.shape[1] - 23, 1), 6):
            a, b = part[:, left:left + 24], wanted[:, left:left + 24]
            if a.sum() + b.sum() >= 60:
                windows.append(_same(a, b))
        worst = sorted(windows)[:2]
        if worst:
            best = max(best, 0.5 * _same(part, wanted) + 0.5 * sum(worst) / len(worst))
    return best


def read_name(mask):
    """ชื่อของในภาพตัวอักษร (มาสก์สูง 46 พิกเซล) หรือ None ถ้าไม่มั่นใจ"""
    span = _span(mask)
    if not span or mask.shape[0] != names.ROWS:
        return None
    width = span[1] - span[0]
    full = cv2.copyMakeBorder(mask.astype(np.float32), 6, 6, 8, 8, cv2.BORDER_CONSTANT)
    blurred = _blur(full)
    scores = [(0.0, "")] * 2
    for name, template in _load():
        if abs(template.shape[1] - width) <= max(8, width * 0.06):
            scores.append((_score(full, blurred, width, template), name))
    (best, name), (second, _) = sorted(scores, reverse=True)[:2]
    return name if best >= SURE and best - second >= MARGIN else None


# ---------- ขั้นและระดับ ----------
def read_variant(name, share, many):
    """เลือกแบบของชื่อนี้จากสีตัวอักษร (share คือสัดส่วน 12 ช่วงสีกับช่องสีขาว)

    คืนค่าลำดับใน ITEMS[name] หรือ None ถ้าสีบอกไม่ได้
    """
    variants = ITEMS[name]
    if len(variants) == 1:
        return 0
    hue, pale = share[:12], share[12]
    if pale >= 0.65:
        seen = ["Godlike"]
    elif many:
        seen = ["Mythical"]
    elif hue[6] + hue[7] >= 0.6:
        seen = ["Rare"]
    elif hue[8] >= 0.5:
        seen = ["Absolute"]
    elif hue[9] + hue[10] >= 0.6:
        seen = ["Epic", "Cosmic"]            # สีม่วงเหมือนกัน
    elif hue[1] + hue[2] >= 0.6:
        seen = ["Legendary", "Divine"]
    elif hue[0] + hue[11] >= 0.6 and hue[1] < 0.35:
        seen = ["Eternal"]
    elif hue[1] + hue[2] >= 0.25 and hue[1] + hue[2] + pale >= 0.6:
        seen = ["Divine"]                    # เหลืองอ่อน
    else:
        return None
    fits = [i for i, variant in enumerate(variants) if variant[1] in seen]
    return fits[0] if len(fits) == 1 else None


def describe(name, variant):
    """ข้อมูลสำหรับแสดงผล variant เป็น None ได้ (รู้ชื่อแต่ไม่รู้ขั้น)"""
    if name not in ITEMS:
        return None
    variants = ITEMS[name]
    if len(variants) == 1:
        variant = 0
    if variant is None or not 0 <= variant < len(variants):
        return {"name": name, "rarity": None, "chance": "", "rank": None}
    suffix, rarity, dd, ic = variants[variant]
    if dd is not None and dd == ic:
        chance, lowest = f"{dd:g}%", dd
    else:
        found = [(label, value) for label, value in zip(DUNGEONS, (dd, ic)) if value is not None]
        chance = " · ".join(f"{label} {value:g}%" for label, value in found)
        lowest = min(value for _, value in found)
    return {"name": f"{name} {suffix}".strip(), "rarity": rarity, "chance": chance,
            "rank": lowest}

"use strict";
// ธีมของโปรแกรม: แต่ละธีมมีภาพ (ไฟล์ css) และค่าของเอฟเฟกต์เป็นของตัวเอง
// พิกัดใน scene อ้างอิงภาพฉาก 864x1536 ส่วน glint อ้างอิงภาพ 941x1672
const THEME = (() => {
  // ตำแหน่งที่เอฟเฟกต์ต้องเกาะตาม: จุดกลางและขนาดหน้าปัด (พิกัดภาพ 941x1672) กับกรอบที่มีแสงวิ่ง (พิกัดจอ 480x852)
  const cut = (x, y, w, h, c) => [[x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c], [x + w - c, y + h], [x + c, y + h], [x, y + h - c], [x, y + c]];
  const logFrame = { points: cut(12, 801, 456, 36, 8), period: 8, heads: 2, offset: .25 };
  const runFrame = (points) => ({ points, period: 2.2, heads: 2, offset: .1, run: true });   // ขอบปุ่มเริ่ม วิ่งเฉพาะตอนทำงาน
  // เสาหัวโค้ง: ขอบบนเป็นครึ่งวงกลม
  const arch = (x, y, w, h) => [[x, y + h - 8],
    ...Array.from({ length: 9 }, (_, i) => [x + w / 2 - Math.cos(i * Math.PI / 8) * w / 2, y + w / 2 - Math.sin(i * Math.PI / 8) * w / 2]),
    [x + w, y + h - 8], [x + w - 8, y + h], [x + 8, y + h]];
  // ตัวเลขสรุปสามช่องเรียงแถวเดียว
  const frames = (statTop, statHeight, run) => [
    { points: cut(12, statTop, 148, statHeight, 8), period: 4.2, heads: 1, offset: 0 },
    { points: cut(166, statTop, 148, statHeight, 8), period: 4.2, heads: 1, offset: .33 },
    { points: cut(320, statTop, 148, statHeight, 8), period: 4.2, heads: 1, offset: .66 },
    logFrame, runFrame(run),
  ];
  const list = {
    sakura: {
      tintable: true,                 // เลือกชุดสีย่อยได้
      layout: {
        dial: [470, 1116], size: 1, runY: 1409,
        frames: frames(765, 33, [[129, 718], [140, 703], [160, 697], [320, 697], [340, 703], [351, 718], [340, 737], [320, 743], [160, 743], [140, 737]]),
      },
      fx: { shape: "petal", hue: 345, sat: 95, lightBase: 0, lightScale: 1, ember: 350, core: 12, ring: 350 },
      epic: { hue: 348, white: "255,240,250", glint: [492, 304], lantern: "paper", twin: 42 },
      scene: {
        accent: "clamp((c.r - max(c.g, c.b)) * 2.2, 0., 1.)",
        water: [880, 650], sparkle: [.07, .035, .03], falls: [.42, .38, .46],
        moon: [450, 231], vein: [1, .13, .1], veinBase: [.22, .05, .02], veinPower: 1,
        ripple: [1, .38, .3], spoke: [.95, .55, .62], spokePower: 1, smoke: [1, .1, .09], moonGlow: [1, .82, .86],
        eyes: [[409, 279], [452, 278]], eyeCore: [1, .42, .22], eyeRay: [1, .2, .12],
        lamps: [[98, 1106], [220, 1097], [663, 1097], [825, 1156], [69, 968], [795, 969], [340, 817], [531, 819]],
        lamp: [1, .55, .22], tower: [433, 650], band: [862, 545], haze: [.55, .34, .42], hazePower: .36,
        flash: [.1, .05, .09], wave: [1, .55, .45], shock: [432, 1026],
      },
    },
    ice: {
      tintable: false, accent: "#2fb2ff",
      // หน้าปัดใหญ่กลางจอ ตัวเลขสรุปอยู่บน (ตำแหน่งปุ่มอยู่ใน ice.css)
      layout: {
        dial: [470, 1017], size: 1.376, runY: 1460,
        frames: frames(50, 32, [[119, 748], [126, 733], [146, 725], [334, 725], [354, 733], [361, 748], [354, 763], [334, 771], [146, 771], [126, 763]]),
      },
      fx: { shape: "snow", hue: 204, sat: 100, lightBase: 62, lightScale: .45, ember: 200, core: 190, ring: 198 },
      epic: { hue: 200, white: "232,247,255", glint: [499, 293], lantern: "crystal", twin: -26 },
      scene: {
        accent: "clamp((c.b - c.r) * 1.3 - .15, 0., 1.)",
        water: [1010, 520], sparkle: [.02, .05, .08], falls: [.3, .4, .5],
        moon: [431, 226], vein: [.1, .5, 1], veinBase: [.03, .1, .2], veinPower: .6,
        ripple: [.35, .72, 1], spoke: [.5, .72, .95], spokePower: .7, smoke: [.12, .5, 1], moonGlow: [.8, .92, 1],
        eyes: [[407, 269], [458, 269]], eyeCore: [.35, .85, 1], eyeRay: [.15, .6, 1],
        lamps: [[290, 833], [573, 833], [113, 1293], [750, 1296], [42, 1196], [819, 1189], [139, 886], [740, 893]],
        lamp: [.25, .72, 1], tower: [432, 616], band: [905, 640], haze: [.6, .74, .9], hazePower: .28,
        flash: [.04, .08, .13], wave: [.55, .85, 1], shock: [432, 932],
      },
    },
    shadow: {
      tintable: false, accent: "#a45cff",
      // ช่องเก็บของด้านซ้าย หน้าปัดเยื้องขวา ตัวเลขเป็นแผ่นซ้อนกัน (ตำแหน่งปุ่มอยู่ใน shadow.css)
      layout: {
        dial: [580, 737], size: 1.475, runY: 1484,
        frames: [
          ...[582, 627, 672].map((top, i) => ({ points: cut(150, top, 318, 40, 3), period: 4.8, heads: 1, offset: i / 3 })),
          logFrame,
          runFrame([[12, 757], [42, 735], [68, 730], [224, 731], [240, 720], [256, 731], [412, 730], [438, 735], [468, 757], [438, 779], [412, 784], [256, 783], [240, 794], [224, 783], [68, 784], [42, 779]]),
        ],
      },
      fx: { shape: "wisp", rise: true, hue: 268, sat: 100, lightBase: 40, lightScale: .45, ember: 272, core: 285, ring: 270 },
      epic: { hue: 270, white: "244,232,255", glint: [484, 224], lantern: "soul", twin: 40 },
      scene: {
        accent: "clamp((c.b - c.g) * 1.4 - .12, 0., 1.)",
        water: [1200, 340], sparkle: [.05, .02, .09], falls: [.42, .18, .62], rise: true,
        moon: [432, 212], vein: [.62, .2, 1], veinBase: [.1, .03, .2], veinPower: .75,
        ripple: [.66, .3, 1], spoke: [.55, .36, .85], spokePower: .7, smoke: [.45, .1, .95], moonGlow: [.82, .66, 1],
        eyes: [[420, 206], [444, 206]], eyeCore: [.82, .55, 1], eyeRay: [.6, .2, 1],
        lamps: [[58, 991], [200, 1066], [272, 1104], [592, 1104], [665, 1064], [808, 986], [430, 636], [432, 776]],
        lamp: [.68, .28, 1], tower: [432, 690], band: [1150, 760], haze: [.42, .26, .62], hazePower: .34,
        flash: [.08, .04, .14], wave: [.76, .5, 1], shock: [533, 677],
      },
    },
    sun: {
      tintable: false, accent: "#ffa51f",
      // หน้าปัดดวงอาทิตย์ด้านบน เหรียญเรียงโค้ง ตัวเลขเป็นเสาหัวโค้งด้านล่าง (ตำแหน่งปุ่มอยู่ใน sun.css)
      layout: {
        dial: [470.5, 506], size: 1.344, runY: 1229,
        frames: [
          ...[[18, 690, 104], [172, 668, 126], [326, 690, 104]].map(([x, y, h], i) => ({ points: arch(x, y, 136, h), period: 4.8, heads: 1, offset: i / 3 })),
          logFrame,
          runFrame([[115, 582], [205, 582], [219, 575], [240, 567], [261, 575], [275, 582], [364, 582], [409, 662], [72, 662]]),
        ],
      },
      fx: { shape: "feather", hue: 40, sat: 100, lightBase: 46, lightScale: .4, ember: 36, core: 48, ring: 42 },
      epic: { hue: 40, white: "255,246,222", glint: [485, 148], lantern: "sun", twin: -22 },
      scene: {
        accent: "clamp((c.r - c.b) * .9 - .25, 0., 1.)",
        water: [1180, 360], sparkle: [.09, .06, .02], falls: [.5, .28, .06], rise: true,
        moon: [431, 462], vein: [1, .62, .16], veinBase: [.16, .08, .02], veinPower: .38,
        ripple: [1, .8, .42], spoke: [1, .84, .48], spokePower: .55, smoke: [.9, .48, .08], moonGlow: [1, .9, .66],
        eyes: [[445, 136], [467, 116]], eyeCore: [1, .92, .6], eyeRay: [1, .6, .14],
        lamps: [[110, 975], [755, 975], [270, 944], [592, 944], [262, 1056], [602, 1056], [431, 894], [431, 734]],
        lamp: [1, .62, .2], tower: [431, 894], band: [1150, 960], haze: [.9, .62, .32], hazePower: .2,
        flash: [.12, .08, .03], wave: [1, .82, .45], shock: [432, 464],
      },
    },
    neon: {
      tintable: false, accent: "#1fd2f5",
      // แผง HUD แนวนอนด้านบน การ์ด 2x2 ปุ่มเริ่มด้านขนาน (ตำแหน่งปุ่มอยู่ใน neon.css)
      // panel บอกให้เอฟเฟกต์ที่เคยเป็นวงกลมวิ่งรอบแผงสี่เหลี่ยมแทน
      layout: {
        dial: [470.5, 235], size: 1, runY: 1484, panel: [12, 56, 456, 128],
        frames: [
          { points: [[16, 85], [37, 60], [444, 60], [465, 72], [465, 161], [447, 179], [19, 179], [16, 173]], period: 5, heads: 2, offset: 0 },
          ...[12, 164, 316].map((x, i) => ({ points: cut(x, 658, 152, 50, 3), period: 4.4, heads: 1, offset: i / 3 })),
          logFrame,
          runFrame([[50, 727], [461, 727], [431, 788], [21, 788]]),
        ],
      },
      fx: { shape: "rain", speed: 11, density: 2.2, hue: 190, sat: 100, lightBase: 60, lightScale: .35, ember: 192, core: 185, ring: 190 },
      epic: { hue: 190, white: "232,250,255", glint: [482, 515], lantern: "pixel", twin: 124 },
      scene: {
        accent: "clamp((c.b - c.g) * 1.2 - .25, 0., 1.)",
        water: [1260, 280], sparkle: [.05, .04, .11], falls: [.06, .3, .46],
        moon: [431, 425], vein: [.3, .85, 1], veinBase: [.18, .02, .2], veinPower: .5,
        ripple: [1, .32, .9], spoke: [.9, .38, 1], spokePower: .55, smoke: [.58, .18, 1], moonGlow: [1, .55, .94],
        eyes: [[408, 473], [456, 473]], eyeCore: [.62, 1, 1], eyeRay: [.18, .88, 1],
        lamps: [[83, 1126], [780, 1126], [233, 1176], [630, 1176], [302, 1202], [562, 1202], [431, 890], [431, 1236]],
        lamp: [.36, .78, 1], tower: [431, 900], band: [1230, 1010], haze: [.52, .3, .82], hazePower: .24,
        flash: [.08, .05, .16], wave: [.5, .92, 1], shock: [432, 216],
      },
    },
  };
  const listeners = [];
  let name = "sakura";
  return {
    list,
    get name() { return name; },
    get now() { return list[name]; },
    onChange(listener) { listeners.push(listener); },
    // คืนค่าของธีมที่ใช้อยู่ ชื่อที่ไม่รู้จักถือว่าเป็นธีมซากุระ
    set(wanted) {
      const next = Object.hasOwn(list, wanted) ? wanted : "sakura";
      const changed = next !== name;
      name = next;
      document.documentElement.dataset.theme = next;
      if (changed) listeners.forEach((listener) => listener(next));
      return list[next];
    },
  };
})();

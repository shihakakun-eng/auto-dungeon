"use strict";
// ธีมของโปรแกรม: แต่ละธีมมีภาพ (ไฟล์ css) และค่าของเอฟเฟกต์เป็นของตัวเอง
// พิกัดใน scene อ้างอิงภาพฉาก 864x1536 ส่วน glint อ้างอิงภาพ 941x1672
const THEME = (() => {
  // ตำแหน่งที่เอฟเฟกต์ต้องเกาะตาม: จุดกลางและขนาดหน้าปัด (พิกัดภาพ 941x1672) กับกรอบที่มีแสงวิ่ง (พิกัดจอ 480x852)
  const cut = (x, y, w, h, c) => [[x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c], [x + w - c, y + h], [x + c, y + h], [x, y + h - c], [x, y + c]];
  const frames = (statTop, statHeight, run) => [
    { points: cut(12, statTop, 148, statHeight, 8), period: 4.2, heads: 1, offset: 0 },
    { points: cut(166, statTop, 148, statHeight, 8), period: 4.2, heads: 1, offset: .33 },
    { points: cut(320, statTop, 148, statHeight, 8), period: 4.2, heads: 1, offset: .66 },
    { points: cut(12, 801, 456, 36, 8), period: 8, heads: 2, offset: .25 },
    { points: run, period: 2.2, heads: 2, offset: .1, run: true },       // ขอบปุ่มเริ่ม วิ่งเฉพาะตอนทำงาน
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

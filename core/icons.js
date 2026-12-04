/*!
 * Campus Map — icon set
 * 24×24 line icons (stroke = currentColor) ใช้ร่วมกันทั้งหน้าแผนผังและหน้าแก้ไข
 * ไม่ต้องโหลดฟอนต์ไอคอนหรือ CDN ภายนอก → ทำงานได้แม้โฮสติ้งปิดการเชื่อมต่อภายนอก
 * รูปทรงบางส่วน (wrench, utensils) ดัดแปลงจาก Lucide Icons — ISC License © Lucide Contributors
 *
 * เพิ่มไอคอนใหม่: ใส่ key + เนื้อ SVG ใน PATHS และชื่อภาษาไทยใน LABELS (ชื่อไทยใช้ในตัวเลือกไอคอนของหน้าแก้ไข)
 */
(function (CM) {
  'use strict';

  var PATHS = {
    // ── ประเภทสถานที่ ──
    building: '<path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M2 21h20"/><path d="M8 8h3M8 12h3M8 16h3M18 13h.01M18 17h.01"/>',
    graduation: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11.2V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.8M22 9v6"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z"/>',
    briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18"/>',
    presentation: '<path d="M3 4h18M4.5 4v10a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V4M12 15v3.5M8 21l4-2.5 4 2.5"/>',
    utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/>',
    bag: '<path d="M5 8h14l-1 12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z"/><path d="M9 10V6a3 3 0 0 1 6 0v4"/>',
    restroom: '<circle cx="7" cy="4.5" r="1.6"/><circle cx="17" cy="4.5" r="1.6"/><path d="M5 21v-5.5H4V10a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 10 10v5.5H9V21M12 3v18M15.5 21v-4.5h-2l1.8-6.8a1 1 0 0 1 1-.7h1.4a1 1 0 0 1 1 .7l1.8 6.8h-2V21"/>',
    parking: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M9.5 17V7h3.5a3 3 0 0 1 0 6H9.5"/>',
    trophy: '<path d="M8 21h8M12 16.5V21M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5.5h2.5v1.5a3 3 0 0 1-3 3M7 5.5H4.5v1.5a3 3 0 0 0 3 3"/>',
    tree: '<path d="M12 21v-6"/><path d="M8 15h8a4 4 0 0 0 .9-7.9A5 5 0 0 0 7.1 7.1 4 4 0 0 0 8 15z"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v11a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5h.01"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.7 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.8 7.5-9.5V6z"/><path d="m9 12 2 2 4-4"/>',
    droplet: '<path d="M12 3s-6 6.5-6 11a6 6 0 0 0 12 0c0-4.5-6-11-6-11z"/>',
    flag: '<path d="M5 21V4M5 4h12l-2.5 4.5L17 13H5"/>',
    package: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
    book: '<path d="M4 19.5V5a2 2 0 0 1 2-2h14v15H6a2 2 0 0 0-2 2 1.5 1.5 0 0 0 1.5 1.5H20"/><path d="M9 7.5h6"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M10 10h4v4h-4zM9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5"/>',
    zap: '<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z"/>',
    car: '<path d="m5 12.5 1.7-4.6A2 2 0 0 1 8.6 6.5h6.8a2 2 0 0 1 1.9 1.4l1.7 4.6"/><rect x="3" y="12.5" width="18" height="5.5" rx="1.5"/><path d="M6.5 18v2M17.5 18v2M7 15.2h.01M17 15.2h.01"/>',
    cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"/><circle cx="12" cy="12" r="7"/>',
    hardhat: '<path d="M3 17.5h18M4.5 17.5V15a7.5 7.5 0 0 1 15 0v2.5"/><path d="M10 8V5.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V8M3 17.5v1a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-1"/>',
    heart: '<path d="M20.5 8.8A4.8 4.8 0 0 0 12 5.7a4.8 4.8 0 0 0-8.5 3.1C3.5 13.7 12 20 12 20s8.5-6.3 8.5-11.2z"/><path d="M12 9.5v5M9.5 12h5"/>',
    bike: '<circle cx="5.5" cy="16.5" r="3.5"/><circle cx="18.5" cy="16.5" r="3.5"/><path d="M5.5 16.5 9 9h5l4.5 7.5M9 9 7.5 6H5.5M14 9l1.5-3H18M9 9l3.5 7.5"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.4A6.5 6.5 0 0 1 21.5 20"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',

    // ── อินเทอร์เฟซ ──
    'map-pin': '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    map: '<path d="m3 6 6-2.5 6 2.5 6-2.5v14.5L15 20.5 9 18 3 20.5z"/><path d="M9 3.5V18M15 6v14.5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    fit: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>',
    'arrow-left': '<path d="M19 12H5M11.5 18.5 5 12l6.5-6.5"/>',
    'chevron-right': '<path d="m9 18 6-6-6-6"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'chevron-up': '<path d="m6 15 6-6 6 6"/>',
    navigation: '<path d="M3.5 11 20.5 3.5 13 20.5l-2-7.5z"/>',
    route: '<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H16a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h7.5"/>',
    phone: '<path d="M5 3.5h3.5l1.7 4.3-2.2 1.6a11 11 0 0 0 6.6 6.6l1.6-2.2 4.3 1.7V19a2 2 0 0 1-2 2A16.5 16.5 0 0 1 3 5.5a2 2 0 0 1 2-2z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
    share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    stairs: '<path d="M4 20h5v-5h5v-5h5V5"/>',
    door: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18M14.5 12h.01"/>',
    accessible: '<circle cx="12" cy="4.5" r="1.6"/><path d="M11.5 8v5.5h5l2 5"/><path d="M8.5 11a5 5 0 1 0 6.3 7.2"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    swap: '<path d="M7 4v16M3.5 7.5 7 4l3.5 3.5M17 20V4M13.5 16.5 17 20l3.5-3.5"/>',
    crosshair: '<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
    upload: '<path d="M12 15V4M7 9l5-5 5 5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    save: '<path d="M5 3h11l5 5v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M7 3v5h8M7 21v-7h10v7"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.2h.01"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
    move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
    pointer: '<path d="m5 3 14 7-6.2 1.8L10.5 18z"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    settings: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/>',
    grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>'
  };

  // ชื่อไทยของไอคอนที่เหมาะใช้เป็นหมุดสถานที่ (แสดงในตัวเลือกไอคอนของหน้าแก้ไข)
  var LABELS = {
    building: 'อาคาร', graduation: 'การศึกษา/แผนกวิชา', wrench: 'ช่าง/ปฏิบัติการ', cog: 'เครื่องกล',
    hardhat: 'ก่อสร้าง', zap: 'ไฟฟ้า', cpu: 'คอมพิวเตอร์/อิเล็กทรอนิกส์', car: 'ยานยนต์', bike: 'จักรยานยนต์',
    briefcase: 'สำนักงาน', presentation: 'ห้องประชุม', users: 'บุคลากร/กลุ่ม', book: 'ห้องสมุด',
    utensils: 'อาหาร', bag: 'ร้านค้า', restroom: 'ห้องน้ำ', parking: 'ที่จอดรถ', trophy: 'กีฬา',
    tree: 'สวน/ต้นไม้', home: 'บ้านพัก', shield: 'รักษาความปลอดภัย', heart: 'พยาบาล', droplet: 'น้ำ/ประปา',
    flag: 'จุดสังเกต', package: 'ห้องเก็บของ', star: 'จุดสำคัญ', info: 'ข้อมูล/บริการ', 'map-pin': 'หมุดทั่วไป'
  };

  function icon(name, extraClass) {
    var body = PATHS[name] || PATHS['map-pin'];
    return '<svg class="cm-i' + (extraClass ? ' ' + extraClass : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + '</svg>';
  }

  CM.icon = icon;
  CM.icons = { has: function (n) { return !!PATHS[n]; }, labels: LABELS, names: Object.keys(PATHS) };

  // แทน <i data-icon="name"></i> ในหน้า HTML ด้วย SVG
  CM.hydrateIcons = function (root) {
    (root || document).querySelectorAll('[data-icon]').forEach(function (el) {
      el.outerHTML = icon(el.getAttribute('data-icon'), el.getAttribute('class') || '');
    });
  };
})(window.CM = window.CM || {});

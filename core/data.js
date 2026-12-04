/*!
 * Campus Map — data layer
 * อ่าน/ตรวจ/ค้นหา/หาเส้นทาง จากข้อมูลใน locations.json — ไม่ยุ่งกับหน้าจอเลย
 * ใช้ร่วมกันทั้ง index.html (ผู้เข้าชม) และ admin/ (ผู้ดูแล)
 */
(function (CM) {
  'use strict';

  var ID_RE = /^[a-z0-9][a-z0-9-]*$/;

  var DEFAULT_CATEGORY = { id: 'other', label: 'อื่น ๆ', icon: 'map-pin', color: '#64748b', marker: 'dot' };

  // ─────────────────────────────────────────── load / normalize
  function load(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error('โหลด ' + url + ' ไม่สำเร็จ (HTTP ' + res.status + ')');
      return res.json();
    });
  }

  function num(v) {
    var n = typeof v === 'string' ? parseFloat(v) : v;
    return typeof n === 'number' && isFinite(n) ? n : null;
  }

  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

  /**
   * ทำข้อมูลให้อยู่ในรูปแบบมาตรฐาน — รับได้ทั้งแบบเต็ม {meta, categories, locations, paths}
   * และแบบเก่าที่เป็น array ของสถานที่อย่างเดียว. field ที่ระบบไม่รู้จักจะถูกเก็บไว้เหมือนเดิม
   */
  function normalize(raw) {
    if (Array.isArray(raw)) raw = { locations: raw };
    if (!isObj(raw)) throw new Error('ไฟล์ไม่ใช่ข้อมูลแผนผัง (ต้องเป็น JSON object หรือ array)');

    var data = raw;
    data.version = data.version || 1;
    data.meta = isObj(data.meta) ? data.meta : {};
    var m = data.meta;
    m.title = m.title || 'แผนผังวิทยาลัย';
    m.map = isObj(m.map) ? m.map : { src: typeof m.map === 'string' ? m.map : 'campus.svg' };
    m.map.src = m.map.src || 'campus.svg';
    m.campus = isObj(m.campus) ? m.campus : {};
    m.theme = isObj(m.theme) ? m.theme : {};
    if (!Array.isArray(m.popular)) m.popular = [];

    data.categories = Array.isArray(data.categories) && data.categories.length ? data.categories : [DEFAULT_CATEGORY];
    data.categories.forEach(function (c) {
      c.id = String(c.id || '').trim();
      c.label = c.label || c.id;
      c.icon = c.icon || 'map-pin';
      c.color = c.color || '#64748b';
      c.marker = c.marker === 'dot' ? 'dot' : 'pin';
    });

    data.locations = Array.isArray(data.locations) ? data.locations : [];
    data.locations.forEach(function (l) {
      l.id = String(l.id || '').trim();
      l.name = String(l.name || '').trim();
      l.type = String(l.type || '').trim();
      if (l.position) {
        var x = num(l.position.x), y = num(l.position.y);
        l.position = x === null || y === null ? null : { x: round(x), y: round(y) };
      }
      if (!l.position) delete l.position;
      if (l.number !== undefined && l.number !== null) l.number = String(l.number);
      if (typeof l.shape === 'string') l.shape = l.shape.split(/[\s,]+/).filter(Boolean);
      if (typeof l.keywords === 'string') l.keywords = l.keywords.split(',').map(trim).filter(Boolean);
    });

    data.paths = isObj(data.paths) ? data.paths : {};
    data.paths.nodes = Array.isArray(data.paths.nodes) ? data.paths.nodes.filter(function (n) {
      return n && n.id && num(n.x) !== null && num(n.y) !== null;
    }) : [];
    data.paths.edges = Array.isArray(data.paths.edges) ? data.paths.edges.filter(function (e) {
      return Array.isArray(e) && e.length === 2 && e[0] !== e[1];
    }) : [];
    return data;
  }

  function round(v) { return Math.round(v * 100) / 100; }
  function trim(s) { return String(s).trim(); }

  // ─────────────────────────────────────────── index (lookup helpers)
  /** สร้างตัวช่วยค้นหา — ต้องเรียกใหม่ทุกครั้งที่ข้อมูลเปลี่ยน */
  function createIndex(data) {
    var byId = new Map(), cats = new Map(), children = new Map();
    data.categories.forEach(function (c) { cats.set(c.id, c); });
    data.locations.forEach(function (l) { if (l.id) byId.set(l.id, l); });
    data.locations.forEach(function (l) {
      if (l.within && byId.has(l.within)) {
        if (!children.has(l.within)) children.set(l.within, []);
        children.get(l.within).push(l);
      }
    });
    children.forEach(function (list) { list.sort(byFloor); });

    var idx = {
      data: data,
      get: function (id) { return byId.get(id) || null; },
      category: function (id) { return cats.get(id) || DEFAULT_CATEGORY; },
      catOf: function (loc) { return idx.category(loc && loc.type); },
      iconOf: function (loc) { return (loc && loc.icon) || idx.catOf(loc).icon; },
      children: function (id) { return children.get(id) || []; },
      parent: function (loc) { return loc && loc.within ? byId.get(loc.within) || null : null; },
      /** จุดบนแผนผังของสถานที่ (หน่วยงานในอาคาร → ใช้หมุดของอาคาร) */
      anchor: function (loc) {
        for (var i = 0; loc && i < 6; i++) {
          if (loc.position) return loc;
          loc = byId.get(loc.within);
        }
        return null;
      },
      /** บรรทัดบอกตำแหน่ง เช่น "อาคาร 1 · ชั้น 1 · ห้อง 101" */
      where: function (loc) {
        var parts = [], p = idx.parent(loc);
        if (p) parts.push(p.name);
        if (loc.floor) parts.push('ชั้น ' + loc.floor);
        if (loc.room) parts.push(loc.room);
        return parts.join(' · ');
      },
      pinned: function () { return data.locations.filter(function (l) { return l.position; }); },
      /** ตรงกับตัวกรองประเภทไหม (อาคารที่มีหน่วยงานประเภทนั้นอยู่ข้างในก็นับว่าตรง) */
      matchesType: function (loc, type) {
        if (!type || type === 'all' || loc.type === type) return true;
        return idx.children(loc.id).some(function (c) { return idx.matchesType(c, type); });
      },
      /** สถานที่ที่มีหมุด เรียงตามระยะห่างจาก loc */
      nearby: function (loc, limit) {
        var a = idx.anchor(loc);
        if (!a) return [];
        var ratio = mapRatio(data);
        return idx.pinned()
          .filter(function (l) { return l !== a; })
          .map(function (l) { return { loc: l, d: dist(a.position, l.position, ratio) }; })
          .sort(function (p, q) { return p.d - q.d; })
          .slice(0, limit || 4)
          .map(function (r) { return r.loc; });
      }
    };
    return idx;
  }

  function byFloor(a, b) {
    var fa = parseFloat(a.floor), fb = parseFloat(b.floor);
    if (isNaN(fa)) fa = 99;
    if (isNaN(fb)) fb = 99;
    return fa - fb || a.name.localeCompare(b.name, 'th');
  }

  /** สัดส่วนสูง/กว้างของแผนผัง — MapView ตั้งค่าให้หลังโหลดแผนผัง (ไม่ถูกบันทึกลงไฟล์) */
  function mapRatio(data) {
    return data._ratio || 880 / 1820;
  }

  function setMapRatio(data, ratio) {
    Object.defineProperty(data, '_ratio', { value: ratio, writable: true, configurable: true, enumerable: false });
  }

  function dist(p, q, ratio) {
    var dx = p.x - q.x, dy = (p.y - q.y) * ratio;
    return Math.sqrt(dx * dx + dy * dy);
  }

  // ─────────────────────────────────────────── search
  /** ตัดช่องว่าง เครื่องหมาย และตัวพิมพ์ใหญ่-เล็ก เพื่อให้ "อาคาร 3" ตรงกับ "อาคาร3" */
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().normalize('NFC')
      .replace(/[\u200b-\u200d\ufeff]/g, '')
      .replace(/[\s\-_.,:;·()[\]{}"'\/\\]+/g, '');
  }

  function fieldsOf(idx, loc) {
    var parent = idx.parent(loc), cat = idx.catOf(loc);
    return {
      name: norm(loc.name),
      number: norm(loc.number),
      keywords: (loc.keywords || []).map(norm),
      room: norm([loc.room, loc.floor ? 'ชั้น' + loc.floor : ''].join(' ')),
      dept: norm(loc.department),
      parent: parent ? norm(parent.name + ' ' + (parent.keywords || []).join(' ')) : '',
      cat: norm(cat.label),
      desc: norm(loc.description)
    };
  }

  /**
   * ค้นหาจากชื่อ, หมายเลขอาคาร, คำค้น (keywords), ห้อง/ชั้น, สังกัด, อาคารที่ตั้ง, ประเภท และคำในรายละเอียด
   * คืนค่า [{loc, score, via}] เรียงจากตรงที่สุด — via = ส่วนที่ทำให้ตรง (ไว้ใช้แสดงผล)
   */
  function search(idx, query, opts) {
    opts = opts || {};
    var q = norm(query);
    if (!q) return [];
    var tokens = String(query).trim().toLowerCase().split(/\s+/).map(norm).filter(Boolean);
    var numQ = q.replace(/^(อาคาร|ตึก|หมายเลข|เลขที่|no)/, '');
    var out = [];

    idx.data.locations.forEach(function (loc) {
      if (!loc.id || !loc.name) return;
      if (opts.type && opts.type !== 'all' && !idx.matchesType(loc, opts.type)) return;
      var f = fieldsOf(idx, loc), s = 0, via = '';

      if (f.name === q) { s = 1000; via = 'name'; }
      else if (f.number && (f.number === q || (numQ && f.number === numQ))) { s = 900; via = 'number'; }
      else if (f.name.indexOf(q) === 0) { s = 700; via = 'name'; }
      else if (f.name.indexOf(q) > -1) { s = 520; via = 'name'; }
      else if (f.keywords.some(function (k) { return k === q; })) { s = 480; via = 'keyword'; }
      else if (f.keywords.some(function (k) { return k.indexOf(q) > -1; })) { s = 400; via = 'keyword'; }
      else if (f.room && f.room.indexOf(q) > -1) { s = 330; via = 'room'; }
      else if (f.dept && f.dept.indexOf(q) > -1) { s = 260; via = 'dept'; }
      else if (f.parent && f.parent.indexOf(q) > -1) { s = 200; via = 'parent'; }
      else if (f.cat.indexOf(q) > -1) { s = 150; via = 'category'; }
      else if (f.desc.indexOf(q) > -1) { s = 90; via = 'description'; }
      else if (tokens.length > 1) {
        // หลายคำ: ทุกคำต้องเจอที่ใดที่หนึ่ง เช่น "ห้องน้ำ อาคาร 2"
        var hay = [f.name, f.number, f.keywords.join(' '), f.room, f.dept, f.parent, f.cat, f.desc].join(' ');
        if (tokens.every(function (t) { return hay.indexOf(t) > -1; })) { s = 120; via = 'words'; }
      }
      if (!s) return;
      if (loc.position) s += 5;               // สถานที่ที่มีหมุดขึ้นก่อนเล็กน้อยเมื่อคะแนนเท่ากัน
      out.push({ loc: loc, score: s, via: via });
    });

    out.sort(function (a, b) {
      return b.score - a.score || a.loc.name.length - b.loc.name.length || a.loc.name.localeCompare(b.loc.name, 'th');
    });
    return opts.limit ? out.slice(0, opts.limit) : out;
  }

  // ─────────────────────────────────────────── routing (Dijkstra บนเส้นทางเดิน)
  /**
   * หาเส้นทางเดินจาก from → to (สถานที่) ตามเครือข่าย paths.nodes / paths.edges
   * ถ้ายังไม่มีเครือข่าย จะคืนเส้นตรง. ผลลัพธ์: {points:[{x,y}], length (หน่วย % ของความกว้างผัง), meters|null, via:[loc]}
   */
  function route(idx, fromLoc, toLoc) {
    var data = idx.data, ratio = mapRatio(data);
    var A = idx.anchor(fromLoc), B = idx.anchor(toLoc);
    if (!A || !B) return null;
    var a = A.position, b = B.position;
    var nodes = data.paths.nodes, pts;

    if (A === B) pts = [a, b];
    else if (!nodes.length) pts = [a, b];
    else {
      var byId = {}, adj = {};
      nodes.forEach(function (n) { byId[n.id] = n; adj[n.id] = []; });
      data.paths.edges.forEach(function (e) {
        var p = byId[e[0]], q = byId[e[1]];
        if (!p || !q) return;
        var w = dist(p, q, ratio);
        adj[p.id].push([q.id, w]);
        adj[q.id].push([p.id, w]);
      });
      // จุดเริ่ม/ปลายทางเชื่อมเข้ากับจุดบนทางเดินที่ใกล้ที่สุด 2 จุด (เดินลัดจากหน้าอาคารถึงทางเดิน)
      adj.__A = []; adj.__B = [];
      byId.__A = a; byId.__B = b;
      nearestNodes(nodes, a, ratio, 2).forEach(function (r) { adj.__A.push([r.n.id, r.d]); adj[r.n.id].push(['__A', r.d]); });
      nearestNodes(nodes, b, ratio, 2).forEach(function (r) { adj.__B.push([r.n.id, r.d]); adj[r.n.id].push(['__B', r.d]); });

      var path = dijkstra(adj, '__A', '__B');
      pts = path ? path.map(function (id) { return byId[id]; }) : [a, b];
      pts = pts.map(function (p) { return { x: p.x, y: p.y }; });
    }

    var len = 0;
    for (var i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i], ratio);
    var wm = num(data.meta.map && data.meta.map.widthMeters);

    return {
      from: fromLoc, to: toLoc, points: pts, length: len,
      meters: wm ? Math.round(len / 100 * wm) : null,
      via: landmarksAlong(idx, pts, [A, B], ratio)
    };
  }

  function nearestNodes(nodes, p, ratio, k) {
    return nodes.map(function (n) { return { n: n, d: dist(n, p, ratio) }; })
      .sort(function (x, y) { return x.d - y.d; })
      .slice(0, k);
  }

  function dijkstra(adj, start, goal) {
    var d = {}, prev = {}, done = {}, keys = Object.keys(adj);
    keys.forEach(function (k) { d[k] = Infinity; });
    d[start] = 0;
    for (;;) {
      var u = null, best = Infinity;
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (!done[k] && d[k] < best) { best = d[k]; u = k; }
      }
      if (u === null) return null;
      if (u === goal) break;
      done[u] = true;
      adj[u].forEach(function (e) {
        var nd = d[u] + e[1];
        if (nd < d[e[0]]) { d[e[0]] = nd; prev[e[0]] = u; }
      });
    }
    var out = [goal];
    while (out[0] !== start) out.unshift(prev[out[0]]);
    return out;
  }

  /** อาคาร/จุดสังเกตที่เส้นทางเดินผ่าน (ไว้บอก "ผ่าน ...") */
  function landmarksAlong(idx, pts, exclude, ratio) {
    var seen = new Set(exclude.map(function (l) { return l.id; })), out = [];
    var big = { building: 1, department: 1, workshop: 1, sports: 1 };
    pts.forEach(function (p, i) {
      if (i === 0 || i === pts.length - 1) return;
      var best = null, bd = 7;
      idx.pinned().forEach(function (l) {
        if (!big[l.type] || seen.has(l.id)) return;
        var d = dist(p, l.position, ratio);
        if (d < bd) { bd = d; best = l; }
      });
      if (best) { seen.add(best.id); out.push(best); }
    });
    return out.slice(0, 4);
  }

  // ─────────────────────────────────────────── validation
  /** ตรวจข้อมูล — คืน [{level:'error'|'warn', id, msg}] (shapeIds = รหัส data-shape ที่มีในแผนผัง ถ้ารู้) */
  function validate(data, shapeIds) {
    var out = [], ids = new Map(), cats = new Set(data.categories.map(function (c) { return c.id; }));
    function err(id, msg) { out.push({ level: 'error', id: id, msg: msg }); }
    function warn(id, msg) { out.push({ level: 'warn', id: id, msg: msg }); }

    var catIds = new Set();
    data.categories.forEach(function (c) {
      if (!c.id) err('', 'มีประเภทที่ไม่มีรหัส (id)');
      else if (catIds.has(c.id)) err('', 'รหัสประเภทซ้ำ: ' + c.id);
      catIds.add(c.id);
    });

    data.locations.forEach(function (l, i) {
      var label = l.name || l.id || ('รายการที่ ' + (i + 1));
      if (!l.id) err('', label + ': ไม่มีรหัส (id)');
      else if (!ID_RE.test(l.id)) err(l.id, label + ': รหัสใช้ได้เฉพาะ a-z 0-9 และ - (ขึ้นต้นด้วยตัวอักษร/ตัวเลข)');
      else if (ids.has(l.id)) err(l.id, 'รหัสซ้ำ "' + l.id + '" (' + ids.get(l.id) + ' และ ' + label + ')');
      if (l.id) ids.set(l.id, label);
      if (!l.name) err(l.id, (l.id || 'รายการที่ ' + (i + 1)) + ': ไม่มีชื่อ');
      if (!cats.has(l.type)) err(l.id, label + ': ไม่พบประเภท "' + (l.type || '') + '"');
      if (!l.position && !l.within) err(l.id, label + ': ไม่มีตำแหน่งบนแผนผัง และไม่ได้ระบุว่าอยู่ในอาคารใด');
      if (l.position && (l.position.x < 0 || l.position.x > 100 || l.position.y < 0 || l.position.y > 100)) {
        err(l.id, label + ': ตำแหน่งอยู่นอกแผนผัง (ต้องอยู่ระหว่าง 0–100)');
      }
      if (l.image && !safeUrl(l.image)) warn(l.id, label + ': ที่อยู่รูปภาพไม่ปลอดภัย จะไม่แสดง');
      if (l.link && !safeUrl(l.link)) warn(l.id, label + ': ลิงก์ไม่ปลอดภัย จะไม่แสดง');
      if (shapeIds && Array.isArray(l.shape)) {
        l.shape.forEach(function (s) { if (!shapeIds.has(s)) warn(l.id, label + ': ไม่พบรูปอาคาร "' + s + '" ในแผนผัง'); });
      }
    });

    data.locations.forEach(function (l) {
      if (!l.within) return;
      if (!ids.has(l.within)) { err(l.id, l.name + ': อ้างถึงอาคาร "' + l.within + '" ที่ไม่มีอยู่'); return; }
      var cur = l, hops = 0;
      while (cur && cur.within && hops < 8) { cur = findById(data, cur.within); hops++; if (cur === l) break; }
      if (cur === l || hops >= 8) err(l.id, l.name + ': อยู่ในอาคารวนกันเอง (A อยู่ใน B, B อยู่ใน A)');
    });

    var nodeIds = new Set(data.paths.nodes.map(function (n) { return n.id; }));
    data.paths.edges.forEach(function (e) {
      if (!nodeIds.has(e[0]) || !nodeIds.has(e[1])) warn('', 'เส้นทางเดินอ้างถึงจุดที่ไม่มีอยู่: ' + e.join('–'));
    });
    if (data.meta.routeStart && !ids.has(data.meta.routeStart)) warn('', 'จุดเริ่มต้นเส้นทาง "' + data.meta.routeStart + '" ไม่มีอยู่');
    return out;
  }

  function findById(data, id) {
    for (var i = 0; i < data.locations.length; i++) if (data.locations[i].id === id) return data.locations[i];
    return null;
  }

  // ─────────────────────────────────────────── misc helpers
  /** อนุญาตเฉพาะ path ภายในเว็บ หรือ http(s)/tel/mailto — กัน javascript: และ data: */
  function safeUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (/^(https?:|tel:|mailto:)/i.test(u)) return u;
    if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/i.test(u)) return u;   // ภาพที่นำเข้าในหน้าจัดการ (ยังไม่อัปโหลด)
    if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.indexOf('//') === 0) return '';
    return u;
  }

  function mapsUrl(data, loc) {
    var g = (loc && loc.geo && num(loc.geo.lat) !== null) ? loc.geo : data.meta.campus.geo;
    if (g && num(g.lat) !== null && num(g.lng) !== null) {
      return 'https://www.google.com/maps/dir/?api=1&destination=' + num(g.lat) + ',' + num(g.lng);
    }
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(data.meta.campus.mapsQuery || data.meta.campus.name || data.meta.title);
  }

  function telHref(phone) {
    var first = String(phone || '').split(/[,/]| ต่อ /)[0];
    var digits = first.replace(/[^\d+]/g, '');
    return digits.length >= 3 ? 'tel:' + digits : '';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  CM.data = {
    load: load, normalize: normalize, createIndex: createIndex, search: search, route: route,
    validate: validate, norm: norm, setMapRatio: setMapRatio, safeUrl: safeUrl, mapsUrl: mapsUrl, telHref: telHref, esc: esc,
    ID_RE: ID_RE, DEFAULT_CATEGORY: DEFAULT_CATEGORY
  };
})(window.CM = window.CM || {});

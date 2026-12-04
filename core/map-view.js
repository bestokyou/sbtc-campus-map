/*!
 * Campus Map — MapView
 * เครื่องมือแสดงแผนผัง: ซูม / เลื่อน / pinch / ล้อเมาส์ / แรงเฉื่อย / หมุด / เส้นทาง
 * ไม่รู้จักข้อมูลสถานที่ — รับแค่ "จุด" ที่มีพิกัดเป็น % ของแผนผัง จึงเปลี่ยนแผนผังได้โดยไม่แตะโค้ดส่วนอื่น
 *
 *   viewport (.cm-viewport)            ← รับ gesture ทั้งหมด
 *   ├─ stage (.cm-stage)               ← ขนาดจริงของแผนผัง, เลื่อน/ย่อขยายด้วย CSS transform
 *   │   ├─ map (svg inline หรือ <img>)
 *   │   ├─ reference (<img> ภาพต้นฉบับซ้อน — หน้าแก้ไขเท่านั้น)
 *   │   └─ overlay <svg>               ← เส้นทาง (หน่วยเดียวกับแผนผัง)
 *   └─ layers (.cm-layer)              ← หมุด HTML ขนาดคงที่บนจอ วางตำแหน่งด้วย JS ทุกเฟรม
 */
(function (CM) {
  'use strict';

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function MapView(viewport, opts) {
    this.opts = Object.assign({
      maxZoom: 7,            // เท่าของขนาดพอดีจอ
      minZoom: 0.8,
      onBackgroundClick: null, // ({x, y, shape, event})
      onViewChange: null,
      padding: function () { return { top: 0, right: 0, bottom: 0, left: 0 }; }
    }, opts || {});

    this.vp = viewport;
    this.vp.classList.add('cm-viewport');
    if (!this.vp.hasAttribute('tabindex')) this.vp.tabIndex = 0;

    this.stage = el('div', 'cm-stage');
    this.mapHost = el('div', 'cm-map');
    this.overlay = document.createElementNS(SVG_NS, 'svg');
    this.overlay.setAttribute('class', 'cm-overlay');
    this.overlay.setAttribute('aria-hidden', 'true');
    this.stage.appendChild(this.mapHost);
    this.stage.appendChild(this.overlay);
    this.vp.appendChild(this.stage);

    this.W = 1000; this.H = 1000;          // ขนาดแผนผัง (หน่วยของ viewBox / pixel ของภาพ)
    this.s = 1; this.tx = 0; this.ty = 0;  // สถานะกล้อง
    this.fit = 1;
    this.layers = {};
    this.pointers = new Map();
    this._raf = 0;
    this._anim = null;
    this._ready = false;

    this._bind();
  }

  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }

  // ───────────────────────────────────── loading
  /** โหลดแผนผัง: .svg → ฝังเป็น inline (ไฮไลต์รูปอาคารได้), อย่างอื่น → <img> */
  MapView.prototype.load = function (src) {
    var self = this;
    var isSvg = /\.svg(\?|#|$)/i.test(src) || /^data:image\/svg\+xml/i.test(src);
    self.mapHost.innerHTML = '';
    self._ready = false;

    var p = isSvg ? fetch(src, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('โหลดแผนผัง ' + src + ' ไม่สำเร็จ (HTTP ' + r.status + ')');
      return r.text();
    }).then(function (text) {
      var doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      var svg = doc.documentElement;
      if (!svg || svg.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('ไฟล์แผนผัง SVG ไม่ถูกต้อง');
      sanitizeSvg(svg);
      var vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
      var w = vb.length === 4 ? vb[2] : parseFloat(svg.getAttribute('width'));
      var h = vb.length === 4 ? vb[3] : parseFloat(svg.getAttribute('height'));
      if (!(w > 0 && h > 0)) throw new Error('แผนผัง SVG ต้องมี viewBox');
      if (vb.length !== 4) svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      svg.setAttribute('width', '100%');
      svg.setAttribute('height', '100%');
      svg.setAttribute('preserveAspectRatio', 'none');
      self.mapHost.appendChild(document.importNode(svg, true));
      return { w: w, h: h };
    }) : new Promise(function (resolve, reject) {
      var img = new Image();
      img.alt = '';
      img.draggable = false;
      img.onload = function () { self.mapHost.appendChild(img); resolve({ w: img.naturalWidth, h: img.naturalHeight }); };
      img.onerror = function () { reject(new Error('โหลดภาพแผนผัง ' + src + ' ไม่สำเร็จ')); };
      img.src = src;
    });

    return p.then(function (size) {
      self.W = size.w; self.H = size.h;
      self.stage.style.width = self.W + 'px';
      self.stage.style.height = self.H + 'px';
      self.overlay.setAttribute('viewBox', '0 0 ' + self.W + ' ' + self.H);
      self._ready = true;
      self._measure();
      self.fitAll(false);
      return size;
    });
  };

  /** ตัด script / event handler / ลิงก์ภายนอกออกจาก SVG ก่อนฝังลงหน้าเว็บ */
  function sanitizeSvg(root) {
    root.querySelectorAll('script, foreignObject, iframe, object, embed').forEach(function (n) { n.remove(); });
    [root].concat([].slice.call(root.querySelectorAll('*'))).forEach(function (n) {
      [].slice.call(n.attributes).forEach(function (a) {
        var name = a.name.toLowerCase(), v = a.value.trim().toLowerCase();
        if (name.indexOf('on') === 0) n.removeAttribute(a.name);
        else if ((name === 'href' || name === 'xlink:href') && !(v.charAt(0) === '#' || v.indexOf('data:image/') === 0)) n.removeAttribute(a.name);
      });
    });
  }

  MapView.prototype.shapeIds = function () {
    var set = new Set();
    this.mapHost.querySelectorAll('[data-shape]').forEach(function (n) { set.add(n.getAttribute('data-shape')); });
    return set;
  };

  /** ภาพต้นฉบับซ้อน (ใช้ตอนวางหมุดในหน้าแก้ไข) */
  MapView.prototype.setReference = function (src, opacity) {
    if (!this.refImg) {
      this.refImg = el('img', 'cm-reference');
      this.refImg.alt = '';
      this.refImg.draggable = false;
      this.stage.insertBefore(this.refImg, this.overlay);
    }
    if (src && this.refImg.getAttribute('src') !== src) this.refImg.src = src;
    this.refImg.style.opacity = opacity || 0;
    this.refImg.hidden = !opacity;
  };

  // ───────────────────────────────────── camera
  MapView.prototype._measure = function () {
    var r = this.vp.getBoundingClientRect();
    this.vw = r.width; this.vh = r.height;
    var pad = this.opts.padding();
    var aw = Math.max(80, this.vw - pad.left - pad.right), ah = Math.max(80, this.vh - pad.top - pad.bottom);
    this.fit = Math.min(aw / this.W, ah / this.H) * 0.96;
  };

  MapView.prototype.zoomLevel = function () { return this.s / this.fit; };

  MapView.prototype._clamp = function () {
    var minS = this.fit * this.opts.minZoom, maxS = this.fit * this.opts.maxZoom;
    this.s = Math.min(maxS, Math.max(minS, this.s));
    // ให้แผนผังเลื่อนออกนอกจอได้ไม่เกินครึ่งจอ — ไม่หลุดหายไปทั้งแผ่น
    var mw = this.W * this.s, mh = this.H * this.s;
    this.tx = Math.min(this.vw / 2, Math.max(this.vw / 2 - mw, this.tx));
    this.ty = Math.min(this.vh / 2, Math.max(this.vh / 2 - mh, this.ty));
  };

  /** ย้ายกล้องให้จุด (x%, y%) มาอยู่กลางพื้นที่ที่มองเห็น (หักขอบที่ panel บังออก) */
  MapView.prototype._target = function (x, y, s) {
    var pad = this.opts.padding();
    var cx = pad.left + (this.vw - pad.left - pad.right) / 2;
    var cy = pad.top + (this.vh - pad.top - pad.bottom) / 2;
    return { s: s, tx: cx - x / 100 * this.W * s, ty: cy - y / 100 * this.H * s };
  };

  MapView.prototype.fitAll = function (animate) {
    this._measure();
    this.animateTo(this._target(50, 50, this.fit), animate);
  };

  /** บินไปที่จุด (x%, y%) — zoom = เท่าของขนาดพอดีจอ (ไม่ใส่ = ใช้อย่างน้อย 2.2 เท่า) */
  MapView.prototype.flyTo = function (x, y, zoom, animate) {
    var s = this.fit * (zoom || Math.max(2.2, this.zoomLevel()));
    this.animateTo(this._target(x, y, s), animate !== false);
  };

  /** ย่อ/ขยายให้เห็นทุกจุดใน points ([{x,y}] หน่วย %) */
  MapView.prototype.fitPoints = function (points, animate) {
    if (!points.length) return;
    var xs = points.map(function (p) { return p.x; }), ys = points.map(function (p) { return p.y; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var pad = this.opts.padding();
    var aw = this.vw - pad.left - pad.right - 160, ah = this.vh - pad.top - pad.bottom - 220;
    var bw = Math.max(4, x1 - x0) / 100 * this.W, bh = Math.max(4, y1 - y0) / 100 * this.H;
    var s = Math.min(aw / bw, ah / bh, this.fit * 3.2);
    this.animateTo(this._target((x0 + x1) / 2, (y0 + y1) / 2, Math.max(s, this.fit)), animate !== false);
  };

  MapView.prototype.zoomBy = function (factor, clientX, clientY, animate) {
    var r = this.vp.getBoundingClientRect();
    var px = clientX === undefined ? this.vw / 2 : clientX - r.left;
    var py = clientY === undefined ? this.vh / 2 : clientY - r.top;
    var minS = this.fit * this.opts.minZoom, maxS = this.fit * this.opts.maxZoom;
    var base = this._anim ? this._anim.to : { s: this.s, tx: this.tx, ty: this.ty };
    var s = Math.min(maxS, Math.max(minS, base.s * factor));
    var k = s / base.s;
    var to = { s: s, tx: px - (px - base.tx) * k, ty: py - (py - base.ty) * k };
    this.animateTo(to, animate);
  };

  MapView.prototype.panBy = function (dx, dy, animate) {
    this.animateTo({ s: this.s, tx: this.tx + dx, ty: this.ty + dy }, animate);
  };

  MapView.prototype.animateTo = function (to, animate) {
    var self = this;
    self._stopInertia();
    if (!animate || reduceMotion) {
      self._anim = null;
      self.s = to.s; self.tx = to.tx; self.ty = to.ty;
      self._clamp();
      self._schedule();
      return;
    }
    var from = { s: self.s, tx: self.tx, ty: self.ty }, t0 = performance.now(), dur = 520;
    self._anim = { to: to };
    self._moving(true);
    var step = function (now) {
      if (!self._anim || self._anim.to !== to) return;
      var t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
      // ย่อขยายแบบ log-scale ให้ความเร็วซูมดูสม่ำเสมอ
      self.s = Math.exp(Math.log(from.s) + (Math.log(to.s) - Math.log(from.s)) * e);
      var k = (self.s - from.s) / ((to.s - from.s) || 1);
      if (Math.abs(to.s - from.s) < 1e-6) k = e;
      self.tx = from.tx + (to.tx - from.tx) * k;
      self.ty = from.ty + (to.ty - from.ty) * k;
      self._render();
      if (t < 1) requestAnimationFrame(step);
      else { self._anim = null; self._clamp(); self._render(); self._moving(false); }
    };
    requestAnimationFrame(step);
  };

  // ───────────────────────────────────── rendering
  MapView.prototype._schedule = function () {
    var self = this;
    if (self._raf) return;
    self._raf = requestAnimationFrame(function () { self._raf = 0; self._render(); });
  };

  MapView.prototype._render = function () {
    var s = this.s, tx = this.tx, ty = this.ty;
    this.stage.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0) scale(' + s + ')';
    this.stage.style.setProperty('--k', (1 / s).toFixed(5));
    var W = this.W * s / 100, H = this.H * s / 100;
    // ตารางพื้นหลัง (map.css) เลื่อน/ซูมไปกับแผนผัง: 1 ช่อง = 1/40 ของความกว้างแผนผัง, เส้นหนาทุก 5 ช่อง
    var vs = this.vp.style, cell = this.W * s / 40;
    vs.setProperty('--cm-grid', cell.toFixed(2) + 'px');
    vs.setProperty('--cm-grid-x', tx.toFixed(1) + 'px');
    vs.setProperty('--cm-grid-y', ty.toFixed(1) + 'px');
    for (var name in this.layers) {
      this.layers[name].items.forEach(function (it) {
        it.el.style.transform = 'translate3d(' + (tx + it.x * W).toFixed(1) + 'px,' + (ty + it.y * H).toFixed(1) + 'px,0)';
      });
    }
    var z = s / this.fit;
    var level = z < 1.6 ? 1 : z < 3 ? 2 : 3;
    if (this._level !== level) { this._level = level; this.vp.setAttribute('data-zoom', level); }
    // แผนผังเล็กบนจอ (เช่นมือถือตอนเห็นทั้งวิทยาลัย) → หมุดย่อเป็นจุดสี ไม่ทับกันจนอ่านไม่ออก
    var compact = this.W * s < 640;
    if (this._compact !== compact) { this._compact = compact; this.vp.toggleAttribute('data-compact', compact); }
    if (this.opts.onViewChange) this.opts.onViewChange(this);
  };

  MapView.prototype._moving = function (on) {
    var self = this;
    clearTimeout(self._movingT);
    if (on) self.vp.classList.add('is-moving');
    else self._movingT = setTimeout(function () { self.vp.classList.remove('is-moving'); }, 120);
  };

  // ───────────────────────────────────── layers (หมุด HTML)
  /** ชั้นหมุด: layer.set(id, element, x, y) / move / remove / clear — ขนาดบนจอคงที่ทุกระดับซูม */
  MapView.prototype.layer = function (name) {
    if (this.layers[name]) return this.layers[name];
    var self = this, host = el('div', 'cm-layer cm-layer-' + name), items = new Map();
    this.vp.appendChild(host);
    var api = {
      el: host, items: items,
      set: function (id, node, x, y) {
        var old = items.get(id);
        if (old && old.el !== node) old.el.remove();
        if (node.parentNode !== host) host.appendChild(node);
        items.set(id, { el: node, x: x, y: y });
        self._schedule();
        return node;
      },
      move: function (id, x, y) { var it = items.get(id); if (it) { it.x = x; it.y = y; self._schedule(); } },
      get: function (id) { var it = items.get(id); return it ? it.el : null; },
      remove: function (id) { var it = items.get(id); if (it) { it.el.remove(); items.delete(id); } },
      clear: function () { items.forEach(function (it) { it.el.remove(); }); items.clear(); }
    };
    this.layers[name] = api;
    return api;
  };

  // ───────────────────────────────────── overlay helpers (เส้นทาง)
  MapView.prototype.px = function (p) { return [p.x / 100 * this.W, p.y / 100 * this.H]; };

  /** แปลงตำแหน่งบนจอ → พิกัด % ของแผนผัง */
  MapView.prototype.toMap = function (clientX, clientY) {
    var r = this.vp.getBoundingClientRect();
    return {
      x: (clientX - r.left - this.tx) / (this.W * this.s) * 100,
      y: (clientY - r.top - this.ty) / (this.H * this.s) * 100
    };
  };

  MapView.prototype.drawRoute = function (points) {
    this.clearRoute();
    if (!points || points.length < 2) return;
    var self = this;
    var d = points.map(function (p, i) { var q = self.px(p); return (i ? 'L' : 'M') + q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' ');
    var g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'cm-route');
    g.innerHTML = '<path class="cm-route-casing" d="' + d + '"/><path class="cm-route-line" d="' + d + '"/><path class="cm-route-flow" d="' + d + '"/>';
    var a = self.px(points[0]);
    var start = document.createElementNS(SVG_NS, 'circle');
    start.setAttribute('class', 'cm-route-start');
    start.setAttribute('cx', a[0]); start.setAttribute('cy', a[1]);
    g.appendChild(start);
    this.overlay.appendChild(g);
    this._route = g;
  };

  MapView.prototype.clearRoute = function () {
    if (this._route) { this._route.remove(); this._route = null; }
  };

  MapView.prototype.highlightShapes = function (ids) {
    this.mapHost.querySelectorAll('[data-shape].is-active').forEach(function (n) { n.classList.remove('is-active'); });
    var host = this.mapHost;
    (ids || []).forEach(function (id) {
      host.querySelectorAll('[data-shape="' + CSS.escape(id) + '"]').forEach(function (n) { n.classList.add('is-active'); });
    });
  };

  // ───────────────────────────────────── input
  MapView.prototype._bind = function () {
    var self = this, vp = this.vp;
    var drag = null;          // {x, y, tx, ty, moved, t, vx, vy}
    var pinch = null;         // {d, s, cx, cy, tx, ty}
    var suppressClick = false;

    function center() {
      var pts = Array.from(self.pointers.values());
      return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2, d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) };
    }

    vp.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (e.target.closest('[data-nopan]')) return;        // หมุดที่ลากได้ / ปุ่มบนแผนผัง จัดการเอง
      // การลากด้วยนิ้วไม่มี click ตามมา — ล้างค่าที่ค้างจากครั้งก่อน ไม่ให้กินการแตะครั้งใหม่
      if (self.pointers.size === 0) suppressClick = false;
      self._stopInertia();
      if (self._anim) { self._anim = null; self._moving(false); }
      self.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (self.pointers.size === 1) {
        drag = { x: e.clientX, y: e.clientY, tx: self.tx, ty: self.ty, moved: false, lx: e.clientX, ly: e.clientY, lt: performance.now(), vx: 0, vy: 0, id: e.pointerId };
      } else if (self.pointers.size === 2) {
        var c = center();
        pinch = { d: c.d || 1, s: self.s, cx: c.x, cy: c.y, tx: self.tx, ty: self.ty };
        drag = null;
        capture(e.pointerId);
        self.pointers.forEach(function (_, id) { capture(id); });
      }
    });

    function capture(id) { try { vp.setPointerCapture(id); } catch (err) { /* pointer อาจหายไปแล้ว */ } }

    vp.addEventListener('pointermove', function (e) {
      if (!self.pointers.has(e.pointerId)) return;
      self.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && self.pointers.size >= 2) {
        var c = center(), r = vp.getBoundingClientRect();
        var minS = self.fit * self.opts.minZoom, maxS = self.fit * self.opts.maxZoom;
        var s = Math.min(maxS, Math.max(minS, pinch.s * c.d / pinch.d));
        var k = s / pinch.s;
        // จุดใต้นิ้วตอนเริ่ม pinch ตามนิ้วไปด้วย (ซูม + เลื่อนพร้อมกัน)
        self.s = s;
        self.tx = (c.x - r.left) - ((pinch.cx - r.left) - pinch.tx) * k;
        self.ty = (c.y - r.top) - ((pinch.cy - r.top) - pinch.ty) * k;
        self._clamp();
        self._moving(true);
        self._schedule();
        suppressClick = true;
        return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      if (!drag.moved) { drag.moved = true; capture(e.pointerId); vp.classList.add('is-dragging'); self._moving(true); }
      var now = performance.now(), dt = Math.max(1, now - drag.lt);
      drag.vx = 0.8 * ((e.clientX - drag.lx) / dt) + 0.2 * drag.vx;
      drag.vy = 0.8 * ((e.clientY - drag.ly) / dt) + 0.2 * drag.vy;
      drag.lx = e.clientX; drag.ly = e.clientY; drag.lt = now;
      self.tx = drag.tx + dx; self.ty = drag.ty + dy;
      self._clamp();
      self._schedule();
    });

    function end(e) {
      if (!self.pointers.has(e.pointerId)) return;
      self.pointers.delete(e.pointerId);
      if (pinch) {
        if (self.pointers.size < 2) {
          pinch = null;
          // นิ้วที่เหลือเลื่อนต่อได้ทันที
          var rest = Array.from(self.pointers.entries())[0];
          drag = rest ? { x: rest[1].x, y: rest[1].y, tx: self.tx, ty: self.ty, moved: true, lx: rest[1].x, ly: rest[1].y, lt: performance.now(), vx: 0, vy: 0, id: rest[0] } : null;
          if (!rest) self._moving(false);
        }
        return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      var d = drag; drag = null;
      vp.classList.remove('is-dragging');
      if (d.moved) {
        suppressClick = true;
        if (e.type === 'pointerup' && performance.now() - d.lt < 80) self._inertia(d.vx, d.vy);
        else self._moving(false);
        return;
      }
      if (e.type !== 'pointerup') return;
      if (e.target.closest('button, a, input, select, textarea, label')) return;
      if (self.opts.onBackgroundClick) {
        var shapeEl = e.target.closest && e.target.closest('[data-shape]');
        var p = self.toMap(e.clientX, e.clientY);
        self.opts.onBackgroundClick({ x: p.x, y: p.y, shape: shapeEl ? shapeEl.getAttribute('data-shape') : null, event: e });
      }
    }
    vp.addEventListener('pointerup', end);
    vp.addEventListener('pointercancel', end);

    // หลังลาก ไม่ให้ click ไปโดนหมุดที่เมาส์ปล่อยทับ
    vp.addEventListener('click', function (e) {
      if (suppressClick) { suppressClick = false; e.stopPropagation(); e.preventDefault(); }
    }, true);

    vp.addEventListener('wheel', function (e) {
      e.preventDefault();
      var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      if (e.ctrlKey) dy *= 3;            // pinch บน trackpad มาเป็น ctrl+wheel ค่าเล็ก
      dy = Math.max(-120, Math.min(120, dy));
      self.zoomBy(Math.exp(-dy * 0.0022), e.clientX, e.clientY, false);
      self._moving(true); self._moving(false);
    }, { passive: false });

    vp.addEventListener('dblclick', function (e) {
      if (e.target.closest('button, a, [data-nopan]')) return;
      self.zoomBy(e.shiftKey ? 0.5 : 2, e.clientX, e.clientY, true);
    });

    vp.addEventListener('keydown', function (e) {
      if (e.target !== vp) return;
      var step = e.shiftKey ? 200 : 70, k = e.key;
      if (k === '+' || k === '=') self.zoomBy(1.5, undefined, undefined, true);
      else if (k === '-' || k === '_') self.zoomBy(1 / 1.5, undefined, undefined, true);
      else if (k === '0') self.fitAll(true);
      else if (k === 'ArrowLeft') self.panBy(step, 0, true);
      else if (k === 'ArrowRight') self.panBy(-step, 0, true);
      else if (k === 'ArrowUp') self.panBy(0, step, true);
      else if (k === 'ArrowDown') self.panBy(0, -step, true);
      else return;
      e.preventDefault();
    });

    // ขนาดจอเปลี่ยน → คงจุดกึ่งกลางเดิมไว้
    if (window.ResizeObserver) {
      new ResizeObserver(function () {
        if (!self._ready) return;
        var cx = (self.vw / 2 - self.tx) / (self.W * self.s) * 100, cy = (self.vh / 2 - self.ty) / (self.H * self.s) * 100;
        var z = self.zoomLevel();
        self._measure();
        if (!self.vw || !self.vh) return;
        self.s = self.fit * z;
        self.tx = self.vw / 2 - cx / 100 * self.W * self.s;
        self.ty = self.vh / 2 - cy / 100 * self.H * self.s;
        self._clamp();
        self._render();
      }).observe(vp);
    }
  };

  MapView.prototype._inertia = function (vx, vy) {
    var self = this, last = performance.now();
    if (reduceMotion || Math.hypot(vx, vy) < 0.15) { self._moving(false); return; }
    var step = function (now) {
      if (!self._inertiaOn) return;
      var dt = Math.min(40, now - last); last = now;
      self.tx += vx * dt; self.ty += vy * dt;
      var decay = Math.pow(0.994, dt);
      vx *= decay; vy *= decay;
      self._clamp();
      self._render();
      if (Math.hypot(vx, vy) > 0.02) requestAnimationFrame(step);
      else { self._inertiaOn = false; self._moving(false); }
    };
    self._inertiaOn = true;
    requestAnimationFrame(step);
  };

  MapView.prototype._stopInertia = function () { this._inertiaOn = false; };

  CM.MapView = MapView;
})(window.CM = window.CM || {});

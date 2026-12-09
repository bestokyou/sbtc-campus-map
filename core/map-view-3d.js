/*!
 * Campus Map — MapView3D
 * แผนผังแบบโมเดล 3 มิติ (GLB) — ใช้แทน MapView ได้ทันที เพราะมีเมธอดชุดเดียวกัน
 * (load / layer / flyTo / fitPoints / fitAll / zoomBy / zoomLevel / drawRoute / clearRoute / highlightShapes)
 * หมุดยังใช้พิกัด % ของภาพแผนผัง 2 มิติเหมือนเดิม — แปลงเป็นจุดบนโมเดลด้วย meta.map3d ใน locations.json:
 *   จุดบนเส้นมอง(u, v, h) = origin + u·U + v·V + h·up    (u, v = 0–1 ของภาพแผนผัง, h = ความสูงเป็นเมตร)
 * แล้วยิงเส้นจากฟ้าลงตามเส้นมองนั้น ชนหลังคา/พื้นจุดแรก = ตำแหน่งหมุด — แอดมินวางหมุดบนภาพ 2 มิติที่เดียว ขึ้นใน 3 มิติเอง
 *
 * three.js โหลดจาก CDN เฉพาะตอนผู้ใช้เปิดโหมด 3 มิติ (import map อยู่ใน index.html) — โหมด 2 มิติไม่ต้องโหลดอะไรเพิ่ม
 */
(function (CM) {
  'use strict';

  var DRACO = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';
  // วัตถุที่ไม่ใช้เป็นที่วางหมุด/คลิกเลือก (ต้นไม้ รถ ตาข่าย) — ชื่อมาจากชื่อวัตถุใน Blender
  var SKIP = /^(Tree|Shrub|Palm|Bush|Flower|Moto|Motorcycle|Futsal_Net|Car_)/i;
  // พื้น ถนน น้ำ — เส้นทางเดินวางบนพวกนี้, และคลิกโดนแล้วไม่นับว่าเลือกอาคาร
  var GROUND = /^(Map_Base|WebMap_|Road|River|Canal|Embankment|Sidewalk|Lot_|Ground|Lawn|Grass|RoadEdge|Walkway|Parking)/i;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** เบราว์เซอร์รองรับ WebGL ไหม (เช็กก่อนแสดงปุ่ม 3D) */
  MapView3D.supported = function () {
    try {
      var c = document.createElement('canvas');
      return !!(window.WebGL2RenderingContext && c.getContext('webgl2')) || !!c.getContext('webgl');
    } catch (e) { return false; }
  };

  function MapView3D(viewport, opts) {
    this.opts = Object.assign({
      model: null,               // meta.map3d จาก locations.json
      maxZoom: 7, minZoom: 0.6,
      onBackgroundClick: null, onViewChange: null, onProgress: null,
      padding: function () { return { top: 0, right: 0, bottom: 0, left: 0 }; }
    }, opts || {});
    this.vp = viewport;
    this.vp.classList.add('cm-viewport', 'cm-viewport-3d');
    if (!this.vp.hasAttribute('tabindex')) this.vp.tabIndex = 0;
    this.W = 1000; this.H = 1000;             // ไม่ได้ใช้ในโหมด 3 มิติ — มีไว้ให้ส่วนที่อ่านค่านี้ไม่พัง
    this.s = 1;
    this.layers = {};
    this.active = false;
    this._ready = false;
    this._dirty = true;
    this._anchors = new Map();                // "x,y" → {p: Vector3, obj}
    this._hl = [];
  }

  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  function v3(T, a) { return new T.Vector3(a[0], a[1], a[2]); }

  // ───────────────────────────────────── loading
  MapView3D.prototype.load = function (src) {
    var self = this, m = this.opts.model || {};
    src = src || m.src;
    if (!src) return Promise.reject(new Error('ยังไม่ได้ตั้งค่าไฟล์โมเดล 3 มิติ (meta.map3d.src)'));
    if (!(m.origin && m.u && m.v && m.up)) return Promise.reject(new Error('ข้อมูลการวางหมุดบนโมเดล 3 มิติ (meta.map3d) ไม่ครบ'));
    return Promise.all([
      import('three'),
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/loaders/DRACOLoader.js'),
      import('three/addons/controls/MapControls.js'),
      import('three/addons/environments/RoomEnvironment.js')
    ]).catch(function () {
      throw new Error('โหลดเครื่องมือแสดงผล 3 มิติไม่สำเร็จ — ตรวจการเชื่อมต่ออินเทอร์เน็ต');
    }).then(function (mods) {
      var T = self.T = mods[0];
      self._setup(T, mods[3].MapControls, mods[4].RoomEnvironment);
      var draco = new mods[2].DRACOLoader().setDecoderPath(DRACO);
      var loader = new mods[1].GLTFLoader().setDRACOLoader(draco);
      return new Promise(function (resolve, reject) {
        loader.load(src, resolve, function (e) {
          if (self.opts.onProgress && e.total) self.opts.onProgress(e.loaded / e.total);
        }, function () { reject(new Error('โหลดโมเดล 3 มิติ ' + src + ' ไม่สำเร็จ')); });
      });
    }).then(function (gltf) {
      self._addModel(gltf.scene);
      self._ready = true;
      self.fitAll(false);
      self.setActive(true);
      return { w: self.W, h: self.H };
    });
  };

  MapView3D.prototype._setup = function (T, MapControls, RoomEnvironment) {
    var self = this, m = this.opts.model;
    this.M = {                                 // ตัวแปลงพิกัดภาพ 2 มิติ → เส้นมองในโมเดล
      o: v3(T, m.origin), u: v3(T, m.u), v: v3(T, m.v), up: v3(T, m.up)
    };
    this.M.down = this.M.up.clone().normalize().negate();

    var r = this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', logarithmicDepthBuffer: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;            // ฉากอยู่นิ่ง — คำนวณเงาครั้งเดียว
    r.toneMapping = T.NeutralToneMapping;
    r.domElement.className = 'cm-canvas';
    this.vp.appendChild(r.domElement);

    this.scene = new T.Scene();
    var pmrem = new T.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.scene.add(new T.HemisphereLight(0xf4f7ff, 0x7d8a6a, 1.25));
    var sun = this.sun = new T.DirectionalLight(0xfff4e2, 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.9;
    this.scene.add(sun, sun.target);

    this.camera = new T.PerspectiveCamera(38, 1, 4, 4000);   // near 4 ม. — ค่าน้อยกว่านี้พื้นที่อยู่ระดับใกล้กันกะพริบเป็นลาย (z-fighting) ตอนมองไกล
    var c = this.controls = new MapControls(this.camera, r.domElement);
    c.enableDamping = !reduceMotion;
    c.dampingFactor = 0.09;
    c.screenSpacePanning = false;
    c.zoomToCursor = true;
    c.minPolarAngle = 0.12;
    c.maxPolarAngle = 1.32;                    // ไม่ให้มุดลงใต้พื้น
    c.rotateSpeed = 0.6;
    c.addEventListener('change', function () { self._dirty = true; });
    c.addEventListener('start', function () { self._anim = null; self.vp.classList.add('is-moving'); });
    c.addEventListener('end', function () { self.vp.classList.remove('is-moving'); });

    this.pickables = [];
    this.grounds = [];
    this.routeGroup = new T.Group();
    this.scene.add(this.routeGroup);
    this._bind();
  };

  MapView3D.prototype._addModel = function (root) {
    var T = this.T, self = this;
    root.traverse(function (o) {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (mt) {
        // กระจก (transmission) ต้องเรนเดอร์ฉากซ้ำอีกรอบ — หนักบนมือถือ เปลี่ยนเป็นโปร่งแสงธรรมดา
        if (mt.transmission > 0) { mt.transmission = 0; mt.transparent = true; mt.opacity = Math.min(mt.opacity, 0.55); mt.depthWrite = false; }
      });
      // วัตถุที่มีหลายวัสดุ GLTFLoader แยกเป็น Group ที่มีชื่อวัตถุ + mesh ลูกชื่อตาม mesh data → ใช้ชื่อ/กรอบของ Group
      var host = o.parent && o.parent !== root && o.parent.type === 'Group' ? o.parent : o;
      var name = host.name || o.name || '';
      o.userData.cmName = name;
      o.userData.cmHost = host;
      if (GROUND.test(name)) self.grounds.push(o);
      if (!SKIP.test(name)) self.pickables.push(o);
    });
    this.scene.add(root);
    this.model = root;
    root.updateMatrixWorld(true);

    // กรอบวิทยาลัย: ใช้ลานวิทยาลัย (WebMap_Pad) ถ้ามี ไม่งั้นทั้งโมเดล
    var pad = null;
    root.traverse(function (o) { if (!pad && /^WebMap_Pad/.test(o.name)) pad = o; });
    this.box = new T.Box3().setFromObject(pad || root);
    this.groundY = this.box.max.y;            // ระดับพื้นลานวิทยาลัย
    this.fullBox = new T.Box3().setFromObject(root);
    var size = this.box.getSize(new T.Vector3());
    this.radius = Math.max(size.x, size.z) / 2;

    // ทิศ "ขึ้น" ของภาพ 2 มิติ = ทิศที่กล้องเริ่มต้นหันไป (เปิดมาแล้วหน้าตาคล้ายแผนผังเดิม)
    this.fwd = this.M.v.clone().negate().setY(0).normalize();

    var ctr = this.box.getCenter(new T.Vector3());
    var sunDir = new T.Vector3(-0.45, 1, 0.35).normalize();
    this.sun.position.copy(ctr).addScaledVector(sunDir, 600);
    this.sun.target.position.copy(ctr);
    var sc = this.sun.shadow.camera, ext = Math.max(size.x, size.z) * 0.62;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 50; sc.far = 1400;
    sc.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;

    this.controls.maxDistance = this.radius * 5;
    this.controls.minDistance = 18;
    this._resize();
  };

  // ───────────────────────────────────── พิกัด
  /** จุดบนโมเดลของพิกัด % บนภาพ 2 มิติ (ชนหลังคา/พื้นจุดแรก) — groundOnly: ข้ามอาคาร ใช้กับเส้นทางเดิน */
  MapView3D.prototype.anchor = function (x, y, groundOnly) {
    var key = (groundOnly ? 'g' : 'a') + x + ',' + y;
    var hit = this._anchors.get(key);
    if (hit) return hit;
    var T = this.T, M = this.M, u = x / 100, v = y / 100;
    var top = M.o.clone().addScaledVector(M.u, u).addScaledVector(M.v, v).addScaledVector(M.up, 160);
    var ray = this._ray || (this._ray = new T.Raycaster());
    ray.set(top, M.down);
    ray.far = 2000;
    var h;
    if (groundOnly) {
      // ผิวที่คนเดินจริง (สนามหญ้า ทางเดิน ถนน) = จุดแรกที่ไม่สูงกว่าพื้นลานเกิน 2.5 ม. — ข้ามหลังคา กันสาด ต้นไม้
      var lim = this.groundY + 2.5;
      h = ray.intersectObject(this.model, true).filter(function (x) { return x.point.y <= lim; })[0];
    } else {
      h = ray.intersectObjects(this.pickables, false)[0];
    }
    hit = h ? { p: h.point.clone(), obj: h.object.userData.cmHost || h.object }
      : { p: M.o.clone().addScaledVector(M.u, u).addScaledVector(M.v, v), obj: null };
    this._anchors.set(key, hit);
    return hit;
  };

  // ───────────────────────────────────── กล้อง
  MapView3D.prototype._pad = function () {
    var p = this.opts.padding() || {};
    return { top: p.top || 0, right: p.right || 0, bottom: p.bottom || 0, left: p.left || 0 };
  };

  /** เลื่อนจุดกึ่งกลางภาพไปกลางพื้นที่ที่ไม่ถูกแถบบน/การ์ดบัง (setViewOffset) — หมุนแล้วจุดที่เลือกยังอยู่กลางที่ว่าง */
  MapView3D.prototype._applyPadding = function () {
    if (!this.camera) return;
    var w = this.vw || 1, h = this.vh || 1, p = this._pad();
    var sx = (p.left - p.right) / 2, sy = (p.top - p.bottom) / 2;
    this.camera.setViewOffset(w, h, -sx, -sy, w, h);
    this._dirty = true;
  };

  MapView3D.prototype._resize = function () {
    var r = this.vp.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.vw = r.width; this.vh = r.height;
    this.renderer.setSize(r.width, r.height, false);
    this.camera.aspect = r.width / r.height;
    this.camera.updateProjectionMatrix();
    this._applyPadding();
  };

  /** ระยะกล้องที่เห็นทรงกลมรัศมี rad พอดีพื้นที่ว่าง (ไม่นับส่วนที่การ์ด/แถบบัง) */
  MapView3D.prototype._distFor = function (rad) {
    var p = this._pad(), w = this.vw || 1, h = this.vh || 1;
    var aw = Math.max(80, w - p.left - p.right), ah = Math.max(80, h - p.top - p.bottom);
    var t = Math.tan(this.camera.fov * Math.PI / 360);
    var vHalf = Math.atan(t * ah / h), hHalf = Math.atan(t * (w / h) * aw / w);
    return rad / Math.sin(Math.min(vHalf, hHalf)) * 1.05;
  };

  MapView3D.prototype._fitDist = function () { return this._distFor(this.radius * 0.7); };   // ระยะอ้างอิงของ "ซูม 1 เท่า"

  /** ระยะกล้องที่เห็นกล่อง box ทั้งกล่องในพื้นที่ว่าง เมื่อมองจากทิศ dir — วัดจากมุมกล่องที่ฉายลงจอจริง (จอแนวตั้ง/แนวนอนพอดีทั้งคู่) */
  MapView3D.prototype._boxDist = function (box, ctr, dir) {
    var T = this.T, cam = this.camera.clone(), p = this._pad(), w = this.vw || 1, h = this.vh || 1;
    var fx = Math.max(80, w - p.left - p.right) / w, fy = Math.max(80, h - p.top - p.bottom) / h;
    var pts = [], v = new T.Vector3(), c0 = new T.Vector3();
    for (var i = 0; i < 8; i++) pts.push(new T.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    var d = this._distFor(box.getSize(new T.Vector3()).length() / 2);
    for (var k = 0; k < 5; k++) {
      cam.position.copy(ctr).addScaledVector(dir, d); cam.lookAt(ctr); cam.updateMatrixWorld();
      c0.copy(ctr).project(cam);
      var m = 0.01;
      pts.forEach(function (q) { v.copy(q).project(cam); m = Math.max(m, Math.abs(v.x - c0.x) / fx, Math.abs(v.y - c0.y) / fy); });
      d *= m / 0.94;
    }
    return d;
  };

  MapView3D.prototype.zoomLevel = function () {
    if (!this.camera) return 1;
    return this._fitDist() / this.camera.position.distanceTo(this.controls.target);
  };

  /** ย้ายกล้องไปมอง target ที่ระยะ dist (มุมกล้อง: dir หรือคงมุมเดิม) — มีแอนิเมชัน */
  MapView3D.prototype._goto = function (target, dist, dir, animate) {
    var T = this.T, c = this.controls, cam = this.camera;
    dist = Math.max(c.minDistance, Math.min(c.maxDistance, dist));
    var from = { t: c.target.clone(), p: cam.position.clone() };
    var d = dir ? dir.clone().normalize() : cam.position.clone().sub(c.target).normalize();
    var to = { t: target.clone(), p: target.clone().addScaledVector(d, dist) };
    this._applyPadding();
    if (!animate || reduceMotion) {
      c.target.copy(to.t); cam.position.copy(to.p); c.update();
      this._dirty = true; this._anim = null;
      return;
    }
    // บินแบบโค้ง: ระยะกล้องเปลี่ยนแบบ log ทิศทางหมุนตาม — ไม่วิ่งทะลุอาคาร
    var d0 = from.p.clone().sub(from.t), r0 = d0.length(), r1 = dist;
    var dir0 = d0.normalize(), dir1 = d;
    this._anim = { t0: performance.now(), dur: 750, from: from, to: to, r0: r0, r1: r1, dir0: dir0, dir1: dir1 };
    this._kick();
  };

  MapView3D.prototype._stepAnim = function (now) {
    var a = this._anim, c = this.controls, cam = this.camera;
    var k = Math.min(1, (now - a.t0) / a.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    c.target.lerpVectors(a.from.t, a.to.t, e);
    var r = Math.exp(Math.log(a.r0) + (Math.log(a.r1) - Math.log(a.r0)) * e);
    var dir = a.dir0.clone().lerp(a.dir1, e).normalize();
    cam.position.copy(c.target).addScaledVector(dir, r);
    if (k >= 1) this._anim = null;
    this._dirty = true;
  };

  MapView3D.prototype._defaultDir = function () {
    var el = 50 * Math.PI / 180;               // มุมก้มกล้องเริ่มต้น
    // จอแนวตั้ง (มือถือ): หันตามแนวยาวของวิทยาลัย ให้วิทยาลัยวางตามความสูงจอ ไม่ล้นซ้ายขวา
    var f = (this.vw || 1) / (this.vh || 1) < 0.85 ? this.M.u.clone().setY(0).normalize() : this.fwd;
    return f.clone().multiplyScalar(-Math.cos(el)).setY(Math.sin(el));
  };

  MapView3D.prototype.fitAll = function (animate) {
    if (!this._ready) return;
    var ctr = this.box.getCenter(new this.T.Vector3()), dir = this._defaultDir();
    this._applyPadding();
    this._goto(ctr, this._boxDist(this.box, ctr, dir), dir, animate);
  };

  MapView3D.prototype.flyTo = function (x, y, zoom, animate) {
    if (!this._ready) return;
    var a = this.anchor(x, y);
    var z = Math.max(this.opts.minZoom, Math.min(this.opts.maxZoom, zoom || 2.4));
    this._goto(a.p, this._fitDist() / z, null, animate !== false);
  };

  MapView3D.prototype.fitPoints = function (pts, animate) {
    if (!this._ready || !pts || !pts.length) return;
    var T = this.T, self = this, box = new T.Box3();
    pts.forEach(function (p) { box.expandByPoint(self.anchor(p.x, p.y).p); });
    box.expandByScalar(12);                    // เผื่อขอบ — หมุดไม่ชิดขอบจอ
    var ctr = box.getCenter(new T.Vector3());
    var dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this._applyPadding();
    this._goto(ctr, Math.max(60, this._boxDist(box, ctr, dir)), dir, animate !== false);
  };

  MapView3D.prototype.zoomBy = function (k, cx, cy, animate) {
    if (!this._ready) return;
    var c = this.controls;
    this._goto(c.target, this.camera.position.distanceTo(c.target) / k, null, animate);
  };

  MapView3D.prototype.panBy = function (dx, dy, animate) {
    if (!this._ready) return;
    var T = this.T, c = this.controls, dist = this.camera.position.distanceTo(c.target);
    var right = new T.Vector3().setFromMatrixColumn(this.camera.matrix, 0).setY(0).normalize();
    var fwd = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), right).normalize();
    var k = dist / (this.vh || 800);
    var t = c.target.clone().addScaledVector(right, -dx * k).addScaledVector(fwd, dy * k);
    this._goto(t, dist, null, animate);
  };

  // ───────────────────────────────────── loop / render
  MapView3D.prototype.setActive = function (on) {
    this.active = !!on;
    if (on) { this._resize(); this._dirty = true; this._kick(); }
  };

  MapView3D.prototype._kick = function () {
    var self = this;
    if (self._raf || !self.active) return;
    self._raf = requestAnimationFrame(function loop(now) {
      self._raf = 0;
      if (!self.active) return;
      if (self._anim) self._stepAnim(now);
      var moved = self.controls.update();
      self._clampTarget();
      if (moved || self._dirty) { self._dirty = false; self._render(); }
      self._raf = requestAnimationFrame(loop);
    });
  };

  /** ไม่ให้เลื่อนหลุดไปไกลจากวิทยาลัย */
  MapView3D.prototype._clampTarget = function () {
    if (!this.fullBox) return;
    var t = this.controls.target, b = this.fullBox, cam = this.camera;
    var x = Math.max(b.min.x, Math.min(b.max.x, t.x)), z = Math.max(b.min.z, Math.min(b.max.z, t.z));
    if (x !== t.x || z !== t.z) {
      cam.position.x += x - t.x; cam.position.z += z - t.z;
      t.x = x; t.z = z;
      this._dirty = true;
    }
  };

  MapView3D.prototype._render = function () {
    var T = this.T, cam = this.camera, w = this.vw, h = this.vh;
    this.renderer.render(this.scene, cam);
    var v = this._v || (this._v = new T.Vector3());
    for (var name in this.layers) {
      var self = this;
      this.layers[name].items.forEach(function (it) {
        if (!it.a || it.ax !== it.x || it.ay !== it.y) { it.a = self.anchor(it.x, it.y); it.ax = it.x; it.ay = it.y; }
        v.copy(it.a.p).project(cam);
        var off = v.z > 1 || v.x < -1.3 || v.x > 1.3 || v.y < -1.3 || v.y > 1.3;
        it.el.classList.toggle('is-offscreen', off);
        if (off) return;
        it.el.style.transform = 'translate3d(' + ((v.x + 1) / 2 * w).toFixed(1) + 'px,' + ((1 - v.y) / 2 * h).toFixed(1) + 'px,0)';
        // หมุดที่อยู่ใกล้กล้องทับหมุดที่อยู่ไกล
        it.el.style.zIndex = String(9000 - Math.min(8999, Math.round(cam.position.distanceTo(it.a.p))));
      });
    }
    var z = this.zoomLevel(), level = z < 1.6 ? 1 : z < 3 ? 2 : 3;
    if (this._level !== level) { this._level = level; this.vp.setAttribute('data-zoom', level); }
    var compact = (this.vw || 0) * z < 640;
    if (this._compact !== compact) { this._compact = compact; this.vp.toggleAttribute('data-compact', compact); }
    this.s = Math.round(z * 100) / 100;
    if (this.opts.onViewChange) this.opts.onViewChange(this);
  };

  // ───────────────────────────────────── layers (หมุด HTML ชุดเดียวกับ 2 มิติ)
  MapView3D.prototype.layer = function (name) {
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
        self._dirty = true;
        return node;
      },
      move: function (id, x, y) { var it = items.get(id); if (it) { it.x = x; it.y = y; self._dirty = true; } },
      get: function (id) { var it = items.get(id); return it ? it.el : null; },
      remove: function (id) { var it = items.get(id); if (it) { it.el.remove(); items.delete(id); } },
      clear: function () { items.forEach(function (it) { it.el.remove(); }); items.clear(); }
    };
    this.layers[name] = api;
    return api;
  };

  // ───────────────────────────────────── ไฮไลต์อาคาร
  /** 2 มิติใช้รหัส shape ใน SVG — 3 มิติไม่มี จึงรับแค่ "ล้าง" แล้วใช้ highlightAt() แทน */
  MapView3D.prototype.highlightShapes = function (ids) { if (!ids || !ids.length) this.highlightAt(null); };

  /** เน้นอาคารที่หมุดตำแหน่งนี้ตั้งอยู่ (หลังคา + ผนัง + หน้าต่างที่อยู่ในรอยเท้าเดียวกัน) */
  MapView3D.prototype.highlightAt = function (pos) {
    var T = this.T;
    this._hl.forEach(function (h) { h.mesh.material = h.orig; });
    this._hl = [];
    this._dirty = true;
    if (!pos || !this._ready) return;
    var a = this.anchor(pos.x, pos.y);
    if (!a.obj || GROUND.test(a.obj.name)) return;
    var foot = new T.Box3().setFromObject(a.obj).expandByScalar(1.5);
    var self = this, c = new T.Vector3(), b = new T.Box3();
    var brand = new T.Color(getComputedStyle(document.documentElement).getPropertyValue('--cm-brand').trim() || '#b0175e');
    this.pickables.forEach(function (m) {
      var nm = m.userData.cmName;
      if (GROUND.test(nm)) return;
      b.setFromObject(m); b.getCenter(c);
      if (c.x < foot.min.x || c.x > foot.max.x || c.z < foot.min.z || c.z > foot.max.z) return;
      var orig = m.material;
      var hl = (Array.isArray(orig) ? orig : [orig]).map(function (mt) {
        var n = mt.clone();
        if (n.emissive) { n.emissive = brand.clone(); n.emissiveIntensity = 0.32; }
        return n;
      });
      m.material = Array.isArray(orig) ? hl : hl[0];
      self._hl.push({ mesh: m, orig: orig });
    });
  };

  // ───────────────────────────────────── เส้นทางเดิน
  MapView3D.prototype.drawRoute = function (points) {
    this.clearRoute();
    if (!this._ready || !points || points.length < 2) return;
    var T = this.T, self = this;
    var pts = points.map(function (p) { return self.anchor(p.x, p.y, true).p.clone().add(new T.Vector3(0, 0.7, 0)); });
    var path = new T.CurvePath();
    for (var i = 1; i < pts.length; i++) path.add(new T.LineCurve3(pts[i - 1], pts[i]));
    var brand = getComputedStyle(document.documentElement).getPropertyValue('--cm-brand').trim() || '#b0175e';
    var seg = Math.max(8, pts.length * 6);
    // ท่อเส้นเดียว (ขอบขาวแบบ 2 มิติใช้ไม่ได้ — ท่อใหญ่จะครอบท่อสีไว้ข้างในจนมองไม่เห็น)
    var line = new T.Mesh(new T.TubeGeometry(path, seg, 1.2, 8, false), new T.MeshBasicMaterial({ color: brand }));
    // ช่วงที่ถูกอาคารบัง: เส้นจางทะลุให้เห็นแนวต่อเนื่อง (วาดทับทุกอย่าง แต่โปร่งแสง)
    var ghost = new T.Mesh(line.geometry, new T.MeshBasicMaterial({ color: brand, transparent: true, opacity: 0.38, depthTest: false, depthWrite: false }));
    ghost.renderOrder = 10;
    var start = new T.Mesh(new T.SphereGeometry(2.6, 20, 12), new T.MeshBasicMaterial({ color: brand }));
    start.position.copy(pts[0]);
    this.routeGroup.add(line, ghost, start);
    this._dirty = true;
  };

  MapView3D.prototype.clearRoute = function () {
    if (!this.routeGroup) return;
    this.routeGroup.children.slice().forEach(function (o) {
      o.geometry.dispose(); o.material.dispose(); o.parent.remove(o);    // ghost ใช้ geometry ร่วมกับเส้นหลัก — dispose ซ้ำไม่เป็นไร
    });
    this._dirty = true;
  };

  // ───────────────────────────────────── input
  MapView3D.prototype._bind = function () {
    var self = this, vp = this.vp, down = null;
    var canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', function (e) { down = { x: e.clientX, y: e.clientY }; vp.focus({ preventScroll: true }); });
    canvas.addEventListener('pointerup', function (e) {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || e.button > 0) { down = null; return; }
      down = null;
      if (self.opts.onBackgroundClick) self.opts.onBackgroundClick({ x: null, y: null, shape: null, pin: self._pinAt(e), event: e });
    });
    vp.addEventListener('keydown', function (e) {
      if (e.target !== vp) return;
      var k = e.key, step = e.shiftKey ? 200 : 70;
      if (k === '+' || k === '=') self.zoomBy(1.5, 0, 0, true);
      else if (k === '-' || k === '_') self.zoomBy(1 / 1.5, 0, 0, true);
      else if (k === '0') self.fitAll(true);
      else if (k === 'ArrowLeft') self.panBy(step, 0, true);
      else if (k === 'ArrowRight') self.panBy(-step, 0, true);
      else if (k === 'ArrowUp') self.panBy(0, step, true);
      else if (k === 'ArrowDown') self.panBy(0, -step, true);
      else return;
      e.preventDefault();
    });
    if (window.ResizeObserver) new ResizeObserver(function () { if (self.active) self._resize(); }).observe(vp);
  };

  /** คลิกโดนอาคาร → หมุดที่ตั้งอยู่บนอาคารนั้น (ถ้ามี) */
  MapView3D.prototype._pinAt = function (e) {
    var T = this.T, r = this.vp.getBoundingClientRect();
    var ndc = new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    var ray = new T.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    var h = ray.intersectObjects(this.pickables, false)[0];
    if (!h || GROUND.test(h.object.userData.cmName)) return null;
    var hostObj = h.object.userData.cmHost || h.object;
    var foot = new T.Box3().setFromObject(hostObj).expandByScalar(1.5), best = null, bestD = Infinity;
    var markers = this.layers.markers;
    if (!markers) return null;
    markers.items.forEach(function (it, id) {
      if (!it.a || it.el.classList.contains('is-hidden')) return;
      var p = it.a.p;
      if (it.a.obj !== hostObj && !(p.x >= foot.min.x && p.x <= foot.max.x && p.z >= foot.min.z && p.z <= foot.max.z)) return;
      var d = p.distanceTo(h.point);
      if (d < bestD) { bestD = d; best = id; }
    });
    return best;
  };

  CM.MapView3D = MapView3D;
})(window.CM = window.CM || {});

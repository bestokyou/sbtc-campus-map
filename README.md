# แผนผังวิทยาลัยเทคนิคสิงห์บุรี (Interactive Campus Map)

แผนผังแบบโต้ตอบ: ค้นหาอาคาร/หน่วยงาน, ดูรายละเอียด, หาเส้นทางเดิน และแชร์ลิงก์ไปยังสถานที่
ใช้ HTML + CSS + JavaScript ล้วน **ไม่มีฐานข้อมูล ไม่มี build** วางบนโฮสติ้ง static ใดก็ได้ (GitHub Pages, Apache, Nginx)

- หน้าผู้ชม: `https://bestokyou.github.io/sbtc-campus-map/`
- หน้าจัดการ: `https://bestokyou.github.io/sbtc-campus-map/admin/`

> ⚠ ข้อมูลบางส่วนยังเป็น **ข้อมูลตัวอย่าง** (`"sample": true` ใน `locations.json` — หน้าเว็บแสดงป้าย “ข้อมูลตัวอย่าง”) ตรวจและแก้ก่อนใช้งานจริง

## แก้ข้อมูลแผนผัง (บน GitHub Pages)

ข้อมูลทั้งหมดอยู่ใน `locations.json` ไฟล์เดียว รูปอยู่ใน `images/`

1. เปิด **หน้าจัดการ** (`/admin/`) → เพิ่ม/แก้/ลากหมุด, ประเภท, ทางเดิน (ร่างจะบันทึกในเบราว์เซอร์อัตโนมัติ)
2. แท็บ **ตรวจ** → กด **ดูตัวอย่าง** เพื่อดูผลก่อน
3. กด **Export** → ได้ไฟล์ `locations.json` (และไฟล์ภาพ ถ้านำเข้าภาพแผนผัง/รูปใหม่)
4. บน GitHub: เข้า repo → **Add file → Upload files** → ลาก `locations.json` (และภาพลงโฟลเดอร์ `images/`) → **Commit changes**
5. รอ 1–2 นาที GitHub Pages จะอัปเดตเอง (ถ้ายังเห็นของเก่า กด Ctrl+F5)

ข้อจำกัด: บน GitHub Pages **ไม่มีปุ่ม “บันทึกขึ้นเว็บ”** (ปุ่มนั้นต้องใช้หลังบ้าน PHP ของเว็บ sbtc) — ต้องบันทึกด้วย Export + อัปโหลดตามขั้นตอนข้างบนเท่านั้น
และหน้าจัดการเปิดดูได้ทุกคน แต่คนอื่นแก้ได้แค่ในเบราว์เซอร์ตัวเอง ไม่กระทบเว็บจริง เพราะการเปลี่ยนข้อมูลจริงต้อง commit เข้า repo นี้

## โหมด 3 มิติ

ปุ่ม **3D** ที่มุมขวาล่างสลับไปดูโมเดล `models/campus.glb` (export จาก Blender) — ค้นหา เลือกอาคาร เส้นทางเดิน แชร์ลิงก์ ใช้ได้เหมือน 2 มิติ
ลิงก์ตรงเข้าโหมด 3 มิติ: `https://bestokyou.github.io/sbtc-campus-map/?view=3d`

- หมุดใช้ตำแหน่งเดียวกับ 2 มิติ ไม่ต้องวางซ้ำ (แปลงด้วย `meta.map3d` ใน `locations.json` — ห้ามแก้มือ; Export จากหน้าจัดการเก็บค่านี้ไว้ให้)
- ต้องมีอินเทอร์เน็ต: three.js โหลดจาก CDN เฉพาะตอนกด 3D ถ้าโหลดไม่ได้จะกลับไป 2 มิติเอง
- อัปเดตโมเดล: export ใหม่ด้วย `tools/blender-export-glb.py` แล้วอัปโหลดทับ `models/campus.glb` (วิธีละเอียดในคู่มือ หัวข้อ 8)

## ใช้งานต่อ

- **ฝังในเว็บอื่น**: `<iframe src="https://bestokyou.github.io/sbtc-campus-map/?embed=1" title="แผนผังวิทยาลัย" style="width:100%;height:640px;border:0" loading="lazy"></iframe>`
- **ลิงก์ตรงไปสถานที่**: `https://bestokyou.github.io/sbtc-campus-map/#รหัสสถานที่` (ปุ่ม “คัดลอกลิงก์” ในหน้ารายละเอียดสร้างให้)
- **แก้ CSS/JS แล้ว**: เปลี่ยนเลข `?v=…` ใน `index.html` และ `admin/index.html` เพื่อให้ผู้ชมได้ไฟล์ใหม่
- **ทดสอบบนเครื่อง**: ต้องเปิดผ่านเว็บเซิร์ฟเวอร์ (เปิดไฟล์ตรง `file://` อ่าน `locations.json` ไม่ได้) เช่น `python -m http.server` แล้วเปิด `http://localhost:8000/`

คู่มือละเอียด (โครงสร้าง `locations.json`, การเปลี่ยนภาพแผนผัง, SVG, คีย์ลัด): [docs/README-full.md](docs/README-full.md)

const fs = require('fs');
const path = require('path');
const PptxGenJS = require('pptxgenjs');
const { Resvg } = require('@resvg/resvg-js');

const ROOT = __dirname;
const HERO_JPG = path.join(ROOT, 'assets', 'mia-hq-hero.jpg');
const N8N_SVG = path.join(ROOT, 'assets', 'n8n-workflow-model.svg');
const N8N_PNG = path.join(ROOT, 'assets', 'n8n-workflow-model.png');
const OUT_PPTX = path.join(ROOT, 'MIA-HQ-Presentation-Deck.pptx');

// 1. Render crisp 2x PNG from our vector n8n workflow SVG
const svgContent = fs.readFileSync(N8N_SVG, 'utf8');
const resvg = new Resvg(svgContent, {
  fitTo: { mode: 'width', value: 2560 },
  font: { loadSystemFonts: true }
});
const pngData = resvg.render().asPng();
fs.writeFileSync(N8N_PNG, pngData);
console.log('Rendered n8n-workflow-model.png:', pngData.length, 'bytes');

// 2. Build 10-slide 16:9 PowerPoint Deck
const pptx = new PptxGenJS();
pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
pptx.author = 'MIA HQ';
pptx.title = 'MIA HQ — Virtual AI Customer Support System';

const C = {
  bg: '11182C',
  card: '19223D',
  card2: '1F2B4D',
  border: '384A7A',
  text: 'F1F5FF',
  muted: '9EB0DB',
  green: '34D399',
  blue: '60A5FA',
  amber: 'FBBF24',
  red: 'FB7185',
  purple: 'A78BFA',
  white: 'FFFFFF'
};

function setupSlide(kicker, numStr, footerRight) {
  const s = pptx.addSlide();
  s.background = { color: C.bg };
  // Top accent bar
  s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.333, h: 0.08, fill: { color: '7C4DFF' } });
  s.addText(kicker, { x: 0.55, y: 0.25, w: 9.5, h: 0.3, fontSize: 10, bold: true, color: C.green, fontFace: 'Segoe UI' });
  s.addText(numStr, { x: 11.7, y: 0.22, w: 1.1, h: 0.32, fontSize: 10, bold: true, color: C.muted, align: 'center', fill: { color: C.card }, line: { color: C.border, width: 1 } });
  // Footer
  s.addShape(pptx.ShapeType.line, { x: 0.55, y: 7.0, w: 12.23, h: 0, line: { color: '2A385E', width: 1 } });
  s.addText('MIA HQ — Virtual AI Customer Support System', { x: 0.55, y: 7.06, w: 6.0, h: 0.3, fontSize: 9.5, color: C.muted });
  s.addText(footerRight || 'Fonnte + Claude AI + n8n + PostgreSQL', { x: 6.8, y: 7.06, w: 5.98, h: 0.3, fontSize: 9.5, color: C.muted, align: 'right' });
  return s;
}

function addCard(slide, x, y, w, h, accentColor, title, bodyLines) {
  slide.addShape(pptx.ShapeType.roundRect, {
    x, y, w, h, rectRadius: 0.08,
    fill: { color: C.card },
    line: { color: accentColor || C.border, width: 1.5 }
  });
  slide.addText(title, { x: x + 0.2, y: y + 0.16, w: w - 0.4, h: 0.36, fontSize: 14, bold: true, color: C.white });
  const textItems = bodyLines.map((line) => ({
    text: line,
    options: { bullet: bodyLines.length > 1, breakLine: true, fontSize: 11.5, color: 'D6E0FA', paraSpaceAfter: 5 }
  }));
  slide.addText(textItems, { x: x + 0.2, y: y + 0.58, w: w - 0.4, h: h - 0.72, valign: 'top' });
}

// ---------- SLIDE 1: COVER ----------
{
  const s = setupSlide('VIRTUAL AI CUSTOMER SUPPORT SYSTEM', '01 / 10', 'Live Ready • WhatsApp + 2D Virtual Office');
  s.addText('MIA HQ', { x: 0.55, y: 1.15, w: 5.8, h: 0.75, fontSize: 40, bold: true, color: C.white });
  s.addText('Virtual AI Customer Support', { x: 0.55, y: 1.85, w: 5.8, h: 0.55, fontSize: 24, bold: true, color: '7EE3FF' });
  s.addText(
    'Sistem Helpdesk & Customer Support otomatis 24/7 berbasis WhatsApp (Fonnte), orkestrasi n8n 23 node, kecerdasan Claude Sonnet 4.6 (Vision + SOP Guardrails), PostgreSQL Memory, serta 2D Pixel Virtual Office lengkap dengan KPI Meter & Reporting.',
    { x: 0.55, y: 2.55, w: 5.65, h: 1.9, fontSize: 13.5, color: C.muted, lineSpacingMultiple: 1.3 }
  );
  const tags = ['Claude Sonnet 4.6', 'n8n 23-Node Flow', 'PostgreSQL Memory', 'Human-in-the-Loop'];
  tags.forEach((t, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    s.addShape(pptx.ShapeType.roundRect, {
      x: 0.55 + col * 2.55, y: 4.75 + row * 0.52, w: 2.38, h: 0.38, rectRadius: 0.15,
      fill: { color: C.card2 }, line: { color: C.green, width: 1 }
    });
    s.addText(t, { x: 0.55 + col * 2.55, y: 4.75 + row * 0.52, w: 2.38, h: 0.38, fontSize: 10.5, bold: true, color: C.white, align: 'center', valign: 'middle' });
  });
  s.addShape(pptx.ShapeType.roundRect, { x: 6.38, y: 1.25, w: 6.42, h: 4.35, rectRadius: 0.1, fill: { color: '0B1020' }, line: { color: '556FB5', width: 2 } });
  s.addImage({ path: HERO_JPG, x: 6.46, y: 1.33, w: 6.26, h: 4.19, sizing: { type: 'contain', w: 6.26, h: 4.19 } });
}

// ---------- SLIDE 2: MASALAH & SOLUSI ----------
{
  const s = setupSlide('01 • LATAR BELAKANG & SOLUSI', '02 / 10', 'Blueprint Tahap 1 – Tahap 6');
  s.addText('Mengapa Membangun MIA HQ?', { x: 0.55, y: 0.65, w: 12, h: 0.55, fontSize: 26, bold: true, color: C.white });
  s.addText('Menjawab bottleneck helpdesk konvensional dengan otomasi AI yang tetap terkendali oleh manusia.', { x: 0.55, y: 1.2, w: 12, h: 0.35, fontSize: 13, color: C.muted });
  addCard(s, 0.55, 1.8, 5.95, 4.8, C.red, 'Tantangan CS Konvensional', [
    'Respon lambat di luar jam operasional (malam & akhir pekan).',
    'Jawaban tidak seragam dan berisiko menyimpang dari SOP resmi.',
    'Admin kewalahan menangani pertanyaan berulang (lupa password, cache, tanya data).',
    'Sulit merekap jenis pengaduan secara rapi: Bugs vs Data vs Human Error.',
    'Tidak ada KPI real-time maupun laporan Daily / Weekly / Monthly otomatis.'
  ]);
  addCard(s, 6.83, 1.8, 5.95, 4.8, C.green, 'Solusi Virtual AI MIA HQ', [
    'Respon instan <5 detik 24/7 di WhatsApp dengan memori 10 pesan terakhir.',
    'Anti-Halusinasi Mutlak: Claude wajib merujuk pada sop-knowledge-base.md.',
    'Mampu membaca screenshot error langsung dari WA via Claude Vision.',
    'Human-in-the-Loop aman: komplain berat otomatis pause bot & kirim alert WA Admin.',
    '2D Virtual Office (:3000) dengan KPI Meter per karyawan & Export Report CSV/PDF/WA.'
  ]);
}

// ---------- SLIDE 3: ARSITEKTUR SISTEM ----------
{
  const s = setupSlide('02 • ARSITEKTUR END-TO-END', '03 / 10', 'Docker Compose: postgres • n8n • cloudflared • virtual-office');
  s.addText('Arsitektur 4 Kontainer Docker Terintegrasi', { x: 0.55, y: 0.65, w: 12, h: 0.55, fontSize: 26, bold: true, color: C.white });
  s.addText('Berjalan rapi di lokal maupun VPS $5/bulan melalui satu file docker-compose.yml.', { x: 0.55, y: 1.2, w: 12, h: 0.35, fontSize: 13, color: C.muted });
  addCard(s, 0.55, 1.8, 2.8, 2.55, C.green, '1. Fonnte WA', ['Menerima chat teks & media WA real-time via Webhook HTTPS dan mengirim balasan.']);
  addCard(s, 3.68, 1.8, 2.8, 2.55, C.purple, '2. n8n Engine', ['Orkestrator 23 node: anti-loop, memori, Vision, Claude API, eskalasi, & perintah admin.']);
  addCard(s, 6.81, 1.8, 2.8, 2.55, C.amber, '3. Claude 4.6', ['Memproses konteks + SOP + Vision Base64 menjadi JSON (reply, sentiment, category, escalate).']);
  addCard(s, 9.94, 1.8, 2.84, 2.55, C.blue, '4. DB & Office', ['PostgreSQL cs_support menyimpan memori & eskalasi; divisualisasikan di MIA HQ (:3000).']);

  addCard(s, 0.55, 4.65, 3.85, 2.0, C.border, 'Keamanan & Stabilitas', ['Query SQL terparameterisasi (anti SQL injection), proteksi anti-infinite-loop, & tunnel HTTPS.']);
  addCard(s, 4.74, 4.65, 3.85, 2.0, C.border, 'Live SOP Sync', ['Edit sop-knowledge-base.md dari Virtual Office langsung berlaku tanpa restart container.']);
  addCard(s, 8.93, 4.65, 3.85, 2.0, C.border, 'Monitoring Visual', ['Execution History lengkap di n8n + 3 tabel audit di PostgreSQL (chat_history, chat_sessions, escalation_logs).']);
}

// ---------- SLIDE 4: MODEL ALUR n8n (GAMBAR MODEL) ----------
{
  const s = setupSlide('03 • MODEL ALUR KERJA n8n (GAMBAR MODEL)', '04 / 10', 'Hijau: Chat Normal • Kuning: Vision • Merah: Eskalasi • Biru: Perintah Admin');
  s.addText('Model Alur Workflow n8n — 23 Node End-to-End', { x: 0.55, y: 0.58, w: 12, h: 0.48, fontSize: 24, bold: true, color: C.white });
  s.addImage({ path: N8N_PNG, x: 0.55, y: 1.15, w: 12.23, h: 5.72, sizing: { type: 'contain', w: 12.23, h: 5.72 } });
}

// ---------- SLIDE 5: BEDAH MEKANISME INTI n8n ----------
{
  const s = setupSlide('04 • BEDAH LOGIKA WORKFLOW n8n', '05 / 10', 'Workflow: n8n/workflows/ai-cs-whatsapp-workflow.json');
  s.addText('4 Mekanisme Kunci di Dalam Alur n8n', { x: 0.55, y: 0.65, w: 12, h: 0.55, fontSize: 26, bold: true, color: C.white });
  addCard(s, 0.55, 1.45, 5.95, 2.5, C.green, '1. Validasi & Anti-Infinite-Loop (Tahap 3.3)', [
    'Menyaring pesan dari BOT_WHATSAPP sendiri, fromMe: true, grup WhatsApp, dan status broadcast.',
    'Menjamin bot tidak pernah terjebak membalas pesannya sendiri.'
  ]);
  addCard(s, 6.83, 1.45, 5.95, 2.5, C.blue, '2. Windowing Memori 10 Pesan (Tahap 2.3)', [
    'Mengambil hanya 10 pesan terakhir per nomor WA dari PostgreSQL.',
    'Menggabungkan chat beruntun user agar format role Anthropic API selalu valid & hemat token.'
  ]);
  addCard(s, 0.55, 4.2, 5.95, 2.5, C.amber, '3. Claude Vision & Output JSON Ketat (Tahap 4)', [
    'Jika ada gambar/screenshot, n8n download media → konversi Base64 → analisa via Claude Sonnet 4.6.',
    'Output dipaksa JSON murni: reply, sentiment, category, escalate, & escalation_reason.'
  ]);
  addCard(s, 6.83, 4.2, 5.95, 2.5, C.red, '4. Eskalasi 2 Lapis & Kontrol Admin WA (Tahap 5)', [
    'Keyword darurat atau sentimen marah otomatis pause bot 60 menit & kirim alert ke WA Admin.',
    'Admin ambil alih manual lalu aktifkan kembali AI dengan /resume <nomor> atau 1-klik di Office.'
  ]);
}

// ---------- SLIDE 6: PENGENALAN 5 KARAKTER KARYAWAN ----------
{
  const s = setupSlide('05 • TIM VIRTUAL AI OFFICE', '06 / 10', 'Interaktif di MIA HQ Virtual Office (http://localhost:3000)');
  s.addText('Kenalan dengan 5 Karyawan AI di MIA HQ', { x: 0.55, y: 0.65, w: 12, h: 0.55, fontSize: 26, bold: true, color: C.white });
  s.addText('Setiap modul sistem direpresentasikan sebagai karakter visual di kantor 2D lengkap dengan KPI real-time.', { x: 0.55, y: 1.2, w: 12, h: 0.35, fontSize: 13, color: C.muted });

  const chars = [
    { name: 'MIA', role: 'Lead AI Customer Support', color: C.blue, badge: 'FRONTLINE L1', desc: 'Garda depan 24/7 yang membalas chat WA, memandu troubleshooting, dan memberi kategori otomatis.' },
    { name: 'Rei', role: 'Vision & Bug Analyst', color: C.amber, badge: 'CLAUDE VISION', desc: 'Spesialis pembaca lampiran gambar & screenshot error untuk mendeteksi kode error teknis.' },
    { name: 'Nalan', role: 'Escalation Monitor', color: C.red, badge: 'HITL GUARD', desc: 'Penjaga sentimen & eskalasi: langsung pause bot & kirim alert WA darurat ke admin.' },
    { name: 'Aldi', role: 'Memory & DB Keeper', color: C.green, badge: 'POSTGRESQL', desc: 'Pengelola database cs_support yang menjaga riwayat chat, windowing 10 pesan, & sesi.' },
    { name: 'Renal', role: 'Knowledge Base Curator', color: C.purple, badge: 'SOP & FAQ', desc: 'Penjaga sop-knowledge-base.md sebagai rujukan mutlak anti-halusinasi yang sinkron real-time.' }
  ];

  chars.forEach((ch, idx) => {
    const x = 0.55 + idx * 2.48;
    s.addShape(pptx.ShapeType.roundRect, { x, y: 1.85, w: 2.32, h: 4.75, rectRadius: 0.1, fill: { color: C.card }, line: { color: ch.color, width: 1.8 } });
    // Avatar circle
    s.addShape(pptx.ShapeType.ellipse, { x: x + 0.66, y: 2.15, w: 1.0, h: 1.0, fill: { color: C.card2 }, line: { color: ch.color, width: 2.5 } });
    s.addText(ch.name.slice(0, 1), { x: x + 0.66, y: 2.15, w: 1.0, h: 1.0, fontSize: 28, bold: true, color: ch.color, align: 'center', valign: 'middle' });
    s.addText(ch.name, { x: x + 0.12, y: 3.3, w: 2.08, h: 0.4, fontSize: 16, bold: true, color: C.white, align: 'center' });
    s.addText(ch.role, { x: x + 0.12, y: 3.68, w: 2.08, h: 0.45, fontSize: 10.5, bold: true, color: '7EE3FF', align: 'center' });
    s.addText(ch.desc, { x: x + 0.14, y: 4.2, w: 2.04, h: 1.65, fontSize: 10.5, color: 'D6E0FA', align: 'center', valign: 'top' });
    s.addShape(pptx.ShapeType.roundRect, { x: x + 0.36, y: 6.02, w: 1.6, h: 0.34, rectRadius: 0.15, fill: { color: C.card2 }, line: { color: ch.color, width: 1 } });
    s.addText(ch.badge, { x: x + 0.36, y: 6.02, w: 1.6, h: 0.34, fontSize: 9, bold: true, color: C.white, align: 'center', valign: 'middle' });
  });
}

// ---------- SLIDE 7: DETAIL TUGAS & KPI (MIA, REI, NALAN) ----------
{
  const s = setupSlide('06 • PROFIL TUGAS & KPI (FRONTLINE SQUAD)', '07 / 10', 'Dipantau real-time di Tab KPI Meter');
  s.addText('Detail Tugas & KPI: MIA, Rei, dan Nalan', { x: 0.55, y: 0.65, w: 12, h: 0.55, fontSize: 26, bold: true, color: C.white });
  addCard(s, 0.55, 1.45, 3.88, 5.2, C.blue, 'MIA — Lead AI CS', [
    'Menangani seluruh chat WhatsApp & troubleshooting Level 1 secara 24/7.',
    'Otomatis mengklasifikasi kategori tiket: Bugs, Data, atau Human Error.',
    'Menjaga nada ramah, empatik, dan patuh penuh pada SOP.',
    'KPI: CSAT Sentimen Baik (%) & Response Coverage.'
  ]);
  addCard(s, 4.72, 1.45, 3.88, 5.2, C.amber, 'Rei — Vision & Bug Analyst', [
    'Aktif otomatis setiap pengguna melampirkan foto atau screenshot error.',
    'Mengunduh media Fonnte → konversi Base64 → analisa kode error (403/404/500).',
    'Membedakan kendala koneksi/form vs bug server untuk eskalasi teknis.',
    'KPI: Jumlah Gambar/Screenshot Teranalisa.'
  ]);
  addCard(s, 8.89, 1.45, 3.88, 5.2, C.red, 'Nalan — Escalation Monitor', [
    'Mendeteksi emosi marah, komplain keras, atau permintaan bicara manusia.',
    'Otomatis pause bot 60 menit di DB agar admin bisa mengambil alih.',
    'Mengirim Alert WA Darurat ke Admin lengkap dengan kategori & /resume.',
    'KPI: Rasio Eskalasi Terselesaikan (Resolved).'
  ]);
}

// ---------- SLIDE 8: DETAIL TUGAS & KPI (ALDI & RENAL) ----------
{
  const s = setupSlide('07 • PROFIL TUGAS & KPI (DATA & KNOWLEDGE SQUAD)', '08 / 10', 'Fondasi memori & anti-halusinasi');
  s.addText('Detail Tugas & KPI: Aldi dan Renal', { x: 0.55, y: 0.65, w: 12, h: 0.55, fontSize: 26, bold: true, color: C.white });
  addCard(s, 0.55, 1.45, 5.95, 5.2, C.green, 'Aldi — Memory & DB Keeper (PostgreSQL)', [
    'Menyimpan seluruh pesan user, balasan AI (MIA), dan balasan manual admin ke tabel chat_history.',
    'Mengelola status sesi & pause bot di chat_sessions serta log audit di escalation_logs.',
    'Menjalankan Windowing 10 pesan terakhir agar AI selalu paham konteks sekaligus hemat token.',
    'Menyuplai data real-time untuk KPI Meter, Analytics, & Report Daily/Weekly/Monthly.',
    'KPI: Total Pesan Terindeks, Sesi Aktif, & Kesehatan Database (100%).'
  ]);
  addCard(s, 6.83, 1.45, 5.95, 5.2, C.purple, 'Renal — Knowledge Base Curator (SOP)', [
    'Mengelola sop-knowledge-base.md (profil MIA, troubleshooting L1, pelaporan bug, SLA, FAQ, eskalasi).',
    'Disuntikkan langsung ke System Prompt Guardrails Claude sebagai rujukan mutlak anti-halusinasi.',
    'Bisa diedit langsung dari tab Knowledge Base di Virtual Office — langsung aktif tanpa restart.',
    'Memastikan jawaban AI tidak pernah mengarang fitur, jadwal, atau kebijakan di luar SOP.',
    'KPI: SOP Readiness Score (Bab SOP + Jumlah FAQ + Kelengkapan Konten).'
  ]);
}

// ---------- SLIDE 9: AUTO-KATEGORI, KPI & REPORTING ----------
{
  const s = setupSlide('08 • AUTO-KATEGORI, KPI & REPORTING', '09 / 10', 'Tab Analytics, KPI Meter, & Reports di http://localhost:3000');
  s.addText('Auto-Kategorisasi Pengaduan & Reporting Manajemen', { x: 0.55, y: 0.65, w: 12, h: 0.55, fontSize: 26, bold: true, color: C.white });
  addCard(s, 0.55, 1.45, 3.88, 2.35, C.red, '🐛 Bugs / Error Sistem', ['Crash aplikasi, layar putih, server error 500/502/503, fitur rusak, gagal sinkronisasi, atau screenshot error.']);
  addCard(s, 4.72, 1.45, 3.88, 2.35, C.blue, '📊 Data', ['Tanya informasi umum, cek status/data, jam operasional, FAQ, atau panduan penggunaan tanpa error.']);
  addCard(s, 8.89, 1.45, 3.88, 2.35, C.amber, '🙋 Human Error', ['Lupa password, salah input email/OTP, salah klik, lupa clear cache/update, atau izin notifikasi mati.']);

  addCard(s, 0.55, 4.1, 5.95, 2.55, C.green, '🏆 KPI Meter & Log Aktivitas Per Karyawan', [
    'Mini KPI bar muncul langsung di bawah tiap karakter pada peta kantor 2D.',
    'Tab khusus KPI Meter memperlihatkan skor 0–100%, 3 metrik utama, dan timeline "Yang Sudah Dikerjakan".'
  ]);
  addCard(s, 6.83, 4.1, 5.95, 2.55, C.purple, '📑 Laporan Daily, Weekly, & Monthly', [
    'Rekap otomatis zona waktu WIB: tren per-jam/per-hari, distribusi kategori & sentimen, serta tabel detail.',
    '3 aksi 1-klik: Export CSV (Excel), Print / Save PDF, dan Kirim Ringkasan langsung ke WA Admin.'
  ]);
}

// ---------- SLIDE 10: LIVE DEMO & ROADMAP ----------
{
  const s = setupSlide('09 • LIVE DEMO & ROADMAP', '10 / 10', 'Terima Kasih! — Siap Sesi Live Demo MIA HQ');
  s.addText('Skenario Live Demo & Roadmap Produksi', { x: 0.55, y: 0.65, w: 12, h: 0.55, fontSize: 26, bold: true, color: C.white });
  addCard(s, 0.55, 1.45, 5.95, 4.85, C.purple, 'Skenario Live Demo (5 Menit)', [
    'Demo 1 (MIA): Kirim chat lupa password ke WA → balasan <5 detik + auto-tag Human Error.',
    'Demo 2 (Rei): Kirim screenshot error ke WA → analisa gambar Claude Vision + auto-tag Bugs.',
    'Demo 3 (Nalan): Minta bicara admin → bot pause 60 menit, alert masuk WA Admin, lalu /resume.',
    'Demo 4 (Office & Reports): Keliling kantor 2D (:3000), cek KPI Meter, & export Daily/Weekly/Monthly Report.'
  ]);
  addCard(s, 6.83, 1.45, 5.95, 4.85, C.green, 'Roadmap Go-Live 24/7', [
    'Fase 1 (Selesai): Prototype lokal end-to-end (Docker + n8n + Claude + Fonnte + PostgreSQL + Office).',
    'Fase 2 (Go-Live): Deploy docker-compose.yml ke VPS ($5/bulan) + domain HTTPS permanen.',
    'Fase 3 (Enhancement): Survey CSAT bintang 1–5 asli pelanggan + auto-kirim Report terjadwal ke WA.',
    'Fase 4 (Scale): Integrasi sistem tiket internal & ekspansi multi-channel.'
  ]);
}

pptx.writeFile({ fileName: OUT_PPTX }).then(() => {
  console.log('Successfully generated:', OUT_PPTX);
});

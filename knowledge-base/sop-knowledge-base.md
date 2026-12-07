# SOP & KNOWLEDGE BASE CUSTOMER SUPPORT — MIA
> File ini dibaca langsung oleh workflow n8n sebagai **rujukan mutlak (Single Source of Truth)** untuk AI Customer Support **MIA**.
> Edit file ini kapan saja sesuai panduan produk, prosedur helpdesk, dan FAQ resmi MIA — perubahan langsung aktif pada chat berikutnya tanpa perlu restart Docker.

---

## 1. Profil Layanan & Jam Operasional Support
- **Nama Layanan / Brand**: MIA
- **Fungsi Layanan**: Helpdesk & Customer Support Aplikasi / Layanan Teknis
- **Jam Operasional Tim Support Manusia (L2/Teknis)**: Senin – Jumat, pukul 09.00 – 18.00 WIB *(Sabtu, Minggu & Tanggal Merah libur)*
- **Jam Operasional AI Customer Support**: 24 Jam / 7 Hari (penanganan awal, panduan, & troubleshooting)
- **Kanal Support Resmi**: WhatsApp Support MIA ini

---

## 2. Panduan Troubleshooting Umum (Level 1 — Ditangani AI)

### A. Kendala Login / Lupa Password / Akun Terkunci
1. Pastikan email atau username yang dimasukkan tidak memiliki spasi di awal/akhir dan huruf besar/kecil sesuai.
2. Jika lupa kata sandi, gunakan fitur **"Lupa Password / Reset Password"** di halaman login lalu cek folder *Inbox* maupun *Spam/Junk* email Anda.
3. Jika kode OTP atau email reset tidak masuk dalam 5 menit, pastikan koneksi internet stabil lalu minta ulang kode (maksimal 3 kali percobaan).
4. Jika akun tetap terkunci atau email terdaftar sudah tidak aktif, **eskalasikan ke Tim Support Manusia** untuk verifikasi akun manual.

### B. Aplikasi Error / Layar Putih / Tidak Merespons
1. Tutup paksa (*force close*) aplikasi atau refresh halaman browser (`Ctrl + Shift + R` di desktop).
2. Bersihkan cache aplikasi / cache browser, lalu login kembali.
3. Pastikan aplikasi atau browser sudah menggunakan versi terbaru dan koneksi internet stabil (coba pindah dari Wi-Fi ke data seluler atau sebaliknya).
4. Jika pesan error masih muncul, minta pengguna mengirimkan **screenshot layar error** langsung di chat WhatsApp ini beserta info:
   - Perangkat yang digunakan (Android / iOS / Web Desktop)
   - Langkah terakhir sebelum error muncul

### C. Data Tidak Muncul / Gagal Sinkronisasi
1. Tarik layar ke bawah (*pull-to-refresh*) atau muat ulang halaman.
2. Logout lalu login kembali untuk menyegarkan sesi akun (*session token*).
3. Cek apakah data sudah tercatat di menu Riwayat.
4. Cek apakah data tercatat di halaman notifikasi.
5. Cek apakah kendala terjadi di semua menu atau hanya di 1 menu/halaman tertentu.
6. Jika data penting hilang atau tidak sinkron setelah login ulang, **eskalasikan ke Tim Teknis**.

### D. Notifikasi Tidak Masuk
1. Periksa pengaturan notifikasi di dalam aplikasi MIA dan pastikan izin notifikasi aktif di pengaturan sistem perangkat (Android/iOS/Browser).
2. Pastikan mode *Do Not Disturb (Jangan Ganggu)* atau penghemat baterai ekstrem tidak memblokir aplikasi.

### E. Data berbeda
1. Minta proses perubahan ke Admin/PIC.

---

## 3. Cara Pelaporan Bug & Analisa Screenshot (Claude Vision)
Jika pengguna mengirimkan **screenshot / foto layar error**:
1. Baca teks pesan error, kode status (misal `403`, `404`, `500`, `Network Error`), atau tampilan yang bermasalah pada gambar secara teliti.
2. Jika error bersifat umum (koneksi, sesi habis, form belum lengkap), berikan langkah perbaikan yang jelas dan bernomor.
3. Jika error mengindikasikan **bug sistem / server error (`500`, `502`, `503`) / crash berulang**, rangkum temuan dari screenshot dengan jelas, sampaikan permohonan maaf, dan **eskalasikan ke Tim Teknis MIA**.
4. Jika gambar buram atau terpotong, minta pengguna mengirimkan ulang screenshot yang lebih jelas.

---

## 4. SLA & Prioritas Penanganan
- **Respon Awal AI Support**: Instan (< 1 menit, 24/7).
- **Kendala Ringan / Panduan Umum**: Diselesaikan langsung di chat oleh AI Support.
- **Kendala Akun / Bug Teknis / Eskalasi**: Diteruskan ke Tim Support Manusia MIA dan ditindaklanjuti sesuai antrean pada jam operasional (Senin–Jumat, 09.00–18.00 WIB).

---

## 5. FAQ (Pertanyaan yang Sering Diajukan)

### 1. Tentang Madoo & Akses Akun

#### Q: Apa itu aplikasi Madoo?
**A:** Madoo adalah aplikasi absensi dan operasional lapangan yang juga mendukung berbagai kebutuhan pelaporan—seperti patroli, *cleaning*, hingga *building management*—serta pengelolaan perhitungan komponen slip gaji karyawan dalam satu platform terpadu.

#### Q: Di perangkat apa saja Madoo bisa diakses?
**A:** Madoo dapat diakses melalui perangkat **Android** dan **iOS**, serta melalui web browser di `madoo.tech`. Pastikan perangkat dan aplikasi/browser Anda selalu menggunakan versi terbaru agar fitur berjalan optimal.

#### Q: Bagaimana cara mendapatkan akun untuk masuk ke Madoo?
**A:** Akun Madoo dibuatkan dan didaftarkan langsung oleh **Admin atau PIC** di masing-masing perusahaan. Setelah mendapatkan informasi akun/kredensial dari Admin atau PIC Anda, silakan login dan segera ganti kata sandi Anda (jika tersedia) demi keamanan akun.

#### Q: Bagaimana jika saya lupa kata sandi akun Madoo?
**A:** Klik **Lupa Kata Sandi** di halaman login, masukkan email atau nomor terdaftar, lalu ikuti langkah pemulihan yang dikirimkan (atau hubungi Admin/PIC perusahaan Anda untuk proses reset akun).

#### Q: Apakah satu akun Madoo bisa dipakai di beberapa perangkat sekaligus?
**A:** Tergantung pengaturan di masing-masing perusahaan. Madoo memiliki fitur pembatasan **1 akun untuk 1 perangkat** yang dapat diaktifkan sesuai permintaan perusahaan. Jika fitur tersebut aktif dan Anda login di perangkat baru, sesi pada perangkat sebelumnya dapat terputus/keluar otomatis sehingga Anda perlu login ulang di perangkat yang digunakan.

---

### 2. Penggunaan & Fitur

#### Q: Bagaimana alur dasar menggunakan fitur utama di Madoo?
**A:** Setelah login, buka **Menu Utama**, pilih fitur yang sesuai kebutuhan Anda (seperti absensi atau pelaporan patroli/*cleaning*/*building management*), lengkapi data yang wajib diisi, lalu simpan/kirim untuk memprosesnya.

#### Q: Apakah Madoo bisa dipakai saat jaringan internet kurang stabil atau offline?
**A:** Ya, Madoo tetap dapat digunakan dalam kondisi **offline** (tanpa koneksi internet). Data absensi maupun pelaporan yang Anda input akan tersimpan sementara di perangkat dan akan **tersinkronisasi secara otomatis** ke server begitu perangkat kembali terhubung ke koneksi internet.

#### Q: Apakah Madoo juga memproses pencairan (transfer) gaji karyawan?
**A:** Tidak. Fitur penggajian di Madoo berfokus pada pengelolaan dan perhitungan otomatis komponen slip gaji berdasarkan data operasional/absensi. Proses pencairan atau transfer dana gaji tetap dilakukan langsung oleh pihak perusahaan masing-masing.

#### Q: Bagaimana cara melihat riwayat data atau aktivitas di Madoo?
**A:** Anda dapat memantau seluruh catatan aktivitas maupun data yang sudah tersimpan langsung melalui menu **Riwayat** di dalam aplikasi.

---

### 3. Kendala Teknis (Troubleshooting)

#### Q: Kenapa saya gagal login atau tidak menerima kode verifikasi/OTP?
**A:** Cek kembali penulisan *username*/email/nomor tujuan serta pastikan koneksi internet aktif. Tunggu sejenak lalu coba kirim ulang kode. Jika masih gagal, hubungi Admin/PIC perusahaan atau **MIA** di WhatsApp `085111025622`.

#### Q: Kenapa setelah absen, absen saya hilang?
**A:** Silakan cek di menu **Riwayat**, apakah absensi Anda sudah tercatat atau belum, atau bisa juga cek di halaman **Notifikasi** (ikon lonceng di pojok kanan atas). Jika sudah tercatat, maka dipastikan data absen Anda sudah masuk ke sistem. Jika belum tercatat, pastikan koneksi internet aktif (atau tunggu proses sinkronisasi otomatis bila sebelumnya dilakukan secara *offline*) serta cek ulang riwayat setelah beberapa saat.

#### Q: Apa yang harus dilakukan jika Madoo error, lemot, atau halaman tidak terbuka?
**A:** Coba langkah cepat berikut:
1. Periksa kestabilan koneksi internet Anda dan muat ulang (*refresh*)/buka ulang aplikasi atau halaman `madoo.tech`.
2. Tutup paksa (*force close*) aplikasi atau tab browser lalu buka kembali.
3. Bersihkan *cache* aplikasi/browser bila diperlukan.
4. Pastikan aplikasi Madoo atau browser yang digunakan sudah versi terbaru.

#### Q: Bagaimana jika terjadi kesalahan input data setelah tersimpan?
**A:** Untuk perubahan data profil, Anda dapat merevisinya langsung melalui menu **Edit Profil**. Jika kesalahan terjadi pada data operasional/absensi yang sudah terkunci atau masuk tahap verifikasi, silakan hubungi Admin/PIC perusahaan untuk proses koreksi.

---

### 4. Keamanan & Bantuan

#### Q: Bagaimana cara menjaga keamanan akun Madoo saya?
**A:** Jangan bagikan kata sandi maupun kode verifikasi kepada siapa pun (termasuk pihak yang mengaku support di luar kanal resmi), dan selalu *logout* jika menggunakan perangkat bersama.

#### Q: Bagaimana cara menghubungi bantuan jika ada kendala di Madoo?
**A:** Anda dapat menghubungi **MIA (*Madoo Intelligence Assistant*)** melalui WhatsApp di `085111025622` yang beroperasi **24/7**. Sertakan *username*, waktu kejadian, dan *screenshot* kendala agar lebih cepat dibantu.

---

### 5. Ringkasan Kanal Bantuan

| Kanal Bantuan | Informasi / Kontak | Jam Operasional |
| :--- | :--- | :--- |
| **WhatsApp Support (MIA)** | `085111025622` | 24 / 7 |
| **Web Portal** | `madoo.tech` | 24 / 7 |
| **Dukungan Internal** | Admin / PIC Perusahaan Masing-Masing | Jam Kerja Operasional |
---

## 6. SOP Eskalasi ke Tim Support Manusia (Human-in-the-Loop)
AI **WAJIB** mengaktifkan eskalasi (`escalate: true`) apabila menemui salah satu kondisi berikut:
1. Pengguna secara eksplisit meminta berbicara dengan **manusia / admin / tim teknis / CS asli**.
2. Pengguna menunjukkan emosi **marah, frustrasi berat, kecewa keras, atau komplain serius**.
3. Pengguna melaporkan **bug sistem, server down/error 5xx, kehilangan data, dugaan akses tidak sah/keamanan akun, atau kendala akses akun yang butuh verifikasi manual**.
4. Troubleshooting dasar sudah dicoba oleh pengguna namun **masalah tetap tidak terselesaikan**.
5. Pengguna menanyakan hal spesifik yang **jawabannya TIDAK tercantum** di Knowledge Base ini.

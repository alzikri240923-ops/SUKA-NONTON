# SUKA NONTON

Aplikasi watch-party berbasis Node.js tanpa framework frontend.

## Jalankan lokal

```bash
node server.js
```

Buka `http://localhost:3000`. Kamera dan mikrofon dapat diuji pada localhost. Untuk akses dari perangkat lain atau deployment online, gunakan HTTPS karena browser mensyaratkan secure context untuk `getUserMedia`.

## Deploy

Jalankan dengan perintah `npm start` dan set port dari environment `PORT` (otomatis didukung). Di Railway, gunakan domain HTTPS yang disediakan Railway. WebSocket memakai endpoint `/ws` dan harus diteruskan oleh reverse proxy.

## Fitur

- Room privat dengan kode dan sandi, maksimum 11 peserta.
- Identitas host memakai token acak khusus tab; peserta tidak dapat mengambil alih kontrol video dengan refresh atau memakai ID sesi yang sama. Identitas dan sesi disimpan per-tab menggunakan sessionStorage.
- Chat, daftar peserta, host, dan kick.
- WebRTC mesh untuk audio/video antarpeserta; host dapat mencabut izin mic/kamera.
- Status kamera dan mikrofon yang sebelumnya diaktifkan disimpan sebagai preferensi lokal dan diminta aktif kembali setelah refresh (browser tetap dapat meminta izin ulang).
- YouTube IFrame Player API dengan sinkronisasi play/pause/posisi dari host.
- Upload video lokal host untuk diputar bersama dengan dukungan HTTP Range agar pemutar dapat melakukan seek.
- Posisi dan status play/pause video disinkronkan dari host, termasuk saat peserta bergabung kembali.

Untuk kompatibilitas galeri, format paling aman adalah MP4 dengan video H.264 dan audio AAC, atau WebM. Format seperti MKV/HEVC/AV1 dapat tidak didukung oleh browser Android tertentu; aplikasi menampilkan pesan jika codec tidak dapat diputar.

Catatan: WebRTC mesh memakai koneksi peer-to-peer dan STUN publik. Jaringan tertentu mungkin membutuhkan TURN server agar koneksi berhasil. Untuk room besar, arsitektur SFU lebih tepat daripada mesh.

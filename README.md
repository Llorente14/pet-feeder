# Pet Feeder — Web App Kontrol (Arduino Uno + HC-06)

Web app (PWA) untuk mengontrol Pet Feeder berbasis **Arduino Uno + modul Bluetooth HC-06** dari HP Android.
Koneksi memakai **Web Serial API lewat Bluetooth RFCOMM (SPP)** — bukan Web Bluetooth, karena HC-06 adalah Bluetooth Classic, bukan BLE.

Tanpa framework, tanpa build step: `index.html`, `app.js`, `style.css`, `manifest.webmanifest`, `sw.js`, `icons/`.

## Fitur

- Hubungkan / putuskan HC-06, indikator status **Terhubung / Belum terhubung**.
- Tombol besar **Beri makan sekarang** (terkunci selama gerbang terbuka, minimal 2,5 detik).
- **Lama gerbang terbuka**: pilihan 1 / 2 / 4 / 6 detik atau isi sendiri (1–60 detik), disimpan di HP dan dikirim ke Arduino saat terhubung.
- Tombol **Buka / Tutup** gerbang dengan status warna (Terbuka hijau, Tertutup merah); tombol posisi yang sedang aktif tidak bisa ditekan lagi.
- **Log** percakapan dengan timestamp (`→` kirim, `←` terima), bisa dikosongkan.
- Mode gelap otomatis, bisa di-install ke layar utama (PWA), jalan offline.

## Protokol (firmware)

| Perintah      | Arti                                   | Contoh balasan              |
|---------------|----------------------------------------|-----------------------------|
| `1`           | Servo buka (ditahan)                   | `Servo: BUKA`               |
| `2`           | Servo tutup                            | `Servo: TUTUP`              |
| `F`           | Beri makan sekarang (buka lalu tutup)  | `Makanan diberikan`         |
| `D<detik>\n`  | Lama buka 1–60 detik, mis. `D4\n`      | `Lama buka: 4 detik`        |
| `A`           | Mode otomatis ON                       | `Auto: ON`                  |
| `M`           | Mode otomatis OFF                      | `Auto: OFF`                 |
| `T<menit>\n`  | Set interval (1–1440), mis. `T480\n`   | —                           |
| `S`           | Minta status                           | `Auto ON, sisa 123 menit`   |

Arduino juga bisa mengirim `Makan terjadwal diberikan` saat jadwal otomatis jalan.
Baud rate: **9600**. Setiap balasan diakhiri newline (`Serial.println`).

## Firmware tes & langkah pengujian

- `firmware/BluetoothTest/` — kode tes kabel HC-06 (ON=`1` LED nyala, OFF=`2` LED mati).
- `firmware/PetFeeder/` — kode utama (servo pin 9, tanpa library tambahan).

HC-06 di pin 0 (RX) dan 1 (TX).
Langkah tes lengkap (upload, Serial Monitor, aplikasi Bluetooth bawaan ON=`1`/OFF=`2`, web app): lihat **[TESTING.md](TESTING.md)**.

## Kebutuhan

- HP Android dengan **Chrome versi terbaru** (Web Serial di Android butuh Chrome versi baru), atau Chrome desktop.
- Halaman dibuka lewat **HTTPS** (GitHub Pages sudah HTTPS) atau `http://localhost`.

## Cara pairing HC-06

1. Nyalakan rangkaian Arduino; LED HC-06 berkedip cepat (belum terhubung).
2. Di HP: **Pengaturan → Bluetooth** → aktifkan Bluetooth → **Sambungkan perangkat baru**.
3. Pilih **HC-06** dan masukkan PIN **1234** (beberapa modul memakai **0000**).
4. Setelah ter-pairing, buka web app → tekan **Hubungkan** → pilih **HC-06** dari daftar.
5. LED HC-06 menyala stabil saat koneksi aktif.

> Pairing cukup sekali. Setelah itu HC-06 akan selalu muncul di daftar pemilih port.

## Menjalankan secara lokal

Web app mengirim `F`, `1`, `2`, `D<detik>` dan `S`. Perintah auto (`A`, `M`, `T`) tetap ada di firmware
dan bisa dikirim dari aplikasi Bluetooth terminal.


```bash
python -m http.server 8000
# buka http://localhost:8000
```

## Deploy ke GitHub Pages

### Opsi A — GitHub Actions (disarankan, workflow sudah disiapkan)

1. Buat repo baru di GitHub, lalu push:
   ```bash
   git remote add origin https://github.com/<username>/pet-feeder.git
   git push -u origin main
   ```
2. Di GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Workflow `.github/workflows/pages.yml` jalan otomatis setiap push ke `main`.
   Cek tab **Actions**; URL situs muncul di sana, mis. `https://<username>.github.io/pet-feeder/`.

### Opsi B — Deploy dari branch

1. Push ke branch `main` (seperti di atas).
2. **Settings → Pages → Source: Deploy from a branch** → Branch **main**, folder **/ (root)** → **Save**.
3. Tunggu 1–2 menit, lalu buka `https://<username>.github.io/pet-feeder/`.

### Install ke layar utama

Buka URL di Chrome Android → menu ⋮ → **Tambahkan ke layar utama** / **Install aplikasi**.

## Troubleshooting

| Masalah | Solusi |
|---|---|
| **HC-06 tidak muncul di daftar** | Pastikan HC-06 **sudah di-pairing** di pengaturan Bluetooth HP. Aktifkan **Bluetooth** dan **Lokasi** (GPS). Pastikan Chrome diizinkan akses Perangkat terdekat. |
| Muncul pesan "Browser tidak mendukung Web Serial" | Pakai **Chrome terbaru** dan buka lewat **HTTPS** (bukan `http://` atau file lokal). Browser lain (Firefox, Samsung Internet) belum mendukung. |
| "Gagal membuka koneksi" | HC-06 mati / di luar jangkauan / sedang terhubung ke aplikasi lain (mis. Serial Bluetooth Terminal). Putuskan aplikasi lain lalu coba lagi. |
| Terhubung tapi tidak ada balasan | Cek **baud rate 9600** di firmware, kabel TX/RX HC-06 tersilang (TX→RX, RX→TX, RX HC-06 pakai pembagi tegangan), dan HC-06 tidak bentrok dengan Serial Monitor/USB di pin 0/1. |
| Toggle Auto kembali ke posisi semula | Arduino tidak membalas dalam 3 detik. Tekan **Cek status**. |
| Tampilan tidak berubah setelah update | Service worker memakai cache. Tutup semua tab app lalu buka lagi, atau naikkan versi `CACHE` di `sw.js`. |

## Struktur file

```
index.html             UI
style.css              Gaya (mobile-first, mode gelap)
app.js                 Logika koneksi, protokol, simulasi
manifest.webmanifest   Manifest PWA
sw.js                  Service worker (cache offline)
icons/                 Ikon app (SVG + PNG)
firmware/              Sketch Arduino (tes + utama)
TESTING.md             Panduan pengujian
.github/workflows/     Deploy GitHub Pages
```

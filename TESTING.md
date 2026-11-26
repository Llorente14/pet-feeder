# Panduan Tes Pet Feeder (Arduino Uno + HC-06)

Firmware tes: [`firmware/PetFeederTest/PetFeederTest.ino`](firmware/PetFeederTest/PetFeederTest.ino)

Firmware ini bisa dites **tanpa servo**: LED dan buzzer di shield jadi tanda.

| Indikator | Arti |
|---|---|
| LED pin 13 kedip + buzzer "bip" | Sedang memberi makan |
| LED pin 10 nyala | Mode auto ON |

## Perintah yang diterima

| Kirim | Dari | Aksi | Balasan |
|---|---|---|---|
| `F` atau `3` | web app / aplikasi | Beri makan | `Makanan diberikan` |
| `A` atau `1` | web app / aplikasi (tombol ON) | Auto ON | `Auto: ON` |
| `M` atau `2` | web app / aplikasi (tombol OFF) | Auto OFF | `Auto: OFF` |
| `T480` + newline | web app | Interval 480 menit | `Interval: 480 menit` |
| `S` | web app | Status | `Auto ON, sisa 123 menit` / `Auto OFF, interval 480 menit` |

`1`/`2` dipakai agar tombol ON/OFF di aplikasi Bluetooth bawaan langsung bisa dipakai.

---

## Rangkaian HC-06

| HC-06 | Arduino Uno |
|---|---|
| VCC | 5V |
| GND | GND |
| TXD | pin 0 (RX) |
| RXD | pin 1 (TX) — sebaiknya lewat pembagi tegangan (1kΩ + 2kΩ) |

Servo (opsional): sinyal → pin 9, VCC → 5V, GND → GND.

---

## Tahap 1 — Upload firmware (HC-06 harus DICABUT)

HC-06 dan USB **sama-sama memakai pin 0/1**. Kalau HC-06 masih terpasang saat upload, upload biasanya gagal dengan error seperti `avrdude: stk500_getsync(): not in sync`.

1. **Cabut kabel TXD/RXD HC-06** dari pin 0/1 (atau cabut HC-06 dari breadboard).
2. Buka `PetFeederTest.ino` di Arduino IDE → Board **Arduino Uno** → pilih Port COM.
3. Klik **Upload**, tunggu sampai muncul **Done uploading**.
4. HC-06 **jangan dipasang dulu**. Lanjut ke Tahap 2.

> Setiap kali upload ulang, cabut lagi TX/RX HC-06.

## Tahap 2 — Tes lewat Serial Monitor (tanpa Bluetooth)

Tahap ini memastikan firmware benar sebelum melibatkan Bluetooth.

1. Buka **Serial Monitor**, atur **9600 baud** dan **Newline**.
2. Tekan tombol reset Arduino. Harus muncul `Pet Feeder siap`.
3. Ketik perintah satu per satu, lalu Enter:

| Ketik | Hasil yang diharapkan |
|---|---|
| `S` | `Auto OFF, interval 480 menit` |
| `F` | LED 13 kedip + bip, lalu `Makanan diberikan` |
| `1` | LED 10 nyala, `Auto: ON` |
| `S` | `Auto ON, sisa 480 menit` |
| `T1` | `Interval: 1 menit` |
| *(tunggu ±1 menit)* | LED 13 kedip + bip, `Makan terjadwal diberikan` |
| `2` | LED 10 mati, `Auto: OFF` |
| `T0` | `Interval tidak valid (1-1440)` |
| `T9999` | `Interval tidak valid (1-1440)` |
| `x` | `Perintah tidak dikenal: x` |

Kalau semua cocok, firmware sudah benar.

## Tahap 3 — Tes dengan aplikasi Bluetooth bawaan (ON = 1, OFF = 2)

1. **Tutup Serial Monitor**. Kalau tidak ditutup, HC-06 masih jalan, tapi jangan mengetik apa pun di sana.
2. Pasang lagi TXD/RXD HC-06 ke pin 0/1. Arduino boleh tetap diberi daya dari USB atau dari adaptor.
3. LED HC-06 berkedip cepat, artinya HC-06 belum terhubung.
4. Di HP: pairing HC-06 (PIN `1234` / `0000`) kalau belum pernah.
5. Buka aplikasi Bluetooth bawaan → connect ke HC-06. LED HC-06 sekarang menyala stabil.
6. Tes:
   - Tekan **ON** (kirim `1`) → LED 10 nyala. Kalau aplikasi punya layar terminal, muncul `Auto: ON`.
   - Tekan **OFF** (kirim `2`) → LED 10 mati, `Auto: OFF`.
   - Kalau aplikasi punya terminal: kirim `3` → bip + `Makanan diberikan`.
7. **Putuskan (disconnect) aplikasi bawaan.**
   HC-06 hanya bisa menerima **satu koneksi**, jadi web app tidak bisa terhubung selama aplikasi lain masih tersambung.

## Tahap 4 — Tes web app

Web app harus dibuka lewat **HTTPS**. Ada dua pilihan:

- **Di HP (Chrome Android):** deploy dulu ke GitHub Pages (lihat README), lalu buka URL `https://<username>.github.io/pet-feeder/`.
- **Di laptop (Chrome desktop) dengan Bluetooth:** pairing HC-06 di Windows (Settings → Bluetooth & devices → Add device), lalu dari folder `pet-feeder` jalankan `python -m http.server 8000` dan buka `http://localhost:8000` (localhost dianggap aman, jadi boleh tanpa HTTPS).

Langkah tes:

1. Pastikan **Mode Simulasi OFF**.
2. Tekan **Hubungkan** → pilih **HC-06** → status menjadi **Terhubung**. Log menampilkan `→ S` dan `← Auto OFF, interval 480 menit`.
3. Centang setiap hasil berikut:

- [ ] **Beri makan sekarang** → LED 13 + bip, log `← Makanan diberikan`, tombol terkunci 2,5 detik.
- [ ] Toggle **Auto** ON → LED 10 nyala, log `← Auto: ON`, hitung mundur muncul.
- [ ] Preset **1 menit (tes)** → `← Interval: 1 menit`, hitung mundur ≈ 00:00:59.
- [ ] Tunggu 1 menit → bip + `← Makan terjadwal diberikan`, hitung mundur mulai lagi.
- [ ] Ketik interval `2000` → muncul pesan error, tombol Simpan nonaktif.
- [ ] **Cek status** → `← Auto ON, sisa N menit`, hitung mundur diperbarui.
- [ ] Toggle **Auto** OFF → LED 10 mati, hitung mundur menampilkan "Auto OFF".

## Tahap 5 — Tes putus koneksi

- [ ] Tekan **Putuskan** → status **Belum terhubung**, semua tombol nonaktif, LED HC-06 kembali berkedip cepat.
- [ ] Hubungkan lagi, lalu **cabut daya Arduino** → dalam beberapa detik log menampilkan `⚠ Koneksi hilang.` / `Perangkat terputus.` dan status kembali **Belum terhubung**.
- [ ] Nyalakan lagi Arduino → **Hubungkan** → bisa terhubung lagi tanpa reload halaman.

> Catatan: setiap kali HC-06 terhubung, Arduino **tidak** reset (beda dengan USB). Jadi status auto/interval tetap tersimpan selama Arduino menyala. Kalau Arduino mati, kembali ke default (Auto OFF, 480 menit).

---

## Troubleshooting

| Gejala | Penyebab & solusi |
|---|---|
| Upload gagal `not in sync` | HC-06 masih terpasang di pin 0/1. Cabut TX/RX lalu upload lagi. |
| Serial Monitor tidak menampilkan apa-apa | Baud harus **9600**. Tekan reset. |
| Karakter acak di log | Baud HC-06 bukan 9600 (default HC-06 = 9600). |
| Terhubung tapi tidak ada balasan | TX/RX tertukar. TXD HC-06 → pin 0, RXD HC-06 → pin 1. |
| `Perintah tidak dikenal: …` | Aplikasi mengirim karakter lain. Cek pengaturan tombol di aplikasi. |
| Web app tidak menemukan HC-06 | Aplikasi lain masih tersambung, atau HC-06 belum di-pairing / Bluetooth + Lokasi mati. |
| Arduino reset saat servo bergerak | Servo menarik arus besar. Pakai catu daya 5V terpisah untuk servo (GND disatukan). |

## Memakai servo

1. Arduino IDE → **Tools → Manage Libraries** → cari **Servo** (by Arduino) → **Install**.
2. Di `PetFeederTest.ino` ubah `#define PAKAI_SERVO 0` menjadi `1`.
3. Atur `SERVO_BUKA`, `SERVO_TUTUP`, dan `LAMA_BUKA_MS` sesuai mekanisme wadah pakan.

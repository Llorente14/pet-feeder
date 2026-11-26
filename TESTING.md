# Panduan Tes Pet Feeder (Arduino Uno + HC-06)

| Sketch | Fungsi |
|---|---|
| [`firmware/BluetoothTest/BluetoothTest.ino`](firmware/BluetoothTest/BluetoothTest.ino) | Kode **tes**: cek kabel HC-06 di pin 0/1. ON (`1`) = LED nyala, OFF (`2`) = LED mati. |
| [`firmware/PetFeeder/PetFeeder.ino`](firmware/PetFeeder/PetFeeder.ino) | Kode **utama**: servo buka/tutup, beri makan, mode auto, interval, status. Dipakai bersama web app. |

Keduanya memakai **pin 0 (RX) dan pin 1 (TX)** (`Serial`, 9600 baud) dan tidak butuh library tambahan.

## Rangkaian

| Arduino Uno | HC-06 | Keterangan |
|---|---|---|
| 5V | VCC | |
| GND | GND | |
| pin 0 (RX) | TXD | HP → Arduino (perintah). **Wajib** |
| pin 1 (TX) | RXD | Arduino → HP (balasan). Sebaiknya lewat pembagi tegangan 1kΩ + 2kΩ |

> Gambar di modul praktikum hanya menyambungkan **TXD → RX (pin 0)**. Itu cukup untuk **mengirim** perintah (LED/servo tetap jalan),
> tapi HP **tidak menerima balasan**: log web app kosong, status & hitung mundur tidak muncul.
> Tambahkan kabel **pin 1 → RXD** supaya semua fitur web app jalan.

Servo (kode utama): sinyal → **pin 9**, merah → 5V, coklat/hitam → GND.

LED yang dipakai = LED **"L"** bawaan board (pin 13), jadi tidak perlu LED tambahan.

---

## Aturan upload (berlaku untuk kedua sketch)

USB dan HC-06 **sama-sama memakai pin 0/1**.

1. **Cabut kabel TXD HC-06 dari pin 0** (atau cabut HC-06-nya).
2. Upload sketch.
3. Setelah **Done uploading**, pasang lagi kabelnya.

Kalau lupa, upload gagal dengan error seperti `avrdude: stk500_getsync(): not in sync`.

---

## Tahap 1 — Kode tes (`BluetoothTest.ino`)

1. Upload `BluetoothTest.ino` (ikuti aturan upload di atas).
2. Pasang lagi HC-06. LED HC-06 berkedip cepat, artinya HC-06 belum terhubung.
3. Pairing HC-06 di HP (PIN `1234` / `0000`) kalau belum pernah.
4. Buka aplikasi Bluetooth bawaan → connect ke HC-06. LED HC-06 sekarang menyala stabil.
5. Cek:

| Aksi | Hasil kalau benar | Kalau gagal |
|---|---|---|
| Tekan **ON** (`1`) | LED "L" Arduino **nyala** | Kabel TXD → pin 0 salah/longgar |
| Tekan **OFF** (`2`) | LED "L" **mati** | sama seperti di atas |
| Buka terminal aplikasi, tunggu 5 detik | Muncul `Halo dari Arduino, t=… detik` | Kabel pin 1 → RXD belum dipasang/salah |
| Kirim `1` dari terminal | Muncul `Terima 1 -> LED ON` | sama seperti di atas |

Bisa juga dites lewat **Serial Monitor** (9600 baud) tanpa HC-06 terpasang: ketik `1` / `2`.

Kalau ON/OFF sudah jalan, kabel HC-06 sudah benar. Lanjut ke Tahap 2.

## Tahap 2 — Kode utama (`PetFeeder.ino`) + aplikasi bawaan

1. Upload `PetFeeder.ino` (cabut TXD dulu!), lalu pasang lagi.
2. Saat menyala, servo bergerak ke posisi **tutup**.
3. Dari aplikasi bawaan:

| Kirim | Hasil |
|---|---|
| ON (`1`) | Servo **buka** dan tetap terbuka. Balasan `Servo: BUKA` |
| OFF (`2`) | Servo **tutup**. Balasan `Servo: TUTUP` |
| `3` (dari terminal) | Servo buka ±1 detik lalu tutup. Balasan `Makanan diberikan` |

4. **Disconnect aplikasi bawaan.** HC-06 hanya bisa tersambung ke satu aplikasi sekaligus.

## Tahap 3 — Kode utama + web app

Buka web app lewat **HTTPS** (GitHub Pages) di Chrome Android. Kalau pakai laptop dengan Bluetooth, bisa juga lewat `http://localhost:8000` (jalankan `python -m http.server 8000` di folder `pet-feeder`).

1. **Mode Simulasi OFF** → **Hubungkan** → pilih HC-06 → status **Terhubung**.
2. Checklist:

- [ ] Log menampilkan `← Auto OFF, interval 480 menit, servo TUTUP` (balasan `S` otomatis).
- [ ] **Buka** → servo buka & tertahan, posisi "Buka", `← Servo: BUKA`.
- [ ] **Tutup** → servo tutup, posisi "Tutup", `← Servo: TUTUP`.
- [ ] **Beri makan sekarang** → servo buka-tutup, `← Makanan diberikan`, tombol terkunci 2,5 detik.
- [ ] Toggle **Auto** ON → LED "L" nyala, `← Auto: ON`, hitung mundur muncul.
- [ ] Preset **1 menit (tes)** → `← Interval: 1 menit`.
- [ ] Tunggu ±1 menit → servo bergerak, `← Makan terjadwal diberikan`.
- [ ] **Cek status** → `← Auto ON, sisa N menit`.
- [ ] Toggle **Auto** OFF → LED "L" mati.
- [ ] **Putuskan** → status Belum terhubung, tombol nonaktif.
- [ ] Hubungkan lagi, lalu cabut daya Arduino → muncul `Koneksi hilang`.

> Kalau kabel pin 1 → RXD **tidak** dipasang: perintah tetap jalan (servo/LED bergerak),
> tapi log tidak ada `←`. Toggle Auto menampilkan "Terkirim, belum dikonfirmasi Arduino".

---

## Troubleshooting

| Gejala | Penyebab & solusi |
|---|---|
| Upload gagal `not in sync` | TXD HC-06 masih di pin 0. Cabut, upload, pasang lagi. |
| ON/OFF tidak berpengaruh | TXD HC-06 harus ke **pin 0** (RX), bukan pin 1. |
| Tidak ada balasan di HP/web app | Kabel **pin 1 → RXD** belum dipasang atau terbalik. |
| Karakter acak | Baud harus 9600 (default HC-06). |
| Web app tidak menemukan HC-06 | Aplikasi lain masih tersambung, HC-06 belum di-pairing, atau Bluetooth/Lokasi mati. |
| Arduino reset / HC-06 putus saat servo bergerak | Arus servo terlalu besar. Pakai catu 5V terpisah untuk servo, GND disatukan. |
| Servo kurang/lebih membuka | Ubah `SERVO_BUKA`, `SERVO_TUTUP`, `LAMA_BUKA_MS` di `PetFeeder.ino`. |

## Servo cuma berdengung / tidak bergerak

Cek berurutan:

1. **Upload `firmware/ServoTest/ServoTest.ino`** dengan **plat/horn dilepas**. Servo harus bergerak 0° ↔ 90° setiap 2 detik.
   - Bergerak mulus → daya & kabel benar. Pasang plat lalu tes lagi.
   - Berdengung/diam → masalah daya atau kabel (lanjut ke no. 2–4).
2. **GND bersama:** GND adaptor 5V **wajib** tersambung ke GND Arduino. Tanpa ini, sinyal pin 9 tidak punya acuan dan servo cuma berdengung atau bergetar.
3. **Daya:** pakai adaptor **5V ≥ 2A** ke rel breadboard (bukan ke jack DC Arduino). Ukur tegangan di kabel merah–coklat servo saat bergerak: harus ±4,8–5,2V. Kalau turun di bawah 4,5V, adaptor/kabel terlalu lemah.
4. **Kabel sinyal** oranye/kuning harus di **pin 9** (bukan pin 10).
5. **Mekanik:** kalau tanpa plat servo mulus, tapi dengan plat berdengung, berarti plat bergesekan dengan corong/dinding atau sekrup horn terlalu kencang. Beri jarak 3–5 mm.
6. **Posisi ujung:** kalau berdengung terus di posisi tutup, ubah `SERVO_TUTUP` di `PetFeeder.ino` jadi `5`–`10` (sebagian SG90 tidak sampai 0° penuh).

`PetFeeder.ino` memakai PWM hardware Timer1 di pin 9 dan **mematikan sinyal 0,7 detik setelah servo bergerak**, jadi servo diam dan tidak berdengung saat menunggu.

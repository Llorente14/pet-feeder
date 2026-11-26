/*
 * TES KONEKSI BLUETOOTH HC-06 (Arduino Uno)
 *
 * Tujuan: memastikan kabel HC-06 di pin 0/1 benar sebelum memakai kode utama.
 *
 * Rangkaian:
 *   HC-06 VCC -> 5V
 *   HC-06 GND -> GND
 *   HC-06 TXD -> pin 0 (RX)   : HP -> Arduino (WAJIB)
 *   HC-06 RXD -> pin 1 (TX)   : Arduino -> HP (supaya balasan muncul di HP)
 *
 * Aplikasi Bluetooth bawaan:
 *   tombol ON  kirim '1' -> LED 13 (LED "L" di board) NYALA
 *   tombol OFF kirim '2' -> LED 13 MATI
 *
 * Setiap 5 detik Arduino mengirim "Halo dari Arduino" -> kalau pesan ini
 * muncul di HP, berarti kabel pin 1 -> RXD sudah benar.
 *
 * PENTING: cabut kabel TXD HC-06 dari pin 0 saat upload, pasang lagi setelah selesai.
 */

const int LED = 13;                 // LED bawaan Arduino Uno (label "L")
unsigned long waktuHalo = 0;

void setup() {
  pinMode(LED, OUTPUT);
  digitalWrite(LED, LOW);
  Serial.begin(9600);               // HC-06 default 9600 baud, pin 0/1
  Serial.println("Tes Bluetooth siap");
}

void loop() {
  if (Serial.available() > 0) {
    char data = Serial.read();

    if (data == '1') {
      digitalWrite(LED, HIGH);
      Serial.println("Terima 1 -> LED ON");
    } else if (data == '2') {
      digitalWrite(LED, LOW);
      Serial.println("Terima 2 -> LED OFF");
    } else if (data != '\r' && data != '\n') {
      Serial.print("Terima: ");
      Serial.println(data);
    }
  }

  if (millis() - waktuHalo >= 5000) {
    waktuHalo = millis();
    Serial.print("Halo dari Arduino, t=");
    Serial.print(millis() / 1000);
    Serial.println(" detik");
  }
}

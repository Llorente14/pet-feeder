/*
 * TES SERVO SAJA (tanpa Bluetooth)
 *
 * Servo bergerak sendiri: 0° -> 90° -> 0° setiap 2 detik.
 * Dipakai untuk memastikan daya, GND, dan mekanik servo benar.
 *
 * Langkah:
 *   1. Lepas dulu plat gerbang / horn dari servo (tes tanpa beban).
 *   2. Upload, lihat apakah servo berputar mulus.
 *   3. Kalau mulus, pasang plat lagi dan ulangi. Kalau sekarang berdengung/macet,
 *      berarti plat bergesekan dengan corong atau dinding.
 *
 * Rangkaian: oranye -> pin 9, merah -> 5V, coklat -> GND.
 * Serial Monitor 9600 menampilkan sudut sekarang.
 */

const int SERVO_PIN = 9;                    // OC1A (Timer1)

void servoInit() {
  pinMode(SERVO_PIN, OUTPUT);
  TCCR1A = _BV(WGM11) | _BV(COM1A1);
  TCCR1B = _BV(WGM13) | _BV(WGM12) | _BV(CS11);    // 50 Hz, 0,5 us per tick
  ICR1 = 39999;
}

void servoTulis(int sudut) {
  long us = map(constrain(sudut, 0, 180), 0, 180, 544, 2400);
  OCR1A = (unsigned int)(us * 2);
}

void setup() {
  Serial.begin(9600);
  servoInit();
  Serial.println("Tes servo mulai");
}

void loop() {
  servoTulis(0);
  Serial.println("Sudut 0 (TUTUP)");
  delay(2000);
  servoTulis(90);
  Serial.println("Sudut 90 (BUKA)");
  delay(2000);
}

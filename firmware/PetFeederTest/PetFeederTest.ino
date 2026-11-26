/*
 * Pet Feeder — firmware TES (Arduino Uno + HC-06)
 *
 * Bisa dites TANPA servo: LED + buzzer di shield jadi indikator.
 * HC-06 di hardware Serial (pin 0/1), 9600 baud — sama seperti tugas Pertemuan 12/13.
 *
 * Perintah (web app Pet Feeder):
 *   F          beri makan sekarang     -> "Makanan diberikan"
 *   A          auto ON                 -> "Auto: ON"
 *   M          auto OFF                -> "Auto: OFF"
 *   T<menit>\n set interval 1..1440    -> "Interval: N menit"
 *   S          status                  -> "Auto ON, sisa N menit" / "Auto OFF, interval N menit"
 * Perintah tambahan (aplikasi Bluetooth default, tombol ON/OFF):
 *   1          = auto ON  (sama dengan A)
 *   2          = auto OFF (sama dengan M)
 *   3          = beri makan (sama dengan F)
 *
 * Indikator (shield, aktif LOW):
 *   LED pin 13 = kedip saat memberi makan
 *   LED pin 10 = nyala saat mode auto ON
 *   Buzzer pin 3 = bunyi pendek saat memberi makan
 *   Servo (opsional) di pin 9: 0° = tutup, 90° = buka
 *
 * Servo: ubah PAKAI_SERVO jadi 1 SETELAH install library "Servo"
 * (Arduino IDE: Tools -> Manage Libraries -> cari "Servo" by Arduino -> Install).
 */

#define PAKAI_SERVO 0

#if PAKAI_SERVO
#include <Servo.h>
#endif

// ---------- Pin ----------
const int LED_FEED   = 13;
const int LED_AUTO   = 10;
const int BUZZER     = 3;
const int SERVO_PIN  = 9;

// Shield multi-function: LED & buzzer menyala saat LOW.
const int ON_LEVEL  = LOW;
const int OFF_LEVEL = HIGH;

// ---------- Servo ----------
const int SERVO_TUTUP = 0;
const int SERVO_BUKA  = 90;
const unsigned long LAMA_BUKA_MS = 1000;   // lama katup terbuka

// ---------- State ----------
#if PAKAI_SERVO
Servo servo;
#endif
bool autoOn = false;
unsigned int intervalMenit = 480;          // default 8 jam
unsigned long jadwalMulai = 0;             // millis() saat hitungan dimulai

// Parser perintah T<menit>
bool bacaT = false;
unsigned long nilaiT = 0;
byte digitT = 0;
unsigned long waktuDigitT = 0;
const unsigned long T_TIMEOUT_MS = 800;    // kalau tanpa newline (Serial Monitor "No line ending")

void setLed(int pin, bool nyala) {
  digitalWrite(pin, nyala ? ON_LEVEL : OFF_LEVEL);
}

unsigned long intervalMs() {
  return (unsigned long)intervalMenit * 60000UL;
}

void beriMakan() {
  setLed(LED_FEED, true);
  setLed(BUZZER, true);
#if PAKAI_SERVO
  servo.attach(SERVO_PIN);
  servo.write(SERVO_BUKA);
#endif
  delay(150);
  setLed(BUZZER, false);
  delay(LAMA_BUKA_MS - 150);
#if PAKAI_SERVO
  servo.write(SERVO_TUTUP);
  delay(400);                              // beri waktu servo kembali
  servo.detach();                          // cegah servo bergetar/panas
#endif
  setLed(LED_FEED, false);
}

void setAuto(bool on) {
  autoOn = on;
  setLed(LED_AUTO, on);
  if (on) jadwalMulai = millis();          // hitung dari sekarang
  Serial.println(on ? "Auto: ON" : "Auto: OFF");
}

void kirimStatus() {
  if (autoOn) {
    unsigned long lewat = millis() - jadwalMulai;
    unsigned long sisaMs = lewat >= intervalMs() ? 0 : intervalMs() - lewat;
    unsigned long sisaMenit = (sisaMs + 59999UL) / 60000UL;   // pembulatan ke atas
    Serial.print("Auto ON, sisa ");
    Serial.print(sisaMenit);
    Serial.println(" menit");
  } else {
    Serial.print("Auto OFF, interval ");
    Serial.print(intervalMenit);
    Serial.println(" menit");
  }
}

void selesaiT() {
  if (digitT > 0 && nilaiT >= 1 && nilaiT <= 1440) {
    intervalMenit = (unsigned int)nilaiT;
    jadwalMulai = millis();
    Serial.print("Interval: ");
    Serial.print(intervalMenit);
    Serial.println(" menit");
  } else {
    Serial.println("Interval tidak valid (1-1440)");
  }
  bacaT = false;
  nilaiT = 0;
  digitT = 0;
}

void prosesChar(char c) {
  if (bacaT) {
    if (c >= '0' && c <= '9') {
      if (digitT < 5) nilaiT = nilaiT * 10 + (c - '0');
      digitT++;
      waktuDigitT = millis();
      return;
    }
    if (c == ' ') return;
    selesaiT();                            // newline / karakter lain menutup perintah T
    if (c == '\n' || c == '\r') return;
  }

  switch (c) {
    case 'F': case 'f': case '3':
      beriMakan();
      Serial.println("Makanan diberikan");
      break;
    case 'A': case 'a': case '1':
      setAuto(true);
      break;
    case 'M': case 'm': case '2':
      setAuto(false);
      break;
    case 'S': case 's':
      kirimStatus();
      break;
    case 'T': case 't':
      bacaT = true;
      nilaiT = 0;
      digitT = 0;
      waktuDigitT = millis();
      break;
    case '\n': case '\r': case ' ':
      break;                               // abaikan line ending dari aplikasi/Serial Monitor
    default:
      Serial.print("Perintah tidak dikenal: ");
      Serial.println(c);
  }
}

void setup() {
  pinMode(LED_FEED, OUTPUT);
  pinMode(LED_AUTO, OUTPUT);
  pinMode(BUZZER, OUTPUT);
  setLed(LED_FEED, false);
  setLed(LED_AUTO, false);
  setLed(BUZZER, false);

#if PAKAI_SERVO
  servo.attach(SERVO_PIN);
  servo.write(SERVO_TUTUP);
  delay(400);
  servo.detach();
#endif

  Serial.begin(9600);
  Serial.println("Pet Feeder siap");
}

void loop() {
  while (Serial.available() > 0) {
    prosesChar((char)Serial.read());
  }

  // Perintah T tanpa newline -> selesaikan setelah jeda.
  if (bacaT && millis() - waktuDigitT > T_TIMEOUT_MS) {
    selesaiT();
  }

  // Jadwal otomatis
  if (autoOn && millis() - jadwalMulai >= intervalMs()) {
    jadwalMulai += intervalMs();
    beriMakan();
    Serial.println("Makan terjadwal diberikan");
  }
}

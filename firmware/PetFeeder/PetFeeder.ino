/*
 * PET FEEDER — kode utama (Arduino Uno + HC-06 + servo SG90)
 *
 * Rangkaian:
 *   HC-06 VCC   -> 5V
 *   HC-06 GND   -> GND
 *   HC-06 TXD   -> pin 0 (RX)   : perintah dari HP (WAJIB)
 *   HC-06 RXD   -> pin 1 (TX)   : balasan ke HP (log & status tombol)
 *   Servo oranye/kuning (sinyal) -> pin 9 (WAJIB pin 9, pakai Timer1)
 *   Servo merah  -> +5V (rel adaptor 5V 2A atau pin 5V Arduino)
 *   Servo coklat -> GND  (GND adaptor HARUS disatukan dengan GND Arduino)
 *
 * Servo digerakkan dengan PWM hardware Timer1 (pin 9): pulsa stabil, tanpa library.
 * Setelah bergerak, sinyal dimatikan (seperti servo.detach()) supaya servo tidak berdengung.
 *
 * Perintah:
 *   1             gerbang BUKA            -> "Servo: BUKA"
 *   2             gerbang TUTUP           -> "Servo: TUTUP"
 *   F atau 3      beri makan sekarang     -> "Makanan diberikan"  (buka selama "lama buka", lalu tutup)
 *   D<detik>\n    lama buka 1..60 detik   -> "Lama buka: N detik"
 *   A             auto ON                 -> "Auto: ON"
 *   M             auto OFF                -> "Auto: OFF"
 *   T<menit>\n    interval 1..1440 menit  -> "Interval: N menit"
 *   S             status                  -> "Auto OFF, interval 480 menit, buka 1 detik, servo TUTUP"
 *   Otomatis      saat jadwal tiba        -> "Makan terjadwal diberikan"
 *
 * LED 13 (LED "L" di board): nyala = auto ON, kedip = sedang memberi makan.
 *
 * PENTING: cabut kabel TXD HC-06 dari pin 0 saat upload, pasang lagi setelah selesai.
 */

// ---------- Pin ----------
const int LED       = 13;
const int SERVO_PIN = 9;                    // OC1A, jangan diganti

// ---------- Servo (sesuaikan dengan mekanisme) ----------
// Kalau servo masih berdengung di posisi tutup, naikkan SERVO_TUTUP ke 5–10.
const int SERVO_TUTUP = 0;                  // derajat
const int SERVO_BUKA  = 90;                 // derajat
const unsigned long LAMA_GERAK_MS = 700;    // waktu servo sampai tujuan, lalu sinyal dimatikan
const int PULSA_MIN_US = 544;               // 0°
const int PULSA_MAX_US = 2400;              // 180°
const unsigned int LAMA_BUKA_MAX_DETIK = 60;

// ---------- State ----------
int servoSudut = SERVO_TUTUP;
bool servoAktif = false;
unsigned long servoMulai = 0;

unsigned int lamaBukaDetik = 1;             // diubah lewat perintah D<detik>

bool autoOn = false;
unsigned int intervalMenit = 480;           // default 8 jam
unsigned long jadwalMulai = 0;

// Parser perintah berangka: T<menit> dan D<detik>
char jenisAngka = 0;                        // 'T', 'D', atau 0 (tidak sedang membaca)
unsigned long nilaiAngka = 0;
byte digitAngka = 0;
unsigned long waktuDigit = 0;
const unsigned long ANGKA_TIMEOUT_MS = 800; // untuk aplikasi yang tidak mengirim newline

unsigned long intervalMs() {
  return (unsigned long)intervalMenit * 60000UL;
}

// ---------- Servo via Timer1 (Fast PWM, TOP = ICR1, 50 Hz, resolusi 0,5 us) ----------
void servoInit() {
  pinMode(SERVO_PIN, OUTPUT);
  digitalWrite(SERVO_PIN, LOW);
  TCCR1A = _BV(WGM11);
  TCCR1B = _BV(WGM13) | _BV(WGM12) | _BV(CS11);   // prescaler 8 -> 0,5 us per tick
  ICR1 = 39999;                                    // 40000 tick = 20 ms
}

void servoTulis(int sudut) {
  sudut = constrain(sudut, 0, 180);
  long us = map(sudut, 0, 180, PULSA_MIN_US, PULSA_MAX_US);
  OCR1A = (unsigned int)(us * 2);
  TCCR1A |= _BV(COM1A1);                           // sambungkan PWM ke pin 9
  servoSudut = sudut;
  servoAktif = true;
  servoMulai = millis();
}

void servoLepas() {
  TCCR1A &= ~_BV(COM1A1);                          // putuskan PWM -> servo diam, tidak berdengung
  digitalWrite(SERVO_PIN, LOW);
  servoAktif = false;
}

// ---------- Aksi ----------
void beriMakan() {
  digitalWrite(LED, HIGH);
  servoTulis(SERVO_BUKA);
  delay((unsigned long)lamaBukaDetik * 1000UL);
  digitalWrite(LED, LOW);
  servoTulis(SERVO_TUTUP);                         // dilepas otomatis di loop()
  delay(150);
  digitalWrite(LED, autoOn ? HIGH : LOW);
}

void setAuto(bool on) {
  autoOn = on;
  digitalWrite(LED, on ? HIGH : LOW);
  if (on) jadwalMulai = millis();
  Serial.println(on ? "Auto: ON" : "Auto: OFF");
}

void kirimStatus() {
  if (autoOn) {
    unsigned long lewat = millis() - jadwalMulai;
    unsigned long sisaMs = lewat >= intervalMs() ? 0 : intervalMs() - lewat;
    unsigned long sisaMenit = (sisaMs + 59999UL) / 60000UL;
    Serial.print("Auto ON, sisa ");
    Serial.print(sisaMenit);
    Serial.print(" menit");
  } else {
    Serial.print("Auto OFF, interval ");
    Serial.print(intervalMenit);
    Serial.print(" menit");
  }
  Serial.print(", buka ");
  Serial.print(lamaBukaDetik);
  Serial.print(" detik");
  Serial.println(servoSudut == SERVO_TUTUP ? ", servo TUTUP" : ", servo BUKA");
}

void selesaiAngka() {
  bool ada = digitAngka > 0;
  if (jenisAngka == 'T') {
    if (ada && nilaiAngka >= 1 && nilaiAngka <= 1440) {
      intervalMenit = (unsigned int)nilaiAngka;
      jadwalMulai = millis();
      Serial.print("Interval: ");
      Serial.print(intervalMenit);
      Serial.println(" menit");
    } else {
      Serial.println("Interval tidak valid (1-1440)");
    }
  } else if (jenisAngka == 'D') {
    if (ada && nilaiAngka >= 1 && nilaiAngka <= LAMA_BUKA_MAX_DETIK) {
      lamaBukaDetik = (unsigned int)nilaiAngka;
      Serial.print("Lama buka: ");
      Serial.print(lamaBukaDetik);
      Serial.println(" detik");
    } else {
      Serial.println("Lama buka tidak valid (1-60)");
    }
  }
  jenisAngka = 0;
  nilaiAngka = 0;
  digitAngka = 0;
}

void mulaiAngka(char jenis) {
  jenisAngka = jenis;
  nilaiAngka = 0;
  digitAngka = 0;
  waktuDigit = millis();
}

void prosesChar(char c) {
  if (jenisAngka) {
    if (c >= '0' && c <= '9') {
      if (digitAngka < 5) nilaiAngka = nilaiAngka * 10 + (c - '0');
      digitAngka++;
      waktuDigit = millis();
      return;
    }
    if (c == ' ') return;
    selesaiAngka();
    if (c == '\n' || c == '\r') return;
  }

  switch (c) {
    case '1':
      servoTulis(SERVO_BUKA);
      Serial.println("Servo: BUKA");
      break;
    case '2':
      servoTulis(SERVO_TUTUP);
      Serial.println("Servo: TUTUP");
      break;
    case 'F': case 'f': case '3':
      beriMakan();
      Serial.println("Makanan diberikan");
      break;
    case 'A': case 'a':
      setAuto(true);
      break;
    case 'M': case 'm':
      setAuto(false);
      break;
    case 'S': case 's':
      kirimStatus();
      break;
    case 'T': case 't':
      mulaiAngka('T');
      break;
    case 'D': case 'd':
      mulaiAngka('D');
      break;
    case '\n': case '\r': case ' ':
      break;
    default:
      Serial.print("Perintah tidak dikenal: ");
      Serial.println(c);
  }
}

void setup() {
  pinMode(LED, OUTPUT);
  digitalWrite(LED, LOW);

  servoInit();
  servoTulis(SERVO_TUTUP);                  // pastikan gerbang tertutup saat menyala

  Serial.begin(9600);                       // HC-06 di pin 0/1
  Serial.println("Pet Feeder siap");
}

void loop() {
  while (Serial.available() > 0) {
    prosesChar((char)Serial.read());
  }

  // Matikan sinyal setelah servo sampai tujuan -> tidak berdengung.
  if (servoAktif && millis() - servoMulai >= LAMA_GERAK_MS) {
    servoLepas();
  }

  if (jenisAngka && millis() - waktuDigit > ANGKA_TIMEOUT_MS) {
    selesaiAngka();
  }

  if (autoOn && millis() - jadwalMulai >= intervalMs()) {
    jadwalMulai += intervalMs();
    beriMakan();
    Serial.println("Makan terjadwal diberikan");
  }
}

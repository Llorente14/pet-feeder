/*
 * PET FEEDER — kode utama (Arduino Uno + HC-06 + servo)
 *
 * Rangkaian:
 *   HC-06 VCC   -> 5V
 *   HC-06 GND   -> GND
 *   HC-06 TXD   -> pin 0 (RX)   : perintah dari HP (WAJIB)
 *   HC-06 RXD   -> pin 1 (TX)   : balasan ke HP (status, log, hitung mundur)
 *   Servo sinyal (oranye/kuning) -> pin 9
 *   Servo VCC (merah) -> 5V, Servo GND (coklat/hitam) -> GND
 *
 * Tidak perlu library tambahan: servo digerakkan dengan pulsa manual.
 *
 * Perintah:
 *   1             servo BUKA (ditahan)    -> "Servo: BUKA"
 *   2             servo TUTUP             -> "Servo: TUTUP"
 *   F atau 3      beri makan sekarang     -> "Makanan diberikan"  (buka sebentar lalu tutup)
 *   A             auto ON                 -> "Auto: ON"
 *   M             auto OFF                -> "Auto: OFF"
 *   T<menit>\n    interval 1..1440 menit  -> "Interval: N menit"
 *   S             status                  -> "Auto ON, sisa N menit, servo TUTUP"
 *                                            / "Auto OFF, interval N menit, servo BUKA"
 *   Otomatis      saat jadwal tiba        -> "Makan terjadwal diberikan"
 *
 * LED 13 (LED "L" di board): nyala = auto ON, kedip = sedang memberi makan.
 *
 * PENTING: cabut kabel TXD HC-06 dari pin 0 saat upload, pasang lagi setelah selesai.
 */

// ---------- Pin ----------
const int LED       = 13;
const int SERVO_PIN = 9;

// ---------- Servo (sesuaikan dengan mekanisme wadah pakan) ----------
const int SERVO_TUTUP = 0;                  // derajat
const int SERVO_BUKA  = 90;                 // derajat
const unsigned long LAMA_BUKA_MS = 1000;    // lama katup terbuka = banyaknya pakan

// ---------- State ----------
int servoSudut = SERVO_TUTUP;               // posisi yang terus ditahan servo
unsigned long waktuPulsa = 0;
bool autoOn = false;
unsigned int intervalMenit = 480;           // default 8 jam
unsigned long jadwalMulai = 0;

// Parser perintah T<menit>
bool bacaT = false;
unsigned long nilaiT = 0;
byte digitT = 0;
unsigned long waktuDigitT = 0;
const unsigned long T_TIMEOUT_MS = 800;     // untuk aplikasi yang tidak mengirim newline

unsigned long intervalMs() {
  return (unsigned long)intervalMenit * 60000UL;
}

// Gerakkan servo ke sudut tertentu selama lamaMs (pulsa 50 Hz, tanpa library).
void servoKe(int sudut, unsigned long lamaMs) {
  int lebarPulsa = map(sudut, 0, 180, 544, 2400);   // mikrodetik, sama seperti library Servo
  unsigned long mulai = millis();
  while (millis() - mulai < lamaMs) {
    digitalWrite(SERVO_PIN, HIGH);
    delayMicroseconds(lebarPulsa);
    digitalWrite(SERVO_PIN, LOW);
    delay(18);                                       // periode ~20 ms
  }
  servoSudut = sudut;
  waktuPulsa = millis();
}

// Dipanggil terus dari loop(): kirim 1 pulsa tiap 20 ms supaya servo menahan posisinya.
void servoTahan() {
  if (millis() - waktuPulsa >= 20) {
    waktuPulsa = millis();
    digitalWrite(SERVO_PIN, HIGH);
    delayMicroseconds(map(servoSudut, 0, 180, 544, 2400));
    digitalWrite(SERVO_PIN, LOW);
  }
}

void servoBuka() {
  servoKe(SERVO_BUKA, 500);
  Serial.println("Servo: BUKA");
}

void servoTutup() {
  servoKe(SERVO_TUTUP, 500);
  Serial.println("Servo: TUTUP");
}

void beriMakan() {
  digitalWrite(LED, HIGH);
  servoKe(SERVO_BUKA, LAMA_BUKA_MS);
  digitalWrite(LED, LOW);
  servoKe(SERVO_TUTUP, 500);
  digitalWrite(LED, autoOn ? HIGH : LOW);
}

void setAuto(bool on) {
  autoOn = on;
  digitalWrite(LED, on ? HIGH : LOW);
  if (on) jadwalMulai = millis();           // hitung dari sekarang
  Serial.println(on ? "Auto: ON" : "Auto: OFF");
}

void kirimStatus() {
  if (autoOn) {
    unsigned long lewat = millis() - jadwalMulai;
    unsigned long sisaMs = lewat >= intervalMs() ? 0 : intervalMs() - lewat;
    unsigned long sisaMenit = (sisaMs + 59999UL) / 60000UL;   // bulatkan ke atas
    Serial.print("Auto ON, sisa ");
    Serial.print(sisaMenit);
    Serial.print(" menit");
  } else {
    Serial.print("Auto OFF, interval ");
    Serial.print(intervalMenit);
    Serial.print(" menit");
  }
  Serial.println(servoSudut == SERVO_TUTUP ? ", servo TUTUP" : ", servo BUKA");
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
    selesaiT();
    if (c == '\n' || c == '\r') return;
  }

  switch (c) {
    case 'F': case 'f': case '3':
      beriMakan();
      Serial.println("Makanan diberikan");
      break;
    case '1':
      servoBuka();
      break;
    case '2':
      servoTutup();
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
      bacaT = true;
      nilaiT = 0;
      digitT = 0;
      waktuDigitT = millis();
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
  pinMode(SERVO_PIN, OUTPUT);
  digitalWrite(LED, LOW);
  digitalWrite(SERVO_PIN, LOW);

  servoKe(SERVO_TUTUP, 500);                // pastikan katup tertutup saat menyala

  Serial.begin(9600);                       // HC-06 di pin 0/1
  Serial.println("Pet Feeder siap");
}

void loop() {
  while (Serial.available() > 0) {
    prosesChar((char)Serial.read());
  }

  servoTahan();

  if (bacaT && millis() - waktuDigitT > T_TIMEOUT_MS) {
    selesaiT();
  }

  if (autoOn && millis() - jadwalMulai >= intervalMs()) {
    jadwalMulai += intervalMs();
    beriMakan();
    Serial.println("Makan terjadwal diberikan");
  }
}

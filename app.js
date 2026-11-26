'use strict';

/* =========================================================
 * Pet Feeder — kontrol Arduino Uno + HC-06 via Web Serial
 * (Bluetooth Classic RFCOMM / SPP)
 * ========================================================= */

const SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb';
const BAUD_RATE = 9600;
const FEED_DEBOUNCE_MS = 2500;
const AUTO_REPLY_TIMEOUT_MS = 3000;
const MAX_LOG = 500;
const INTERVAL_MIN = 1;
const INTERVAL_MAX = 1440;

const $ = (sel) => document.querySelector(sel);
const el = {
  unsupported: $('#unsupported'),
  simBadge: $('#sim-badge'),
  connDot: $('#conn-dot'),
  connText: $('#conn-text'),
  btnConnect: $('#btn-connect'),
  simToggle: $('#sim-toggle'),
  btnFeed: $('#btn-feed'),
  feedLabel: $('#feed-label'),
  autoToggle: $('#auto-toggle'),
  autoLabel: $('#auto-label'),
  autoSub: $('#auto-sub'),
  autoRow: $('#auto-toggle').closest('.switch-row'),
  countdown: $('#countdown'),
  btnStatus: $('#btn-status'),
  btnServoOpen: $('#btn-servo-open'),
  btnServoClose: $('#btn-servo-close'),
  servoPos: $('#servo-pos'),
  intervalForm: $('#interval-form'),
  intervalInput: $('#interval-input'),
  intervalError: $('#interval-error'),
  btnSave: $('#btn-save'),
  presets: document.querySelectorAll('.presets [data-min]'),
  log: $('#log'),
  btnClear: $('#btn-clear'),
};

const serialSupported = 'serial' in navigator && window.isSecureContext;

/* ---------------- State ---------------- */
const state = {
  transport: null,        // SerialTransport | SimTransport
  status: 'idle',         // idle | connecting | connected | disconnecting
  autoOn: null,           // status terakhir dari Arduino (null = belum diketahui)
  servoOpen: null,        // posisi servo terakhir (null = belum diketahui)
  autoPending: null,      // { want: bool, timer }
  nextFeedAt: null,       // ms epoch, perkiraan dari "sisa N menit"
  intervalMin: null,      // interval terakhir yang diketahui
  feedCooldownUntil: 0,
};

/* =========================================================
 * Transport: Web Serial (HC-06 lewat Bluetooth RFCOMM)
 * ========================================================= */
class SerialTransport {
  constructor({ onLine, onLost }) {
    this.onLine = onLine;
    this.onLost = onLost;
    this.port = null;
    this.reader = null;
    this.keepReading = false;
    this.readDone = null;
    this.writeChain = Promise.resolve();
    this.encoder = new TextEncoder();
    this._onDisconnect = (e) => {
      if (e.target === this.port) this._lost('Perangkat terputus');
    };
  }

  get label() { return 'HC-06'; }

  async open() {
    this.port = await navigator.serial.requestPort({
      allowedBluetoothServiceClassIds: [SPP_UUID],
      filters: [{ bluetoothServiceClassId: SPP_UUID }],
    });
    await this.port.open({ baudRate: BAUD_RATE });
    navigator.serial.addEventListener('disconnect', this._onDisconnect);
    this.keepReading = true;
    this.readDone = this._readLoop();
  }

  async _readLoop() {
    const decoder = new TextDecoder();
    let buf = '';
    while (this.keepReading && this.port && this.port.readable) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break; // reader.cancel() dipanggil
          buf += decoder.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).replace(/\r$/, '');
            buf = buf.slice(i + 1);
            if (line.trim()) this.onLine(line.trim());
          }
          if (buf.length > 4096) buf = buf.slice(-1024); // jaga-jaga data tanpa newline
        }
      } catch (err) {
        // Error non-fatal (mis. buffer overrun) -> readable baru tersedia, loop lanjut.
        // Error fatal (koneksi hilang) -> port.readable jadi null, loop berhenti.
        console.warn('Serial read error:', err);
      } finally {
        try { this.reader.releaseLock(); } catch { /* sudah dilepas */ }
        this.reader = null;
      }
    }
    if (this.keepReading) this._lost('Koneksi hilang');
  }

  write(text) {
    // Serialisasi penulisan agar tidak bentrok getWriter().
    this.writeChain = this.writeChain.then(async () => {
      if (!this.port || !this.port.writable) throw new Error('Port tidak dapat ditulis');
      const writer = this.port.writable.getWriter();
      try {
        await writer.write(this.encoder.encode(text));
      } finally {
        writer.releaseLock();
      }
    });
    const p = this.writeChain;
    this.writeChain = p.catch(() => {}); // rantai berikutnya tetap jalan
    return p;
  }

  async close() {
    this.keepReading = false;
    navigator.serial.removeEventListener('disconnect', this._onDisconnect);
    if (this.reader) {
      try { await this.reader.cancel(); } catch { /* abaikan */ }
    }
    if (this.readDone) {
      try { await this.readDone; } catch { /* abaikan */ }
    }
    try { await this.writeChain; } catch { /* abaikan */ }
    if (this.port) {
      try { await this.port.close(); } catch (err) { console.warn('port.close:', err); }
    }
    this.port = null;
  }

  _lost(reason) {
    if (!this.keepReading) return;
    this.keepReading = false;
    this.onLost(reason);
  }
}

/* =========================================================
 * Transport: Simulasi (meniru firmware Arduino)
 * ========================================================= */
class SimTransport {
  constructor({ onLine }) {
    this.onLine = onLine;
    this.open_ = false;
    this.buf = '';
    this.auto = false;
    this.servoOpen = false;
    this.interval = 480;
    this.nextAt = null;
    this.tick = null;
  }

  get label() { return 'Simulator'; }

  async open() {
    await delay(600); // pura-pura pairing
    this.open_ = true;
    this.tick = setInterval(() => this._onTick(), 1000);
    this._reply('Pet Feeder siap');
  }

  async write(text) {
    if (!this.open_) throw new Error('Simulator tidak terhubung');
    this.buf += text;
    this._parse();
  }

  async close() {
    this.open_ = false;
    clearInterval(this.tick);
    this.tick = null;
  }

  _parse() {
    // Perintah satu huruf: F, A, M, S. Perintah T<menit>\n diakhiri newline.
    while (this.buf.length) {
      const c = this.buf[0];
      if (c === 'T') {
        const nl = this.buf.indexOf('\n');
        if (nl < 0) return; // tunggu sisa perintah
        const arg = this.buf.slice(1, nl).trim();
        this.buf = this.buf.slice(nl + 1);
        this._cmdT(arg);
        continue;
      }
      this.buf = this.buf.slice(1);
      switch (c) {
        case '1': this.servoOpen = true; this._reply('Servo: BUKA'); break;
        case '2': this.servoOpen = false; this._reply('Servo: TUTUP'); break;
        case 'F': case '3': this.servoOpen = false; this._reply('Makanan diberikan'); break;
        case 'A':
          this.auto = true;
          this.nextAt = Date.now() + this.interval * 60000;
          this._reply('Auto: ON');
          break;
        case 'M':
          this.auto = false;
          this.nextAt = null;
          this._reply('Auto: OFF');
          break;
        case 'S': this._reply(this._statusText()); break;
        case '\r': case '\n': case ' ': break;
        default: this._reply('Perintah tidak dikenal: ' + c);
      }
    }
  }

  _cmdT(arg) {
    const n = Number(arg);
    if (!/^\d+$/.test(arg) || n < INTERVAL_MIN || n > INTERVAL_MAX) {
      this._reply('Interval tidak valid (1-1440)');
      return;
    }
    this.interval = n;
    if (this.auto) this.nextAt = Date.now() + n * 60000;
    this._reply('Interval: ' + n + ' menit');
  }

  _statusText() {
    const servo = this.servoOpen ? ', servo BUKA' : ', servo TUTUP';
    if (!this.auto) return 'Auto OFF, interval ' + this.interval + ' menit' + servo;
    const left = Math.max(0, Math.ceil((this.nextAt - Date.now()) / 60000));
    return 'Auto ON, sisa ' + left + ' menit' + servo;
  }

  _onTick() {
    if (this.auto && this.nextAt && Date.now() >= this.nextAt) {
      this.nextAt = Date.now() + this.interval * 60000;
      this.servoOpen = false;
      this._reply('Makan terjadwal diberikan');
    }
  }

  _reply(line) {
    setTimeout(() => { if (this.open_) this.onLine(line); }, 120 + Math.random() * 200);
  }
}

/* =========================================================
 * Log
 * ========================================================= */
function log(kind, text) {
  const li = document.createElement('li');
  const ts = document.createElement('span');
  ts.className = 'ts';
  const d = new Date();
  ts.textContent = [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((v) => String(v).padStart(2, '0')).join(':');
  const msg = document.createElement('span');
  msg.className = kind;
  const arrow = { tx: '→ ', rx: '← ', sys: '• ', err: '⚠ ' }[kind] || '';
  msg.textContent = arrow + text;
  li.append(ts, msg);

  const nearBottom = el.log.scrollHeight - el.log.scrollTop - el.log.clientHeight < 40;
  el.log.append(li);
  while (el.log.children.length > MAX_LOG) el.log.firstElementChild.remove();
  if (nearBottom) el.log.scrollTop = el.log.scrollHeight;
}

/* =========================================================
 * Koneksi
 * ========================================================= */
async function connect() {
  if (state.status !== 'idle') return;
  const useSim = el.simToggle.checked;
  if (!useSim && !serialSupported) {
    log('err', 'Web Serial tidak tersedia. Pakai Chrome terbaru via HTTPS, atau aktifkan Mode Simulasi.');
    return;
  }

  const handlers = { onLine: handleLine, onLost: (reason) => handleLost(reason) };
  const t = useSim ? new SimTransport(handlers) : new SerialTransport(handlers);
  setStatus('connecting');
  log('sys', useSim ? 'Menghubungkan ke simulator…' : 'Pilih HC-06 dari daftar…');

  try {
    await t.open();
  } catch (err) {
    setStatus('idle');
    log('err', describeConnectError(err));
    try { await t.close(); } catch { /* abaikan */ }
    return;
  }

  state.transport = t;
  setStatus('connected');
  log('sys', 'Terhubung ke ' + t.label + ' (' + BAUD_RATE + ' baud)');
  // Minta status awal supaya toggle Auto & hitung mundur langsung sesuai.
  setTimeout(() => { if (state.status === 'connected') send('S'); }, 500);
}

function describeConnectError(err) {
  const name = err && err.name;
  if (name === 'NotFoundError') return 'Tidak ada perangkat dipilih. Pastikan HC-06 sudah di-pairing di pengaturan Bluetooth HP.';
  if (name === 'SecurityError') return 'Akses Web Serial ditolak (halaman harus HTTPS).';
  if (name === 'InvalidStateError') return 'Port sudah terbuka di tab/aplikasi lain.';
  if (name === 'NetworkError') return 'Gagal membuka koneksi. Pastikan HC-06 menyala, dalam jangkauan, dan tidak dipakai aplikasi lain.';
  return 'Gagal terhubung: ' + (err && err.message ? err.message : String(err));
}

async function disconnect(reason) {
  if (!state.transport || state.status === 'disconnecting') return;
  const t = state.transport;
  setStatus('disconnecting');
  try {
    await t.close();
  } catch (err) {
    console.warn('close error:', err);
  }
  state.transport = null;
  resetDeviceState();
  setStatus('idle');
  log('sys', reason || 'Koneksi diputus');
}

function handleLost(reason) {
  log('err', reason + '.');
  disconnect('Koneksi ditutup');
}

function resetDeviceState() {
  clearAutoPending();
  state.autoOn = null;
  state.servoOpen = null;
  renderServo();
  state.autoUnconfirmed = false;
  state.nextFeedAt = null;
  renderAuto();
  renderCountdown();
}

/* =========================================================
 * Kirim perintah & parsing balasan
 * ========================================================= */
async function send(cmd) {
  if (state.status !== 'connected' || !state.transport) return false;
  log('tx', cmd.replace(/\n/g, '\\n'));
  try {
    await state.transport.write(cmd);
    return true;
  } catch (err) {
    log('err', 'Gagal mengirim: ' + (err.message || err));
    return false;
  }
}

function handleLine(line) {
  log('rx', line);

  const autoMatch = line.match(/\bauto\b\s*:?\s*(on|off)\b/i);
  if (autoMatch) {
    setAuto(autoMatch[1].toUpperCase() === 'ON');
  }

  const servo = line.match(/\bservo\b\s*:?\s*(buka|tutup)\b/i);
  if (servo) setServo(servo[1].toUpperCase() === 'BUKA');
  // Beri makan (manual / terjadwal) selalu berakhir dengan servo tertutup.
  if (/makanan diberikan|makan terjadwal/i.test(line)) setServo(false);

  const sisa = line.match(/sisa\s+(\d+)\s*menit/i);
  if (sisa) {
    if (state.autoOn === null) setAuto(true);
    state.nextFeedAt = Date.now() + Number(sisa[1]) * 60000;
    renderCountdown();
  }

  const interval = line.match(/interval\D{0,12}?(\d{1,4})\s*menit/i);
  if (interval) {
    const n = Number(interval[1]);
    if (n >= INTERVAL_MIN && n <= INTERVAL_MAX) {
      state.intervalMin = n;
      localStorage.setItem('pf.interval', String(n));
      if (document.activeElement !== el.intervalInput && !el.intervalInput.value) {
        el.intervalInput.value = n;
        validateInterval();
      }
    }
  }

  if (/terjadwal/i.test(line)) {
    if (state.intervalMin) {
      state.nextFeedAt = Date.now() + state.intervalMin * 60000;
      renderCountdown();
    } else {
      setTimeout(() => send('S'), 400);
    }
  }
}

/* =========================================================
 * Mode otomatis
 * ========================================================= */
function setAuto(on) {
  state.autoOn = on;
  state.autoUnconfirmed = false;
  clearAutoPending();
  if (!on) state.nextFeedAt = null;
  renderAuto();
  renderCountdown();
}

function clearAutoPending() {
  if (state.autoPending) clearTimeout(state.autoPending.timer);
  state.autoPending = null;
  el.autoRow.classList.remove('pending');
}

function renderAuto() {
  const pending = state.autoPending;
  const on = pending ? pending.want : state.autoOn === true;
  el.autoToggle.checked = on;
  el.autoLabel.textContent = on ? 'Auto ON' : 'Auto OFF';
  if (pending) el.autoSub.textContent = 'Menunggu balasan Arduino…';
  else if (state.autoOn === null) el.autoSub.textContent = 'Status belum diketahui — tekan Cek status';
  else if (state.autoUnconfirmed) el.autoSub.textContent = 'Terkirim, belum dikonfirmasi Arduino';
  else el.autoSub.textContent = 'Status dari balasan Arduino';
}

async function onAutoToggle() {
  const want = el.autoToggle.checked;
  clearAutoPending();
  state.autoPending = {
    want,
    timer: setTimeout(() => {
      // Tanpa balasan (mis. kabel pin 1 -> RXD tidak dipasang): anggap perintah terkirim.
      state.autoPending = null;
      el.autoRow.classList.remove('pending');
      state.autoOn = want;
      state.autoUnconfirmed = true;
      if (!want) state.nextFeedAt = null;
      log('err', 'Tidak ada balasan Arduino. Cek kabel pin 1 (TX) → RXD HC-06.');
      renderAuto();
      renderCountdown();
    }, AUTO_REPLY_TIMEOUT_MS),
  };
  el.autoRow.classList.add('pending');
  renderAuto();
  const ok = await send(want ? 'A' : 'M');
  if (!ok) { clearAutoPending(); renderAuto(); return; }
  if (want) setTimeout(() => send('S'), 900); // ambil sisa waktu untuk hitung mundur
}

/* =========================================================
 * Servo manual
 * ========================================================= */
function setServo(open) {
  state.servoOpen = open;
  renderServo();
}

function renderServo() {
  el.servoPos.textContent = state.servoOpen === null ? '—' : state.servoOpen ? 'Buka' : 'Tutup';
}

/* =========================================================
 * Hitung mundur
 * ========================================================= */
function renderCountdown() {
  if (state.status !== 'connected') { el.countdown.textContent = '—'; return; }
  if (state.autoOn === false) { el.countdown.textContent = 'Auto OFF'; return; }
  if (!state.nextFeedAt) { el.countdown.textContent = '—'; return; }
  const ms = state.nextFeedAt - Date.now();
  if (ms <= 0) { el.countdown.textContent = 'Sebentar lagi…'; return; }
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  el.countdown.textContent = '≈ ' + [h, m, sec].map((v) => String(v).padStart(2, '0')).join(':');
}
setInterval(renderCountdown, 1000);

/* =========================================================
 * Beri makan (debounce 2,5 detik)
 * ========================================================= */
async function onFeed() {
  if (Date.now() < state.feedCooldownUntil) return;
  state.feedCooldownUntil = Date.now() + FEED_DEBOUNCE_MS;
  updateControls();
  const timer = setInterval(() => {
    const left = state.feedCooldownUntil - Date.now();
    if (left <= 0) {
      clearInterval(timer);
      el.feedLabel.textContent = 'Beri makan sekarang';
      updateControls();
    } else {
      el.feedLabel.textContent = 'Tunggu ' + Math.ceil(left / 1000) + ' dtk…';
    }
  }, 200);
  el.feedLabel.textContent = 'Tunggu ' + Math.ceil(FEED_DEBOUNCE_MS / 1000) + ' dtk…';
  await send('F');
}

/* =========================================================
 * Interval
 * ========================================================= */
function validateInterval() {
  const raw = el.intervalInput.value.trim();
  let msg = '';
  if (raw === '') msg = 'Isi interval dalam menit.';
  else if (!/^\d+$/.test(raw)) msg = 'Hanya angka bulat (tanpa koma/titik).';
  else {
    const n = Number(raw);
    if (n < INTERVAL_MIN) msg = 'Minimal 1 menit.';
    else if (n > INTERVAL_MAX) msg = 'Maksimal 1440 menit (24 jam).';
  }
  const valid = msg === '';
  // Pesan error baru tampil setelah pengguna mengetik.
  const show = el.intervalInput.dataset.touched === '1';
  el.intervalError.textContent = show ? msg : '';
  el.intervalInput.setAttribute('aria-invalid', show && !valid ? 'true' : 'false');
  el.btnSave.disabled = !(valid && state.status === 'connected');
  return valid;
}

async function saveInterval(minutes) {
  const n = Number(minutes);
  const ok = await send('T' + n + '\n');
  if (ok) {
    state.intervalMin = n;
    localStorage.setItem('pf.interval', String(n));
    if (state.autoOn) setTimeout(() => send('S'), 900);
  }
}

function fmtMinutes(n) {
  if (n % 60 === 0) return (n / 60) + ' jam';
  if (n > 60) return Math.floor(n / 60) + ' jam ' + (n % 60) + ' menit';
  return n + ' menit';
}

/* =========================================================
 * Render status & kontrol
 * ========================================================= */
function setStatus(s) {
  state.status = s;
  const map = {
    idle: ['off', 'Belum terhubung'],
    connecting: ['busy', 'Menghubungkan…'],
    connected: ['on', 'Terhubung'],
    disconnecting: ['busy', 'Memutuskan…'],
  };
  const [dot, text] = map[s];
  el.connDot.className = 'dot ' + dot;
  const label = state.transport && s === 'connected' ? ' — ' + state.transport.label : '';
  el.connText.textContent = text + label;

  const connected = s === 'connected';
  el.btnConnect.textContent = connected ? 'Putuskan' : s === 'connecting' ? 'Menghubungkan…' : 'Hubungkan';
  el.btnConnect.classList.toggle('primary', !connected);
  el.btnConnect.classList.toggle('danger', connected);
  el.btnConnect.disabled = s === 'connecting' || s === 'disconnecting' ||
    (s === 'idle' && !el.simToggle.checked && !serialSupported);
  el.simToggle.disabled = s !== 'idle';

  updateControls();
  renderAuto();
  renderCountdown();
}

function updateControls() {
  const connected = state.status === 'connected';
  document.querySelectorAll('.ctl').forEach((c) => { c.disabled = !connected; });
  el.btnFeed.disabled = !connected || Date.now() < state.feedCooldownUntil;
  validateInterval();
}

function renderSimMode() {
  const sim = el.simToggle.checked;
  el.simBadge.hidden = !sim;
  el.unsupported.hidden = serialSupported;
  setStatus(state.status);
}

/* =========================================================
 * Event
 * ========================================================= */
el.btnConnect.addEventListener('click', () => {
  if (state.status === 'connected') disconnect('Koneksi diputus oleh pengguna');
  else connect();
});

el.simToggle.addEventListener('change', () => {
  localStorage.setItem('pf.sim', el.simToggle.checked ? '1' : '0');
  log('sys', 'Mode Simulasi ' + (el.simToggle.checked ? 'aktif' : 'nonaktif'));
  renderSimMode();
});

el.btnFeed.addEventListener('click', onFeed);
el.autoToggle.addEventListener('change', onAutoToggle);
el.btnStatus.addEventListener('click', () => send('S'));
el.btnServoOpen.addEventListener('click', () => send('1'));
el.btnServoClose.addEventListener('click', () => send('2'));

el.intervalInput.addEventListener('input', () => {
  el.intervalInput.dataset.touched = '1';
  validateInterval();
});

el.intervalForm.addEventListener('submit', (e) => {
  e.preventDefault();
  el.intervalInput.dataset.touched = '1';
  if (!validateInterval()) { el.intervalInput.focus(); return; }
  saveInterval(el.intervalInput.value.trim());
});

el.presets.forEach((b) => {
  b.addEventListener('click', () => {
    const n = Number(b.dataset.min);
    el.intervalInput.value = n;
    el.intervalInput.dataset.touched = '1';
    validateInterval();
    log('sys', 'Preset ' + fmtMinutes(n));
    saveInterval(n);
  });
});

el.btnClear.addEventListener('click', () => { el.log.replaceChildren(); });

window.addEventListener('pagehide', () => {
  // Tutup port dengan rapi saat tab ditutup / pindah halaman.
  if (state.transport) state.transport.close();
});

/* =========================================================
 * Util & init
 * ========================================================= */
function delay(ms) { return new Promise((r) => setTimeout(r, ms)); }

(function init() {
  const savedSim = localStorage.getItem('pf.sim');
  el.simToggle.checked = savedSim === null ? !serialSupported : savedSim === '1';
  const savedInterval = localStorage.getItem('pf.interval');
  if (savedInterval) el.intervalInput.value = savedInterval;
  renderSimMode();
  if (!serialSupported) log('sys', 'Web Serial tidak tersedia di browser ini.');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW gagal didaftarkan:', err));
  }
})();

'use strict';

/* =========================================================
 * Pet Feeder — kontrol Arduino Uno + HC-06 via Web Serial
 * (Bluetooth Classic RFCOMM / SPP)
 * ========================================================= */

const SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb';
const BAUD_RATE = 9600;
const FEED_DEBOUNCE_MS = 2500;
const MAX_LOG = 500;
const DUR_MIN = 1;
const DUR_MAX = 60;

const $ = (sel) => document.querySelector(sel);
const el = {
  unsupported: $('#unsupported'),
  connDot: $('#conn-dot'),
  connText: $('#conn-text'),
  btnConnect: $('#btn-connect'),
  btnFeed: $('#btn-feed'),
  feedLabel: $('#feed-label'),
  log: $('#log'),
  btnClear: $('#btn-clear'),
  chips: document.querySelectorAll('.chips [data-sec]'),
  durForm: $('#dur-form'),
  durInput: $('#dur-input'),
  durError: $('#dur-error'),
  durCurrent: $('#dur-current'),
  btnOpen: $('#btn-open'),
  btnClose: $('#btn-close'),
  gateState: $('#gate-state'),
};

const serialSupported = 'serial' in navigator && window.isSecureContext;

const state = {
  transport: null,
  status: 'idle',          // idle | connecting | connected | disconnecting
  feedCooldownUntil: 0,
  gate: null,              // null (belum tahu) | 'open' | 'closed' | 'feeding'
  feedTimer: null,
  durSec: clampDur(Number(localStorage.getItem('pf.dur')) || 1),
  durConfirmed: false,     // sudah dibalas Arduino "Lama buka: N detik"
};

function clampDur(n) {
  return Math.min(DUR_MAX, Math.max(DUR_MIN, Math.round(n)));
}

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
          if (buf.length > 4096) buf = buf.slice(-1024);
        }
      } catch (err) {
        // Error non-fatal -> readable baru tersedia, loop lanjut.
        // Error fatal (koneksi hilang) -> port.readable null, loop berhenti.
        console.warn('Serial read error:', err);
      } finally {
        try { this.reader.releaseLock(); } catch { /* sudah dilepas */ }
        this.reader = null;
      }
    }
    if (this.keepReading) this._lost('Koneksi hilang');
  }

  write(text) {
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
    this.writeChain = p.catch(() => {});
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
  if (state.status !== 'idle' || !serialSupported) return;

  const t = new SerialTransport({ onLine: handleLine, onLost: handleLost });
  setStatus('connecting');
  log('sys', 'Pilih HC-06 dari daftar…');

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
  log('sys', 'Terhubung ke HC-06 (' + BAUD_RATE + ' baud)');
  // Samakan lama buka dengan pilihan di HP, lalu minta posisi gerbang.
  setTimeout(async () => {
    if (state.status !== 'connected') return;
    await send('D' + state.durSec + '\n');
    await send('S');
  }, 500);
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
  clearTimeout(state.feedTimer);
  state.gate = null;
  state.durConfirmed = false;
  setStatus('idle');
  renderDur();
  log('sys', reason || 'Koneksi diputus');
}

function handleLost(reason) {
  log('err', reason + '.');
  disconnect('Koneksi ditutup');
}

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

/* =========================================================
 * Beri makan (debounce 2,5 detik)
 * ========================================================= */
async function onFeed() {
  if (Date.now() < state.feedCooldownUntil) return;
  const feedMs = state.durSec * 1000 + 1000;     // gerbang terbuka + waktu menutup
  state.feedCooldownUntil = Date.now() + Math.max(FEED_DEBOUNCE_MS, feedMs);
  setGate('feeding');
  clearTimeout(state.feedTimer);
  state.feedTimer = setTimeout(() => { if (state.gate === 'feeding') setGate('closed'); }, feedMs);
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
 * Render
 * ========================================================= */
function setStatus(s) {
  state.status = s;
  const map = {
    idle: ['off', 'Belum terhubung'],
    connecting: ['busy', 'Menghubungkan…'],
    connected: ['on', 'Terhubung — HC-06'],
    disconnecting: ['busy', 'Memutuskan…'],
  };
  const [dot, text] = map[s];
  el.connDot.className = 'dot ' + dot;
  el.connText.textContent = text;

  const connected = s === 'connected';
  el.btnConnect.textContent = connected ? 'Putuskan' : s === 'connecting' ? 'Menghubungkan…' : 'Hubungkan';
  el.btnConnect.classList.toggle('primary', !connected);
  el.btnConnect.classList.toggle('danger', connected);
  el.btnConnect.disabled = s === 'connecting' || s === 'disconnecting' || !serialSupported;
  updateControls();
}

function updateControls() {
  const connected = state.status === 'connected';
  const feeding = state.gate === 'feeding';
  el.btnFeed.disabled = !connected || feeding || Date.now() < state.feedCooldownUntil;
  // Tombol posisi yang sedang aktif tidak bisa ditekan lagi.
  el.btnOpen.disabled = !connected || feeding || state.gate === 'open';
  el.btnClose.disabled = !connected || feeding || state.gate === 'closed';
  el.btnOpen.classList.toggle('is-active', connected && state.gate === 'open');
  el.btnClose.classList.toggle('is-active', connected && state.gate === 'closed');

  const gs = !connected || state.gate === null
    ? ['unknown', '—']
    : { open: ['open', 'Terbuka'], closed: ['closed', 'Tertutup'], feeding: ['busy', 'Memberi makan…'] }[state.gate];
  el.gateState.className = 'gate-state ' + gs[0];
  el.gateState.textContent = gs[1];
}

/* =========================================================
 * Gerbang & lama buka
 * ========================================================= */
function setGate(g) {
  state.gate = g;
  updateControls();
}

async function gateCommand(open) {
  setGate(open ? 'open' : 'closed');   // langsung berubah, dikonfirmasi balasan Arduino
  await send(open ? '1' : '2');
}

function renderDur() {
  el.chips.forEach((c) => c.setAttribute('aria-pressed', String(Number(c.dataset.sec) === state.durSec)));
  const note = state.status !== 'connected'
    ? ' (dikirim ke Arduino saat terhubung)'
    : state.durConfirmed ? ' ✓ tersimpan di Arduino' : '';
  el.durCurrent.textContent = 'Sekarang: ' + state.durSec + ' detik' + note;
}

async function setDur(n) {
  state.durSec = clampDur(n);
  state.durConfirmed = false;
  localStorage.setItem('pf.dur', String(state.durSec));
  renderDur();
  await send('D' + state.durSec + '\n');
}

function validateDur() {
  const raw = el.durInput.value.trim();
  let msg = '';
  if (raw === '') msg = 'Isi lama buka dalam detik.';
  else if (!/^\d+$/.test(raw)) msg = 'Hanya angka bulat.';
  else if (Number(raw) < DUR_MIN) msg = 'Minimal 1 detik.';
  else if (Number(raw) > DUR_MAX) msg = 'Maksimal 60 detik.';
  el.durError.textContent = msg;
  el.durInput.setAttribute('aria-invalid', msg ? 'true' : 'false');
  return !msg;
}

/* =========================================================
 * Balasan Arduino
 * ========================================================= */
function handleLine(line) {
  log('rx', line);

  const servo = line.match(/servo\s*:?\s*(buka|tutup)/i);
  if (servo) setGate(servo[1].toLowerCase() === 'buka' ? 'open' : 'closed');

  if (/makanan diberikan|makan terjadwal/i.test(line)) {
    clearTimeout(state.feedTimer);
    setGate('closed');
  }

  const dur = line.match(/lama buka\s*:\s*(\d+)/i);
  if (dur && Number(dur[1]) === state.durSec) {
    state.durConfirmed = true;
    renderDur();
  }
}

/* =========================================================
 * Event & init
 * ========================================================= */
el.btnConnect.addEventListener('click', () => {
  if (state.status === 'connected') disconnect('Koneksi diputus oleh pengguna');
  else connect();
});
el.btnFeed.addEventListener('click', onFeed);
el.btnOpen.addEventListener('click', () => gateCommand(true));
el.btnClose.addEventListener('click', () => gateCommand(false));
el.chips.forEach((c) => c.addEventListener('click', () => {
  el.durInput.value = '';
  el.durError.textContent = '';
  el.durInput.setAttribute('aria-invalid', 'false');
  setDur(Number(c.dataset.sec));
}));
el.durInput.addEventListener('input', validateDur);
el.durForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!validateDur()) { el.durInput.focus(); return; }
  setDur(Number(el.durInput.value.trim()));
});
el.btnClear.addEventListener('click', () => { el.log.replaceChildren(); });

window.addEventListener('pagehide', () => {
  if (state.transport) state.transport.close();
});

(function init() {
  el.unsupported.hidden = serialSupported;
  setStatus('idle');
  renderDur();
  if (!serialSupported) log('err', 'Web Serial tidak tersedia di browser ini.');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW gagal didaftarkan:', err));
  }
})();

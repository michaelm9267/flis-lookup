// Camera barcode scanner built on ZXing-C++ compiled to WebAssembly (zxing-wasm).
// It runs the same decoder on iPhone and Android, fully offline.
//
// Reads the codes found on supply items and labels:
//   1D: Code 39 (NSN labels), Code 128, Code 93, Codabar, ITF, EAN/UPC
//   2D: Data Matrix (IUID / MIL-STD-130 plates), PDF417 (MIL-STD-129 labels), QR, Aztec
//
// Reliability measures:
//   - Only the area inside the on-screen box is decoded (faster, and it ignores
//     neighbouring barcodes on busy labels).
//   - Each frame uses one of three thresholding methods in turn, and the fixed
//     one gets a contrast boost first. Glare, dim light and blur defeat a single
//     method far more often than all three.
//   - 1D codes must read the same twice before they count, because Code 39 has
//     no check digit and a single misread could look valid.

import { readBarcodes, prepareZXingModule } from './vendor/zxing-reader.js';

let ready;
function loadDecoder() {
  ready ??= prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? new URL('vendor/zxing_reader.wasm', location.href).href : prefix + path) },
    fireImmediately: true,
  });
  return ready;
}
// Start loading the decoder early so the first scan is quick.
export function warmUp() { loadDecoder().catch(() => { ready = null; }); }

const FORMATS = ['Code39', 'Code93', 'Code128', 'Codabar', 'ITF', 'EAN13', 'EAN8', 'UPCA', 'UPCE',
  'DataMatrix', 'PDF417', 'QRCode', 'Aztec'];
const MATRIX = /DataMatrix|PDF417|QR|Aztec/i;
const PASSES = [
  { binarizer: 'LocalAverage' },
  { binarizer: 'FixedThreshold', stretch: true },
  { binarizer: 'GlobalHistogram' },
  { binarizer: 'FixedThreshold', stretch: true, sharpen: true },
];
const FORMAT_NAMES = { Code39: 'Code 39', Code93: 'Code 93', Code128: 'Code 128', EAN13: 'EAN-13', EAN8: 'EAN-8',
  UPCA: 'UPC-A', UPCE: 'UPC-E', DataMatrix: 'Data Matrix', QRCode: 'QR' };
export const formatName = (f) => FORMAT_NAMES[f] || f;

/** Decodes an ImageData or image Blob. Returns [{ rawValue, format, cx, cy }]. */
async function decode(input, pass) {
  await loadDecoder();
  if (input instanceof ImageData) {
    if (pass.sharpen) sharpen(input);
    if (pass.stretch) stretchContrast(input);
  }
  const results = await readBarcodes(input, {
    formats: FORMATS, binarizer: pass.binarizer, tryHarder: true, tryRotate: true, tryInvert: true,
    tryDownscale: true, textMode: 'Plain', maxNumberOfSymbols: 4,
  });
  return results.filter((r) => r.isValid && r.text).map((r) => {
    const p = r.position;
    return {
      rawValue: r.text, format: r.format,
      cx: (p.topLeft.x + p.topRight.x + p.bottomLeft.x + p.bottomRight.x) / 4,
      cy: (p.topLeft.y + p.topRight.y + p.bottomLeft.y + p.bottomRight.y) / 4,
    };
  });
}

/** Unsharp mask on brightness: makes slightly out-of-focus bars crisp again. In place. */
function sharpen(img) {
  const { width: w, height: h, data: d } = img, y = new Float32Array(w * h);
  for (let i = 0, j = 0; j < y.length; i += 4, j++) y[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) / 256;
  // Horizontal box blur (radius 2) is enough: 1D bars only vary left to right,
  // and 2D codes are handled well by the other passes.
  for (let r = 0; r < h; r++) {
    const o = r * w;
    for (let c = 0; c < w; c++) {
      let sum = 0, n = 0;
      for (let k = Math.max(0, c - 2); k <= Math.min(w - 1, c + 2); k++) { sum += y[o + k]; n++; }
      const v = y[o + c] + 1.5 * (y[o + c] - sum / n), i = (o + c) * 4;
      d[i] = d[i + 1] = d[i + 2] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
}

/** Spreads the 2nd–98th percentile of brightness over the full range, in place. */
function stretchContrast(img) {
  const d = img.data, hist = new Uint32Array(256), n = d.length / 4;
  for (let i = 0; i < d.length; i += 16) hist[(d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8]++;
  const total = n / 4;
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 255 && (acc += hist[lo]) < total * 0.02; lo++);
  acc = 0;
  for (; hi > 0 && (acc += hist[hi]) < total * 0.02; hi--);
  if (hi - lo < 16) return;
  const k = 255 / (hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    const y = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, (y - lo) * k));
  }
}

const $ = (s) => document.querySelector(s);

/**
 * Opens the scanner. Resolves with { rawValue, format } for a barcode,
 * { image } when the user asks to read printed text (or a photo has no
 * barcode), or null if closed.
 */
export function openScanner() {
  const ui = {
    root: $('#scanner'), video: $('#scanVideo'), frame: $('#scanFrame'), msg: $('#scanMsg'),
    close: $('#scanClose'), torch: $('#scanTorch'), zoom: $('#scanZoom'), photo: $('#scanPhoto'),
    text: $('#scanText'),
  };
  let stream, track, running = true, last = null, finish;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const done = new Promise((resolve) => (finish = resolve));
  const stop = (result, fromBack = false) => {
    if (!running) return;
    running = false;
    if (!fromBack) history.back(); // drop the entry added so Android's back button closes the scanner
    stream?.getTracks().forEach((t) => t.stop());
    ui.video.srcObject = null;
    ui.root.classList.remove('open');
    document.body.classList.remove('scanning');
    ui.close.onclick = ui.torch.onclick = ui.zoom.onclick = ui.photo.onchange = ui.text.onclick = null;
    window.removeEventListener('popstate', onBack);
    finish(result);
  };
  const onBack = () => stop(null, true);

  ui.root.classList.add('open');
  document.body.classList.add('scanning');
  ui.torch.hidden = ui.zoom.hidden = true;
  ui.msg.textContent = 'Starting camera…';
  ui.close.onclick = () => stop(null);
  history.pushState({ scanner: true }, '');
  window.addEventListener('popstate', onBack);

  // Fallback: decode a photo (works without HTTPS and when live camera is blocked).
  ui.photo.value = '';
  ui.photo.onchange = async () => {
    const file = ui.photo.files?.[0];
    if (!file) return;
    ui.msg.textContent = 'Reading photo…';
    try {
      for (const pass of PASSES) {
        const codes = await decode(file, pass);
        if (codes.length) return success(codes[0]);
      }
      // No barcode: read the printed text instead.
      return stop({ image: file });
    } catch { ui.msg.textContent = 'Could not read that photo.'; }
  };

  // Read text: grab the whole camera frame for OCR.
  ui.text.onclick = () => {
    const v = ui.video;
    if (!v.videoWidth) { ui.photo.click(); return; } // no live camera: take a photo instead
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    navigator.vibrate?.(30);
    c.toBlob((blob) => stop({ image: blob }), 'image/jpeg', 0.92);
  };

  const success = (code) => {
    navigator.vibrate?.(60);
    beep();
    stop({ rawValue: code.rawValue, format: code.format });
  };

  (async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      ui.msg.textContent = window.isSecureContext
        ? 'This browser has no camera access. Use "Photo" below.'
        : 'Live camera needs an https:// address. Use "Photo" below, or open the app over HTTPS.';
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
    } catch (e) {
      ui.msg.textContent = e.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow it in your browser settings, or use "Photo".'
        : 'Could not start the camera. Use "Photo" instead.';
      return;
    }
    if (!running) { stream.getTracks().forEach((t) => t.stop()); return; }
    track = stream.getVideoTracks()[0];
    ui.video.srcObject = stream;
    await ui.video.play().catch(() => {});
    setupCameraControls(track, ui);
    ui.msg.textContent = 'Line the barcode up inside the box, or tap Read text for a printed label';
    loop();
  })();

  async function loop() {
    let i = 0, tipShown = false;
    const started = performance.now();
    while (running) {
      const t0 = performance.now();
      if (!tipShown && t0 - started > 4000 && !last) {
        tipShown = true;
        ui.msg.textContent = ui.zoom.hidden
          ? 'Move closer so the barcode fills the box, and hold still'
          : 'Move closer so the barcode fills the box, or tap 2× zoom';
      }
      if (ui.video.readyState >= 2 && ui.video.videoWidth) {
        try {
          const region = cropToFrame(ui.video, ui.frame, canvas, ctx);
          const codes = await decode(region, PASSES[i++ % PASSES.length]);
          if (!running) return;
          if (codes.length) {
            const code = pickCenter(codes, region);
            if (MATRIX.test(code.format)) return success(code);
            if (last && last.rawValue === code.rawValue && last.format === code.format && t0 - last.at < 2000) return success(code);
            last = { ...code, at: t0 };
            ui.msg.textContent = 'Hold steady…';
          }
        } catch (e) {
          console.error(e);
          ui.msg.textContent = 'Scanner failed to load. Check your connection and reopen.';
          ready = null;
          return;
        }
      }
      // Aim for ~10 attempts a second without starving slower phones.
      await new Promise((r) => setTimeout(r, Math.max(15, 100 - (performance.now() - t0))));
    }
  }

  return done;
}

/** Copies the part of the video under the on-screen box onto the canvas. */
function cropToFrame(video, frame, canvas, ctx) {
  const vw = video.videoWidth, vh = video.videoHeight;
  const vr = video.getBoundingClientRect(), fr = frame.getBoundingClientRect();
  // The video uses object-fit: cover, so work out the scale and hidden margins.
  const scale = Math.max(vr.width / vw, vr.height / vh);
  const offX = (vw * scale - vr.width) / 2, offY = (vh * scale - vr.height) / 2;
  // Add a margin around the box so codes that poke out still read.
  const pad = 0.12;
  let sx = (fr.left - vr.left + offX) / scale, sy = (fr.top - vr.top + offY) / scale;
  let sw = fr.width / scale, sh = fr.height / scale;
  sx -= sw * pad; sy -= sh * pad; sw *= 1 + 2 * pad; sh *= 1 + 2 * pad;
  sx = Math.max(0, sx); sy = Math.max(0, sy);
  sw = Math.min(vw - sx, sw); sh = Math.min(vh - sy, sh);
  // Cap the size we decode so big phones stay fast.
  const k = Math.min(1, 1280 / Math.max(sw, sh));
  canvas.width = Math.round(sw * k); canvas.height = Math.round(sh * k);
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Labels often carry several barcodes; take the one nearest the middle of the box. */
function pickCenter(codes, img) {
  if (codes.length === 1) return codes[0];
  const d = (c) => (c.cx - img.width / 2) ** 2 + (c.cy - img.height / 2) ** 2;
  return [...codes].sort((a, b) => d(a) - d(b))[0];
}

function setupCameraControls(track, ui) {
  const caps = track.getCapabilities?.() || {};
  const adv = {};
  if (caps.focusMode?.includes('continuous')) adv.focusMode = 'continuous';
  if (Object.keys(adv).length) track.applyConstraints({ advanced: [adv] }).catch(() => {});

  if (caps.torch) {
    let on = false;
    ui.torch.hidden = false;
    ui.torch.setAttribute('aria-pressed', 'false');
    ui.torch.onclick = () => {
      on = !on;
      track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {});
      ui.torch.setAttribute('aria-pressed', String(on));
    };
  }
  if (caps.zoom && caps.zoom.max >= 2) {
    const levels = [caps.zoom.min || 1, 2, Math.min(4, caps.zoom.max)].filter((v, i, a) => a.indexOf(v) === i);
    let i = 0;
    ui.zoom.hidden = false;
    ui.zoom.textContent = `${levels[0]}×`;
    ui.zoom.onclick = () => {
      i = (i + 1) % levels.length;
      track.applyConstraints({ advanced: [{ zoom: levels[i] }] }).catch(() => {});
      ui.zoom.textContent = `${levels[i]}×`;
    };
  }
}

let audio;
function beep() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 1760; g.gain.value = 0.08;
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.09);
  } catch { /* sound is optional */ }
}

// ---------- understanding what was scanned ----------

const NSN_RE = /(?<![0-9])(\d{4})[- ]?(\d{2})[- ]?(\d{3})[- ]?(\d{4})(?![0-9])/;
const CAGE_RE = /^[A-Z0-9]{5}$/;

/**
 * Pulls NSN, CAGE, part number and serial out of a scan. Handles plain values
 * (Code 39 NSN labels), ISO/IEC 15434 data with ANSI MH10 data identifiers
 * (17V = CAGE, 1P = part number, S = serial) and IUID text element
 * identifiers (MFR / CAG, PNO, SER, NSN).
 */
export function parseScan(raw) {
  const out = { raw };
  const text = raw.replace(/^\[\)>\x1e?\d{2}\x1d?/, '');
  const fields = text.split(/[\x1d\x1e\x04]+/).map((s) => s.trim()).filter(Boolean);

  for (const f of fields) {
    let m;
    if (/^[A-Z]{3}\s/.test(f)) continue; // IUID text element (e.g. "SER 123"), handled below
    if ((m = f.match(/^17V([A-Z0-9]{5})$/i))) out.cage ??= m[1].toUpperCase();
    else if ((m = f.match(/^1P(.+)$/))) out.pn ??= m[1].trim();
    else if ((m = f.match(/^S(.+)$/)) && fields.length > 1) out.serial ??= m[1].trim();
  }
  const tei = /(?:^|[\s*\x1d\x1e])(MFR|CAG|SPL|PNO|PNR|NSN|SER|SEQ)\s+([^*\x1d\x1e\x04]+?)(?=\s*(?:\*|[\x1d\x1e\x04]|\s(?:MFR|CAG|SPL|PNO|PNR|NSN|SER|SEQ)\s|$))/g;
  for (const [, k, v] of text.matchAll(tei)) {
    const val = v.trim();
    if ((k === 'MFR' || k === 'CAG' || k === 'SPL') && CAGE_RE.test(val.toUpperCase())) out.cage ??= val.toUpperCase();
    else if (k === 'PNO' || k === 'PNR') out.pn ??= val;
    else if (k === 'SER' || k === 'SEQ') out.serial ??= val;
  }
  const nsn = text.match(NSN_RE);
  if (nsn) { out.fsc = nsn[1]; out.niin = nsn[2] + nsn[3] + nsn[4]; }
  else {
    const niin = text.replace(/[-\s]/g, '').match(/^\d{9}$/);
    if (niin) out.niin = niin[0];
  }
  // A lone value that isn't an NSN: could be a part number or a CAGE code.
  if (!out.niin && !out.pn && !out.cage && fields.length <= 1) {
    const v = text.trim();
    if (CAGE_RE.test(v) && /\d/.test(v)) out.maybeCage = v;
    out.pn = v.toUpperCase();
  }
  return out;
}

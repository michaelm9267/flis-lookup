// Reads printed text from a photo of a label, on the phone, with Tesseract.js
// (served from vendor/tesseract, so it works offline and the photo never
// leaves the device). The first use downloads about 4-5 MB, which the phone
// keeps for next time.
//
// readCodes(image) returns { text, nsns, parts, cages, tokens }:
//   nsns   13-digit NSNs (or 9-digit NIINs) found in the text
//   parts  values printed after P/N, PN, PART NO and similar labels
//   cages  values printed after CAGE, MFR or FSCM labels
//   tokens other letter-and-digit codes that might be part numbers

let worker = null;
let onProgress = null;

async function getWorker() {
  worker ??= (async () => {
    const { default: Tesseract } = await import('./vendor/tesseract/tesseract.esm.min.js');
    const { createWorker } = Tesseract;
    const base = new URL('vendor/tesseract/', location.href).href;
    const w = await createWorker('eng', 1, { // 1 = LSTM engine only (smallest download)
      workerPath: base + 'worker.min.js',
      corePath: base + 'core',
      langPath: base + 'lang',
      gzip: true,
      workerBlobURL: false,
      logger: (m) => onProgress?.(m),
    });
    // Labels are scattered blocks of text, so look for text anywhere (sparse mode).
    await w.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
    return w;
  })().catch((e) => { worker = null; throw e; });
  return worker;
}

/** Starts loading the OCR engine in the background. */
export function warmUpOcr() { getWorker().catch(() => {}); }

/** Scales the photo so the text is a good size for OCR, in grayscale. */
async function prepare(image) {
  const bmp = await createImageBitmap(image);
  const longSide = Math.max(bmp.width, bmp.height);
  const scale = longSide > 2400 ? 2400 / longSide : longSide < 1200 ? 1200 / longSide : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.filter = 'grayscale(1) contrast(1.25)';
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return canvas;
}

export async function readCodes(image, progress) {
  onProgress = progress;
  try {
    const w = await getWorker();
    progress?.({ status: 'recognizing text', progress: 0 });
    const { data } = await w.recognize(await prepare(image));
    return { text: data.text || '', ...findCodes(data.text || '') };
  } finally { onProgress = null; }
}

// ---------- picking codes out of the text ----------

// Characters OCR often reads in place of digits.
const DIGITISH = '0-9OQDILSBZG|';
const toDigits = (s) => s.replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');
const SEP = '[\\s\\-–—._]*';
const NSN_RE = new RegExp(`(?<![A-Z0-9])([${DIGITISH}]{4})(${SEP})([${DIGITISH}]{2})(${SEP})([${DIGITISH}]{3})(${SEP})([${DIGITISH}]{4})(?![A-Z0-9])`, 'g');
const NIIN_RE = /(?<![A-Z0-9-])(\d{2})-(\d{3})-(\d{4})(?![A-Z0-9])/g;
const PART_LABEL = /(?:\bP\s*\/\s*N|\bPN|\bPART\s*(?:NO|NUMBER|NBR|#)|\bMFR\s*P\s*\/?\s*N|\bREF(?:ERENCE)?\s*(?:NO|#)|\bMODEL(?:\s*NO)?)\b\s*[:#.]?\s*([A-Z0-9][A-Z0-9\-\/.]*(?: [A-Z0-9\-\/.]+)?)/g;
const CAGE_LABEL = /(?:\bCAGE(?:\s*CODE)?|\bFSCM|\bMFR(?:\s*CODE)?|\bCAG)\b\s*[:#.]?\s*\(?([A-Z0-9]{5})\)?(?![A-Z0-9])/g;
const NSN_LABEL = /\b(?:NSN|NIIN|STOCK\s*(?:NO|NUMBER))\b/;

export function findCodes(raw) {
  const text = raw.toUpperCase();
  const nsns = new Set(), parts = new Set(), cages = new Set(), tokens = new Set();

  for (const m of text.matchAll(NSN_RE)) {
    const digits = toDigits(m[1] + m[3] + m[5] + m[7]);
    if (!/^\d{13}$/.test(digits)) continue;
    // Without separators, any 13 characters could match: only trust real digits,
    // or an NSN label on the same line.
    const separated = [m[2], m[4], m[6]].every((s) => s.length > 0);
    const line = text.slice(text.lastIndexOf('\n', m.index) + 1, text.indexOf('\n', m.index) >>> 0);
    if (separated || /^\d+$/.test(m[0]) || NSN_LABEL.test(line)) nsns.add(digits);
  }
  for (const m of text.matchAll(NIIN_RE)) {
    const niin = m[1] + m[2] + m[3];
    if (![...nsns].some((n) => n.endsWith(niin))) nsns.add(niin);
  }
  for (const m of text.matchAll(PART_LABEL)) {
    const v = m[1].replace(/[.\-\/]+$/, '').trim();
    if (v.length >= 3 && /\d/.test(v)) parts.add(v);
  }
  for (const m of text.matchAll(CAGE_LABEL)) {
    if (/\d/.test(m[1])) cages.add(m[1]);
  }
  // Any other code-like word: letters and digits, 5-30 characters, at least one
  // digit, and not a lot, quantity, serial, date or contract number.
  const words = text.split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, '');
    const before = (words[i - 1] || '').replace(/[^A-Z]/g, '');
    if (/^(LOT|QTY|QUANTITY|SER|SERIAL|SN|S|DATE|DOM|EXP|CONT|CONTRACT|PO|ORDER|UI|WT|WEIGHT|CUBE)$/.test(before)) continue;
    if (w.length >= 5 && w.length <= 30 && /\d/.test(w) && /^[A-Z0-9][A-Z0-9\-\/.]*$/.test(w)
        && !/^(\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}|\d{4}[-\/.]\d{1,2}[-\/.]\d{1,2})$/.test(w)) tokens.add(w);
  }
  for (const v of [...parts, ...cages]) tokens.delete(v);
  for (const t of [...tokens]) { // drop NSNs and NIINs already found, in any spelling
    const d = toDigits(t.replace(/[\s\-–—._]/g, ''));
    if ([...nsns].some((n) => n === d || n.endsWith(d) && d.length === 9)) tokens.delete(t);
  }
  return { nsns: [...nsns], parts: [...parts], cages: [...cages], tokens: [...tokens] };
}

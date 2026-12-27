// Minimal zero-dependency baseline JPEG (SOF0, 4:4:4) encoder and moving test-pattern renderer.

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10,
  17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34,
  27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36,
  29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63,
];

const STD_LUMINANCE_QT = [
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];

const STD_CHROMINANCE_QT = [
  17, 18, 24, 47, 99, 99, 99, 99,
  18, 21, 26, 66, 99, 99, 99, 99,
  24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
];

const DC_LUM_BITS = [0, 0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_LUM_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const DC_CHR_BITS = [0, 0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const DC_CHR_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const AC_LUM_BITS = [0, 0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125];
const AC_LUM_VALS = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12,
  0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
  0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16,
  0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39,
  0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
  0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79,
  0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98,
  0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6,
  0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4,
  0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
  0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

const AC_CHR_BITS = [0, 0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119];
const AC_CHR_VALS = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21,
  0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91,
  0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34,
  0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38,
  0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
  0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78,
  0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96,
  0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4,
  0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2,
  0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9,
  0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

function buildHuffmanTable(bits, vals) {
  const table = new Array(256);
  let code = 0;
  let pos = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < bits[len]; i++) {
      table[vals[pos++]] = [code, len];
      code++;
    }
    code <<= 1;
  }
  return table;
}

const DC_LUM_HT = buildHuffmanTable(DC_LUM_BITS, DC_LUM_VALS);
const AC_LUM_HT = buildHuffmanTable(AC_LUM_BITS, AC_LUM_VALS);
const DC_CHR_HT = buildHuffmanTable(DC_CHR_BITS, DC_CHR_VALS);
const AC_CHR_HT = buildHuffmanTable(AC_CHR_BITS, AC_CHR_VALS);

function scaleQuantTable(std, quality) {
  const q = Math.max(1, Math.min(100, quality));
  const sf = q < 50 ? Math.floor(5000 / q) : 200 - q * 2;
  const out = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    const val = Math.floor((std[ZIGZAG[i]] * sf + 50) / 100);
    out[i] = Math.max(1, Math.min(255, val));
  }
  return out;
}

// Precompute 1D DCT matrix (8x8) for fast separable forward DCT.
const COS_TABLE = new Float64Array(64);
for (let k = 0; k < 8; k++) {
  const alpha = k === 0 ? 1 / Math.SQRT2 : 1;
  for (let n = 0; n < 8; n++) {
    COS_TABLE[k * 8 + n] = alpha * 0.5 * Math.cos(((2 * n + 1) * k * Math.PI) / 16);
  }
}

const TMP_BLOCK = new Float64Array(64);
const OUT_BLOCK = new Int32Array(64);

function fdctAndQuant(src, invQuantZig) {
  // Rows
  for (let r = 0; r < 8; r++) {
    const ro = r * 8;
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      const co = u * 8;
      for (let x = 0; x < 8; x++) sum += src[ro + x] * COS_TABLE[co + x];
      TMP_BLOCK[ro + u] = sum;
    }
  }
  // Cols -> zigzag -> quantize
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      let sum = 0;
      const co = v * 8;
      for (let y = 0; y < 8; y++) sum += TMP_BLOCK[y * 8 + u] * COS_TABLE[co + y];
      const zi = ZIGZAG_INV[v * 8 + u];
      OUT_BLOCK[zi] = Math.round(sum * invQuantZig[zi]);
    }
  }
  return OUT_BLOCK;
}

const ZIGZAG_INV = new Uint8Array(64);
for (let i = 0; i < 64; i++) ZIGZAG_INV[ZIGZAG[i]] = i;

const QT_QUALITY = 72;
const LUM_QT = scaleQuantTable(STD_LUMINANCE_QT, QT_QUALITY);
const CHR_QT = scaleQuantTable(STD_CHROMINANCE_QT, QT_QUALITY);
const INV_LUM_QT = Float64Array.from(LUM_QT, (v) => 1 / v);
const INV_CHR_QT = Float64Array.from(CHR_QT, (v) => 1 / v);

function bitSizeAndCode(val) {
  if (val === 0) return [0, 0];
  let abs = val < 0 ? -val : val;
  let bits = 0;
  while (abs > 0) {
    bits++;
    abs >>= 1;
  }
  const code = val < 0 ? val + (1 << bits) - 1 : val;
  return [bits, code];
}

export function encodeJpegRgb(rgb, width, height) {
  const bytes = [];
  const pushByte = (b) => bytes.push(b & 0xff);
  const pushWord = (w) => { pushByte(w >> 8); pushByte(w); };

  // SOI
  pushWord(0xffd8);
  // APP0 JFIF
  pushWord(0xffe0); pushWord(16);
  bytes.push(0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00);
  // DQT (0 = lum, 1 = chr)
  pushWord(0xffdb); pushWord(67); pushByte(0); for (let i = 0; i < 64; i++) pushByte(LUM_QT[i]);
  pushWord(0xffdb); pushWord(67); pushByte(1); for (let i = 0; i < 64; i++) pushByte(CHR_QT[i]);
  // SOF0 (baseline DCT, 3 components, 4:4:4)
  pushWord(0xffc0); pushWord(17); pushByte(8); pushWord(height); pushWord(width); pushByte(3);
  pushByte(1); pushByte(0x11); pushByte(0); // Y
  pushByte(2); pushByte(0x11); pushByte(1); // Cb
  pushByte(3); pushByte(0x11); pushByte(1); // Cr
  // DHT
  const writeDht = (clsId, bits, vals) => {
    pushWord(0xffc4);
    pushWord(2 + 1 + 16 + vals.length);
    pushByte(clsId);
    for (let i = 1; i <= 16; i++) pushByte(bits[i]);
    for (let i = 0; i < vals.length; i++) pushByte(vals[i]);
  };
  writeDht(0x00, DC_LUM_BITS, DC_LUM_VALS);
  writeDht(0x10, AC_LUM_BITS, AC_LUM_VALS);
  writeDht(0x01, DC_CHR_BITS, DC_CHR_VALS);
  writeDht(0x11, AC_CHR_BITS, AC_CHR_VALS);
  // SOS
  pushWord(0xffda); pushWord(12); pushByte(3);
  pushByte(1); pushByte(0x00);
  pushByte(2); pushByte(0x11);
  pushByte(3); pushByte(0x11);
  pushByte(0); pushByte(63); pushByte(0);

  let bitBuf = 0;
  let bitCount = 0;
  const writeBits = (val, n) => {
    bitBuf = (bitBuf << n) | (val & ((1 << n) - 1));
    bitCount += n;
    while (bitCount >= 8) {
      bitCount -= 8;
      const out = (bitBuf >> bitCount) & 0xff;
      bytes.push(out);
      if (out === 0xff) bytes.push(0x00);
    }
  };

  const yBlk = new Float64Array(64);
  const cbBlk = new Float64Array(64);
  const crBlk = new Float64Array(64);
  let prevDcY = 0;
  let prevDcCb = 0;
  let prevDcCr = 0;

  const encodeBlock = (qBlk, prevDc, dcHt, acHt) => {
    const diff = qBlk[0] - prevDc;
    const [dLen, dCode] = bitSizeAndCode(diff);
    writeBits(dcHt[dLen][0], dcHt[dLen][1]);
    if (dLen > 0) writeBits(dCode, dLen);

    let lastNz = 63;
    while (lastNz > 0 && qBlk[lastNz] === 0) lastNz--;
    let zeroRun = 0;
    for (let i = 1; i <= lastNz; i++) {
      if (qBlk[i] === 0) {
        zeroRun++;
        if (zeroRun === 16) {
          writeBits(acHt[0xf0][0], acHt[0xf0][1]);
          zeroRun = 0;
        }
      } else {
        const [len, code] = bitSizeAndCode(qBlk[i]);
        const sym = (zeroRun << 4) | len;
        writeBits(acHt[sym][0], acHt[sym][1]);
        writeBits(code, len);
        zeroRun = 0;
      }
    }
    if (lastNz < 63) {
      writeBits(acHt[0x00][0], acHt[0x00][1]); // EOB
    }
    return qBlk[0];
  };

  for (let by = 0; by < height; by += 8) {
    for (let bx = 0; bx < width; bx += 8) {
      for (let py = 0; py < 8; py++) {
        const y = Math.min(height - 1, by + py);
        for (let px = 0; px < 8; px++) {
          const x = Math.min(width - 1, bx + px);
          const off = (y * width + x) * 3;
          const r = rgb[off];
          const g = rgb[off + 1];
          const b = rgb[off + 2];
          const idx = py * 8 + px;
          yBlk[idx] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
          cbBlk[idx] = -0.168736 * r - 0.331264 * g + 0.5 * b;
          crBlk[idx] = 0.5 * r - 0.418688 * g - 0.081312 * b;
        }
      }
      prevDcY = encodeBlock(fdctAndQuant(yBlk, INV_LUM_QT), prevDcY, DC_LUM_HT, AC_LUM_HT);
      prevDcCb = encodeBlock(fdctAndQuant(cbBlk, INV_CHR_QT), prevDcCb, DC_CHR_HT, AC_CHR_HT);
      prevDcCr = encodeBlock(fdctAndQuant(crBlk, INV_CHR_QT), prevDcCr, DC_CHR_HT, AC_CHR_HT);
    }
  }

  if (bitCount > 0) {
    const pad = 8 - bitCount;
    writeBits((1 << pad) - 1, pad);
  }
  pushWord(0xffd9); // EOI
  return Buffer.from(bytes);
}

// Compact 5x7 bitmap font (uppercase, digits, punctuation).
const FONT_5X7 = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '-': [0, 0, 0, 31, 0, 0, 0],
  ':': [0, 4, 4, 0, 4, 4, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
  '/': [1, 2, 2, 4, 8, 8, 16],
  '#': [10, 10, 31, 10, 31, 10, 10],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 2, 4, 8, 31],
  '3': [30, 1, 1, 14, 1, 1, 30],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  'A': [14, 17, 17, 31, 17, 17, 17],
  'B': [30, 17, 17, 30, 17, 17, 30],
  'C': [14, 17, 16, 16, 16, 17, 14],
  'D': [28, 18, 17, 17, 17, 18, 28],
  'E': [31, 16, 16, 30, 16, 16, 31],
  'F': [31, 16, 16, 30, 16, 16, 16],
  'G': [14, 17, 16, 23, 17, 17, 14],
  'H': [17, 17, 17, 31, 17, 17, 17],
  'I': [14, 4, 4, 4, 4, 4, 14],
  'J': [7, 2, 2, 2, 2, 18, 12],
  'K': [17, 18, 20, 24, 20, 18, 17],
  'L': [16, 16, 16, 16, 16, 16, 31],
  'M': [17, 27, 21, 21, 17, 17, 17],
  'N': [17, 25, 21, 19, 17, 17, 17],
  'O': [14, 17, 17, 17, 17, 17, 14],
  'P': [30, 17, 17, 30, 16, 16, 16],
  'R': [30, 17, 17, 30, 20, 18, 17],
  'S': [14, 17, 16, 14, 1, 17, 14],
  'T': [31, 4, 4, 4, 4, 4, 4],
  'U': [17, 17, 17, 17, 17, 17, 14],
  'V': [17, 17, 17, 17, 17, 10, 4],
  'W': [17, 17, 17, 21, 21, 27, 17],
  'X': [17, 17, 10, 4, 10, 17, 17],
  'Y': [17, 17, 10, 4, 4, 4, 4],
  'Z': [31, 1, 2, 4, 8, 16, 31],
};

function fillRect(rgb, width, height, x0, y0, w, h, r, g, b) {
  const sx = Math.max(0, Math.floor(x0));
  const sy = Math.max(0, Math.floor(y0));
  const ex = Math.min(width, Math.floor(x0 + w));
  const ey = Math.min(height, Math.floor(y0 + h));
  for (let y = sy; y < ey; y++) {
    let off = (y * width + sx) * 3;
    for (let x = sx; x < ex; x++) {
      rgb[off] = r;
      rgb[off + 1] = g;
      rgb[off + 2] = b;
      off += 3;
    }
  }
}

function drawText(rgb, width, height, text, x0, y0, scale, r, g, b) {
  const upper = String(text).toUpperCase();
  let cx = x0;
  for (const ch of upper) {
    const glyph = FONT_5X7[ch] || FONT_5X7[' '];
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      for (let col = 0; col < 5; col++) {
        if ((bits >> (4 - col)) & 1) {
          fillRect(rgb, width, height, cx + col * scale, y0 + row * scale, scale, scale, r, g, b);
        }
      }
    }
    cx += 6 * scale;
  }
}

const TEST_BARS = [
  [215, 215, 215],
  [225, 195, 35],
  [35, 200, 215],
  [45, 185, 85],
  [195, 65, 190],
  [210, 50, 55],
  [35, 95, 215],
];

export function renderTestFrameJpeg({ width, height, frameSeq, nowMs }) {
  const rgb = new Uint8Array(width * height * 3);

  // Colour bars background (top 68%).
  const barTopH = Math.floor(height * 0.68);
  const barW = width / TEST_BARS.length;
  for (let i = 0; i < TEST_BARS.length; i++) {
    const [r, g, b] = TEST_BARS[i];
    fillRect(rgb, width, height, i * barW, 0, Math.ceil(barW), barTopH, r, g, b);
  }

  // Dark slate lower band for crisp timestamp + status overlay.
  fillRect(rgb, width, height, 0, barTopH, width, height - barTopH, 15, 23, 42);

  // Moving horizontal scan bar + bouncing marker so motion is obvious frame to frame.
  const scanX = Math.floor((frameSeq * 9) % (width - 28));
  const scanY = Math.floor(barTopH * 0.56 + Math.sin(frameSeq * 0.25) * (barTopH * 0.16));
  fillRect(rgb, width, height, 0, barTopH - 12, width, 12, 30, 41, 59);
  fillRect(rgb, width, height, scanX, barTopH - 12, 28, 12, 251, 191, 36);
  fillRect(rgb, width, height, scanX + 4, scanY - 8, 20, 16, 15, 23, 42);
  fillRect(rgb, width, height, scanX + 7, scanY - 5, 14, 10, 239, 68, 68);

  // Banner: SIMULATED
  fillRect(rgb, width, height, 8, 8, 128, 24, 180, 83, 9);
  drawText(rgb, width, height, 'SIMULATED', 14, 13, 2, 255, 255, 255);

  // Current time (UTC HH:MM:SS.mmm) and frame number
  const d = new Date(nowMs);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  const mmm = String(d.getUTCMilliseconds()).padStart(3, '0');
  const dateStr = d.toISOString().slice(0, 10);

  drawText(rgb, width, height, `${hh}:${mm}:${ss}.${mmm}Z`, 12, barTopH + 12, 2, 248, 250, 252);
  drawText(rgb, width, height, `${dateStr}  FRAME #${frameSeq}`, 12, barTopH + 38, 1, 148, 163, 184);
  drawText(rgb, width, height, 'SENTRIX 2 TEST PATTERN', 12, barTopH + 54, 1, 147, 197, 253);

  return encodeJpegRgb(rgb, width, height);
}

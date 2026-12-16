/**
 * Thinkable — Zero-Dependency ISO/IEC 18004 QR Code SVG Generator (Versions 1-6, EC Level M)
 * Produces genuinely scannable QR codes for upi://pay URIs and /p/ share links.
 */
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

function rsPoly(deg) {
  let p = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(p.length + 1).fill(0);
    const f = EXP[i];
    for (let j = 0; j < p.length; j++) {
      next[j] ^= p[j];
      next[j + 1] ^= gfMul(p[j], f);
    }
    p = next;
  }
  return p;
}

function rsRemainder(data, ecLen) {
  const gen = rsPoly(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const factor = res[i];
    if (factor !== 0) {
      for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], factor);
    }
  }
  return res.slice(data.length);
}

// Version specs for EC Level M: [totalDataBytes, ecBytesPerBlock, numBlocks, alignmentCenters]
const VER_M = {
  1: [16, 10, 1, []],
  2: [28, 16, 1, [6, 18]],
  3: [44, 26, 1, [6, 22]],
  4: [64, 18, 2, [6, 26]],
  5: [86, 24, 2, [6, 30]],
  6: [108, 16, 4, [6, 34]]
};

function encodeBytes(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let ver = 1;
  while (ver <= 6 && bytes.length + 2 > VER_M[ver][0]) ver++;
  if (ver > 6) throw new Error('Text too long for compact QR');

  const [dataCap, ecPerBlk, blocks] = VER_M[ver];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = dataCap * 8;
  pushBits(0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const padBytes = [0xec, 0x11];
  let pi = 0;
  while (bits.length < maxBits) {
    pushBits(padBytes[pi % 2], 8);
    pi++;
  }

  const data = new Uint8Array(dataCap);
  for (let i = 0; i < dataCap; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    data[i] = v;
  }

  // Split into blocks & compute Reed-Solomon EC codewords
  const shortLen = Math.floor(dataCap / blocks);
  const longBlocks = dataCap % blocks;
  const dataBlocks = [];
  const ecBlocks = [];
  let off = 0;
  for (let b = 0; b < blocks; b++) {
    const len = shortLen + (b >= blocks - longBlocks ? 1 : 0);
    const blk = data.slice(off, off + len);
    off += len;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecPerBlk));
  }

  const out = [];
  const maxD = Math.max(...dataBlocks.map(b => b.length));
  for (let i = 0; i < maxD; i++) for (const b of dataBlocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ecPerBlk; i++) for (const e of ecBlocks) out.push(e[i]);
  return { ver, codewords: out };
}

function makeMatrix(ver, codewords) {
  const size = ver * 4 + 17;
  const mat = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const fn = Array.from({ length: size }, () => new Uint8Array(size));

  const setFn = (r, c, v) => {
    if (r >= 0 && c >= 0 && r < size && c < size) { mat[r][c] = v ? 1 : 0; fn[r][c] = 1; }
  };

  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inSep = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        const on = !inSep && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFn(r, c, on ? 1 : 0);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, i % 2 === 0 ? 1 : 0);
    setFn(i, 6, i % 2 === 0 ? 1 : 0);
  }

  // Alignment patterns
  const centers = VER_M[ver][3];
  for (const r of centers) {
    for (const c of centers) {
      if ((r < 9 && c < 9) || (r < 9 && c > size - 9) || (r > size - 9 && c < 9)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const on = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setFn(r + dr, c + dc, on ? 1 : 0);
        }
      }
    }
  }

  // Dark module + reserve format info strips
  setFn(size - 8, 8, 1);
  for (let i = 0; i < 9; i++) {
    if (!fn[8][i]) setFn(8, i, 0);
    if (!fn[i][8]) setFn(i, 8, 0);
  }
  for (let i = 0; i < 8; i++) {
    if (!fn[8][size - 1 - i]) setFn(8, size - 1 - i, 0);
    if (!fn[size - 1 - i][8]) setFn(size - 1 - i, 8, 0);
  }

  // Place data bits (mask 0: (r + c) % 2 === 0)
  const bitStream = [];
  for (const cw of codewords) for (let b = 7; b >= 0; b--) bitStream.push((cw >> b) & 1);

  let bitIdx = 0;
  let up = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const r = up ? size - 1 - i : i;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!fn[r][c]) {
          const bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
          const masked = ((r + c) % 2 === 0) ? (bit ^ 1) : bit;
          mat[r][c] = masked;
        }
      }
    }
    up = !up;
  }

  // Format info for EC Level M (00) + Mask 0 (000) -> 0x5412 masked format bits = 0b101000000010010 (15 bits: MSB first)
  // Precomputed BCH(15,5) ^ 0x5412 for (EC=M=0, Mask=0) = 0x5412 (since data=00000 => BCH=0000000000 ^ 101010000010010 = 101010000010010)
  const fmt = 0b101010000010010;
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> (14 - i)) & 1;
    if (i < 6) mat[i][8] = bit;
    else if (i < 8) mat[i + 1][8] = bit;
    else mat[size - 15 + i][8] = bit;

    if (i < 8) mat[8][size - 1 - i] = bit;
    else if (i < 9) mat[8][15 - i] = bit;
    else mat[8][14 - i] = bit;
  }

  return mat;
}

export function renderQrSvg(text, sizePx = 156) {
  try {
    const { ver, codewords } = encodeBytes(text);
    const mat = makeMatrix(ver, codewords);
    const n = mat.length;
    const rects = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c] === 1) rects.push(`<rect x="${c + 2}" y="${r + 2}" width="1" height="1"/>`);
      }
    }
    const vb = n + 4;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vb} ${vb}" width="${sizePx}" height="${sizePx}" style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;display:block"><g fill="#0f172a">${rects.join('')}</g></svg>`;
  } catch {
    return '';
  }
}

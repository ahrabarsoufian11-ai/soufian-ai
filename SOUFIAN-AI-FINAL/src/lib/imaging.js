// Pure image-processing core (no DOM): testable in Node and used by the browser pages.

// ---- Background removal: U2-Net / U2-Netp (input 320x320, ImageNet normalisation, as in rembg) ----
export const BG_SIZE = 320;

// Compute aspect-ratio-preserving letterbox dimensions inside a size x size square.
export function letterboxDims(W, H, size = BG_SIZE) {
  const scale = size / Math.max(W, H);
  const nw = Math.max(1, Math.round(W * scale));
  const nh = Math.max(1, Math.round(H * scale));
  const ox = Math.floor((size - nw) / 2);
  const oy = Math.floor((size - nh) / 2);
  return { nw, nh, ox, oy, scale };
}

// Pad a nw x nh RGBA buffer into size x size using edge-pixel replication (avoids artificial gray-bar edges).
export function replicatePadRgba(srcRgba, nw, nh, ox, oy, size = BG_SIZE) {
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    const sy = Math.min(nh - 1, Math.max(0, y - oy));
    for (let x = 0; x < size; x++) {
      const sx = Math.min(nw - 1, Math.max(0, x - ox));
      const s = (sy * nw + sx) * 4;
      const d = (y * size + x) * 4;
      out[d] = srcRgba[s];
      out[d + 1] = srcRgba[s + 1];
      out[d + 2] = srcRgba[s + 2];
      out[d + 3] = 255;
    }
  }
  return out;
}

// Flip an RGBA buffer horizontally for Test-Time Augmentation (TTA).
export function flipHorizontalRgba(rgba, W, H) {
  const out = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const s = (row + x) * 4;
      const d = (row + (W - 1 - x)) * 4;
      out[d] = rgba[s];
      out[d + 1] = rgba[s + 1];
      out[d + 2] = rgba[s + 2];
      out[d + 3] = rgba[s + 3];
    }
  }
  return out;
}

// Unflip a Float32Array mask horizontally and combine with the primary pass to recover missed arms/details.
export function combineFlipMasks(m1, m2Flipped, W, H) {
  const out = new Float32Array(m1.length);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const a = m1[row + x];
      const b = m2Flipped[row + (W - 1 - x)];
      // Preserve whichever pass detects the subject while keeping confident background low.
      out[row + x] = Math.max(a, 0.9 * b);
    }
  }
  return out;
}

export function bgTensorData(rgba, size = BG_SIZE) { // rgba: Uint8ClampedArray of a size x size image
  const n = size * size, f = new Float32Array(3 * n), mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  let mx = 1e-6;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    if (rgba[p] > mx) mx = rgba[p];
    if (rgba[p + 1] > mx) mx = rgba[p + 1];
    if (rgba[p + 2] > mx) mx = rgba[p + 2];
  }
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    f[i] = (rgba[p] / mx - mean[0]) / std[0];
    f[n + i] = (rgba[p + 1] / mx - mean[1]) / std[1];
    f[2 * n + i] = (rgba[p + 2] / mx - mean[2]) / std[2];
  }
  return f;
}

// Convert model output to 0..255 mask with subject-preserving soft-thresholding.
export function bgMask(out, { low = 0.05, high = 0.50 } = {}) {
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < out.length; i++) {
    const v = out[i];
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  const needNorm = mn < -0.05 || mx > 1.05;
  const d = (mx - mn) || 1;
  const m = new Uint8ClampedArray(out.length);
  const span = Math.max(0.05, high - low);
  for (let i = 0; i < out.length; i++) {
    const p = needNorm ? (out[i] - mn) / d : Math.min(1, Math.max(0, out[i]));
    if (p <= low) {
      m[i] = 0;
    } else if (p >= high) {
      m[i] = 255;
    } else {
      const t = (p - low) / span;
      const smooth = t * t * (3 - 2 * t);
      m[i] = Math.round(smooth * 255);
    }
  }
  return m;
}

// Crop the letterboxed 320x320 mask back to nw x nh.
export function cropMask(mask320, ox, oy, nw, nh, size = BG_SIZE) {
  const cropped = new Uint8ClampedArray(nw * nh);
  for (let y = 0; y < nh; y++) {
    const srcOff = (oy + y) * size + ox;
    const dstOff = y * nw;
    for (let x = 0; x < nw; x++) {
      cropped[dstOff + x] = mask320[srcOff + x];
    }
  }
  return cropped;
}

// Bilinearly resize a single-channel Uint8ClampedArray (sw x sh -> dw x dh).
export function resizeMaskBilinear(src, sw, sh, dw, dh) {
  const dst = new Uint8ClampedArray(dw * dh);
  const xRatio = sw / dw;
  const yRatio = sh / dh;
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.max(0, (y + 0.5) * yRatio - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.max(0, (x + 0.5) * xRatio - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const fx = sx - x0;
      const v00 = src[y0 * sw + x0];
      const v10 = src[y0 * sw + x1];
      const v01 = src[y1 * sw + x0];
      const v11 = src[y1 * sw + x1];
      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      dst[y * dw + x] = Math.round(top + (bot - top) * fy);
    }
  }
  return dst;
}

// Fast O(N) separable sliding-window box mean filter on Float32Array.
function boxFilter(src, W, H, r) {
  const tmp = new Float32Array(W * H);
  const dst = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    let sum = 0;
    let cnt = 0;
    for (let x = 0; x <= Math.min(r, W - 1); x++) { sum += src[row + x]; cnt++; }
    for (let x = 0; x < W; x++) {
      tmp[row + x] = sum / cnt;
      const addX = x + r + 1;
      const remX = x - r;
      if (addX < W) { sum += src[row + addX]; cnt++; }
      if (remX >= 0) { sum -= src[row + remX]; cnt--; }
    }
  }
  for (let x = 0; x < W; x++) {
    let sum = 0;
    let cnt = 0;
    for (let y = 0; y <= Math.min(r, H - 1); y++) { sum += tmp[y * W + x]; cnt++; }
    for (let y = 0; y < H; y++) {
      dst[y * W + x] = sum / cnt;
      const addY = y + r + 1;
      const remY = y - r;
      if (addY < H) { sum += tmp[addY * W + x]; cnt++; }
      if (remY >= 0) { sum -= tmp[remY * W + x]; cnt--; }
    }
  }
  return dst;
}

// Conservative edge-aware Guided Filter: sharpens hair/edges without eroding solid foreground limbs.
export function refineAlphaGuided(rgba, alphaIn, W, H, { radius, eps = 0.002, preserveSubject = true } = {}) {
  const n = W * H;
  const r = radius ?? Math.max(2, Math.min(5, Math.round(Math.min(W, H) / 300)));
  const I = new Float32Array(n);
  const p = new Float32Array(n);
  const II = new Float32Array(n);
  const Ip = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const lum = (0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) / 255;
    const pv = alphaIn[i] / 255;
    I[i] = lum;
    p[i] = pv;
    II[i] = lum * lum;
    Ip[i] = lum * pv;
  }
  const meanI = boxFilter(I, W, H, r);
  const meanP = boxFilter(p, W, H, r);
  const corrI = boxFilter(II, W, H, r);
  const corrIp = boxFilter(Ip, W, H, r);

  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const varI = Math.max(0, corrI[i] - meanI[i] * meanI[i]);
    const covIp = corrIp[i] - meanI[i] * meanP[i];
    const ai = covIp / (varI + eps);
    a[i] = ai;
    b[i] = meanP[i] - ai * meanI[i];
  }
  const meanA = boxFilter(a, W, H, r);
  const meanB = boxFilter(b, W, H, r);

  const out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) {
    const orig = p[i];
    if (orig >= 0.75) { out[i] = 255; continue; }
    if (orig <= 0.02) { out[i] = 0; continue; }
    const q = Math.min(1, Math.max(0, meanA[i] * I[i] + meanB[i]));
    // Never erode confident foreground pixels in edge band.
    const merged = preserveSubject && orig > 0.35 ? Math.max(orig, q) : q;
    const clamped = merged < 0.03 ? 0 : merged > 0.94 ? 1 : merged;
    out[i] = Math.round(clamped * 255);
  }
  return out;
}

// Foreground color decontamination on semi-transparent edge pixels to remove background color spill.
export function decontaminateEdges(rgba, alpha, W, H) {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      const a = alpha[idx];
      if (a <= 8 || a >= 245) continue;
      let rSum = 0, gSum = 0, bSum = 0, wSum = 0;
      const y0 = Math.max(0, y - 2), y1 = Math.min(H - 1, y + 2);
      const x0 = Math.max(0, x - 2), x1 = Math.min(W - 1, x + 2);
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const nIdx = ny * W + nx;
          const na = alpha[nIdx];
          if (na >= 220) {
            const p = nIdx * 4;
            rSum += rgba[p] * na;
            gSum += rgba[p + 1] * na;
            bSum += rgba[p + 2] * na;
            wSum += na;
          }
        }
      }
      if (wSum > 0) {
        const p = idx * 4;
        const blend = 1 - a / 255;
        const fr = rSum / wSum, fg = gSum / wSum, fb = bSum / wSum;
        rgba[p] = Math.round(rgba[p] * (1 - blend) + fr * blend);
        rgba[p + 1] = Math.round(rgba[p + 1] * (1 - blend) + fg * blend);
        rgba[p + 2] = Math.round(rgba[p + 2] * (1 - blend) + fb * blend);
      }
    }
  }
}

// Paint a circular brush stroke directly onto an alpha mask (value: 255 to restore, 0 to remove).
export function paintMaskBrush(alpha, W, H, cx, cy, radius, value, hardness = 0.8) {
  const r = Math.max(1, radius);
  const r2 = r * r;
  const innerR = r * hardness;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      const dist = Math.sqrt(d2);
      const strength = dist <= innerR ? 1 : Math.max(0, 1 - (dist - innerR) / Math.max(1e-5, r - innerR));
      const idx = y * W + x;
      if (value >= 128) {
        alpha[idx] = Math.max(alpha[idx], Math.round(alpha[idx] + (255 - alpha[idx]) * strength));
      } else {
        alpha[idx] = Math.min(alpha[idx], Math.round(alpha[idx] * (1 - strength)));
      }
    }
  }
}

// ---- Upscaling: tiled inference for a model with input [1,3,h,w] (0..1) -> output [1,3,s*h,s*w] ----
export async function upscaleRGBA(ort, session, src, { scale = 4, tile = 128, pad = 12, onProgress, signal } = {}) {
  const { data, width: W, height: H } = src, OW = W * scale, OH = H * scale;
  const out = new Uint8ClampedArray(OW * OH * 4);

  let hasAlpha = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) { hasAlpha = true; break; }
  }

  const xs = [], ys = [];
  for (let x = 0; x < W; x += tile) xs.push(x);
  for (let y = 0; y < H; y += tile) ys.push(y);
  const total = xs.length * ys.length; let done = 0;
  for (const y0 of ys) for (const x0 of xs) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
    const x1 = Math.min(W, x0 + tile), y1 = Math.min(H, y0 + tile);
    const ax = Math.max(0, x0 - pad), ay = Math.max(0, y0 - pad), bx = Math.min(W, x1 + pad), by = Math.min(H, y1 + pad);
    const w = bx - ax, h = by - ay, n = w * h, f = new Float32Array(3 * n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = ((ay + y) * W + ax + x) * 4;
      for (let c = 0; c < 3; c++) f[c * n + y * w + x] = data[s + c] / 255;
    }
    const res = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', f, [1, 3, h, w]) });
    const o = res[session.outputNames[0]].data, ow = w * scale, on = ow * h * scale;
    for (let y = y0 * scale; y < y1 * scale; y++) for (let x = x0 * scale; x < x1 * scale; x++) {
      const sy = y - ay * scale, sx = x - ax * scale, d = (y * OW + x) * 4;
      for (let c = 0; c < 3; c++) out[d + c] = Math.round(Math.min(1, Math.max(0, o[c * on + sy * ow + sx])) * 255);
      if (!hasAlpha) {
        out[d + 3] = 255;
      } else {
        const fx = (x + 0.5) / scale - 0.5, fy = (y + 0.5) / scale - 0.5;
        const ix0 = Math.min(W - 1, Math.max(0, Math.floor(fx))), ix1 = Math.min(W - 1, ix0 + 1);
        const iy0 = Math.min(H - 1, Math.max(0, Math.floor(fy))), iy1 = Math.min(H - 1, iy0 + 1);
        const dx = Math.max(0, fx - ix0), dy = Math.max(0, fy - iy0);
        const a00 = data[(iy0 * W + ix0) * 4 + 3], a10 = data[(iy0 * W + ix1) * 4 + 3];
        const a01 = data[(iy1 * W + ix0) * 4 + 3], a11 = data[(iy1 * W + ix1) * 4 + 3];
        const top = a00 + (a10 - a00) * dx, bot = a01 + (a11 - a01) * dx;
        out[d + 3] = Math.round(top + (bot - top) * dy);
      }
    }
    onProgress?.(++done / total);
    await new Promise((r) => setTimeout(r, 0));
  }
  return { data: out, width: OW, height: OH };
}

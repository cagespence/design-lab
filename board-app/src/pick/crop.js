// A note's crop (data-contract.md, Crops): a PNG of what the mark is on, saved under the note's id.
// A frame mark is cut from the frame image. A mark on a live prototype is rendered from the
// prototype's own DOM (same origin) when it's made: for a picked element, the element itself, not a
// shrunk whole screen (chair defect 3).
const toCanvas = async (...a) => (await import('html-to-image')).toCanvas(...a); // only once something is marked
import { fileUrl } from '../data/api.js';

const MAX_W = 720;
// A point has no size; its crop is the neighbourhood around it, in the frame's own pixels.
const POINT = { w: 420, h: 280 };

const toBlob = (canvas) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('no crop'))), 'image/png'));

function shrink(src, sx, sy, sw, sh) {
  const k = Math.min(1, MAX_W / sw);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k));
  c.height = Math.max(1, Math.round(sh * k));
  c.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

function pixels(r, W, H) {
  if (r.w > 0.005 || r.h > 0.005) {
    const x = Math.round(r.x * W), y = Math.round(r.y * H);
    return [x, y, Math.max(1, Math.round(r.w * W)), Math.max(1, Math.round(r.h * H))];
  }
  const w = Math.min(W, POINT.w), h = Math.min(H, POINT.h);
  const x = Math.max(0, Math.min(W - w, Math.round(r.x * W - w / 2)));
  const y = Math.max(0, Math.min(H - h, Math.round(r.y * H - h / 2)));
  return [x, y, w, h];
}

export async function cropFrame(src, region) {
  const img = new Image();
  img.decoding = 'async';
  img.src = fileUrl(src);
  await img.decode();
  const [x, y, w, h] = pixels(region, img.naturalWidth, img.naturalHeight);
  return toBlob(shrink(img, x, y, w, h));
}

function backdrop(el) {
  const win = el.ownerDocument.defaultView;
  for (let e = el; e; e = e.parentElement) {
    const c = win.getComputedStyle(e).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return '#ffffff';
}

// el: the picked element, or null for a box drawn over the prototype (then the region of its viewport).
export async function cropLive(iframe, el, region) {
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (el) {
    const canvas = await toCanvas(el, { pixelRatio: 1, backgroundColor: backdrop(el), cacheBust: false });
    return toBlob(shrink(canvas, 0, 0, canvas.width, canvas.height));
  }
  const W = win.innerWidth, H = win.innerHeight;
  const root = doc.body;
  const canvas = await toCanvas(root, {
    pixelRatio: 1, width: W, height: H, backgroundColor: backdrop(root),
    style: { margin: '0', transform: `translate(${-win.scrollX}px, ${-win.scrollY}px)`, transformOrigin: '0 0' },
  });
  const [x, y, w, h] = pixels(region, W, H);
  return toBlob(shrink(canvas, x, y, w, h));
}

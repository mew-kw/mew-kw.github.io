// Printed sheets as a PDF: A4 landscape, one sheet a page, drawn from the same HTML the app builds for printing
// (section.pp: .ph header, one table, .sig, .pf). Each page is drawn on a canvas at 200 dpi and stored as a
// grey image (Flate), or JPEG where the browser cannot compress. No outside library.
// Why a PDF: an iPhone web app added to the home screen cannot print a page, but it can share a PDF, and the
// share sheet has Print. On every device the page size is exact.

const DPI = 200, PT = DPI / 72, PX = DPI / 96;
const W = Math.round(297 / 25.4 * DPI), H = Math.round(210 / 25.4 * DPI), M = Math.round(7 / 25.4 * DPI);
const FONT = "Arial, Helvetica, sans-serif";
const GREY = "#e9e9e9";

const font = (px, bold) => (bold ? "bold " : "") + px.toFixed(1) + "px " + FONT;
// set the font, smaller if the text is wider than maxW
function fitFont(ctx, text, maxW, px, bold){
  ctx.font = font(px, bold);
  const w = ctx.measureText(text).width;
  if (w > maxW && w > 0) { px = Math.max(px * maxW / w, px * 0.45); ctx.font = font(px, bold); }
  return px;
}
function hline(ctx, x1, x2, y, lw){ ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke(); }
function vline(ctx, x, y1, y2, lw){ ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y2); ctx.stroke(); }

// lines of an element split at <br>: [[{t, u}]]
function lines(el){
  const out = [[]];
  for (const n of el.childNodes) {
    if (n.nodeName === "BR") out.push([]);
    else out[out.length - 1].push({t: (n.textContent || "").replace(/\s+/g, " "), u: n.nodeName === "U"});
  }
  return out.map(l => l.filter(s => s.u || s.t.trim() !== ""));
}

function drawSheet(ctx, sec){
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#000"; ctx.strokeStyle = "#000"; ctx.textBaseline = "alphabetic";
  const x0 = M, y0 = M, cw = W - 2 * M, ch = H - 2 * M;

  /* header: three blocks on one line, bottoms aligned */
  const hh = Math.round(40 * PT);
  const ph = sec.querySelector(".ph");
  if (ph) {
    const l = ph.querySelector(".l"), c = ph.querySelector(".c"), r = ph.querySelector(".r");
    if (l) {
      const ls = lines(l), lh = 8 * PT * 1.4;
      ctx.textAlign = "left"; ctx.font = font(8 * PT, true);
      ls.forEach((ln, i) => ctx.fillText(ln.map(s => s.t).join("").trim(), x0, y0 + hh - (ls.length - 1 - i) * lh - 4));
    }
    if (c) {
      const b = c.querySelector("b"), s = c.querySelector("span");
      ctx.textAlign = "center";
      if (b) { ctx.font = font(14 * PT, true); ctx.fillText(b.textContent.trim(), x0 + cw / 2, y0 + hh - 9 * PT * 1.4 - 4); }
      if (s) { ctx.font = font(8.5 * PT, false); ctx.fillText(s.textContent.trim(), x0 + cw / 2, y0 + hh - 4); }
    }
    if (r) {
      const ls = lines(r), lh = 9 * PT * 1.6, px = 9 * PT, uw = 80 * PX;
      ls.forEach((ln, i) => {
        const y = y0 + hh - (ls.length - 1 - i) * lh - 4;
        const segs = ln.map(s => { ctx.font = font(px, s.u); const tw = ctx.measureText(s.t.trim()).width; return {t: s.u ? s.t.trim() : s.t, u: s.u, w: s.u ? Math.max(uw, tw + 16) : ctx.measureText(s.t).width}; });
        let x = x0 + cw - segs.reduce((a, s) => a + s.w, 0);
        for (const s of segs) {
          ctx.font = font(px, s.u);
          if (s.u) { ctx.textAlign = "center"; ctx.fillText(s.t, x + s.w / 2, y); hline(ctx, x, x + s.w, y + 6, 1.7); }
          else { ctx.textAlign = "left"; ctx.fillText(s.t, x, y); }
          x += s.w;
        }
      });
    }
  }

  /* bottom: signature line and footer */
  const sigs = [...sec.querySelectorAll(".sig span")].map(s => s.textContent.trim());
  const pf = [...sec.querySelectorAll(".pf span")].map(s => s.textContent.trim());
  const sigH = sigs.length ? 14 * PX + 9 * PT * 1.5 : 0, pfH = pf.length ? 6 * PX + 7 * PT * 1.3 : 0;

  /* the table, filling the height that is left (rows no taller than 17 pt) */
  const tbl = sec.querySelector("table");
  let bottom = y0 + hh + 10 * PX;
  if (tbl) {
    const pc = [...tbl.querySelectorAll("colgroup col")].map(c => { const m = /width\s*:\s*([\d.]+)%/.exec(c.getAttribute("style") || ""); return m ? Number(m[1]) : 0; });
    const rows = [...tbl.rows];
    // place every cell on a grid (colspan, rowspan)
    const taken = [], cells = [];
    rows.forEach((tr, ri) => {
      let ci = 0;
      for (const cell of tr.cells) {
        while (taken[ri] && taken[ri][ci]) ci++;
        const cs = cell.colSpan || 1, rs = cell.rowSpan || 1;
        for (let a = 0; a < rs; a++) for (let b = 0; b < cs; b++) { (taken[ri + a] = taken[ri + a] || [])[ci + b] = true; }
        cells.push({cell, tr, ri, ci, cs, rs});
        ci += cs;
      }
    });
    const ncol = Math.max(pc.length, ...taken.map(r => (r || []).length));
    const pcs = pc.length === ncol && pc.every(x => x > 0) ? pc : Array(ncol).fill(1);
    const sum = pcs.reduce((a, b) => a + b, 0), xs = [x0];
    for (const p of pcs) xs.push(xs[xs.length - 1] + p / sum * cw);
    const top = y0 + hh + 8 * PX;
    const room = y0 + ch - sigH - pfH - 10 * PX - top;
    const rh = Math.min(room / rows.length, 17 * PT);
    const big = tbl.classList.contains("nt");
    const lw = 1.7, thick = 1.6 * PT;
    for (const k of cells) {
      const {cell, tr, ri, ci, cs, rs} = k;
      const x = xs[ci], w = xs[ci + cs] - x, y = top + ri * rh, h = rs * rh;
      const sect = tr.parentNode && tr.parentNode.nodeName;
      const grey = (sect === "THEAD" && cell.nodeName === "TH") || tr.classList.contains("sep");
      if (grey) { ctx.fillStyle = GREY; ctx.fillRect(x, y, w, h); ctx.fillStyle = "#000"; }
      ctx.lineWidth = lw; ctx.strokeRect(x, y, w, h);
      if (cell.classList.contains("us") || cell.classList.contains("tt")) vline(ctx, x, y, y + h, thick);
      const t = (cell.textContent || "").replace(/\s+/g, " ").trim();
      if (!t) continue;
      const bold = sect === "THEAD" || sect === "TFOOT" || grey || cell.classList.contains("tt");
      const small = cell.classList.contains("ut") || cell.classList.contains("cd");
      let px = Math.min(rh * 0.5, (big ? 9.5 : 8.5) * PT) * (small ? 0.88 : 1);
      const left = cell.classList.contains("dsc");
      px = fitFont(ctx, t, w - 10, px, bold);
      ctx.textAlign = left ? "left" : "center";
      ctx.fillText(t, left ? x + 6 : x + w / 2, y + h / 2 + px * 0.36);
    }
    bottom = top + rows.length * rh;
  }

  if (sigs.length) {
    const gap = 16 * PX, sw = (cw - gap * (sigs.length - 1)) / sigs.length, y = bottom + 14 * PX;
    ctx.font = font(9 * PT, false); ctx.textAlign = "center";
    sigs.forEach((s, i) => { const x = x0 + i * (sw + gap); hline(ctx, x, x + sw, y, 1.7); ctx.fillText(s, x + sw / 2, y + 9 * PT * 1.15); });
    bottom = y + 9 * PT * 1.5;
  }
  if (pf.length) {
    const y = bottom + 6 * PX + 7 * PT;
    ctx.font = font(7 * PT, false); ctx.fillStyle = "#444";
    ctx.textAlign = "left"; ctx.fillText(pf[0], x0, y);
    if (pf[1]) { ctx.textAlign = "right"; ctx.fillText(pf[1], x0 + cw, y); }
    ctx.fillStyle = "#000";
  }
}

async function deflate(u8){
  const s = new Blob([u8]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function pageImage(canvas, ctx){
  if (typeof CompressionStream === "function") {
    try {
      const d = ctx.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);
      for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
      return {data: await deflate(g), dict: `/Width ${W} /Height ${H} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`};
    } catch (e) {}
  }
  const b = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.95));
  return {data: new Uint8Array(await b.arrayBuffer()), dict: `/Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`};
}

function pdf(images){
  const enc = new TextEncoder(), parts = [], offs = [];
  let pos = 0;
  const put = x => { const u = typeof x === "string" ? enc.encode(x) : x; parts.push(u); pos += u.length; };
  const obj = (n, body, stream) => {
    offs[n] = pos; put(n + " 0 obj\n" + body);
    if (stream) { put("\nstream\n"); put(stream); put("\nendstream"); }
    put("\nendobj\n");
  };
  put(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));   // %PDF-1.4 + binary marker
  const n = images.length, kids = images.map((_, i) => (3 + i * 3) + " 0 R").join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
  images.forEach((im, i) => {
    const p = 3 + i * 3, content = enc.encode("q 841.89 0 0 595.28 0 0 cm /Im0 Do Q");
    obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 841.89 595.28] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`);
    obj(p + 1, `<< /Length ${content.length} >>`, content);
    obj(p + 2, `<< /Type /XObject /Subtype /Image ${im.dict} /Length ${im.data.length} >>`, im.data);
  });
  const xref = pos, size = 3 + n * 3;
  let x = "xref\n0 " + size + "\n0000000000 65535 f \n";
  for (let i = 1; i < size; i++) x += String(offs[i]).padStart(10, "0") + " 00000 n \n";
  put(x + `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, {type: "application/pdf"});
}

// html: one or more <section class="pp"> as built by the app. Returns a PDF Blob.
export async function sheetsPdf(html){
  const doc = new DOMParser().parseFromString("<!DOCTYPE html><html><body>" + html + "</body></html>", "text/html");
  const secs = [...doc.querySelectorAll("section.pp")];
  if (!secs.length) throw new Error("no sheet");
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  const images = [];
  for (const sec of secs) { drawSheet(ctx, sec); images.push(await pageImage(canvas, ctx)); }
  canvas.width = canvas.height = 1;
  return pdf(images);
}

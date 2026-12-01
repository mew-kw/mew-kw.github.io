// Night Reading calculations and the monthly "Distiller sheet" file.
// Used by index.html in the browser, and by the test tools in Node (no outside library in either).

/* ---------- Night Reading (Distillers Daily Performance DATA) ---------- */
// [key, name, unit, decimals]
export const NIGHT_FIELDS = [
  ["h",  "To Line Hours", "hrs"],
  ["dp", "Distillate Production per hour", "T/h"],
  ["dc", "Distillate Conductivity", "µs/cm"],
  ["cr", "Condensate Return per hour", "T/h"],
  ["sp", "Spray Water per hour", "T/h"],
  ["cc", "Condensate Conductivity", "µs/cm"],
  ["bp", "Brine Heater Shell Pressure", "BarA", 2],
  ["bi", "Brine Heater Inlet Temp", "°C"],
  ["bo", "Brine Heater Outlet Temp", "°C"],
  ["br", "Brine Recirculation Flow per hour", "T/h"],
  ["mk", "Sea Water Makeup per hour", "T/h"],
  ["sw", "Sea Water Flow per hour", "T/h"],
  ["st", "Sea Water Temp", "°C"],
  ["it", "Inlet Temp Unit", "°C"],
  ["ch", "Chemical (Antiscalant)", "kg/h"],
  ["ss", "Sodium Sulphite", "kg/h"],
  ["lb", "Last Stage Brine Temp", "°C"],
  ["bc", "Brine Heater Condensate Temp", "°C"],
  ["lp", "LP Steam per hour", "T/h"]
];
export const NIGHT_KEYS = NIGHT_FIELDS.map(f => f[0]);
export const MIG = 0.00022;            // tons → MIG
// The official night-reading file gives KG = per hour × 0.72 (antiscalant) and × 0.6 (sodium sulphite)
// for a 24-hour day, i.e. per hour × hours × 0.03 and × 0.025.
export const CHEM_F = 0.03, SS_F = 0.025;

const isNum = x => typeof x === "number" && Number.isFinite(x);
const r6 = x => Math.round(x * 1e6) / 1e6;

// The calculated columns of the official sheet. Null when the distiller did not run (no hours).
export function nightCalc(v){
  if (!v || !isNum(v.h) || v.h <= 0) return null;
  const h = v.h, n = k => isNum(v[k]) ? v[k] : null, mul = k => n(k) === null ? null : r6(n(k) * h);
  const A = mul("dp"), B = mul("cr"), C = mul("sp"), D = mul("br"), E = mul("mk"), SWT = mul("sw");
  const out = {A, B, C, D, E, SWT,
    MIG: A === null ? null : r6(A * MIG),
    SWMIG: SWT === null ? null : r6(SWT * MIG),
    GOR: A !== null && B !== null && (B + (C || 0)) > 0 ? A / (B + (C || 0)) : null,
    BCR: A !== null && D && E !== null && E !== A ? E * (D - A) / (D * (E - A)) : null,
    CHKG: n("ch") === null ? null : r6(n("ch") * h * CHEM_F),
    SSKG: n("ss") === null ? null : r6(n("ss") * h * SS_F),
    LPT: mul("lp")};
  return out;
}
// Totals of a list of calcs (one DCR or the station).
export function nightTotal(calcs){
  const t = {A:0, B:0, C:0, MIG:0, SWT:0, SWMIG:0, CHKG:0, SSKG:0, LPT:0, n:0};
  for (const c of calcs) { if (!c) continue; t.n++; for (const k in t) if (k !== "n" && isNum(c[k])) t[k] += c[k]; }
  for (const k in t) t[k] = r6(t[k]);
  return t;
}
export function cleanNight(v){
  const o = {}; const src = v && typeof v === "object" ? v : {};
  for (const k of NIGHT_KEYS) o[k] = isNum(src[k]) ? src[k] : null;
  return o;
}

/* ---------- daily average of the operator log (8:00 … 5:00) ---------- */
// Zero and empty are skipped, and so is anything more than 25 % away from the median (a typing slip).
export function dayAverage(values){
  const xs = values.filter(x => isNum(x) && x !== 0);
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b), m = s.length;
  const med = m % 2 ? s[(m - 1) / 2] : (s[m / 2 - 1] + s[m / 2]) / 2;
  const keep = xs.filter(x => Math.abs(x - med) <= Math.abs(med) * 0.25 + 1e-12);
  const use = keep.length ? keep : xs;
  return r6(use.reduce((a, b) => a + b, 0) / use.length);
}

/* ---------- the monthly Distiller sheet ---------- */
export const UNITS = ["D1A","D1B","D2A","D2B","D3A","D3B","D4A","D4B","D5A","D5B","D6A","D6B","D7A","D7B","D8A","D8B"];
export const HEADER_ROWS = [4, 45, 86, 127, 168, 209, 250, 291, 332, 372, 412, 452, 492, 532, 572, 612];
export const SHEET_NAME = "24hrs distllers parameters ";
export const MONTHS = ["JANUARY","FEBRUARY","MARCH","APRIL","MAY","JUNE","JULY","AUGUST","SEPTEMBER","OCTOBER","NOVEMBER","DECEMBER"];
const SLOTS = ["0800","1200","1600","2000","0100","0500"];
// column ← operator-log item number (daily average)
export const ITEM_COLS = {D:1, E:3, F:2, L:15, M:8, O:14, P:11, Q:10, R:4, Z:5, AA:16, AD:6, AE:19, AF:20, AG:18, AK:7};
// formulas, written only when the cells they use hold numbers
const FORMULAS = [
  ["I",  ["M"],       r => `24*M${r}`,      g => 24 * g.M],
  ["N",  ["L","P"],   r => `L${r}+P${r}`,   g => g.L + g.P],
  ["T",  ["R"],       r => `R${r}-1150`,    g => g.R - 1150],
  ["AB", ["AA","D"],  r => `AA${r}/D${r}`,  g => g.D ? g.AA / g.D : null],
  ["AH", ["AF"],      (r, u) => `AF${r}-${ahOff(u)}`, (g, u) => g.AF - ahOff(u)],
  ["AI", ["AH"],      r => `AH${r}-1`,      g => g.AH - 1],
  ["AL", ["AK"],      r => `AK${r}-1.5`,    g => g.AK - 1.5],
  ["AM", ["AK"],      r => `AK${r}+5`,      g => g.AK + 5],
  ["AN", ["AM"],      r => `AM${r}-1`,      g => g.AM - 1]
];
// First stage brine temperature: TBO − 2, except D2A and D2B where the approved file uses TBO − 1.
const ahOff = u => (u === "D2A" || u === "D2B") ? 1 : 2;
const STATUS_EN = {SB:"S/B", AM:"A/M", NA:"N/A", PM:"P/M"};

const colNum = s => { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
const colName = n => { let s = ""; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const daysIn = month => { const p = month.split("-").map(Number); return new Date(Date.UTC(p[0], p[1], 0)).getUTCDate(); };
const serial = (y, m, d) => (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5;
export const sheetFileName = month => { const p = month.split("-"); return "Distiller sheet " + MONTHS[Number(p[1]) - 1] + " " + p[0] + ".xlsx"; };

// What goes into one distiller's row for one day. sheetsByDate[date][g] and nightByDate[date][dcr] are the stored documents.
export function dayRow(unit, date, sheetsByDate, nightByDate){
  const g = Math.floor(UNITS.indexOf(unit) / 4), dcr = g < 2 ? 1 : 2;
  const sd = sheetsByDate[date] && sheetsByDate[date][g];
  const slots = sd && sd.u && sd.u[unit] && typeof sd.u[unit] === "object" ? sd.u[unit] : {};
  const nd = nightByDate[date] || {};
  const nu = nd[dcr] && nd[dcr].u && nd[dcr].u[unit];
  const nv = cleanNight(nu && nu.v), calc = nightCalc(nv);
  const vals = {};
  let any = false;
  for (const col in ITEM_COLS) {
    const item = ITEM_COLS[col];
    const xs = SLOTS.map(sl => { const e = slots[sl]; const v = e && e.v ? e.v[item] : null; return isNum(v) ? v : null; });
    const a = dayAverage(xs);
    if (a !== null) { vals[col] = a; any = true; }
  }
  // the 00:00 sea-water inlet temperature is one figure for the station
  const swi = [1, 2].map(k => nd[k] && isNum(nd[k].swi) ? nd[k].swi : null).find(x => x !== null);
  if (calc) {
    if (isNum(calc.MIG)) vals.C = calc.MIG;
    if (isNum(calc.GOR)) vals.B = r6(calc.GOR);
  }
  const running = !!calc || any;
  if (running && isNum(swi)) vals.S = swi;
  // Readings stored before the status was taken off the form may still say S/B, A/M or N/A.
  let status = "";
  if (!running) {
    const sts = SLOTS.map(sl => slots[sl] && slots[sl].st).filter(s => s && s !== "run");
    if (sts.length) status = STATUS_EN[sts[0]] || "";
  }
  return {running, vals, status, night: calc};
}

/* ---------- zip (read and write) ---------- */
async function inflate(u8){
  const ds = new DecompressionStream("deflate-raw");
  const out = new Response(new Blob([u8]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}
export async function unzip(u8){
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a zip file");
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder(), files = [];
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("bad zip directory");
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    const lstart = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const raw = u8.subarray(lstart, lstart + csize);
    files.push({name, data: method === 0 ? raw.slice() : await inflate(raw)});
    p += 46 + nlen + xlen + clen;
  }
  return files;
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8){ let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
export function zip(files){
  const enc = new TextEncoder(); const parts = [], central = []; let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === "string" ? enc.encode(f.data) : f.data, crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cd = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cd, true); end.setUint32(16, offset, true);
  const all = parts.concat(central, [new Uint8Array(end.buffer)]);
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let q = 0;
  for (const a of all) { out.set(a, q); q += a.length; }
  return out;
}

/* ---------- worksheet XML, edited in place so every style, border and colour stays ---------- */
const xesc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const xun = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(d)).replace(/&amp;/g, "&");
const attr = (tag, name) => { const m = new RegExp("\\s" + name + "=\"([^\"]*)\"").exec(tag); return m ? m[1] : null; };
const numStr = v => { const s = String(Math.round(v * 1e10) / 1e10); return s; };

function parseRows(xml){
  const a = xml.indexOf("<sheetData"), b = xml.indexOf("</sheetData>");
  if (a < 0) throw new Error("no sheetData");
  const open = xml.indexOf(">", a);
  if (b < 0) {             // <sheetData/>
    return {head: xml.slice(0, a) + "<sheetData>", tail: "</sheetData>" + xml.slice(open + 1), rows: new Map()};
  }
  const body = xml.slice(open + 1, b), rows = new Map();
  const re = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g; let m;
  while ((m = re.exec(body))) {
    const tag = m[0].slice(0, m[0].indexOf(">") + 1).replace(/\/>$/, ">");
    const r = Number(attr(tag, "r")), cells = new Map();
    const cre = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g; let c;
    while ((c = cre.exec(m[1] || ""))) { const ref = attr(c[0].slice(0, c[0].indexOf(">") + 1), "r"); cells.set(ref.replace(/\d+/, ""), c[0]); }
    rows.set(r, {tag, cells});
  }
  return {head: xml.slice(0, open + 1), tail: xml.slice(b), rows};
}
function writeRows(p){
  const rs = [...p.rows.keys()].sort((a, b) => a - b);
  const body = rs.map(r => {
    const row = p.rows.get(r);
    const cs = [...row.cells.keys()].sort((a, b) => colNum(a) - colNum(b)).map(k => row.cells.get(k)).join("");
    return cs ? row.tag + cs + "</row>" : row.tag.replace(/>$/, "/>");
  }).join("");
  return p.head + body + p.tail;
}
const styleOf = cellXml => cellXml ? attr(cellXml.slice(0, cellXml.indexOf(">") + 1), "s") : null;
function rowOf(p, r){
  if (!p.rows.has(r)) p.rows.set(r, {tag: `<row r="${r}">`, cells: new Map()});
  return p.rows.get(r);
}
// value: null (empty, style kept) | number | string | {f, v}
function setCell(p, col, r, value){
  const row = rowOf(p, r), old = row.cells.get(col), s = styleOf(old), sa = s ? ` s="${s}"` : "", ref = col + r;
  if (value === null || value === undefined) { if (old) row.cells.set(col, `<c r="${ref}"${sa}/>`); return; }
  if (typeof value === "number") return row.cells.set(col, `<c r="${ref}"${sa}><v>${numStr(value)}</v></c>`);
  if (typeof value === "string") return row.cells.set(col, `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${xesc(value)}</t></is></c>`);
  const v = value.v;
  if (typeof v === "string") return row.cells.set(col, `<c r="${ref}"${sa} t="str"><f>${xesc(value.f)}</f><v>${xesc(v)}</v></c>`);
  return row.cells.set(col, `<c r="${ref}"${sa}><f>${xesc(value.f)}</f>${isNum(v) ? `<v>${numStr(v)}</v>` : ""}</c>`);
}
function cellText(cellXml, shared){
  if (!cellXml) return null;
  const tag = cellXml.slice(0, cellXml.indexOf(">") + 1), t = attr(tag, "t");
  if (t === "s") { const m = /<v>(\d+)<\/v>/.exec(cellXml); return m ? shared[Number(m[1])] : null; }
  if (t === "inlineStr" || t === "str") { const ts = [...cellXml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(""); return xun(ts || ((/<v>([\s\S]*?)<\/v>/.exec(cellXml) || [])[1] || "")); }
  return null;
}
function readShared(xml){
  if (!xml) return [];
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => xun([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join("")));
}
const MONTH_RE = new RegExp("(" + MONTHS.join("|") + ")(\\s*[-–]?\\s*)(\\d{4})", "i");

// Fills a copy of the approved template with one month. Returns {bytes, report}.
// sheets: the month's "sheets" documents; night: the month's "night" documents.
export async function buildDistillerSheet({template, month, sheets, night}){
  const files = await unzip(template instanceof Uint8Array ? template : new Uint8Array(template));
  const dec = new TextDecoder(), byName = new Map(files.map(f => [f.name, f]));
  const text = n => byName.has(n) ? dec.decode(byName.get(n).data) : null;
  // find the worksheet file of "24hrs distllers parameters "
  const wb = text("xl/workbook.xml"), rels = text("xl/_rels/workbook.xml.rels");
  const sm = [...wb.matchAll(/<sheet\b[^>]*\/>/g)].map(m => ({name: xun(attr(m[0], "name") || ""), rid: attr(m[0], "r:id")}));
  const target = sm.find(s => s.name === SHEET_NAME) || sm.find(s => s.name.trim().toLowerCase().startsWith("24hrs")) || sm[0];
  const rel = [...rels.matchAll(/<Relationship\b[^>]*\/>/g)].map(m => m[0]).find(r => attr(r, "Id") === target.rid);
  let path = attr(rel, "Target"); path = path.startsWith("/") ? path.slice(1) : "xl/" + path.replace(/^\.\//, "");
  const shared = readShared(text("xl/sharedStrings.xml"));
  const p = parseRows(text(path));

  const [Y, M] = month.split("-").map(Number), nd = daysIn(month);
  const sheetsByDate = {}, nightByDate = {};
  for (const d of sheets || []) if (d && typeof d.date === "string" && Number.isInteger(d.g)) (sheetsByDate[d.date] = sheetsByDate[d.date] || {})[d.g] = d;
  for (const d of night || []) if (d && typeof d.date === "string" && (d.dcr === 1 || d.dcr === 2)) (nightByDate[d.date] = nightByDate[d.date] || {})[d.dcr] = d;
  const report = [];
  const LAST = colNum("AN");

  UNITS.forEach((unit, k) => {
    const hdr = HEADER_ROWS[k];
    // title "Distiller No. D1A NOVEMBER-2026" and any other month name in the table head
    for (let r = hdr - 3; r <= hdr + 3; r++) {
      const row = p.rows.get(r); if (!row) continue;
      for (const [col, xml] of row.cells) {
        const t = cellText(xml, shared);
        if (t && MONTH_RE.test(t)) setCell(p, col, r, t.replace(MONTH_RE, (m0, mn, sep) => MONTHS[M - 1] + sep + Y));
      }
    }
    for (let day = 1; day <= 31; day++) {
      const r = hdr + 4 + day;
      // empty the day row (B … AN); styles stay
      for (let c = 2; c <= LAST; c++) { const col = colName(c); if (p.rows.get(r) && p.rows.get(r).cells.has(col)) setCell(p, col, r, null); }
      if (day > nd) { setCell(p, "A", r, null); continue; }
      // date in A: keep its style, write the day of this month
      const aOld = p.rows.get(r) && p.rows.get(r).cells.get("A");
      const aIsText = aOld && /t="(s|inlineStr|str)"/.test(aOld.slice(0, aOld.indexOf(">") + 1));
      if (aIsText) { const t = cellText(aOld, shared) || ""; setCell(p, "A", r, t.replace(/\d{1,2}([\/.-])\d{1,2}\1\d{2,4}/, pad2(day) + "$1" + pad2(M) + "$1" + Y)); }
      else {
        // a 31st day missing from a 30-day template takes the date format of the 1st
        if (!aOld || !/<v>/.test(aOld)) { const first = p.rows.get(hdr + 5) && p.rows.get(hdr + 5).cells.get("A"), fs = styleOf(first); if (fs) rowOf(p, r).cells.set("A", `<c r="A${r}" s="${fs}"/>`); }
        setCell(p, "A", r, serial(Y, M, day));
      }
      const date = Y + "-" + pad2(M) + "-" + pad2(day);
      const d = dayRow(unit, date, sheetsByDate, nightByDate);
      if (!d.running) {
        if (d.status) setCell(p, "C", r, d.status);
        report.push({unit, date, row: r, status: d.status || ""});
        continue;
      }
      const g = Object.assign({}, d.vals);
      for (const col in d.vals) setCell(p, col, r, d.vals[col]);
      for (const [col, deps, f, fn] of FORMULAS) {
        if (!deps.every(x => isNum(g[x]))) continue;
        const v = fn(g, unit); if (!isNum(v)) continue;
        g[col] = r6(v); setCell(p, col, r, {f: f(r, unit), v: g[col]});
      }
      report.push({unit, date, row: r, vals: g});
    }
  });

  // write back; Excel recalculates everything when the file opens, and the stored results show before that
  byName.get(path).data = new TextEncoder().encode(writeRows(p));
  let out = files.filter(f => f.name !== "xl/calcChain.xml");
  const fix = (n, fn) => { const f = out.find(x => x.name === n); if (f) f.data = new TextEncoder().encode(fn(dec.decode(f.data))); };
  fix("[Content_Types].xml", s => s.replace(/<Override[^>]*calcChain[^>]*\/>/g, ""));
  fix("xl/_rels/workbook.xml.rels", s => s.replace(/<Relationship[^>]*calcChain[^>]*\/>/g, ""));
  fix("xl/workbook.xml", s => /<calcPr\b/.test(s) ? s.replace(/<calcPr\b([^>]*?)\s*\/>/, (m, a) => "<calcPr" + a.replace(/\s(fullCalcOnLoad|forceFullCalc)="[^"]*"/g, "") + ' fullCalcOnLoad="1"/>') : s.replace(/<\/definedNames>|<\/sheets>(?![\s\S]*<\/definedNames>)/, m => m + '<calcPr fullCalcOnLoad="1"/>'));
  return {bytes: zip(out), report};
}
const pad2 = n => String(n).padStart(2, "0");

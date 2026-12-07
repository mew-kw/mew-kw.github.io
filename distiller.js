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
const pad2 = n => String(n).padStart(2, "0");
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
// Zero and empty are skipped. A typing slip is a number more than 50 % away from the median, and it is left out.
// Not for the conductivities (items 2 and 12) and item 18: small numbers there move a lot and are all real.
export const AVG_ALL = new Set([2, 12, 18]);
export function dayAverage(values, item){
  const xs = values.filter(x => isNum(x) && x !== 0);
  if (!xs.length) return null;
  let use = xs;
  if (!AVG_ALL.has(Number(item))) {
    const s = xs.slice().sort((a, b) => a - b), m = s.length;
    const med = m % 2 ? s[(m - 1) / 2] : (s[m / 2 - 1] + s[m / 2]) / 2;
    const keep = xs.filter(x => Math.abs(x - med) <= Math.abs(med) * 0.5 + 1e-12);
    if (keep.length) use = keep;
  }
  return r6(use.reduce((a, b) => a + b, 0) / use.length);
}

/* ---------- Night Reading filled from the day's operator log ---------- */
// A Night Reading box takes the day average of its operator-log item (the Distiller sheet's rule), Sea Water Temp
// takes the sheet's Sea Water Temperature, and To Line Hours starts at 24 for a distiller with readings that day.
// Nothing is copied: it is worked out from the stored readings, so it shows as soon as a reading is typed.
// A box typed in Night Reading is stored there and wins (a cleared box is stored as null and stays empty);
// it never changes the operator log.
export const NIGHT_FROM_LOG = {dp:1, dc:2, cr:11, sp:15, cc:12, bp:18, bi:19, bo:20, br:16, mk:5, sw:4, it:9, ch:23, ss:24, lb:7, bc:14, lp:8};
const LOG_SLOTS = ["0800","1200","1600","2000","0100","0500"];
// slots: the distiller's readings of the day {"0800": {v:{1: …}}, …}; swt: the sheet's Sea Water Temperature.
export function nightAuto(slots, swt){
  const s = slots && typeof slots === "object" ? slots : {}, v = {};
  let any = false;
  for (const k in NIGHT_FROM_LOG) {
    const item = NIGHT_FROM_LOG[k];
    const a = dayAverage(LOG_SLOTS.map(sl => { const e = s[sl]; const x = e && e.v ? e.v[item] : null; return isNum(x) ? x : null; }), item);
    if (a !== null) { v[k] = a; any = true; }
  }
  if (!any) return null;
  v.h = 24;
  if (isNum(swt)) v.st = swt;
  return v;
}
// stored: the distiller's entry in the night document ({v, s, …}) or null.
// Returns the values to use, and the boxes taken from the log (auto).
export function nightMerge(stored, slots, swt){
  const sv = stored && stored.v && typeof stored.v === "object" ? stored.v : {};
  const a = nightAuto(slots, swt) || {}, v = {}, auto = [];
  for (const k of NIGHT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(sv, k)) v[k] = isNum(sv[k]) ? sv[k] : null;
    else if (isNum(a[k])) { v[k] = a[k]; auto.push(k); }
    else v[k] = null;
  }
  return {v, auto};
}

/* ---------- S.W Inlet Temp (00:00): one figure for the station ---------- */
// Stored in night/<date>_0 {date, month, dcr: 0, swi}. Days written before that kept it in the DCR documents
// (_1 and _2): those still read, DCR 1 first. byDcr[0|1|2] = the day's night documents.
export function stationSwi(byDcr){
  const d0 = byDcr && byDcr[0];
  if (d0 && typeof d0 === "object" && "swi" in d0) return isNum(d0.swi) ? d0.swi : null;
  for (const k of [1, 2]) { const d = byDcr && byDcr[k]; if (d && isNum(d.swi)) return d.swi; }
  return null;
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
  const nv = nightMerge(nu, slots, sd && isNum(sd.swt) ? sd.swt : null).v, calc = nightCalc(nv);
  const vals = {};
  let any = false;
  for (const col in ITEM_COLS) {
    const item = ITEM_COLS[col];
    const xs = SLOTS.map(sl => { const e = slots[sl]; const v = e && e.v ? e.v[item] : null; return isNum(v) ? v : null; });
    const a = dayAverage(xs, item);
    if (a !== null) { vals[col] = a; any = true; }
  }
  // the 00:00 sea-water inlet temperature is one figure for the station
  const swi = stationSwi(nd);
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

/* ---------- zip ---------- */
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


/* ---------- the Distiller sheet, built here without a template ---------- */
// Same layout as the approved file: sheet "24hrs distllers parameters ", 16 tables D1A … D8B one under the other.
// Each table: the two report lines, the title "Distiller No. D1A NOVEMBER-2026" (column A, rows in HEADER_ROWS),
// a row of names, a row of units, Summer Design and Winter Design, then the 31 days (date in column A).
const xesc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
const numStr = v => String(Math.round(v * 1e10) / 1e10);
const LT = "Last Stage Brine Temp";
// [column, name, unit]. Columns whose official name is not known keep their place with an empty head;
// calculated columns say how they are calculated.
export const SHEET_COLS = [
  ["A", "Date", ""],
  ["B", "GOR", ""],
  ["C", "Distillate Production", "MIG"],
  ["D", "Distillate Flow", "T/H"],
  ["E", "Distillate Temp", "°C"],
  ["F", "Distillate Conductivity", "µs/cm"],
  ["G", "", ""],
  ["H", "", ""],
  ["I", "L.P Steam 24 hrs (24 × M)", "T"],
  ["J", "Atomizing Steam", ""],
  ["K", "Atomizing Steam", ""],
  ["L", "Desuperheater Spray", "T/H"],
  ["M", "L.P Steam after Desuperheater", "T/H"],
  ["N", "Spray + Condensate Return (L + P)", "T/H"],
  ["O", "Condensate Return Temp", "°C"],
  ["P", "Condensate Return Flow to Boiler", "T/H"],
  ["Q", "LP Steam to Brine Heater Temp", "°C"],
  ["R", "Total Sea Water Flow", "T/H"],
  ["S", "Sea Water Temp", "°C"],
  ["T", "Total Sea Water Flow − 1150", "T/H"],
  ["U", "Heat Rejection Temp", "°C"],
  ["V", "Heat Rejection Temp", "°C"],
  ["W", "Heat Rejection Pressure", ""],
  ["X", "Heat Rejection Pressure", ""],
  ["Y", "", ""],
  ["Z", "Make up Flow", "T/H"],
  ["AA", "Brine Recirculation Flow", "T/H"],
  ["AB", "Brine Recirc / Distillate (AA / D)", ""],
  ["AC", "Brine Recirc Pump Discharge Temp", "°C"],
  ["AD", "Blow Down Flow", "T/H"],
  ["AE", "TBI", "°C"],
  ["AF", "TBO", "°C"],
  ["AG", "Brine Heater Shell Pressure", "BarA"],
  ["AH", "First Stage Brine Temp (TBO − 2)", "°C"],
  ["AI", "First Stage Brine Temp − 1", "°C"],
  ["AJ", "", ""],
  ["AK", LT, "°C"],
  ["AL", LT + " − 1.5", "°C"],
  ["AM", LT + " + 5", "°C"],
  ["AN", LT + " + 5 − 1", "°C"]
];
const FORMULA_COLS = new Set(FORMULAS.map(f => f[0]).concat(["B", "C"]));
// cell styles (cellXfs index)
const ST = {ministry:1, report:2, title:3, head:4, unit:5, design:6, designCell:7, date:8, val:9, calc:10, status:11, val3:12, empty:13};
const STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="3"><numFmt numFmtId="164" formatCode="0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="0.000"/></numFmts>' +
  '<fonts count="6">' +
    '<font><sz val="10"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="12"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="9"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><i/><sz val="9"/><color rgb="FF595959"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="10"/><color rgb="FFC00000"/><name val="Calibri"/><family val="2"/></font>' +
  '</fonts>' +
  '<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF8CBAD"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFDDEBF7"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEAF3E3"/><bgColor indexed="64"/></patternFill></fill>' +
  '</fills>' +
  '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right><top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="14">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
    '<xf numFmtId="165" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
    '<xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
    '<xf numFmtId="166" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

// Builds the month's file. sheets: the month's "sheets" documents; night: its "night" documents. Returns {bytes, report}.
export function buildDistillerSheet({month, sheets, night}){
  const [Y, M] = month.split("-").map(Number), nd = daysIn(month);
  const sheetsByDate = {}, nightByDate = {};
  for (const d of sheets || []) if (d && typeof d.date === "string" && Number.isInteger(d.g)) (sheetsByDate[d.date] = sheetsByDate[d.date] || {})[d.g] = d;
  for (const d of night || []) if (d && typeof d.date === "string" && (d.dcr === 0 || d.dcr === 1 || d.dcr === 2)) (nightByDate[d.date] = nightByDate[d.date] || {})[d.dcr] = d;
  const LASTC = SHEET_COLS[SHEET_COLS.length - 1][0];
  const rows = new Map(), heights = new Map(), merges = [], report = [];
  const put = (col, r, xml) => { if (!rows.has(r)) rows.set(r, []); rows.get(r).push([colNum(col), xml]); };
  const cell = (col, r, s, v) => {
    const ref = col + r;
    if (v === null || v === undefined || v === "") return put(col, r, `<c r="${ref}" s="${s}"/>`);
    if (typeof v === "number") return put(col, r, `<c r="${ref}" s="${s}"><v>${numStr(v)}</v></c>`);
    if (typeof v === "string") return put(col, r, `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`);
    put(col, r, `<c r="${ref}" s="${s}"><f>${xesc(v.f)}</f>${isNum(v.v) ? `<v>${numStr(v.v)}</v>` : ""}</c>`);
  };
  const breaks = [];
  UNITS.forEach((unit, k) => {
    const hdr = HEADER_ROWS[k];
    if (k) breaks.push(hdr - 4);
    cell("A", hdr - 3, ST.ministry, "MINISTRY OF ELECTRICITY AND WATER"); merges.push(`A${hdr - 3}:${LASTC}${hdr - 3}`);
    cell("A", hdr - 2, ST.report, "DISTILLERS PERFORMANCE MONTHLY REPORT"); merges.push(`A${hdr - 2}:${LASTC}${hdr - 2}`);
    cell("A", hdr, ST.title, "Distiller No. " + unit + " " + MONTHS[M - 1] + "-" + Y);
    for (const c of ["B","C","D","E","F"]) cell(c, hdr, ST.title, "");
    merges.push(`A${hdr}:F${hdr}`);
    heights.set(hdr - 3, 20); heights.set(hdr, 18); heights.set(hdr + 1, 48);
    for (const [col, name, unitTxt] of SHEET_COLS) {
      cell(col, hdr + 1, ST.head, name);
      cell(col, hdr + 2, ST.unit, unitTxt);
      cell(col, hdr + 3, col === "A" ? ST.design : ST.designCell, col === "A" ? "Summer Design" : null);
      cell(col, hdr + 4, col === "A" ? ST.design : ST.designCell, col === "A" ? "Winter Design" : null);
    }
    for (let day = 1; day <= 31; day++) {
      const r = hdr + 4 + day;
      if (day > nd) { for (const [col] of SHEET_COLS) cell(col, r, ST.empty, null); continue; }
      cell("A", r, ST.date, serial(Y, M, day));
      const date = Y + "-" + pad2(M) + "-" + pad2(day);
      const d = dayRow(unit, date, sheetsByDate, nightByDate);
      const g = Object.assign({}, d.vals);
      if (d.running) for (const [col, deps, f, fn] of FORMULAS) {
        if (!deps.every(x => isNum(g[x]))) continue;
        const v = fn(g, unit); if (!isNum(v)) continue;
        g[col] = r6(v); g["=" + col] = f(r, unit);
      }
      for (const [col] of SHEET_COLS.slice(1)) {
        if (!d.running) { cell(col, r, col === "C" && d.status ? ST.status : ST.empty, col === "C" && d.status ? d.status : null); continue; }
        const v = g[col], s = col === "C" ? ST.val3 : (FORMULA_COLS.has(col) ? ST.calc : ST.val);
        if (!isNum(v)) { cell(col, r, FORMULA_COLS.has(col) ? ST.calc : ST.empty, null); continue; }
        cell(col, r, s, g["=" + col] ? {f: g["=" + col], v} : v);
      }
      report.push(d.running ? {unit, date, row: r, vals: g} : {unit, date, row: r, status: d.status || ""});
    }
  });
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const P = "http://schemas.openxmlformats.org/package/2006/relationships";
  const XMLH = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const widths = SHEET_COLS.map(([col]) => col === "A" ? 13 : 11);
  let ws = XMLH + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}">` +
    `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>` +
    `<sheetViews><sheetView workbookViewId="0" zoomScale="85"><pane xSplit="1" topLeftCell="B1" activePane="topRight" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="14"/>` +
    `<cols>` + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("") + `</cols><sheetData>`;
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    const ht = heights.get(r);
    ws += `<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ""}>` + rows.get(r).sort((a, b) => a[0] - b[0]).map(x => x[1]).join("") + `</row>`;
  }
  ws += `</sheetData><mergeCells count="${merges.length}">` + merges.map(m => `<mergeCell ref="${m}"/>`).join("") + `</mergeCells>` +
    `<pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>` +
    `<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>` +
    `<rowBreaks count="${breaks.length}" manualBreakCount="${breaks.length}">` + breaks.map(b => `<brk id="${b}" max="16383" man="1"/>`).join("") + `</rowBreaks></worksheet>`;
  const name = xesc(SHEET_NAME);
  const files = [
    {name: "[Content_Types].xml", data: XMLH + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`},
    {name: "_rels/.rels", data: XMLH + `<Relationships xmlns="${P}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
    {name: "xl/workbook.xml", data: XMLH + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><bookViews><workbookView/></bookViews><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets>` +
      `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${name}'!$A:$A</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`},
    {name: "xl/_rels/workbook.xml.rels", data: XMLH + `<Relationships xmlns="${P}"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`},
    {name: "xl/styles.xml", data: STYLES_XML},
    {name: "xl/worksheets/sheet1.xml", data: ws}
  ];
  return {bytes: zip(files), report};
}

/* ---------- archive: one saved copy per month ---------- */
// A month's documents are kept as gzip + base64 text, cut into parts small enough for one Firestore document each.
export const ARCH_PART = 700000;
// Firestore times become plain milliseconds.
export function plainMs(x){
  if (x === null || typeof x !== "object") return x;
  if (typeof x.toMillis === "function") return x.toMillis();
  if (Array.isArray(x)) return x.map(plainMs);
  const o = {}; for (const k in x) o[k] = plainMs(x[k]); return o;
}
const b64 = u8 => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
async function pipe(u8, stream){ return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer()); }
export async function packMonth(obj){
  const text = await pipe(new TextEncoder().encode(JSON.stringify(plainMs(obj))), new CompressionStream("gzip"));
  const s = b64(text), parts = [];
  for (let i = 0; i < s.length; i += ARCH_PART) parts.push(s.slice(i, i + ARCH_PART));
  return parts.length ? parts : [""];
}
export async function unpackMonth(parts){
  const u8 = unb64(parts.join(""));
  return JSON.parse(new TextDecoder().decode(await pipe(u8, new DecompressionStream("gzip"))));
}
// A short fingerprint of a month's data: tells whether the live readings still match the saved copy.
export function fingerprint(obj){
  const s = JSON.stringify(sortKeys(plainMs(obj)));
  let h1 = 0x811c9dc5, h2 = 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = (h2 * 31 + c) >>> 0; }
  return h1.toString(36) + h2.toString(36) + s.length.toString(36);
}
function sortKeys(x){
  if (Array.isArray(x)) return x.map(sortKeys);
  if (x && typeof x === "object") { const o = {}; for (const k of Object.keys(x).sort()) o[k] = sortKeys(x[k]); return o; }
  return x;
}
// How full each day of the month is: readings[date][unit] = number of times recorded (0 … 6), night[date][unit] = true.
export function monthCoverage(month, sheets, night){
  const nd = daysIn(month), out = {days: [], readings: {}, night: {}, total: 0};
  for (let d = 1; d <= nd; d++) { const date = month + "-" + pad2(d); out.days.push(date); out.readings[date] = {}; out.night[date] = {}; }
  for (const s of sheets || []) {
    if (!s || !out.readings[s.date] || !s.u || typeof s.u !== "object") continue;
    for (const u in s.u) { const e = s.u[u]; if (!UNITS.includes(u) || !e || typeof e !== "object") continue;
      const n = SLOTS.filter(sl => e[sl] && typeof e[sl] === "object").length; out.readings[s.date][u] = n; out.total += n; }
  }
  // Night Reading counts what was typed there and what comes from the day's readings (nightMerge)
  const sb = {}, nb = {};
  for (const s of sheets || []) if (s && out.night[s.date] && Number.isInteger(s.g)) (sb[s.date] = sb[s.date] || {})[s.g] = s;
  for (const x of night || []) if (x && out.night[x.date] && (x.dcr === 1 || x.dcr === 2)) (nb[x.date] = nb[x.date] || {})[x.dcr] = x;
  for (const date of out.days) for (const u of UNITS) {
    const g = Math.floor(UNITS.indexOf(u) / 4), sd = sb[date] && sb[date][g], nd = nb[date] && nb[date][g < 2 ? 1 : 2];
    const st = nd && nd.u && typeof nd.u === "object" && nd.u[u] && typeof nd.u[u] === "object" ? nd.u[u] : null;
    const sl = sd && sd.u && typeof sd.u === "object" && sd.u[u] && typeof sd.u[u] === "object" ? sd.u[u] : null;
    if (!st && !sl) continue;
    const v = nightMerge(st, sl, sd && isNum(sd.swt) ? sd.swt : null).v;
    if (NIGHT_KEYS.some(k => isNum(v[k]))) out.night[date][u] = true;
  }
  return out;
}

/* ---------- edit log ---------- */
// What changed between the values the form opened with and what is stored now: only numbers that were
// already there and became something else (or were cleared). New readings are not edits.
export function changes(before, after, keys){
  const ch = [];
  for (const k of keys) {
    const a = before ? before[k] : null, b = after ? after[k] : null;
    if (isNum(a) && !(isNum(b) && Math.abs(a - b) < 1e-9)) ch.push({k: String(k), a, b: isNum(b) ? b : null});
  }
  return ch;
}

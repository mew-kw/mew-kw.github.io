// Tests firestore.rules on a copy of the real data in the Firestore emulator (nothing is written to the real database).
// Cloud Shell, in the repository folder:
//   npm i --no-save @firebase/rules-unit-testing firebase
//   firebase emulators:exec --only firestore --project dcr-log "node tools/rules-test.mjs"
import {execSync} from "node:child_process";
import fs from "node:fs";
import {initializeTestEnvironment, assertSucceeds, assertFails} from "@firebase/rules-unit-testing";
import {setLogLevel, doc, getDoc, setDoc, getDocs, deleteDoc, collection, query, where, serverTimestamp, Timestamp, deleteField} from "firebase/firestore";

const P = "dcr-log", DOM = "@dcr-log.example";
let rules = fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");

/* ---------- real data (read only) ---------- */
let tok = "";
try { tok = execSync("gcloud auth print-access-token", {stdio: ["ignore", "pipe", "ignore"], timeout: 20000}).toString().trim(); } catch (e) {}
const BASE = `https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/documents/`;
function val(v){
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return Timestamp.fromDate(new Date(v.timestampValue));
  if ("mapValue" in v) return fields(v.mapValue.fields || {});
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(val);
  return null;
}
const fields = f => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, val(v)]));
async function readAll(col){
  const out = {}; let page = "";
  do {
    const r = await fetch(BASE + col + "?pageSize=300" + (page ? "&pageToken=" + page : ""), {headers: {Authorization: "Bearer " + tok, "x-goog-user-project": P}});
    if (!r.ok) throw new Error(col + ": " + r.status + " " + await r.text());
    const j = await r.json();
    for (const d of j.documents || []) out[d.name.split("/").pop()] = fields(d.fields || {});
    page = j.nextPageToken || "";
  } while (page);
  return out;
}

/* ---------- the schedule, as in firestore.rules ---------- */
const ROT = ["d","a","c","b","f","f","d","a","c","b","b","f","d","a","c"];
const shiftMin = ms => Math.floor((ms + 10800000) / 60000) - 420;
const periodAt = m => Math.floor((m % 1440) / 480);
const dutyAt = m => ROT[periodAt(m) * 5 + ((Math.floor(m / 1440) - 20468 + 5000) % 5)];
const dayOf = m => new Date(Math.floor(m / 1440) * 86400000 + 32400000).toISOString().slice(0, 10);
function slotsAt(m){
  const s = ["0800","1200","1600","2000","0100","0500"], open = [0, 120, 480, 600, 960, 1080], p = periodAt(m), o = m % 1440;
  return o >= open[p * 2 + 1] ? [s[p * 2], s[p * 2 + 1]] : (o >= open[p * 2] ? [s[p * 2]] : []);
}

// The tests run at a fixed time of today's night shift (03:00 Kuwait: the 1:00 and 5:00 readings and Night Reading are open),
// so every case runs whatever the clock says. REALTIME=1 uses the real clock instead.
const mReal = shiftMin(Date.now());
const m = process.env.REALTIME ? mReal : Math.floor(mReal / 1440) * 1440 + 1200;
if (!process.env.REALTIME && !process.env.PROBE) rules = rules.replace("return shiftMin(request.time.toMillis());", "return " + m + ";");
const D = dutyAt(m), X = ["a","b","c","d","f"].find(x => x !== D && x !== dutyAt(m - 10));
const date = dayOf(m), month = date.slice(0, 7), slots = slotsAt(m), pn = Math.floor(m / 480);
console.log(`now: duty ${D.toUpperCase()}, sheet ${date}, open times [${slots}], period no ${pn}`);

setLogLevel("silent");
const env = await initializeTestEnvironment({projectId: "demo-" + P, firestore: {rules}});
// cost probe: for rule variants, how many readings one write can carry before Firestore's 1000-expression limit
if (process.env.PROBE) {
  const host = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
  const v = Object.fromEntries(Array.from({length: 25}, (_, i) => [String(i + 1), i % 4 ? i + 0.5 : null]));
  const pe = (who, s) => ({s, st: "run", v, by: who, at: serverTimestamp(), f: serverTimestamp()});
  const sl = slotsAt(m), d0 = dayOf(m), M0 = d0.slice(0, 7);
  const cut = (src, fn, body) => src.replace(new RegExp("(function " + fn + "\\([^)]*\\) \\{)[\\s\\S]*?\\n    \\}"), "$1\n      return " + body + ";\n    }");
  const variants = {
    current: rules,
    noNums: cut(rules, "sheetNums", "v is map"),
    keysOnly: cut(rules, "sheetNums", "v is map && v.keys().hasOnly(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25'])"),
    valuesList: cut(rules, "sheetNums", "v is map && v.keys().hasOnly(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25']) && sheetVals(v.values())").replace("    function sheetNums(v) {", "    function sheetVals(x) {\n      return (x.size() < 1 || x[0] is number || x[0] == null) && (x.size() < 2 || x[1] is number || x[1] == null) && (x.size() < 3 || x[2] is number || x[2] == null) && (x.size() < 4 || x[3] is number || x[3] == null) && (x.size() < 5 || x[4] is number || x[4] == null) && (x.size() < 6 || x[5] is number || x[5] == null) && (x.size() < 7 || x[6] is number || x[6] == null) && (x.size() < 8 || x[7] is number || x[7] == null) && (x.size() < 9 || x[8] is number || x[8] == null) && (x.size() < 10 || x[9] is number || x[9] == null) && (x.size() < 11 || x[10] is number || x[10] == null) && (x.size() < 12 || x[11] is number || x[11] == null) && (x.size() < 13 || x[12] is number || x[12] == null) && (x.size() < 14 || x[13] is number || x[13] == null) && (x.size() < 15 || x[14] is number || x[14] == null) && (x.size() < 16 || x[15] is number || x[15] == null) && (x.size() < 17 || x[16] is number || x[16] == null) && (x.size() < 18 || x[17] is number || x[17] == null) && (x.size() < 19 || x[18] is number || x[18] == null) && (x.size() < 20 || x[19] is number || x[19] == null) && (x.size() < 21 || x[20] is number || x[20] == null) && (x.size() < 22 || x[21] is number || x[21] == null) && (x.size() < 23 || x[22] is number || x[22] == null) && (x.size() < 24 || x[23] is number || x[23] == null) && (x.size() < 25 || x[24] is number || x[24] == null);\n    }\n    function sheetNums(v) {"),
    noEntries: cut(rules, "sheetEntriesOk", "true"),
  };
  // padding: N extra "true &&" in front of the sheets create/update rules; the largest N that still passes
  // tells how much of the 1000 the write itself uses
  const pad = (src, N) => src.replace("    match /sheets/{id} {", "    function pad() {\n      return " + Array(N + 1).fill("request.resource.data.get('g', 0) is int").join(" && ") + ";\n    }\n    match /sheets/{id} {")
    .replace("allow create: if sheetValid(id, {})", "allow create: if pad() && sheetValid(id, {})")
    .replace("allow update: if sheetValid(id, resource.data", "allow update: if pad() && sheetValid(id, resource.data");
  const put = src => fetch(`http://${host}/emulator/v1/projects/demo-${P}:securityRules`, {method: "PUT", headers: {"Content-Type": "application/json"}, body: JSON.stringify({rules: {files: [{name: "firestore.rules", content: src}]}})});
  let n = 0;
  async function tryWrite(kind, k){
    if (kind === "admin") {
      const db = env.authenticatedContext("u-admin", {email: "admin" + DOM}).firestore(), dd = "2030-02-" + String(++n % 28 + 1).padStart(2, "0");
      await env.withSecurityRulesDisabled(async c => { await deleteDoc(doc(c.firestore(), "sheets", dd + "_2")); });
      const u = {D5A: Object.fromEntries(["0800", "1200", "1600", "2000", "0100", "0500"].slice(0, k).map(x => [x, pe("admin", "B")]))};
      try { await setDoc(doc(db, "sheets", dd + "_2"), {date: dd, month: "2030-02", g: 2, u, w: {u: "D5A", s: "0800"}}); return true; } catch (e) { return false; }
    }
    const db = env.authenticatedContext("u-s", {email: "1" + D + DOM}).firestore();
    await env.withSecurityRulesDisabled(async c => { await deleteDoc(doc(c.firestore(), "sheets", d0 + "_0")); });
    const u = {D1A: Object.fromEntries(sl.slice(0, k).map(y => [y, pe("1" + D, D.toUpperCase())]))};
    try { await setDoc(doc(db, "sheets", d0 + "_0"), {date: d0, month: M0, g: 0, u}); return true; } catch (e) { return false; }
  }
  // shift writes at a fixed time with both of its reading times open (today 20:00 Kuwait), whatever the clock says
  const mFix = Math.floor(m / 1440) * 1440 + 780, DF = dutyAt(mFix), dF = dayOf(mFix), slF = slotsAt(mFix);
  const fix = src => src.replace("return shiftMin(request.time.toMillis());", "return " + mFix + ";");
  async function shiftW(k, oneBox){
    const db = env.authenticatedContext("u-sf", {email: "1" + DF + DOM}).firestore(), id = dF + "_0";
    const e = (o = {}) => Object.assign({s: DF.toUpperCase(), st: "run", v, by: "1" + DF, at: serverTimestamp(), f: serverTimestamp()}, o);
    await env.withSecurityRulesDisabled(async c => { await deleteDoc(doc(c.firestore(), "sheets", id)); });
    try {
      if (oneBox) {
        await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), "sheets", id), {date: dF, month: dF.slice(0, 7), g: 0, u: {D1A: {[slF[0]]: {s: DF.toUpperCase(), st: "run", v, by: "1" + DF, at: Timestamp.now(), f: Timestamp.now()}}, D2A: {[slF[0]]: {s: "A", v}}}}); });
        await setDoc(doc(db, "sheets", id), {date: dF, month: dF.slice(0, 7), g: 0, u: {D1A: {[slF[0]]: {s: DF.toUpperCase(), st: "run", v: {"3": 7.25}, by: "1" + DF, at: serverTimestamp()}}}, w: {u: "D1A", s: slF[0]}}, {merge: true});
      } else {
        await setDoc(doc(db, "sheets", id), {date: dF, month: dF.slice(0, 7), g: 0, u: {D1A: Object.fromEntries(slF.slice(0, k).map(x => [x, e()]))}, w: {u: "D1A", s: slF[0]}});
      }
      return "ok";
    } catch (err) { const msg = String(err && err.message || err); return /1000/.test(msg) ? "LIMIT" : / error /.test(msg) ? "ERR" : "NO"; }
  }
  const V2 = {
    full: rules,
    noNums: rules.replace(/function sheetNums\(v, o\) \{[\s\S]*?\n    \}/, "function sheetNums(v, o) {\n      return true;\n    }"),
    noEntryOk: cut(rules, "entryOk", "true"),
    noShiftLetter: rules.replace(/\n        && \(isAdmin\(\) \|\| request\.auth\.token\.email\.matches\([^\n]*/, ""),
    noEntries: cut(rules, "sheetEntriesOk", "true"),
  };
  for (const [name, src] of Object.entries(V2)) {
    await put(fix(src)); let maxk = 0;
    for (const k of [1, 2, 3, 4, 5, 6]) { if (await tryWrite("admin", k)) maxk = k; else break; }
    console.log("PROBE", name.padEnd(10), "admin max:", maxk, "| shift new 25 boxes:", await shiftW(1), "| shift 2 times x 25:", await shiftW(2), "| shift change 1 box:", await shiftW(1, true));
  }
  await env.cleanup(); process.exit(0);
}
let real = {sheets: {}, night: {}, config: {}};
if (tok) { for (const c of Object.keys(real)) real[c] = await readAll(c); }
else {
  // no gcloud sign-in: sample documents in every shape the app has written since it started
  console.log("(no gcloud token: using sample documents shaped like the real ones)");
  const T = Timestamp.fromMillis(Date.now() - 3600e3), y = dayOf(m - 1440);
  const all = o => Object.fromEntries(Array.from({length: 25}, (_, i) => [String(i + 1), i % 3 ? 10 + i : null]));
  real.sheets[y + "_0"] = {date: y, month: y.slice(0, 7), g: 0, swt: 29.5, u: {
    D1A: {"0800": {s: "A", st: "run", v: all(), by: "1a", at: T, f: T}, "1200": {s: "A", st: "SB", v: {}, by: "admin", at: T}},
    D1B: {"1600": {s: "B", st: "run", v: {"1": 3}, by: "shift-b", at: Date.now() - 9e6}}}};
  real.sheets[date + "_1"] = {date, month, g: 1, u: {D3A: {"0800": {s: "C", st: "run", v: all(), by: "1c", at: T, f: T}}}};
  real.sheets[date + "_3"] = {date, month, g: 3, u: {D8B: {"0500": {s: "D", st: "AM", v: {"5": 1.5}, by: "2d", at: T, f: T}}}};
  real.night[y + "_1"] = {date: y, month: y.slice(0, 7), dcr: 1, swi: 30, u: {D1A: {v: {h: 24, dp: 900, st: 25}, s: "B", by: "1b", at: T, f: T}}};
  real.night[y + "_2"] = {date: y, month: y.slice(0, 7), dcr: 2, u: {D5A: {v: {h: 24}, s: "B", by: "admin", at: T, f: T}}};
  real.config.main = {nightFrom: 1380, nightTo: 420};
}
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  for (const c of Object.keys(real)) for (const id in real[c]) await setDoc(doc(db, c, id), real[c][id]);
});
console.log(`copied ${Object.keys(real.sheets).length} sheets, ${Object.keys(real.night).length} night, ${Object.keys(real.config).length} config`);

const as = a => env.authenticatedContext("u-" + a, {email: a + DOM}).firestore();
const anon = env.unauthenticatedContext().firestore();
const s1 = as("1" + D), s2 = as("2" + D), off = as("1" + X), adm = as("admin");
const ST = serverTimestamp;
let pass = 0, fail = 0;
async function t(name, ok, fn){
  try { await (ok ? assertSucceeds(fn()) : assertFails(fn())); pass++; console.log("  ok   " + name); }
  catch (e) { fail++; const msg = String(e && e.message || e); console.log("  FAIL " + name + (/1000/.test(msg) ? " [LIMIT]" : / error /.test(msg) ? " [ERROR " + (msg.match(/error at (L\d+:\d+)/) || [])[1] + "]" : " [refused]")); }
}
const mset = (db, c, id, data) => setDoc(doc(db, c, id), data, {merge: true});
const e1 = (o = {}) => Object.assign({s: D.toUpperCase(), st: "run", v: {"1": 10.5, "2": null}, by: "1" + D, at: ST(), f: ST()}, o);
const sh = (u, slot, e, g = 0) => ({date, month, g, u: {[u]: {[slot]: e}}, w: {u, s: slot}});

/* ---------- 1) the reading's own fields ---------- */
console.log("1) sheets: shift " + "1" + D);
if (slots.length) {
  const sl = slots[slots.length - 1], id = date + "_0";
  await t("valid new reading", true, () => mset(s1, "sheets", id, sh("D1A", sl, e1())));
  const v25 = Object.fromEntries(Array.from({length: 25}, (_, i) => [String(i + 1), i % 4 ? i * 1.5 : null]));
  // the app sends a reading with many boxes 8 at a time (splitV in index.html)
  const part = (a, b) => Object.fromEntries(Object.entries(v25).slice(a, b));
  await t("full reading, boxes 1-8", true, () => mset(s1, "sheets", id, sh("D2A", sl, e1({v: part(0, 8)}))));
  await t("full reading, boxes 9-16", true, () => mset(s1, "sheets", id, sh("D2A", sl, {s: D.toUpperCase(), st: "run", v: part(8, 16), by: "1" + D, at: ST()})));
  await t("full reading, boxes 17-25", true, () => mset(s1, "sheets", id, sh("D2A", sl, {s: D.toUpperCase(), st: "run", v: part(16, 25), by: "1" + D, at: ST()})));
  await t("two readings in one write (app never does)", false, () => mset(s1, "sheets", id, {date, month, g: 0, u: Object.fromEntries(["D2B", "D1B"].map(u => [u, Object.fromEntries(slots.map(x => [x, e1({v: v25})]))]))}));
  await t("change one number (f stays)", true, () => mset(s1, "sheets", id, sh("D1A", sl, {s: D.toUpperCase(), st: "run", v: {"1": 11}, by: "1" + D, at: ST()})));
  await t("s = another shift's letter", false, () => mset(s1, "sheets", id, sh("D1A", sl, e1({s: X.toUpperCase()}))));
  await t("by = admin", false, () => mset(s1, "sheets", id, sh("D1B", sl, e1({by: "admin"}))));
  await t("by = 2" + D, false, () => mset(s1, "sheets", id, sh("D1B", sl, e1({by: "2" + D}))));
  await t("at = device time", false, () => mset(s1, "sheets", id, sh("D1B", sl, e1({at: Timestamp.now()}))));
  await t("f = an old time", false, () => mset(s1, "sheets", id, sh("D1B", sl, e1({f: Timestamp.fromMillis(0)}))));
  await t("number as text", false, () => mset(s1, "sheets", id, sh("D1B", sl, e1({v: {"3": "12"}}))));
  await t("number as true/false", false, () => mset(s1, "sheets", id, sh("D1B", sl, e1({v: {"4": true}}))));
  await t("unknown item 99", false, () => mset(s1, "sheets", id, sh("D1B", sl, e1({v: {"99": 1}}))));
  await t("extra field in the reading", false, () => mset(s1, "sheets", id, sh("D1B", sl, e1({x: 1}))));
  await t("off-duty account", false, () => mset(off, "sheets", id, sh("D1B", sl, e1({s: X.toUpperCase(), by: "1" + X}))));
  await t("DCR 2 account on DCR 1 sheet", false, () => mset(s2, "sheets", id, sh("D1B", sl, e1({by: "2" + D}))));
  await t("delete own reading", true, () => mset(s1, "sheets", id, sh("D1A", sl, deleteField())));
} else console.log("  (no reading time open now: shift sheet writes skipped)");
console.log("1) sheets: admin");
const aid = date + "_2", ae = (o = {}) => Object.assign({s: "B", st: "run", v: {"1": 5}, by: "admin", at: ST(), f: ST()}, o);
await t("diag: v with a null", true, () => mset(adm, "sheets", date + "_3", sh("D7A", "0800", ae({v: {"1": 5, "2": null}}), 3)));
await t("diag: v 25 numbers", true, () => mset(adm, "sheets", date + "_3", sh("D7A", "1200", ae({v: Object.fromEntries(Array.from({length: 25}, (_, i) => [String(i + 1), i + 0.5]))}), 3)));
await t("diag: 2 readings (app never does)", false, () => mset(adm, "sheets", date + "_3", {date, month, g: 3, u: {D7B: {"0800": ae(), "1200": ae()}}}));
await t("w names another reading", false, () => mset(adm, "sheets", aid, {date, month, g: 2, u: {D5A: {"1600": ae()}}, w: {u: "D5A", s: "0800"}}));
await t("no w", false, () => mset(adm, "sheets", date + "_3", {date, month, g: 3, u: {D8A: {"0800": ae()}}}));
await t("valid, any shift letter", true, () => mset(adm, "sheets", aid, sh("D5A", "0800", ae(), 2)));
await t("4 readings in one write (app never does)", false, () => mset(adm, "sheets", aid, {date, month, g: 2, u: {D5B: {"0800": ae(), "1200": ae({s: "C"})}, D6A: {"1600": ae()}, D6B: {"0500": ae({s: "F"})}}}));
await t("s = Z", false, () => mset(adm, "sheets", aid, sh("D5A", "1200", ae({s: "Z"}), 2)));
await t("by = 1a", false, () => mset(adm, "sheets", aid, sh("D5A", "1200", ae({by: "1a"}), 2)));
await t("number as text", false, () => mset(adm, "sheets", aid, sh("D5A", "1200", ae({v: {"1": "x"}}), 2)));
await t("at = device time", false, () => mset(adm, "sheets", aid, sh("D5A", "1200", ae({at: Timestamp.now()}), 2)));
await t("sea water temp only", true, () => mset(adm, "sheets", aid, {date, month, g: 2, swt: 30.5}));
// every real reading: the admin changes its first number (f kept)
let realN = 0, realBad = [];
for (const id in real.sheets) {
  const d = real.sheets[id], u = d.u || {};
  for (const unit in u) for (const sl in u[unit]) {
    const e = u[unit][sl]; if (!e || !e.v) continue;
    realN++;
    try { await assertSucceeds(mset(adm, "sheets", id, {date: d.date, month: d.month, g: d.g, u: {[unit]: {[sl]: {s: e.s || "A", v: {"1": 1.25}, by: "admin", at: ST()}}}, w: {u: unit, s: sl}})); }
    catch (err) { realBad.push(id + " " + unit + " " + sl); }
  }
}
if (realBad.length) { fail++; console.log("  FAIL real readings refused: " + realBad.slice(0, 10).join(", ")); } else { pass++; console.log(`  ok   all ${realN} real readings can still be edited`); }

console.log("1) night");
const nid = date + "_1", ne = (o = {}) => Object.assign({v: {h: 24, dp: 100}, s: D.toUpperCase(), by: "1" + D, at: ST(), f: ST()}, o);
const nd = (u, e) => ({date, month, dcr: 1, u: {[u]: e}, w: u});
const c = real.config.main || {}, f0 = c.nightFrom ?? 1380, t0 = c.nightTo ?? 420;
const off7 = x => (x - 420 + 1440) % 1440, o = m % 1440, nOpen = o >= off7(f0) && o < (off7(t0) === 0 ? 1440 : off7(t0));
if (nOpen) {
  await t("shift: valid", true, () => mset(s1, "night", nid, nd("D2A", ne())));
  await t("night full reading 8 + 8 + 3", true, async () => {
    const nv = {h: 24, dp: 1.5, dc: 2, cr: 3, sp: 4, cc: 5, bp: 6, bi: 7, bo: 8, br: 9, mk: 10, sw: 11, st: 12, it: 13, ch: null, ss: 14, lb: 15, bc: 16, lp: 17};
    const ks = Object.keys(nv), pv = (a, b) => Object.fromEntries(ks.slice(a, b).map(k => [k, nv[k]]));
    await mset(s1, "night", date + "_1", nd("D4A", ne({v: pv(0, 8)})));
    await mset(s1, "night", date + "_1", nd("D4A", {v: pv(8, 16), s: D.toUpperCase(), by: "1" + D, at: ST()}));
    await mset(s1, "night", date + "_1", nd("D4A", {v: pv(16, 19), s: D.toUpperCase(), by: "1" + D, at: ST()}));
  });
  await t("shift: number as text", false, () => mset(s1, "night", nid, nd("D2B", ne({v: {dp: "x"}}))));
  await t("shift: s wrong", false, () => mset(s1, "night", nid, nd("D2B", ne({s: X.toUpperCase()}))));
  await t("shift: by wrong", false, () => mset(s1, "night", nid, nd("D2B", ne({by: "1" + X}))));
  await t("shift: at wrong", false, () => mset(s1, "night", nid, nd("D2B", ne({at: Timestamp.now()}))));
  await t("shift: f wrong", false, () => mset(s1, "night", nid, nd("D2B", ne({f: Timestamp.fromMillis(5)}))));
  await t("shift: S.W inlet temp", true, () => mset(s1, "night", nid, {date, month, dcr: 1, swi: 31}));
  // S.W Inlet Temp (00:00): one figure for the station in <date>_0, written by either DCR's shift on duty
  await t("1x: station S.W inlet temp _0", true, () => mset(s1, "night", date + "_0", {date, month, dcr: 0, swi: 31}));
  await t("2x: station S.W inlet temp _0", true, () => mset(s2, "night", date + "_0", {date, month, dcr: 0, swi: 31.5}));
  await t("off-duty: station _0", false, () => mset(off, "night", date + "_0", {date, month, dcr: 0, swi: 32}));
  await t("1x: station _0 as text", false, () => mset(s1, "night", date + "_0", {date, month, dcr: 0, swi: "x"}));
  await t("1x: readings in station _0", false, () => mset(s1, "night", date + "_0", {date, month, dcr: 0, u: {D1A: ne()}, w: "D1A"}));
} else console.log("  (Night Reading closed now: shift night writes skipped)");
await t("admin: valid", true, () => mset(adm, "night", date + "_2", {date, month, dcr: 2, u: {D5A: ne({s: "C", by: "admin"})}, w: "D5A"}));
await t("shift/admin: night w names another unit", false, () => mset(adm, "night", date + "_2", {date, month, dcr: 2, u: {D6A: ne({s: "C", by: "admin"})}, w: "D5A"}));
await t("admin: station _0", true, () => mset(adm, "night", date + "_0", {date, month, dcr: 0, swi: 30}));
await t("admin: station _0 wrong id", false, () => mset(adm, "night", date + "_1", {date, month, dcr: 0, swi: 30}));
{ const yd = dayOf(m - 1440); await t("admin: station _0 on yesterday", true, () => mset(adm, "night", yd + "_0", {date: yd, month: yd.slice(0, 7), dcr: 0, swi: 30})); }
await t("admin: unknown key in v", false, () => mset(adm, "night", date + "_2", {date, month, dcr: 2, u: {D5B: ne({s: "C", by: "admin", v: {zz: 1}})}, w: "D5B"}));

/* ---------- 3) reading other DCR ---------- */
console.log("3) reads");
await t("1x get own sheet _0", true, () => getDoc(doc(s1, "sheets", date + "_0")));
await t("1x get own sheet _1", true, () => getDoc(doc(s1, "sheets", date + "_1")));
await t("1x get DCR 2 sheet _2", false, () => getDoc(doc(s1, "sheets", date + "_2")));
await t("1x get missing own sheet", true, () => getDoc(doc(s1, "sheets", "2020-01-01_0")));
await t("2x get own sheet _3", true, () => getDoc(doc(s2, "sheets", date + "_3")));
await t("2x get DCR 1 sheet _0", false, () => getDoc(doc(s2, "sheets", date + "_0")));
await t("1x query sheets by date", false, () => getDocs(query(collection(s1, "sheets"), where("date", "==", date))));
await t("admin query sheets by date", true, () => getDocs(query(collection(adm, "sheets"), where("date", "==", date))));
await t("1x get own night _1", true, () => getDoc(doc(s1, "night", date + "_1")));
await t("1x get DCR 2 night _2", false, () => getDoc(doc(s1, "night", date + "_2")));
await t("1x query night month + dcr 1", true, () => getDocs(query(collection(s1, "night"), where("month", "==", month), where("dcr", "==", 1))));
await t("1x query night month only", false, () => getDocs(query(collection(s1, "night"), where("month", "==", month))));
await t("1x query night dcr 2", false, () => getDocs(query(collection(s1, "night"), where("month", "==", month), where("dcr", "==", 2))));
await t("2x query night month + dcr 2", true, () => getDocs(query(collection(s2, "night"), where("month", "==", month), where("dcr", "==", 2))));
await t("1x get station night _0", true, () => getDoc(doc(s1, "night", date + "_0")));
await t("2x get station night _0", true, () => getDoc(doc(s2, "night", date + "_0")));
await t("signed out: get station night _0", false, () => getDoc(doc(anon, "night", date + "_0")));
await t("signed out: get sheet", false, () => getDoc(doc(anon, "sheets", date + "_0")));

/* ---------- 3) Log Book ---------- */
console.log("3) lb (Log Book)");
{
  const pk = "man"[periodAt(m)], lid = date + "_" + pk + "_1", me = "1" + D, other = pk === "m" ? "a" : "m";
  const back = n => dayOf(m - 1440 * n);
  const pg = (k, i, part, o = {}) => Object.assign({date, month, dcr: 1, p: pk, s: D.toUpperCase(), by: me, at: ST(), w: {k, i}}, part, o);
  const note = (t, o = {}) => Object.assign({u: "D3A/B", h: "14:30", t, o: 1765000000000, by: me, at: ST()}, o);
  const full = {dp: 1250.5, l1: 400, l2: 350, mk: 3000, mc: 45, sw: 9000, sa: 40, sb: 42, bd: 1500, bc: 30, so: "ND", rc: "PS", sp: 200, cd: null};
  const w1 = (part, k, i, o) => mset(s1, "lb", lid, pg(k, i, part, o));
  await t("shift: new page, a full distiller", true, () => w1({u: {D1A: full}}, "u", "D1A"));
  await t("shift: one box of it", true, () => w1({u: {D1A: {dp: 1251}}}, "u", "D1A"));
  await t("shift: second distiller", true, () => w1({u: {D4B: full}}, "u", "D4B"));
  await t("shift: note", true, () => w1({notes: {abcdefgh01: note("D3A/B: conserved")}}, "n", "abcdefgh01"));
  await t("shift: edit the note", true, () => w1({notes: {abcdefgh01: {t: "edited", by: me, at: ST()}}}, "n", "abcdefgh01"));
  await t("shift: second note, Arabic, 2000 letters", true, () => w1({notes: {abcdefgh02: note("ن".repeat(2000), {u: "", h: ""})}}, "n", "abcdefgh02"));
  await t("shift: mark a note removed", true, () => w1({notes: {abcdefgh02: {x: true, by: me, at: ST()}}}, "n", "abcdefgh02"));
  await t("shift: common", true, () => w1({ac: {sA: "IS", sB: "IS", sC: "SB", sD: "NA", lA: 120, lB: 118, lC: null, du: "A", ip: 7.2, mu: "D6A", mq: 5}}, "c", "ac"));
  await t("shift: charge engineer", true, () => w1({ce: "TEST NAME"}, "h", "ce"));
  await t("shift: full distiller on a full page", true, () => w1({u: {D2B: full}}, "u", "D2B"));
  await t("2x: own page", true, () => mset(s2, "lb", date + "_" + pk + "_2", pg("n", "abcdefgh03", {notes: {abcdefgh03: note("x", {by: "2" + D})}}, {dcr: 2, by: "2" + D})));
  const pg2 = (k, i, part, o = {}) => pg(k, i, part, Object.assign({dcr: 2, by: "2" + D}, o)), lid2 = date + "_" + pk + "_2", w2 = (part, k, i) => mset(s2, "lb", lid2, pg2(k, i, part));
  const bv = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].flatMap(n => ["D" + n + "A", "D" + n + "B"]).map(u => [u, "IS"]));
  await t("2x: BVP, all sixteen", true, () => w2({bv}, "b", "bv"));
  await t("2x: BVP, one unit", true, () => w2({bv: {D3A: "NA"}}, "b", "bv"));
  await t("2x: BVP unknown state", false, () => w2({bv: {D3A: "ZZ"}}, "b", "bv"));
  await t("2x: BVP unknown unit", false, () => w2({bv: {D9A: "IS"}}, "b", "bv"));
  await t("2x: BVP under another name in w", false, () => w2({bv: {D3B: "SB"}}, "c", "ac"));
  await t("1x: BVP on a DCR 1 page", false, () => w1({bv: {D1A: "IS"}}, "b", "bv"));
  await t("2x: full distiller with MIGPD", true, () => w2({u: {D5A: Object.assign({mg: 7.08}, full)}}, "u", "D5A"));
  await t("2x: common, selector A-B-C", true, () => w2({ac: {sA: "IS", sB: "IS", sC: "SB", lA: 220, lB: 230, du: "A-B-C", ip: 7, mu: "D6A", mq: 2}}, "c", "ac"));
  await t("2x: selector too long", false, () => w2({ac: {du: "A-B-C-D-E-F-G"}}, "c", "ac"));
  // two readings a shift, each with its time
  const st = (o = {}) => Object.assign({by: me, at: ST(), f: ST()}, o), st2 = {by: "2" + D, at: ST(), f: ST()};
  await t("start reading with its time", true, () => w1({u: {D3A: Object.assign({}, full, st())}}, "u", "D3A"));
  await t("one box more, time last changed", true, () => w1({u: {D3A: {dp: 1300, by: me, at: ST()}}}, "u", "D3A"));
  await t("change it without a new time", false, () => w1({u: {D3A: {dp: 1301}}}, "u", "D3A"));
  await t("device time on a reading", false, () => w1({u: {D3B: Object.assign({}, full, st({at: Timestamp.now()}))}}, "u", "D3B"));
  await t("made-up first time", false, () => w1({u: {D3B: Object.assign({}, full, st({f: Timestamp.fromMillis(1765000000000)}))}}, "u", "D3B"));
  await t("reading under another name", false, () => w1({u: {D3B: Object.assign({}, full, st({by: "1" + X}))}}, "u", "D3B"));
  await t("end reading", true, () => w1({u2: {D3A: Object.assign({}, full, st())}}, "u2", "D3A"));
  await t("end reading named as the start one", false, () => w1({u2: {D3B: Object.assign({}, full, st())}}, "u", "D3B"));
  await t("end reading: number as text", false, () => w1({u2: {D3B: {dp: "5"}}}, "u2", "D3B"));
  await t("end reading: DCR 2 distiller on a DCR 1 page", false, () => w1({u2: {D5A: Object.assign({}, full, st())}}, "u2", "D5A"));
  await t("end common with its time", true, () => w1({ac2: Object.assign({sA: "IS", lA: 121, ip: 7.1}, st())}, "c2", "ac2"));
  await t("end common named as the start one", false, () => w1({ac2: {sB: "SB", by: me, at: ST()}}, "c", "ac"));
  await t("2x: end BVP, its time in the common", true, () => w2({bv2: bv, ac2: st2}, "b2", "bv2"));
  await t("2x: start BVP, time on the common there", true, () => w2({bv: {D1A: "SB"}, ac: st2}, "b", "bv"));
  await t("2x: BVP changing the common too", false, () => w2({bv2: {D1A: "SB"}, ac2: {ip: 9, by: "2" + D, at: ST()}}, "b2", "bv2"));
  await t("1x: end BVP on a DCR 1 page", false, () => w1({bv2: {D1A: "IS"}}, "b2", "bv2"));
  await t("note with its first time", true, () => w1({notes: {abcdefgh06: note("z", {f: ST()})}}, "n", "abcdefgh06"));
  await t("note with a made-up first time", false, () => w1({notes: {abcdefgh07: note("z", {f: Timestamp.fromMillis(1765000000000)})}}, "n", "abcdefgh07"));
  await t("end reading on a full page", true, () => w1({u2: {D4B: Object.assign({}, full, st())}}, "u2", "D4B"));
  await t("take a note off the page", false, () => w1({notes: {abcdefgh01: deleteField()}}, "n", "abcdefgh01"));
  await t("write the page without its notes", false, () => setDoc(doc(s1, "lb", lid), pg("u", "D1A", {u: {D1A: full}})));
  await t("change a note not named in w", false, () => w1({notes: {abcdefgh01: {t: "y", by: me, at: ST()}}}, "u", "D1A"));
  await t("note over 2000 letters", false, () => w1({notes: {abcdefgh04: note("x".repeat(2001))}}, "n", "abcdefgh04"));
  await t("note under another name", false, () => w1({notes: {abcdefgh04: note("x", {by: "1" + X})}}, "n", "abcdefgh04"));
  await t("note with device time", false, () => w1({notes: {abcdefgh04: note("x", {at: Timestamp.now()})}}, "n", "abcdefgh04"));
  await t("bad hour", false, () => w1({notes: {abcdefgh04: note("x", {h: "8am"})}}, "n", "abcdefgh04"));
  await t("number as text", false, () => w1({u: {D1B: {dp: "5"}}}, "u", "D1B"));
  await t("unknown choice", false, () => w1({u: {D1B: {so: "ZZ"}}}, "u", "D1B"));
  await t("DCR 2 distiller on a DCR 1 page", false, () => w1({u: {D5A: {dp: 5}}}, "u", "D5A"));
  await t("another period's page", false, () => mset(s1, "lb", date + "_" + other + "_1", pg("u", "D1A", {u: {D1A: {dp: 1}}}, {p: other})));
  await t("yesterday's page", false, () => mset(s1, "lb", back(1) + "_" + pk + "_1", pg("u", "D1A", {u: {D1A: {dp: 1}}}, {date: back(1), month: back(1).slice(0, 7)})));
  await t("2x on a DCR 1 page", false, () => mset(s2, "lb", lid, pg("u", "D1A", {u: {D1A: {dp: 1}}}, {by: "2" + D})));
  await t("off-duty account", false, () => mset(off, "lb", lid, pg("u", "D1A", {u: {D1A: {dp: 1}}}, {by: "1" + X, s: X.toUpperCase()})));
  for (const n of [0, 1, 2, 3]) await t("shift: read " + n + " days back", true, () => getDoc(doc(s1, "lb", back(n) + "_n_1")));
  await t("shift: read 4 days back", false, () => getDoc(doc(s1, "lb", back(4) + "_n_1")));
  await t("shift: read a month back", false, () => getDoc(doc(s1, "lb", back(31) + "_m_1")));
  await t("shift: read the other DCR's page", false, () => getDoc(doc(s1, "lb", date + "_m_2")));
  await t("shift: search", false, () => getDocs(query(collection(s1, "lb"), where("date", "==", date))));
  await t("signed out: read", false, () => getDoc(doc(anon, "lb", lid)));
  await t("admin: search days", true, () => getDocs(query(collection(adm, "lb"), where("date", ">=", back(40)), where("date", "<=", date))));
  await t("admin: write an old page", true, () => mset(adm, "lb", back(20) + "_m_2", pg("n", "abcdefgh05", {notes: {abcdefgh05: note("old", {by: "admin"})}}, {date: back(20), month: back(20).slice(0, 7), dcr: 2, p: "m", s: "B", by: "admin"})));
  // as restore.html writes them back
  const old = back(9), rid = old + "_n_2", rs = {by: "admin", at: ST(), f: ST()};
  const rp = (k, i, part) => mset(adm, "lb", rid, Object.assign({date: old, month: old.slice(0, 7), dcr: 2, p: "n", s: "B", by: "admin", at: ST(), w: {k, i}}, part));
  await t("admin: restore BVP on a missing page", true, () => rp("b", "bv", {bv: {D1A: "IS", D3A: "SB"}, ac: rs}));
  await t("admin: restore the common", true, () => rp("c", "ac", {ac: Object.assign({sA: "IS", lA: 120, du: "A"}, rs)}));
  await t("admin: restore a distiller", true, () => rp("u", "D5A", {u: {D5A: Object.assign({l1: 1, so: "AB"}, rs)}}));
  await t("admin: restore an end reading", true, () => rp("u2", "D5A", {u2: {D5A: Object.assign({l1: 5}, rs)}}));
  await t("admin: restore a removed note", true, () => rp("n", "abcdefgh09", {notes: {abcdefgh09: Object.assign({u: "", h: "", t: "gone", o: 6, x: true}, rs)}}));
  await t("admin: restore over an existing number", true, () => rp("u", "D5A", {u: {D5A: {l1: 9, by: "admin", at: ST()}}}));
  await t("admin: delete a page", false, () => deleteDoc(doc(adm, "lb", lid)));
  await t("shift: delete a page", false, () => deleteDoc(doc(s1, "lb", lid)));
}

/* ---------- 4) edit log ---------- */
console.log("4) log");
{
  const pk = "man"[periodAt(m)], back = dayOf(m - 1440); let n = 0;
  const row = (o = {}) => Object.assign({date, month, kind: "lb", unit: "D1A", slot: pk + "1", ch: [{k: "l1", a: 400, b: 410}, {k: "so", a: "ND", b: "AB"}], by: "1" + D, s: D.toUpperCase(), t0: ST(), at: ST()}, o);
  const w = (db, o, id) => setDoc(doc(db, "log", id || "logtest-" + String(++n).padStart(6, "0")), row(o));
  await t("shift: Log Book change", true, () => w(s1, {}, "logtest-keep01"));
  await t("shift: same entry again", true, () => mset(s1, "log", "logtest-keep01", {ch: [{k: "l1", a: 400, b: 420}], at: ST()}));
  await t("shift: common / notes change", true, () => w(s1, {unit: "DCR1", slot: pk}));
  await t("2x: Log Book change", true, () => w(s2, {unit: "D8B", by: "2" + D, slot: pk + "2"}));
  await t("shift: sheet change", true, () => w(s1, {kind: "sheet", slot: "0100", ch: [{k: "1", a: 1, b: 2}]}));
  await t("shift: night change", true, () => w(s1, {kind: "night", slot: "", ch: [{k: "dp", a: 1, b: 2}]}));
  await t("admin: an old day", true, () => w(adm, {by: "admin", s: "", date: back, month: back.slice(0, 7), unit: "DCR2", slot: "m1"}));
  await t("off-duty account", false, () => w(off, {by: "1" + X}));
  await t("shift: another day", false, () => w(s1, {date: back, month: back.slice(0, 7)}));
  await t("shift: the other DCR's distiller", false, () => w(s1, {unit: "D5A"}));
  await t("shift: the other DCR's common", false, () => w(s1, {unit: "DCR2"}));
  await t("shift: under another name", false, () => w(s1, {by: "1" + X}));
  await t("unknown kind", false, () => w(s1, {kind: "zz"}));
  await t("Log Book time on a sheet change", false, () => w(s1, {kind: "sheet"}));
  await t("sheet time on a Log Book change", false, () => w(s1, {slot: "0800"}));
  await t("shift: read the log", false, () => getDoc(doc(s1, "log", "logtest-keep01")));
  await t("admin: read the log", true, () => getDoc(doc(adm, "log", "logtest-keep01")));
  await t("admin: delete from the log", false, () => deleteDoc(doc(adm, "log", "logtest-keep01")));
}

/* ---------- 2) who is in ---------- */
console.log("2) live / liveN");
const sid = "abcdefghijkl1234";
await t("signed out: read live", false, () => getDocs(collection(anon, "live")));
await t("signed out: read liveN", true, () => getDocs(collection(anon, "liveN")));
await t("1x take seat d1_1", true, () => setDoc(doc(s1, "live", "d1_1"), {a: "1" + D, sid, t: ST()}));
await t("1x liveN d1_1", true, () => setDoc(doc(s1, "liveN", "d1_1"), {t: ST(), p: pn}));
await t("liveN with a name", false, () => setDoc(doc(s1, "liveN", "d1_1"), {t: ST(), p: pn, a: "1" + D}));
await t("liveN wrong period", false, () => setDoc(doc(s1, "liveN", "d1_1"), {t: ST(), p: pn - 1}));
await t("liveN device time", false, () => setDoc(doc(s1, "liveN", "d1_1"), {t: Timestamp.now(), p: pn}));
await t("liveN without holding the seat", false, () => setDoc(doc(s1, "liveN", "d1_2"), {t: ST(), p: pn}));
await t("2x liveN on DCR 1 seat", false, () => setDoc(doc(s2, "liveN", "d1_1"), {t: ST(), p: pn}));
await t("off-duty liveN", false, () => setDoc(doc(off, "liveN", "d1_1"), {t: ST(), p: pn}));
await t("1x get own seat", true, () => getDoc(doc(s1, "live", "d1_1")));
await t("1x get DCR 2 seat", false, () => getDoc(doc(s1, "live", "d2_1")));
await t("signed out: get seat", false, () => getDoc(doc(anon, "live", "d1_1")));
await t("1x free seat", true, () => deleteDoc(doc(s1, "live", "d1_1")));
await t("1x remove liveN", true, () => deleteDoc(doc(s1, "liveN", "d1_1")));
await t("admin seat", true, () => setDoc(doc(adm, "live", "ad_1"), {a: "admin", sid, t: ST()}));
await t("admin liveN", false, () => setDoc(doc(adm, "liveN", "ad_1"), {t: ST(), p: pn}));

await env.cleanup();

/* ---------- 5) the schedule goes on by itself, year after year ---------- */
if (!process.env.REALTIME) {
  console.log("5) schedule in the coming years");
  const src = fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  // [Kuwait day, the shift of M, A, N], written out from the five-day rotation (D A C B F on mornings from 2026-01-15)
  for (const [day, on] of [["2026-12-31", "dfb"], ["2027-01-01", "adf"], ["2027-12-31", "dfb"], ["2028-02-29", "dfb"], ["2029-01-01", "cad"], ["2035-06-15", "bca"]]) {
    for (const p of [0, 1, 2]) {
      const mm = Date.parse(day + "T00:00:00Z") / 60000 + p * 480 + 60, who = on[p], not = on[(p + 1) % 3];
      const e = await initializeTestEnvironment({projectId: "demo-rota", firestore: {rules: src.replace("return shiftMin(request.time.toMillis());", "return " + mm + ";")}});
      const seat = a => setDoc(doc(e.authenticatedContext("u-1" + a, {email: "1" + a + DOM}).firestore(), "live", "d1_1"), {a: "1" + a, sid: "abcdefghijkl12", t: ST()});
      await t(day + " " + "MAN"[p] + ": " + not.toUpperCase() + " is off", false, () => seat(not));
      await t(day + " " + "MAN"[p] + ": " + who.toUpperCase() + " is on duty", true, () => seat(who));
      await e.clearFirestore(); await e.cleanup();
    }
  }
}
console.log(`\n${pass} ok, ${fail} failed`);
process.exit(fail ? 1 : 0);

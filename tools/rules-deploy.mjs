// Publishes firestore.rules to the real project (same as Firebase console ← Rules ← Publish). Cloud Shell:
//   node tools/rules-deploy.mjs
import {execSync} from "node:child_process";
import fs from "node:fs";
const P = "dcr-log", API = "https://firebaserules.googleapis.com/v1/projects/" + P;
const tok = execSync("gcloud auth print-access-token").toString().trim();
const H = {Authorization: "Bearer " + tok, "Content-Type": "application/json", "x-goog-user-project": P};
const content = fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
const rs = await fetch(API + "/rulesets", {method: "POST", headers: H, body: JSON.stringify({source: {files: [{name: "firestore.rules", content}]}})});
const r = await rs.json(); if (!rs.ok) { console.log("ruleset refused:", JSON.stringify(r, null, 1)); process.exit(1); }
const name = "projects/" + P + "/releases/cloud.firestore";
const up = await fetch(API.replace(/projects\/.*/, "") + name, {method: "PATCH", headers: H, body: JSON.stringify({release: {name, rulesetName: r.name}})});
const u = await up.json(); if (!up.ok) { console.log("release refused:", JSON.stringify(u, null, 1)); process.exit(1); }
const live = await (await fetch(API.replace(/projects\/.*/, "") + name, {headers: H})).json();
const got = await (await fetch(API.replace(/projects\/.*/, "") + live.rulesetName, {headers: H})).json();
console.log("published", live.rulesetName, live.updateTime, got.source.files[0].content === content ? "(matches firestore.rules)" : "(MISMATCH)");

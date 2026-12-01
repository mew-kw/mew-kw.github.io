#!/bin/bash
# Cloud Shell: test firestore.rules in the emulator
cd ~ && rm -rf rt && git clone -q -b rules-check https://github.com/mew-kw/mew-kw.github.io rt && cd rt || exit 1
npm i --no-save --silent @firebase/rules-unit-testing firebase >/dev/null 2>&1
firebase emulators:exec --only firestore --project demo-dcr-log "PROBE=$PROBE node tools/rules-test.mjs" 2>&1 | grep -v "^i \|^⚠\|Emulator UI\|^\s*$" | tee ~/rt-result.txt

#!/bin/bash
# Cloud Shell: test firestore.rules from a branch in the emulator, then publish them if every test passes.
#   curl -sL https://raw.githubusercontent.com/mew-kw/mew-kw.github.io/BRANCH/tools/go.sh | B=BRANCH bash
B=${B:-main}
cd ~ && rm -rf rt && git clone -q -b "$B" https://github.com/mew-kw/mew-kw.github.io rt && cd rt || exit 1
npm i --no-save --silent @firebase/rules-unit-testing firebase >/dev/null 2>&1
firebase emulators:exec --only firestore --project demo-dcr-log "node tools/rules-test.mjs" 2>&1 | grep -v "^i \|^⚠\|Emulator UI\|^\s*$" > ~/rt-result.txt
grep -E "now:|FAIL| ok, " ~/rt-result.txt
if grep -qE "^[0-9]+ ok, 0 failed" ~/rt-result.txt; then node tools/rules-deploy.mjs; else echo "NOT PUBLISHED"; fi
echo GO-DONE

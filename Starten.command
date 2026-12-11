#!/bin/zsh
# PhotoMol-Prototyp starten (Doppelklick). Öffnet http://localhost:5190 im Browser.
cd "$(dirname "$0")/app"
[ -d node_modules ] || npm install --no-audit --no-fund
(sleep 2; open "http://localhost:5190") &
npm run dev

# Squad Voice: self-hosted (real WebRTC voice)

Claude-hosted pages block WebRTC, so live voice cannot run there. This folder is the same app,
with a tiny server that replaces Claude's room / db / user services. No npm install needed.

## Run on your computer
    node server.js
Open http://localhost:3000 (two tabs or two devices on the same Wi-Fi: use http://YOUR-PC-IP:3000
only for testing; phones need HTTPS for the microphone, see below).

## Put it online (needed for phones)
Mic access needs HTTPS. Easiest: deploy this folder to Render, Railway or Fly.io (Node app, start
command `node server.js`). They give you an https:// link. Share it with friends.

## Settings (environment variables)
- ADMIN_EMAIL   the email that gets the Admin panel (default: first person who logs in)
- DATA_DIR      folder for data.json (coins, chats, VIP). Use a persistent disk or it resets on redeploy
- TURN_URL, TURN_USER, TURN_PASS   TURN relay so strict networks can connect
                (example TURN_URL=turn:your.server.com:3478)

## What works / limits
- Voice is peer-to-peer WebRTC (mesh). Best for about 2 to 6 people per room.
- Login is name + email stored on the device. It does NOT verify the email (no password).
  Anyone can type any email, so set ADMIN_EMAIL only if you accept that, or add real auth later.
- Coins, charm and gifts are tracked by the server rules in server.js; payments are manual
  (users request a Gold pack, admin approves). No payment gateway is connected.
- Room chat and gift animations are live only (not saved). Private chats and wallets are saved in data.json.

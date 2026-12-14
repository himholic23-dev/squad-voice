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

## v2 features
- Ranking page (Home > Ranking): Popularity (Today / Yesterday / Celebrity / Annual), VIP, Room. Couple, BFF, Family are "coming soon".
- Gift panel in the voice room: recipients, tabs, quantity, Send. 1 charm = 5 coins gifted.
- Profile: picture, name, age, country (Me > tap your picture, or Edit profile).
- Moments (post text), Follow / Following, Lucky Spin (free coins once a day).
- Host controls: the first person in a room is host. Host can mute or remove players and change the room theme.
- Games on the Home tab are placeholders.

## v3
- Charm icons are drawn as SVG (star, diamond, crowns, star-bursts) with the level number on each icon. Charm Levels page has Charm Levels and Active Levels tabs.
- Charm icon shows in chat (room chat and Chats) but not on voice room seats.
- Admin panel opens only from Me > Gold shop > Admin panel (admins only).
- Gift animations: small gifts float up; big gifts (car, plane, rocket, crown, lion, diamond) play full-screen effects with a chime.
- Gold return: after sending a gift you can get some gold back (up to 3x for Lottery gifts, less for others). It is random and mostly small.

## v4
- Rooms are saved on the server and never disappear when empty. Each room gets a unique 7-digit ID. Create with + > Create room (name, photo, 4/6/8 mic seats).
- The owner can make admins (tap a person in the room > Make room admin). Owner and admins can rename the room, change its photo/seats/theme, mute people, move them off the mic and remove them. Only the owner can delete the room or manage admins.
- Mic order: people join as audience and tap an empty seat to take the mic. Only seated people can speak or be heard.
- Mic and Speaker are two separate buttons (🎤/🔇 and 🔊/🔇).
- Follow a room from inside it. The room list has Popular, Recents, Following and Mine tabs plus search by name or ID.
- Music (owner/admins): add YouTube links, Spotify links or upload a song file (up to 12 MB). Uploaded songs and YouTube stay in sync for everyone in the room. Spotify plays in each person's own player (full songs need a Spotify login).
- Uploaded songs are stored in DATA_DIR/media. On free hosts the disk resets on redeploy, so use a persistent disk if you want to keep songs and rooms.

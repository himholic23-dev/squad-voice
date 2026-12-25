# NF PARTY — starter build

A mobile-friendly browser voice-room starter inspired by the supplied room layout. It is a new project, not a copy of another app.

## Run locally (Android / Termux or computer)

1. Install Node.js (Termux: `pkg install nodejs-lts`).
2. Extract this ZIP and enter the `nf-party` folder.
3. Run `npm install`.
4. Copy `.env.example` to `.env` and set `OWNER_USERNAME`.
5. Run `npm start`.
6. Open `http://localhost:3000` in your browser.

The room chat and 10-seat demo work locally. The voice button needs a LiveKit Cloud project and credentials:
- Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in `.env`.
- Restart the server.
- Never share `.env` or API secrets publicly.

## What's included

- Responsive dark/gold lounge UI
- Username-based demo entry
- 10-seat room capacity
- Live room presence and text chat using Socket.IO
- LiveKit token endpoint and browser voice connection
- Demo-only Star / Heart / Crown events
- Basic owner role endpoint
- PostgreSQL starter schema

## Important before public launch

This is an MVP starter, not a production-ready social network. It currently keeps users, roles, rooms and chat in memory, so data resets when the server restarts. The demo owner/admin endpoint is username-based and is NOT secure. Before public use, add:
- Real account authentication, password/session security and database persistence
- Secure owner/admin authorization and audit logs
- Report, block, mute, ban and moderation tools
- Rate limits, spam protection, input validation and abuse monitoring
- Privacy policy, community rules, age-appropriate safeguards and data deletion
- HTTPS, secure secret storage, backups and server monitoring

No payments or real-money gifts are implemented. Demo gifts have no monetary value.

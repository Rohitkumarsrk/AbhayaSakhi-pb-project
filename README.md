# Women's Safety Companion

## Files
- `public/index.html` – the whole front end (SOS, contacts, journey check-in, live GPS sharing, helplines)
- `server.js` – tiny Node server: serves the page + live-location API (`PUT/GET/DELETE /api/sessions/:id`)
- `package.json` – `npm start` runs it (no dependencies, Node 18+)

## Run locally
    npm start        # http://localhost:3000

## Deploy (e.g. Render / Railway / Fly)
Build command: *(none)* · Start command: `npm start`.
**Must be served over HTTPS** – browsers block GPS on plain HTTP (localhost is fine).

## Notes
- Contacts and alert history are stored in the user's browser (localStorage).
- Live sessions are held in server memory, expire after 6 h, and are deleted when sharing stops.
  Session ids are random and there is no list endpoint. Restarting the server ends all sessions.
- A web page cannot send SMS silently; SOS opens the phone's SMS/share sheet with the message ready.
- Verify helpline numbers (112, 181, 1091…) against official sources before launch.
- For production: add rate limiting, persistent storage (Redis), and a native app for background GPS.

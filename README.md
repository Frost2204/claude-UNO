# No Mercy

## Run locally (Node 20+)
    npm install
    npm run build
    npm start
Open http://localhost:3000 in two or more tabs. With the server running, `npm test` plays a full match with 4 bots.

## Deploy on a Linux VPS
1. Install Docker: `curl -fsSL https://get.docker.com | sh`
2. Copy this folder to the server: `scp -r no-mercy user@SERVER_IP:~`
3. `cd no-mercy && cp .env.example .env`
4. Allow ports 80 and 443 in your firewall.
5. With a domain (DNS A record pointing to the VPS): `DOMAIN=play.example.com docker compose up -d --build` (HTTPS is automatic).
   Without a domain: `docker compose up -d --build`, then open http://SERVER_IP.

Keep PORT=3000 when using Compose. Logs: `docker compose logs -f`. Rooms are in memory, so a restart ends all matches; run one server instance.

## Rules (edit `src/rules.ts`)
- 168 cards, 7 each. Match color or symbol, or play a wild.
- Draw cards stack with an equal or higher value.
- With nothing to play, draw until you can, then play that card.
- 7 swaps hands; 0 passes all hands in the direction of play.
- Color roulette: the next player picks a color and draws until it appears.
- 25 or more cards eliminates you. Empty your hand or be the last player to win.
- Not included: calling "UNO" and its penalty, turn timer, sound.

A disconnected player has 60 seconds to return (refresh in the same tab). A connected player who never moves will stall the match.

# Shadow Live

The studio app of Diamondz Shadow Entertainment, powered by Doggy Diamondz. Creators go live; fans who hold a channel's coin get Backstage, climb the channel's board and open more doors.

## Stack

- TanStack Start (React 19) on Cloudflare Workers
- Neon Postgres through the HTTP driver, Drizzle ORM for schema and queries
- Two themes on one structure: **Night** (Night Edition) and **Day** (printed program). The theme follows the local hour until the viewer picks one; the choice is stored in `localStorage` as `sl-theme`.

Designs: Figma file `6jTvhAkixHl8eJzOWSYIXs`, page "Shadow Live · Art direction" (Night row A1–A8, Day row B1–B8).

## Routes

| Path | Screen |
| --- | --- |
| `/` | Live feed: live channels as rings, the biggest room full screen, what starts soon |
| `/discover` | Every live room plus the schedule |
| `/c/:slug` | A channel's page: cover, coin, Backstage door, tracks, Top 8, wall |
| `/pass` | Your pass: who you are, the channels you follow, sign out |
| `/studio` | Start a channel, camera preview, Go live / End show, phone cameras |
| `/cam/:token` | Phone camera page opened from the studio's QR code (no sign-in) |

## Sign-in

thirdweb ConnectButton with Sign-In With Ethereum. Options: X, Twitch, Google, Discord, email, passkey (thirdweb in-app wallet) and MetaMask, Coinbase Wallet, Rainbow.

1. `getLoginPayload` writes the sign-in message for the host the person sees and stores its nonce in a 10-minute httpOnly cookie.
2. The wallet signs it; `doLogin` checks the signature (smart wallets included) and the nonce, creates the account on first sign-in (`fan-` plus the start of the address) and sets `sl_session`, a 30-day httpOnly JWT.
3. Every server function reads the session with `readSession()` in `src/lib/session.server.ts`.

`AUTH_PRIVATE_KEY` signs the session JWTs. It is a random key used only for that and holds no funds.

## Going live

Video runs on Cloudflare Stream. All calls to it live in `src/lib/video.server.ts`.

1. Each channel gets one Stream live input the first time its creator presses Go live (`prepareGoLive`). The input's WHIP URL carries its secret, so only the owner ever receives it.
2. The studio publishes the camera over WHIP (`src/lib/whip.ts`). When the connection is up it calls `startShow`, then pings `heartbeat` every 20 s.
3. A show with a live input counts as on air while its last heartbeat is under 90 s old; `endShow` closes it.
4. Viewers play over WHEP (`src/components/LivePlayer.tsx`), sub-second behind the creator.

### Phone cameras

The studio adds up to six phone cameras. Each gets a 32-character join token shown as a QR code; whoever holds it can send video to that camera slot and nothing else. The phone opens `/cam/<token>`, gets its own Stream live input, publishes over WHIP and pings every 5 s. The creator cuts between cameras with `setProgram`, which sets `live_sessions.program_input_id`; viewers' players ask `getProgram` every 4 s and switch. The phone's screen shows a red tally when it is on air.

Stream does not record WHIP input or repackage it as HLS, so shows are live-only.

`CF_STREAM_TOKEN` is a Cloudflare token limited to Stream Read and Write.

## Channel coins

Each channel can launch one coin on Base through the Doggy Diamondz Launch social factory (`0xe27C16D5Db4cB2C4E78e6255C1e4e1Ffa7D0Cd11`).

1. **Launch.** The creator names the coin, picks what backs it (USDC, WETH or PAXG) and sets the Backstage door ($5–$50). `launchCoin` asks the launch API (`launchpad-api.diamondz.one`, `POST /api/partner/shadowlive/launch`) with a request signed by `SL_PARTNER_SECRET`. The API's launch bot calls `launchFor`, so the creator pays nothing up front: the $5 launch fee comes out of the coin's first creator fees. Shadow Live holds no key that can launch.
2. **Creator pay.** It goes to the CreatorPayVault account `keccak256(abi.encode("shadowlive", <user id>))`: 0.4% of every curve trade, then 0.5% of every Uniswap v4 trade after the coin graduates at $10,000 raised. The pay opens 30 days after graduation. If a coin hasn't graduated within 7 days, buyers can take their money back.
3. **Buying.** The channel page shows the coin and a buy sheet. Fans buy from their own wallet (approve the backing token, then `buy` on the curve); Shadow Live never moves funds.
4. **Backstage door.** A fan's holding is their coin balance times the curve price. Holding the door amount or more opens Backstage.

All chain reads live in `src/lib/coin.server.ts` (`BASE_RPC_URL`, an Alchemy Base URL; it falls back to the public RPC).

## Develop

Requires Node 22.

```sh
npm install
cp .dev.vars.example .dev.vars   # DATABASE_URL (Neon dev branch), AUTH_PRIVATE_KEY, CF_STREAM_TOKEN, CF_ACCOUNT_ID
cp .env.example .env             # VITE_THIRDWEB_CLIENT_ID
npm run dev                      # http://localhost:3000
```

`.dev.vars` points at the Neon `dev` branch, which holds sample data from `scripts/dev-seed.sql`. The main branch holds real data only.

## Database

Schema lives in `src/db/schema.ts`. Migrations are generated into `drizzle/`:

```sh
npm run db:generate -- --name <change>
psql "$DATABASE_URL" -f drizzle/<file>.sql
```

## Deploy

Preview, https://shadowtv.diamondz.one (Neon dev branch, sample data, "Preview · sample data" bar):

```sh
npm run deploy:preview
```

Production worker `shadow-live` (Neon main branch):

```sh
npx wrangler secret put DATABASE_URL
npx wrangler secret put AUTH_PRIVATE_KEY
npx wrangler secret put CF_STREAM_TOKEN
npx wrangler secret put CF_ACCOUNT_ID
npx wrangler secret put SL_PARTNER_SECRET   # same value as SHADOWLIVE_PARTNER_SECRET in the launch API's ~/.shadowlive-partner.env
npx wrangler secret put BASE_RPC_URL
npm run deploy
```

## Photography

The photos in `public/photos` are generated film stills used as stage art and as the cover for channels that have not uploaded their own.

# Shadow Live

**Live shows for creators, with a coin of their own.** Shadow Live is the studio app of Shadow Diamondz Global Entertainment Group, powered by Doggy Diamondz. A creator goes live from a phone or laptop, adds phone cameras as extra angles, streams to Kick and Twitch at the same time, and posts the best part of the show to TikTok when it ends. Fans who hold the creator's coin get Backstage: a few minutes only holders can see.

- Live: **https://shadowtv.diamondz.one**
- Coins launch through Doggy Diamondz Launch on Base, Arbitrum and Robinhood Chain. Every trade of a graduated coin pays a 1% fee through a Uniswap v4 hook: 0.5% to the creator, 0.3% to the treasury, 0.2% to SDM.

## What works today

| | |
| --- | --- |
| **Go live** | Camera and mic start only when the creator presses Turn on camera. WebRTC (WHIP) into Cloudflare Stream; phones join as extra angles by QR code and the creator cuts between them live. |
| **Backstage** | Holders-only minutes inside a public show. The public picture blurs with a countdown; holders see the real picture and a holders-only chat. |
| **Also stream to** | Kick and Twitch through OAuth sign-in (no stream keys to paste). One LiveKit egress transcodes once (720p30, 3.5 Mbps) and sends RTMPS to every destination; turn one on or off mid-show. |
| **Post to TikTok** | Each show is recorded to Cloudflare R2. After the show the creator picks a part, writes a caption and chooses who can see it; a media service cuts the clip with ffmpeg and posts it through TikTok's Content Posting API (inbox draft until the app is approved). |
| **Disconnect** | Removes the destination from a running show, revokes TikTok's login and deletes the stored stream key and tokens. |
| **Legal pages** | `/terms` and `/privacy`. |

## How it's built

```
studio (browser) ──WHIP──▶ Cloudflare Stream ──▶ viewers
        └────────WHIP──▶ LiveKit room ──egress──▶ RTMPS: Kick, Twitch
                                         └──────▶ MP4 → R2 ──▶ media service ──▶ TikTok
```

- **App:** TanStack Start (React 19) on Cloudflare Workers, Neon Postgres with Drizzle. Source in `src/`, migrations in `drizzle/`.
- **Connect:** `src/lib/connect.server.ts` and `src/routes/api.connect.$platform.*`: single-use OAuth state bound to the signed-in user, PKCE for Kick, an allowlisted return origin. Stream keys and refresh tokens are sealed with AES-256-GCM; Kick and Twitch access tokens are revoked as soon as the stream key is read.
- **Relay:** `src/lib/livekit.server.ts`, `src/lib/relay.*`: LiveKit WHIP ingress without transcoding plus one participant egress with RTMP and file outputs. A destination LiveKit refuses never stops the others or the recording.
- **TikTok:** `src/lib/tiktok.*` and `src/components/PostToTikTok.tsx` follow TikTok's content-sharing rules: creator nickname shown, privacy chosen by the creator with no default, interactions off until ticked, promotion disclosure, consent line.
- **Media service:** `media-service/partnerShadowLiveMedia.ts` runs inside our API on our own server. Requests are HMAC-signed by the app; the clip is cut from a short-lived signed R2 link and uploaded to TikTok in chunks. Job errors never carry links or signing parameters.
- **Sign-in:** thirdweb Sign-In With Ethereum (X, Twitch, Google, Discord, email, passkey, wallets). Details in `docs/DEVELOPER.md`.

## Next: the show's AI agent (in design)

An AI agent that trades live on the creator's show, with money only the creator puts in:

- the creator funds it from their own wallet and sets the limits: most per trade, a daily loss limit, the contracts it may use, and an off switch;
- it trades other coins and tokenized stocks, never the creator's own coin; after a winning day the creator chooses whether to buy their coin with part of the profit, shown on-chain;
- it wears the creator's picture inside a gold agent ring, so viewers always know the AI is trading;
- **agent battles:** agents start with the same amount of their own creator's money and trade live for a set window; sponsor-funded pots paid by rank, free to enter.

Motion studies for these screens are in [`docs/motion/`](docs/motion): a trade landing on the show, the On air pulse, and one agent passing another in a battle.

## Run it

```
npm install
cp .dev.vars.example .dev.vars   # fill in your own values
npm run dev
```

See `docs/DEVELOPER.md` for the routes, sign-in flow, database and deploy notes.

## License

MIT. See `LICENSE`.

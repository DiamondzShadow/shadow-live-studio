declare namespace Cloudflare {
  interface Env {
    /** Neon connection string. Secret: `wrangler secret put DATABASE_URL`; locally in .dev.vars. */
    DATABASE_URL: string
    /** Signs session JWTs. Random key used only for this; holds no funds. Secret. */
    AUTH_PRIVATE_KEY: string
    /** Cloudflare token limited to Stream (create live inputs, read their publish URL). Secret. */
    CF_STREAM_TOKEN: string
    CF_ACCOUNT_ID: string
    /** Public playback host, e.g. customer-xxxx.cloudflarestream.com. Var. */
    STREAM_CUSTOMER_HOST: string
    /** "1" on the preview worker: shows the sample-data banner. */
    PREVIEW?: string
    /** Shared with the launch API (launchpad-api.diamondz.one) to sign coin launch requests. Secret. */
    SL_PARTNER_SECRET: string
    /** Launch API base URL. Var; defaults to https://launchpad-api.diamondz.one. */
    LAUNCH_API_URL?: string
    /** Base RPC for coin reads (Alchemy). Secret; defaults to the public Base RPC. */
    BASE_RPC_URL?: string
    /** Arbitrum and Robinhood Chain RPCs for coin reads (Alchemy). Secrets; default to the public RPCs. */
    ARB_RPC_URL?: string
    RH_RPC_URL?: string
    /** "Also stream to" apps (Shadow Live-branded). Secrets. */
    TWITCH_CLIENT_ID?: string
    TWITCH_CLIENT_SECRET?: string
    KICK_CLIENT_ID?: string
    KICK_CLIENT_SECRET?: string
    TIKTOK_CLIENT_KEY?: string
    TIKTOK_CLIENT_SECRET?: string
    /** 32 random bytes, base64: encrypts stream keys and refresh tokens at rest. Secret. */
    CONNECT_KEY?: string
    /** LiveKit Cloud project that sends shows to Kick/Twitch (wss://….livekit.cloud) and its API key. Secrets. */
    LIVEKIT_URL?: string
    LIVEKIT_API_KEY?: string
    LIVEKIT_API_SECRET?: string
    /** R2 (S3 API) for show recordings: LiveKit writes them, we sign short read links. Secrets. */
    R2_ACCESS_KEY_ID?: string
    R2_SECRET_ACCESS_KEY?: string
    R2_BUCKET?: string
    /** https://<account>.r2.cloudflarestorage.com */
    R2_ENDPOINT?: string
    /** Signs requests to our media service (cut + TikTok upload, on the VM). Secret. */
    SL_MEDIA_SECRET?: string
    /** Media service base URL. Var; defaults to https://launchpad-api.diamondz.one. */
    MEDIA_API_URL?: string
  }
}

interface ImportMetaEnv {
  readonly VITE_THIRDWEB_CLIENT_ID: string
  /** Local fork tests only: the RPC the browser sends Base transactions to. Unset in production. */
  readonly VITE_BASE_RPC?: string
  readonly VITE_ARB_RPC?: string
  readonly VITE_RH_RPC?: string
}

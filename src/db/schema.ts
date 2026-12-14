import {
  boolean,
  date,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

/** A person on Shadow Live. Identity is the wallet they sign in with. */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Lowercased 0x address. */
    wallet: text('wallet').notNull(),
    handle: text('handle').notNull(),
    displayName: text('display_name').notNull(),
    avatarUrl: text('avatar_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_wallet_key').on(t.wallet), uniqueIndex('users_handle_key').on(t.handle)],
)

/** A creator's channel. One coin per channel once it is launched. */
export const channels = pgTable(
  'channels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    tagline: text('tagline'),
    avatarUrl: text('avatar_url'),
    coverUrl: text('cover_url'),
    /** base | arbitrum | robinhood. Null until the coin launches. */
    coinChain: text('coin_chain'),
    coinAddress: text('coin_address'),
    coinTicker: text('coin_ticker'),
    /** Coin name as launched (the ticker is coinTicker). */
    coinName: text('coin_name'),
    /** The coin's bonding curve: buys and sells go here until it graduates to Uniswap v4. */
    coinCurve: text('coin_curve'),
    /** dollars | eth | gold: what backs the coin (USDC, WETH or PAXG on Base). */
    coinPair: text('coin_pair'),
    /** launching | live | failed. Null until the creator presses Launch. */
    coinStatus: text('coin_status'),
    /** The partner launch request id (one per attempt); the launch API answers the same id the same way. */
    coinRequestId: uuid('coin_request_id'),
    /** When the latest launch attempt was sent: retries wait a minute, and an attempt the API never saw times out. */
    coinRequestedAt: timestamp('coin_requested_at', { withTimezone: true }),
    coinTx: text('coin_tx'),
    coinError: text('coin_error'),
    coinLaunchedAt: timestamp('coin_launched_at', { withTimezone: true }),
    /** Last time the creator asked the launch API to sign a pay link: one request per 30 s. */
    payLinkRequestedAt: timestamp('pay_link_requested_at', { withTimezone: true }),
    /** The channel's permanent Cloudflare Stream live input (records every show). Its publish key is never stored. */
    streamInputId: text('stream_input_id'),
    /** Dollar value a fan must hold to get into Backstage. */
    doorUsd: numeric('door_usd', { precision: 12, scale: 2 }).notNull().default('10'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('channels_slug_key').on(t.slug), uniqueIndex('channels_owner_key').on(t.ownerId)],
)

/** One broadcast. Live while endedAt is null. */
export const liveSessions = pgTable(
  'live_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id),
    title: text('title').notNull(),
    /** Cloudflare Stream live input the show went out on; playback comes from it. */
    streamInputId: text('stream_input_id'),
    /** Which camera viewers see. Null = the studio's own camera (the channel's input). */
    programInputId: text('program_input_id'),
    /** The studio pings while the creator is on air; a show with no ping for 90 s counts as over. */
    lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }).notNull().defaultNow(),
    /** When set, the show is holders-only until this time (a Backstage moment). */
    backstageUntil: timestamp('backstage_until', { withTimezone: true }),
    /**
     * The Backstage moment's own live input: a fresh one per moment, deleted when it ends, so a shared link dies with
     * it. Its playback address goes only to holders; never put it in a public response.
     */
    backstageInputId: text('backstage_input_id'),
    /** "Also stream to": the LiveKit room, WHIP ingress and egress sending this show to Kick/Twitch. Null when off. */
    relayRoom: text('relay_room'),
    relayIngressId: text('relay_ingress_id'),
    relayEgressId: text('relay_egress_id'),
    /** The show's recording (LiveKit egress MP4 in R2, key recordings/<session>.mp4), for posting to TikTok after. */
    recordingKey: text('recording_key'),
    /** recording | ready | failed */
    recordingStatus: text('recording_status'),
    recordingEgressId: text('recording_egress_id'),
    recordingSeconds: integer('recording_seconds'),
    viewerCount: integer('viewer_count').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [index('live_sessions_channel_idx').on(t.channelId), index('live_sessions_live_idx').on(t.endedAt)],
)

/** Shows announced ahead of time ("Starting soon"). */
export const scheduledShows = pgTable(
  'scheduled_shows',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id),
    title: text('title').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('scheduled_shows_starts_idx').on(t.startsAt)],
)

export const follows = pgTable(
  'follows',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.channelId] })],
)

/** Posts on a channel's wall. */
export const wallPosts = pgTable(
  'wall_posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    hidden: boolean('hidden').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('wall_posts_channel_idx').on(t.channelId, t.createdAt)],
)

/** One row per night a fan watched a channel. Streaks are counted from these. */
export const watchDays = pgTable(
  'watch_days',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id),
    day: date('day').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.channelId, t.day] })],
)

/** A creator's own tracks for the page player. holdersOnly gates playback by coin holding. */
export const tracks = pgTable(
  'tracks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id),
    title: text('title').notNull(),
    audioUrl: text('audio_url').notNull(),
    durationS: integer('duration_s'),
    holdersOnly: boolean('holders_only').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('tracks_channel_idx').on(t.channelId)],
)

/** Extra cameras for a channel: a phone joins by opening /cam/<token> from a QR code. */
export const cameras = pgTable(
  'cameras',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id),
    name: text('name').notNull(),
    /** Unguessable join token in the QR link. Whoever holds it can send video to this camera only. */
    token: text('token').notNull(),
    /** This camera's own Stream live input, created when the phone first connects. */
    streamInputId: text('stream_input_id'),
    /** The phone pings while it is sending; under 30 s old = connected. */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('cameras_token_key').on(t.token), index('cameras_channel_idx').on(t.channelId)],
)

/**
 * Who is inside a Backstage moment. Written when the server confirms a viewer holds the door amount (or is the
 * creator); chat reads and posts check it, so the chain isn't read on every poll. `moment` is the moment's own
 * live input id, so passes end with the moment.
 */
export const backstagePasses = pgTable(
  'backstage_passes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    liveSessionId: uuid('live_session_id')
      .notNull()
      .references(() => liveSessions.id),
    moment: text('moment').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    heldUsd: numeric('held_usd', { precision: 14, scale: 2 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('backstage_passes_moment_user_key').on(t.moment, t.userId)],
)

/** Holders-only chat during a Backstage moment. */
export const backstageMessages = pgTable(
  'backstage_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    liveSessionId: uuid('live_session_id')
      .notNull()
      .references(() => liveSessions.id),
    moment: text('moment').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    /** The creator hid it. */
    hidden: boolean('hidden').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('backstage_messages_moment_idx').on(t.moment, t.createdAt)],
)

/**
 * A creator's connected Kick, Twitch or TikTok account ("Also stream to"). Secrets (stream key, TikTok refresh token)
 * are AES-GCM encrypted with CONNECT_KEY and never sent to the browser. One row per user and platform; deleting the
 * row is how a connection is removed (Twitch Developer Agreement: delete on disconnect).
 */
export const connections = pgTable(
  'connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    /** kick | twitch | tiktok */
    platform: text('platform').notNull(),
    /** The platform's id for the account. */
    accountId: text('account_id').notNull(),
    /** What we show: kick.com/<slug>, twitch.tv/<login>, the TikTok display name. */
    accountName: text('account_name').notNull(),
    /** Kick/Twitch: where shows are sent (RTMPS ingest base URL). */
    ingestUrl: text('ingest_url'),
    /** Kick/Twitch stream key, encrypted. */
    streamKeyEnc: text('stream_key_enc'),
    /** TikTok: refresh token (180 days, rotates), encrypted. Kick/Twitch keep no tokens. */
    refreshTokenEnc: text('refresh_token_enc'),
    refreshExpiresAt: timestamp('refresh_expires_at', { withTimezone: true }),
    /** TikTok: the current access token (2 h), encrypted, reused until it expires so refreshes don't race. */
    accessTokenEnc: text('access_token_enc'),
    accessExpiresAt: timestamp('access_expires_at', { withTimezone: true }),
    /** The creator's "Turn on / Turn off". */
    enabled: boolean('enabled').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('connections_user_platform_key').on(t.userId, t.platform)],
)

/** A pending Connect: CSRF state and the PKCE verifier, kept ten minutes, used once. */
export const connectStates = pgTable('connect_states', {
  state: text('state').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  platform: text('platform').notNull(),
  codeVerifier: text('code_verifier'),
  /** Where to send the creator back to (the site they started on). */
  returnOrigin: text('return_origin').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/** A post of part of a show to the creator's TikTok (Content Posting API, Direct Post). */
export const tiktokPosts = pgTable(
  'tiktok_posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    liveSessionId: uuid('live_session_id')
      .notNull()
      .references(() => liveSessions.id),
    startSeconds: integer('start_seconds').notNull(),
    durationSeconds: integer('duration_seconds').notNull(),
    caption: text('caption').notNull().default(''),
    /** What the creator chose in TikTok's "Who can see this" (no default). */
    privacy: text('privacy').notNull(),
    allowComment: boolean('allow_comment').notNull().default(false),
    allowDuet: boolean('allow_duet').notNull().default(false),
    allowStitch: boolean('allow_stitch').notNull().default(false),
    promotes: boolean('promotes').notNull().default(false),
    /** queued | cutting | uploading | processing | posted | failed */
    status: text('status').notNull().default('queued'),
    publishId: text('publish_id'),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('tiktok_posts_session_idx').on(t.liveSessionId)],
)

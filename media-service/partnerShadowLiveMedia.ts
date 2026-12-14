// Shadow Live media service (12-14): cut part of a show recording and post it to the creator's TikTok.
// Reference copy: this route is mounted in the Diamondz API on our own server (express + Mongo). verified() checks the
// HMAC signature (x-sl-ts, x-sl-sig over ts, method, path and raw body; 5-minute window; constant-time compare).
//
// Why here: Cloudflare Workers can't run ffmpeg. The worker sends a signed job (x-sl-ts / x-sl-sig, HMAC-SHA256 over
// `${ts}.${METHOD}.${path}.${body}` with SHADOWLIVE_MEDIA_SECRET — separate from the launch secret) with a short-lived
// TikTok access token; we cut [start, start+duration) from the R2 recording with a stream copy (no re-encode: 2 s
// keyframes), upload it to TikTok (Content Posting API, Direct Post, FILE_UPLOAD in chunks) and follow TikTok's status.
// Jobs live in Mongo (shadowlive_tiktok_jobs); the worker polls GET .../tiktok-post/:id.
import { createHash, createHmac } from "node:crypto";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { config as loadEnv } from "dotenv";
import express, { type Request, type Response, type Router } from "express";
import { mongoDb } from "./mongo.js";
import { verified } from "./partnerShadowLive.js";

loadEnv({ path: process.env.SHADOWLIVE_MEDIA_ENV ?? join(homedir(), ".shadowlive-media.env"), quiet: true } as any);
const JOBS = process.env.SHADOWLIVE_TIKTOK_JOBS ?? "shadowlive_tiktok_jobs";

type Job = {
  _id: string;
  status: "queued" | "cutting" | "uploading" | "processing" | "posted" | "drafted" | "failed";
  publishId?: string;
  error?: string;
  updatedAt: Date;
};

// ---------- R2 (S3 API) signed GET for ffmpeg's input ----------
function r2SignedUrl(key: string, seconds = 3600) {
  const access = process.env.R2_ACCESS_KEY_ID ?? "";
  const secret = process.env.R2_SECRET_ACCESS_KEY ?? "";
  const bucket = process.env.R2_BUCKET ?? "";
  const endpoint = (process.env.R2_ENDPOINT ?? "").replace(/\/$/, "");
  if (!access || !secret || !bucket || !endpoint) throw new Error("Recording storage is not set up");
  const host = new URL(endpoint).host;
  const amzDate = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const scope = `${day}/auto/s3/aws4_request`;
  const path = `/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  const q = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${access}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": "host",
  });
  q.sort();
  const qs = q.toString().replace(/\+/g, "%20");
  const canonical = ["GET", path, qs, `host:${host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, createHash("sha256").update(canonical).digest("hex")].join("\n");
  let k: Buffer = createHmac("sha256", `AWS4${secret}`).update(day).digest();
  for (const part of ["auto", "s3", "aws4_request"]) k = createHmac("sha256", k).update(part).digest();
  return `${endpoint}${path}?${qs}&X-Amz-Signature=${createHmac("sha256", k).update(toSign).digest("hex")}`;
}

function ffmpegCut(input: string, start: number, duration: number, out: string) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(start), "-i", input, "-t", String(duration), "-c", "copy", "-movflags", "+faststart", out]);
    let err = "";
    p.stderr.on("data", (d) => (err += String(d)));
    // Never pass ffmpeg's text on: it can quote the signed storage link (CodeRabbit Verify, PR #110).
    p.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(/\b404\b|Not Found|NoSuchKey/i.test(err) ? "The recording was not found" : "Could not cut the recording")),
    );
  });
}

async function setJob(id: string, patch: Partial<Job>) {
  const db = await mongoDb();
  await db.collection<Job>(JOBS).updateOne({ _id: id }, { $set: { ...patch, updatedAt: new Date() } }, { upsert: true });
}

const TT = "https://open.tiktokapis.com";

/** Error text for job status: no URLs, no query strings, no signing parameters. */
export function redact(t: string) {
  return t
    .replace(/https?:\/\/\S+/g, "<url>")
    .replace(/X-Amz-[A-Za-z-]+=[^&\s]*/g, "<sig>")
    .replace(/\?[^\s]*=[^\s]*/g, "");
}

/** TikTok chunking: one chunk up to 64 MB; otherwise 10 MB chunks with the remainder folded into the last. */
function chunking(size: number) {
  if (size <= 64 * 1024 * 1024) return { chunk: size, count: 1 };
  const chunk = 10 * 1024 * 1024;
  return { chunk, count: Math.floor(size / chunk) };
}

async function runJob(id: string, p: any) {
  const file = join(tmpdir(), `sl-tiktok-${id}.mp4`);
  try {
    await setJob(id, { status: "cutting" });
    await ffmpegCut(r2SignedUrl(p.recordingKey), p.startSeconds, p.durationSeconds, file);
    const size = (await fs.stat(file)).size;
    const { chunk, count } = chunking(size);
    await setJob(id, { status: "uploading" });
    const source_info = { source: "FILE_UPLOAD", video_size: size, chunk_size: chunk, total_chunk_count: count };
    const tt = (path: string, body: unknown) =>
      fetch(`${TT}${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${p.accessToken}`, "content-type": "application/json; charset=UTF-8" },
        body: JSON.stringify(body),
      }).then(async (r) => ({ ok: r.ok, status: r.status, j: (await r.json().catch(() => ({}))) as any }));
    let draft = false;
    let init = await tt("/v2/post/publish/video/init/", { post_info: p.postInfo, source_info });
    // Until TikTok audits the app, Direct Post only works for private accounts: send it to the creator's TikTok
    // inbox as a draft instead (Upload to TikTok, video.upload); they finish posting in the TikTok app.
    if (init.j?.error?.code === "unaudited_client_can_only_post_to_private_accounts") {
      draft = true;
      init = await tt("/v2/post/publish/inbox/video/init/", { source_info });
    }
    if (!init.ok || init.j?.error?.code !== "ok") {
      const code = init.j?.error?.code ? ` [${init.j.error.code}]` : "";
      throw new Error(`${init.j?.error?.message || `TikTok refused the post (${init.status})`}${code}`);
    }
    const publishId: string = init.j.data.publish_id;
    const uploadUrl: string = init.j.data.upload_url;
    await setJob(id, { publishId });
    const buf = await fs.readFile(file);
    for (let i = 0; i < count; i++) {
      const from = i * chunk;
      const to = i === count - 1 ? size : from + chunk;
      const r = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "content-type": "video/mp4", "content-length": String(to - from), "content-range": `bytes ${from}-${to - 1}/${size}` },
        body: buf.subarray(from, to),
      });
      if (!r.ok && r.status !== 206 && r.status !== 201) throw new Error(`TikTok upload failed at part ${i + 1} (${r.status})`);
    }
    await setJob(id, { status: "processing" });
    // Follow TikTok until the post is up (or failed); up to ~10 minutes.
    for (let i = 0; i < 120; i++) {
      await new Promise((res) => setTimeout(res, 5000));
      const s = await fetch(`${TT}/v2/post/publish/status/fetch/`, {
        method: "POST",
        headers: { authorization: `Bearer ${p.accessToken}`, "content-type": "application/json; charset=UTF-8" },
        body: JSON.stringify({ publish_id: publishId }),
      });
      const sj = (await s.json().catch(() => ({}))) as any;
      const st = sj?.data?.status;
      if (st === "SEND_TO_USER_INBOX" || (draft && st === "PUBLISH_COMPLETE")) return setJob(id, { status: "drafted" });
      if (st === "PUBLISH_COMPLETE") return setJob(id, { status: "posted" });
      if (st === "FAILED") return setJob(id, { status: "failed", error: sj?.data?.fail_reason || "TikTok could not post it" });
    }
    // TikTok is still working after ~10 minutes: stop following and say where to look (no endless "processing").
    await setJob(id, { status: "failed", error: "TikTok is taking a long time. Check your TikTok app; it may still appear." });
  } catch (e: any) {
    await setJob(id, { status: "failed", error: redact(String(e?.message ?? e)).slice(0, 200) });
  } finally {
    await fs.unlink(file).catch(() => {});
  }
}

export function partnerShadowLiveMediaRouter(): Router {
  const r = express.Router();
  const raw = express.text({ type: "*/*", limit: "8kb" });
  const auth = (req: Request, res: Response, body: string) => {
    if (verified(process.env.SHADOWLIVE_MEDIA_SECRET, req as any, body)) return true;
    res.status(401).json({ error: "unsigned" });
    return false;
  };
  const safe =
    (fn: (req: Request, res: Response) => Promise<unknown>) =>
    (req: Request, res: Response) =>
      fn(req, res).catch((e) => {
        console.error("[shadowlive-media]", req.method, req.path, e?.message ?? e);
        if (!res.headersSent) res.status(500).json({ status: "failed", error: "Media service error" });
      });

  r.post("/api/partner/shadowlive/tiktok-post", raw, safe(async (req, res) => {
    const body = typeof req.body === "string" ? req.body : "";
    if (!auth(req, res, body)) return;
    const p = JSON.parse(body);
    const ok =
      typeof p.postId === "string" && /^[0-9a-f-]{36}$/.test(p.postId) &&
      typeof p.recordingKey === "string" && /^recordings\/[0-9a-f-]{36}\.mp4$/.test(p.recordingKey) &&
      Number.isInteger(p.startSeconds) && p.startSeconds >= 0 &&
      Number.isInteger(p.durationSeconds) && p.durationSeconds >= 3 && p.durationSeconds <= 600 &&
      typeof p.accessToken === "string" && p.postInfo && typeof p.postInfo.privacy_level === "string";
    if (!ok) return res.status(400).json({ error: "bad request" });
    const db = await mongoDb();
    // One job per post id.
    const existing = await db.collection<Job>(JOBS).findOne({ _id: p.postId });
    if (existing) return res.json({ status: existing.status, error: existing.error });
    await setJob(p.postId, { status: "queued" });
    void runJob(p.postId, p);
    res.status(202).json({ status: "queued" });
  }));

  r.get("/api/partner/shadowlive/tiktok-post/:id", safe(async (req, res) => {
    if (!auth(req, res, "")) return;
    const db = await mongoDb();
    const j = await db.collection<Job>(JOBS).findOne({ _id: String(req.params.id) });
    if (!j) return res.status(404).json({ status: "unknown" });
    // A job left mid-way (the service restarted) is finished, not polled forever.
    if (["queued", "cutting", "uploading", "processing"].includes(j.status) && Date.now() - new Date(j.updatedAt).getTime() > 20 * 60_000) {
      await setJob(j._id, { status: "failed", error: "This post was interrupted. Try again." });
      return res.json({ status: "failed", error: "This post was interrupted. Try again." });
    }
    res.json({ status: j.status, error: j.error, publishId: j.publishId });
  }));

  return r;
}

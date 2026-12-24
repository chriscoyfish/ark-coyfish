import http2 from "node:http2";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const ALLOWED_PATH = /^bundles\/cards\/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i;
const MAX_CACHE_ENTRIES = 250;
const MAX_CONCURRENT_STREAMS = 8;
const STREAM_TIMEOUT_MS = 12000;

type CachedImage = { body: Uint8Array; contentType: string };
type FetchResult =
  | { ok: true; body: Uint8Array; contentType: string }
  | { ok: false; status: number };

const memoryCache = new Map<string, CachedImage>();
const inFlight = new Map<string, Promise<FetchResult>>();

let h2Session: http2.ClientHttp2Session | null = null;
let activeStreams = 0;
const waitQueue: Array<() => void> = [];

function cacheSet(key: string, value: CachedImage) {
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  } else if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, value);
}

function acquireStream(): Promise<void> {
  if (activeStreams < MAX_CONCURRENT_STREAMS) {
    activeStreams += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitQueue.push(() => {
      activeStreams += 1;
      resolve();
    });
  });
}

function releaseStream() {
  activeStreams = Math.max(0, activeStreams - 1);
  const next = waitQueue.shift();
  if (next) next();
}

function resetSession(target?: http2.ClientHttp2Session | null) {
  if (!target || target === h2Session) {
    const old = h2Session;
    h2Session = null;
    if (old && !old.destroyed && !old.closed) {
      old.destroy();
    }
  }
}

function getH2Session(): http2.ClientHttp2Session {
  if (h2Session && !h2Session.closed && !h2Session.destroyed) {
    return h2Session;
  }
  const session = http2.connect("https://arkhamdb.com");
  session.on("error", () => resetSession(session));
  session.on("goaway", () => resetSession(session));
  session.on("close", () => {
    if (h2Session === session) h2Session = null;
  });
  h2Session = session;
  return session;
}

function requestViaH2(joined: string): Promise<FetchResult> {
  return new Promise((resolve) => {
    let settled = false;
    let session: http2.ClientHttp2Session;
    let req: http2.ClientHttp2Stream;

    const finish = (result: FetchResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    try {
      session = getH2Session();
      req = session.request({
        ":path": `/${joined}`,
        "user-agent": "ark-coyfish/1.0",
        accept: "image/avif,image/webp,image/png,image/*,*/*;q=0.8",
      });
    } catch {
      resetSession();
      finish({ ok: false, status: 502 });
      return;
    }

    let status = 502;
    let contentType = "image/png";
    const chunks: Buffer[] = [];

    req.setTimeout(STREAM_TIMEOUT_MS, () => {
      req.close(http2.constants.NGHTTP2_CANCEL);
      finish({ ok: false, status: 504 });
    });

    req.on("response", (headers) => {
      const st = headers[":status"];
      if (typeof st === "number") status = st;
      const ct = headers["content-type"];
      if (typeof ct === "string" && ct) contentType = ct;
    });

    req.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (status >= 200 && status < 300 && chunks.length > 0) {
        finish({ ok: true, body: new Uint8Array(Buffer.concat(chunks)), contentType });
      } else {
        finish({ ok: false, status: status >= 400 ? status : 502 });
      }
    });

    req.on("error", () => {
      resetSession(session);
      finish({ ok: false, status: 502 });
    });

    req.end();
  });
}

async function fetchUpstream(joined: string): Promise<FetchResult> {
  await acquireStream();
  try {
    let result = await requestViaH2(joined);
    if (!result.ok && (result.status === 429 || result.status >= 500)) {
      await new Promise((r) => setTimeout(r, 300));
      result = await requestViaH2(joined);
    }
    if (result.ok) {
      cacheSet(joined, { body: result.body, contentType: result.contentType });
    }
    return result;
  } finally {
    releaseStream();
  }
}

const IMMUTABLE_HEADERS = {
  "Cache-Control": "public, max-age=31536000, immutable",
  "CDN-Cache-Control": "public, s-maxage=31536000, immutable",
  "Vercel-CDN-Cache-Control": "public, s-maxage=31536000, immutable",
};

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const joined = (path ?? []).join("/");
  if (!ALLOWED_PATH.test(joined)) {
    return NextResponse.json(
      { error: "Invalid card image path" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const cached = memoryCache.get(joined);
  if (cached) {
    return new NextResponse(Buffer.from(cached.body), {
      status: 200,
      headers: {
        "Content-Type": cached.contentType,
        ...IMMUTABLE_HEADERS,
      },
    });
  }

  let promise = inFlight.get(joined);
  if (!promise) {
    promise = fetchUpstream(joined).finally(() => {
      inFlight.delete(joined);
    });
    inFlight.set(joined, promise);
  }

  const result = await promise;
  if (!result.ok) {
    return NextResponse.json(
      { error: "Upstream card image unavailable" },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  return new NextResponse(Buffer.from(result.body), {
    status: 200,
    headers: {
      "Content-Type": result.contentType,
      ...IMMUTABLE_HEADERS,
    },
  });
}

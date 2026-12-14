// zoona.com Worker. /api/* 요청은 항상 여기로 온다(wrangler.jsonc의 run_worker_first). 그 밖의 요청은 먼저
// 정적 파일에서 찾고, 맞는 파일이 없는 경로를 내비게이션이 아닌 방식으로 요청하면 여기로 와서 정적 파일로
// 넘긴다. 여기로 온 요청은 모두 계정 전체의 하루 Worker 요청 한도에 잡힌다.
// POST /api/e 하나가 방문 통계 이벤트를 Analytics Engine에 한 건씩 적는다.
//
// 적는 것: 이벤트 종류, 페이지 경로, 국가, 종류별 필드(아래 FIELDS). 시각은 Analytics Engine이 붙인다.
// 적지 않는 것: IP, 쿠키, User-Agent 원문, 방문자 식별자. User-Agent는 봇 판정에만 쓴다.
//
// 자리 배치(blob, double은 종류마다 뜻이 다르다. 조회는 blob1로 종류를 먼저 거른다):
//   index1 = 종류
//   blob1 = 종류, blob2 = 경로(사이트에 있는 경로만. 없는 경로는 "/other", 404 페이지는 "/404"), blob3 = 국가
//   pv    blob4 들어온 곳 호스트, blob5 기기(m, t, d), blob6 색 모드(l, d), blob7 WebGL(1, 0, 빈칸), blob8 언어
//   room  blob4 전시실 key, double1 머문 초
//   enter blob4 전시실 key
//   perf  blob4 기기, double1 LCP ms, double2 CLS, double3 INP ms, double4 TTFB ms, double5 평균 프레임 ms (없으면 -1)
//   err   blob4 종류(js, webgl), blob5 메시지, blob6 파일 이름, double1 줄

import PATHS from "./paths.js";

const MAX_BODY = 2048;
const NOSTORE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

const PATH = /^\/(?!\/)[\x21-\x7e]{0,199}$/;
const HOST = /^[a-z0-9.-]{1,100}$/;
const KEY = /^[a-z0-9-]{1,24}$/;
const LANG = /^[a-z]{2}$/;
const FILE = /^[\w.-]{1,100}$/;
const BOT = /bot[\/;-]|[^a-z]bot\b|^bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|embedly|curl|wget|python|httpclient|okhttp|go-http|java\/|monitor|uptime|scan/i;

// 종류별 허용 필드. str: [정규식 또는 최대 길이], num: [최소, 최대]
const FIELDS = {
  pv: { p: PATH, r: HOST, d: /^[mtd]$/, c: /^[ld]$/, g: /^[01]$/, l: LANG },
  room: { k: KEY, s: [0, 1800] },
  enter: { k: KEY },
  perf: { p: PATH, d: /^[mtd]$/, lcp: [0, 60000], cls: [0, 10], inp: [0, 60000], ttfb: [0, 60000], fr: [0, 1000] },
  err: { p: PATH, k: /^(js|webgl)$/, m: 200, f: FILE, n: [0, 1000000] },
};
const REQUIRED = { pv: ["p"], room: ["k", "s"], enter: ["k"], perf: ["p"], err: ["p", "k", "m"] };

// 한 isolate가 1분에 적는 건수 상한. isolate마다 따로 세므로 전역 상한은 아니다(남는 위험은 HUB.md).
const ISOLATE_LIMIT = 300;
let windowStart = 0, windowCount = 0;

function empty(status, extra) {
  return new Response(null, { status, headers: { ...NOSTORE, ...(extra || {}) } });
}

function sameSite(request) {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("Origin");
  if (origin) return origin === new URL(request.url).origin;
  return site === "same-origin";
}

async function readLimited(request) {
  const len = Number(request.headers.get("Content-Length") || "0");
  if (len > MAX_BODY) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) { reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { buf.set(c, at); at += c.byteLength; }
  return new TextDecoder().decode(buf);
}

// 오류 메시지에 섞일 수 있는 주소와 메일 주소를 지운다. 클라이언트도 지우지만 여기서 한 번 더.
const CONTROL = /[\p{Cc}\p{Cf}]/u;

// 사이트에 있는 경로(build_site.py가 만든 paths.js)로 맞춘다. 끝의 / 빠짐과 index.html은 같은 페이지로 본다.
export function knownPath(p, paths = PATHS) {
  if (p === "/404" || paths.has(p)) return p;
  if (!p.endsWith("/") && paths.has(p + "/")) return p + "/";
  if (p.endsWith("/index.html") && paths.has(p.slice(0, -10))) return p.slice(0, -10);
  return "/other";
}

export function scrub(s) {
  return s.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"()<>]*/gi, "<url>").replace(/[^\s@'"<>]+@[^\s@'"<>]+\.[a-z]{2,}/gi, "<email>");
}

// 본문을 검사해 { t, f }(종류, 걸러진 필드)를 돌려준다. 틀리면 null.
export function validate(text) {
  let o;
  try { o = JSON.parse(text); } catch (e) { return null; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const t = o.t;
  if (typeof t !== "string" || !Object.hasOwn(FIELDS, t)) return null;
  const spec = FIELDS[t];
  const f = {};
  for (const [k, v] of Object.entries(o)) {
    if (k === "t") continue;
    if (!Object.hasOwn(spec, k)) return null;
    const rule = spec[k];
    if (rule === undefined) return null;
    if (Array.isArray(rule)) {
      if (typeof v !== "number" || !Number.isFinite(v)) return null;
      if (v < rule[0]) return null;
      f[k] = Math.min(v, rule[1]);
    } else if (typeof rule === "number") {
      if (typeof v !== "string" || v.length > rule || CONTROL.test(v)) return null;
      f[k] = scrub(v).slice(0, rule);
    } else {
      if (typeof v !== "string") return null;
      if (v === "" && k !== "p") { f[k] = ""; continue; }
      if (!rule.test(v)) return null;
      f[k] = v;
    }
  }
  for (const k of REQUIRED[t]) if (f[k] === undefined || f[k] === "") return null;
  return { t, f };
}

function num(v) { return typeof v === "number" ? Math.round(v * 1000) / 1000 : -1; }

// Analytics Engine에 넘길 data point. IP와 User-Agent는 넣지 않는다.
export function toPoint(ev, country, paths = PATHS) {
  const { t, f } = ev;
  const s = (v) => (typeof v === "string" ? v : "");
  if (f.p !== undefined) f.p = knownPath(f.p, paths);
  let blobs, doubles = [];
  if (t === "pv") blobs = [t, f.p, country, s(f.r), s(f.d), s(f.c), s(f.g), s(f.l)];
  else if (t === "room") { blobs = [t, "/", country, f.k]; doubles = [num(f.s)]; }
  else if (t === "enter") blobs = [t, "/", country, f.k];
  else if (t === "perf") { blobs = [t, f.p, country, s(f.d)]; doubles = [num(f.lcp), num(f.cls), num(f.inp), num(f.ttfb), num(f.fr)]; }
  else { blobs = [t, f.p, country, f.k, f.m, s(f.f)]; doubles = [num(f.n)]; }
  return { indexes: [t], blobs, doubles };
}

async function collect(request, env) {
  if (request.method !== "POST") return empty(405, { Allow: "POST" });
  const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "text/plain" && type !== "application/json") return empty(400);
  if (!sameSite(request)) return empty(400);
  const text = await readLimited(request);
  if (text === null) return empty(413);
  const ev = validate(text);
  if (!ev) return empty(400);
  const ua = request.headers.get("User-Agent") || "";
  if (!ua || BOT.test(ua)) return empty(204);
  if (request.headers.get("Sec-GPC") === "1") return empty(204);

  const now = Date.now();
  if (now - windowStart > 60000) { windowStart = now; windowCount = 0; }
  if (++windowCount > ISOLATE_LIMIT) return empty(204);
  if (env.LIMIT) {
    const { success } = await env.LIMIT.limit({ key: "e" });
    if (!success) return empty(204);
  }

  const cc = request.cf && typeof request.cf.country === "string" && /^[A-Z0-9]{2}$/.test(request.cf.country) ? request.cf.country : "";
  if (env.STATS) env.STATS.writeDataPoint(toPoint(ev, cc));
  return empty(204);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      // run_worker_first가 /api/*만 보내므로 보통은 오지 않는다. 오면 정적 파일로 넘긴다.
      try {
        if (env.ASSETS) return await env.ASSETS.fetch(request);
      } catch (e) {}
      return empty(404);
    }
    try {
      if (url.pathname === "/api/e") return await collect(request, env);
      return empty(404);
    } catch (e) {
      return empty(204);
    }
  },
};

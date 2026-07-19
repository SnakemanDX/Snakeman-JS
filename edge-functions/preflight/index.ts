// edge-functions/preflight/index.ts
// ────────────────────────────────────────────────────────────
// Reference server-side preflight gate for supa-shield.
// Deploys as a Supabase Edge Function (Deno runtime).
//
// Layer 2 of the supa-shield three-layer defense:
//   1. Client-side (honeypot + time gate + interaction fingerprint) runs in
//      supa-shield.js and gates most bots before they ever hit the network.
//   2. Server-side preflight (THIS FUNCTION) scores submissions that pass the
//      client checks and issues an HMAC-signed token on success.
//   3. Optional webhook cleanup (a separate edge function) deletes anything
//      that slipped through.
//
// Payload shape (from supa-shield.js):
//   {
//     js_token?: string;
//     signals?: {
//       elapsed_ms, mouse, keys, touch, scrolls,
//       typed_chars, paste_count, focus_changes
//     };
//     form_data?: { [field_name]: value };
//     attribution?: { utm_source, utm_medium, ..., gclid, fbclid, ... };
//   }
//
// Response:
//   pass  → { ok: true,  token: "<exp>.<nonce>.<hmac-sig>" }
//   block → { ok: false, reason: "validation" | "error" }
//
// The rejection reason is intentionally generic — don't leak which signal
// caught the bot. Detailed reasoning is logged server-side only.
//
// ENV VARS
//   PREFLIGHT_SECRET   (required) — HMAC secret used to sign issued tokens
//   ALLOWED_ORIGIN     (optional) — single origin or comma-separated list.
//                                   Default "*" for dev; set to your domain in prod.
//   BLOCK_THRESHOLD    (optional) — score cutoff. Default 50.
//   VERBOSE            (optional) — "1" to log every decision, not just rejections.
//
// DEPLOY
//   supabase functions deploy preflight
//   supabase secrets set PREFLIGHT_SECRET=<long-random-string>
//   supabase secrets set ALLOWED_ORIGIN=https://your-site.com
// ────────────────────────────────────────────────────────────

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

// deno-lint-ignore no-explicit-any
const env: any = (globalThis as any).Deno?.env;

const SECRET = env?.get("PREFLIGHT_SECRET") ?? "";
const ALLOWED = (env?.get("ALLOWED_ORIGIN") ?? "*")
  .split(",")
  .map((s: string) => s.trim())
  .filter(Boolean);
const BLOCK_THRESHOLD = parseInt(env?.get("BLOCK_THRESHOLD") ?? "50", 10);
const VERBOSE = env?.get("VERBOSE") === "1";

if (!SECRET) {
  console.warn("[preflight] PREFLIGHT_SECRET is not set — tokens cannot be signed");
}

// ─── CORS ────────────────────────────────────────────────
function corsHeaders(req: Request): Headers {
  const h = new Headers({ "content-type": "application/json" });
  const origin = req.headers.get("origin") ?? "";
  if (ALLOWED.includes("*") || ALLOWED.includes(origin)) {
    h.set("access-control-allow-origin", ALLOWED.includes("*") ? "*" : origin);
    h.set("vary", "origin");
  }
  h.set("access-control-allow-headers", "content-type");
  h.set("access-control-allow-methods", "POST,OPTIONS");
  return h;
}

function json(req: Request, body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders(req) });
}

// ─── Token signing ───────────────────────────────────────
async function sign(payload: string): Promise<string> {
  const key = new TextEncoder().encode(SECRET);
  const data = new TextEncoder().encode(payload);
  const cryptoKey = await crypto.subtle.importKey(
    "raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, data);
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ─── Heuristic field detection ───────────────────────────
// supa-shield sends form_data keyed by whatever the form's field names are.
// We heuristically detect message-like, phone-like, email-like, and zip-like
// fields so this function works without users having to configure which
// field is which.

type Hints = {
  message?: string;
  phone?: string;
  email?: string;
  zip?: string;
};

function extractHints(formData: Record<string, unknown>): Hints {
  const hints: Hints = {};
  for (const [rawKey, rawVal] of Object.entries(formData || {})) {
    const key = rawKey.toLowerCase();
    const val = typeof rawVal === "string" ? rawVal : String(rawVal ?? "");

    if (!hints.email && /^(email|e-?mail|user-?email)/.test(key)) {
      hints.email = val;
    } else if (!hints.phone && /^(phone|tel|mobile|cell)/.test(key)) {
      hints.phone = val.replace(/\D/g, "");
    } else if (!hints.zip && /^(zip|postal|post-?code)/.test(key)) {
      hints.zip = val;
    } else if (!hints.message && (
      /^(message|comment|description|notes?|inquiry|body|feedback|details)$/i.test(key)
    )) {
      hints.message = val;
    }
  }
  // If we didn't find a dedicated message field, fall back to the longest
  // string value — that's almost always the free-text field.
  if (!hints.message) {
    let longest = "";
    for (const val of Object.values(formData || {})) {
      if (typeof val === "string" && val.length > longest.length) longest = val;
    }
    if (longest.length > 40) hints.message = longest;
  }
  return hints;
}

// ─── Spam content scoring ────────────────────────────────
// Score 0-100; higher = more likely spam. These patterns target the most
// common solicitation spam the framework's users are likely to receive.
function scoreContent(message: string): { score: number; flags: string[] } {
  const flags: string[] = [];
  let score = 0;

  // SEO/marketing solicitations — the #1 spam category for any business site.
  const seoPatterns: RegExp[] = [
    /\b(seo|search engine optimization)\b/i,
    /\b(drop.{0,10}traffic|traffic.{0,10}drop)\b/i,
    /\b(website.{0,10}(traffic|performance|errors?|issues?|ranking))\b/i,
    /\b(improve.{0,10}(traffic|ranking|seo|performance))\b/i,
    /\b(backlink|link.?building|guest.?post)\b/i,
    /\b(keyword.{0,10}ranking|organic.{0,10}traffic)\b/i,
    /\b(digital.?marketing|marketing.?agency|marketing.?services)\b/i,
    /\b(web.?design.?services|redesign.{0,10}website)\b/i,
    /\b(google.{0,10}(penalty|algorithm|ranking))\b/i,
    /\b(domain.?authority|page.?authority)\b/i,
    /\b(lead.?generation|social.?media.?marketing)\b/i,
    /\b(ppc|pay.?per.?click|google.?ads.?management)\b/i,
  ];
  let seoHits = 0;
  for (const p of seoPatterns) if (p.test(message)) seoHits++;
  if (seoHits >= 3) { score += 60; flags.push(`seo_pitch:${seoHits}`); }
  else if (seoHits >= 1) { score += 25 * seoHits; flags.push(`seo_keywords:${seoHits}`); }

  // Generic solicitation phrases.
  const spamPhrases: RegExp[] = [
    /\b(i.?d be happy to|i would be happy to|i can help you)\b/i,
    /\b(send you.{0,20}(report|audit|analysis|errors|solutions))\b/i,
    /\b(free.{0,10}(audit|consultation|quote|analysis|report))\b/i,
    /\b(reach(ing)? out|touching base)\b/i,
    /\b(interested in (our|my) services)\b/i,
    /\b(limited.?time.?offer|act.?now|don.?t miss)\b/i,
    /\b(unsubscribe|opt.?out|remove.{0,5}list)\b/i,
    /\b(crypto|bitcoin|investment.?opportunity)\b/i,
    /\b(casino|lottery|prize|winner|congratulations)\b/i,
  ];
  for (const p of spamPhrases) if (p.test(message)) { score += 15; flags.push("spam_phrase"); }

  // Links in short messages — classic spam.
  const urlCount = (message.match(/https?:\/\//g) ?? []).length;
  if (urlCount > 0) { score += 15 * urlCount; flags.push(`urls:${urlCount}`); }

  // Unusually long messages for a contact form.
  if (message.length > 1500) { score += 10; flags.push("long_message"); }

  return { score: Math.min(score, 100), flags };
}

// ─── Phone scoring ───────────────────────────────────────
// US-oriented. Override in a fork if you target other regions.
function scorePhone(digits: string): { score: number; flags: string[] } {
  const flags: string[] = [];
  let score = 0;
  if (!digits) return { score: 0, flags: [] };

  if (digits.length < 10 || digits.length > 11) {
    score += 20; flags.push("phone_bad_length");
  }
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (local.length === 10) {
    const area = local.slice(0, 3);
    if (/^[01]/.test(area)) { score += 30; flags.push("phone_invalid_area"); }
    if (/^(\d)\1{2}$/.test(area)) { score += 25; flags.push("phone_suspicious_area"); }
    if (/^(\d)\1{9}$/.test(local)) { score += 40; flags.push("phone_all_same"); }
    if (local === "1234567890" || local === "0987654321") {
      score += 40; flags.push("phone_sequential");
    }
  }
  return { score: Math.min(score, 100), flags };
}

// ─── Zip scoring ─────────────────────────────────────────
function scoreZip(zip: string): { score: number; flags: string[] } {
  const flags: string[] = [];
  let score = 0;
  if (!zip) return { score: 0, flags: [] };
  const d = zip.replace(/\D/g, "").slice(0, 5);
  if (/^(\d)\1{4}$/.test(d)) { score += 15; flags.push(`zip_repeating:${d}`); }
  if (d === "00000" || d === "99999") { score += 25; flags.push("zip_invalid"); }
  return { score: Math.min(score, 100), flags };
}

// ─── Email scoring ───────────────────────────────────────
function scoreEmail(email: string): { score: number; flags: string[] } {
  const flags: string[] = [];
  let score = 0;
  if (!email) return { score: 0, flags: [] };
  const lower = email.toLowerCase();
  if (/seo|marketing|webexpert|webdesign|rankboost|trafficpro/i.test(lower)) {
    score += 20; flags.push("email_spam_keyword");
  }
  const disposable = new Set([
    "mailinator.com", "guerrillamail.com", "tempmail.com", "throwaway.email",
    "yopmail.com", "sharklasers.com", "guerrillamailblock.com", "grr.la",
    "dispostable.com", "maildrop.cc", "10minutemail.com", "trashmail.com",
  ]);
  const domain = lower.split("@")[1] ?? "";
  if (disposable.has(domain)) { score += 30; flags.push("disposable_email"); }
  return { score: Math.min(score, 100), flags };
}

// ─── Behavioral scoring ──────────────────────────────────
// Takes supa-shield's signals snake_case shape and scores suspicious patterns.
type Signals = {
  elapsed_ms?: number;
  mouse?: number;
  keys?: number;
  touch?: number;
  scrolls?: number;
  typed_chars?: number;
  paste_count?: number;
  focus_changes?: number;
};

function scoreSignals(s: Signals): { score: number; flags: string[] } {
  const flags: string[] = [];
  let score = 0;

  const total = (s.mouse ?? 0) + (s.keys ?? 0) + (s.touch ?? 0);
  if (total === 0) { score += 30; flags.push("zero_interaction"); }
  if ((s.elapsed_ms ?? 0) > 10000 && total < 3) { score += 15; flags.push("low_interaction"); }
  if ((s.keys ?? 0) === 0 && (s.typed_chars ?? 0) === 0) { score += 20; flags.push("no_typing"); }
  if ((s.paste_count ?? 0) > 3 && (s.typed_chars ?? 0) < 5) {
    score += 20; flags.push("paste_heavy");
  }
  if ((s.focus_changes ?? 0) < 2) { score += 15; flags.push("no_field_focus"); }
  if ((s.elapsed_ms ?? 0) < 5000) { score += 10; flags.push("fast_fill"); }

  return { score: Math.min(score, 100), flags };
}

// ─── Attribution as a weak signal ────────────────────────
// Real users who came from an ad or a specific referrer usually have UTMs.
// Attribution-free direct POSTs are slightly more bot-leaning, but this is
// a very weak signal — it shouldn't be decisive on its own.
function scoreAttribution(attr: Record<string, unknown> | undefined):
  { score: number; flags: string[] } {
  const flags: string[] = [];
  if (!attr) { return { score: 5, flags: ["no_attribution"] }; }

  const hasAny = Boolean(
    attr.utm_source || attr.utm_medium || attr.utm_campaign ||
    attr.gclid || attr.fbclid || attr.msclkid || attr.ttclid || attr.li_fat_id ||
    attr.first_landing_url || attr.referrer
  );
  if (!hasAny) { return { score: 5, flags: ["empty_attribution"] }; }
  return { score: 0, flags: [] };
}

// ─── Main handler ────────────────────────────────────────
serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(req) });
  if (req.method !== "POST")
    return new Response("method", { status: 405, headers: corsHeaders(req) });

  try {
    const body = await req.json() as {
      js_token?: string;
      signals?: Signals;
      form_data?: Record<string, unknown>;
      attribution?: Record<string, unknown>;
    };

    const allFlags: string[] = [];
    let totalScore = 0;

    // ── Hard checks: UA heuristic ──
    const ua = req.headers.get("user-agent") ?? "";
    if (/bot|spider|crawler|httpclient|wget|curl|python-requests|headlesschrome/i.test(ua)) {
      allFlags.push("bad_ua");
      totalScore += 50;
    }

    // ── JS token ──
    // Missing token = not a real browser running supa-shield.
    if (!body.js_token) { totalScore += 20; allFlags.push("no_js_token"); }

    // ── Signals ──
    if (body.signals) {
      const s = scoreSignals(body.signals);
      totalScore += s.score;
      allFlags.push(...s.flags);
    }

    // ── Content heuristics via heuristic field extraction ──
    const hints = extractHints(body.form_data ?? {});
    if (hints.message) {
      const cs = scoreContent(hints.message);
      totalScore += cs.score; allFlags.push(...cs.flags);
    }
    if (hints.phone) {
      const ps = scorePhone(hints.phone);
      totalScore += ps.score; allFlags.push(...ps.flags);
    }
    if (hints.zip) {
      const zs = scoreZip(hints.zip);
      totalScore += zs.score; allFlags.push(...zs.flags);
    }
    if (hints.email) {
      const es = scoreEmail(hints.email);
      totalScore += es.score; allFlags.push(...es.flags);
    }

    // ── Attribution (soft signal) ──
    const as = scoreAttribution(body.attribution);
    totalScore += as.score; allFlags.push(...as.flags);

    // ── Decision ──
    const blocked = totalScore >= BLOCK_THRESHOLD;
    if (blocked) {
      console.log(`[preflight] REJECTED score=${totalScore} flags=[${allFlags.join(",")}]`);
      return json(req, { ok: false, reason: "validation" });
    }
    if (VERBOSE) {
      console.log(`[preflight] PASSED score=${totalScore} flags=[${allFlags.join(",")}]`);
    }

    // ── Issue signed token (2-minute TTL) ──
    const exp = Date.now() + 2 * 60_000;
    const nonce = crypto.getRandomValues(new Uint32Array(2)).join("-");
    const payload = `${exp}.${nonce}`;
    const sig = await sign(payload);
    return json(req, { ok: true, token: `${payload}.${sig}` });
  } catch (err) {
    console.error("[preflight] error:", err);
    // Fail closed on server errors — safer to reject than to issue an
    // unverified token if our own logic crashed.
    return json(req, { ok: false, reason: "error" });
  }
});

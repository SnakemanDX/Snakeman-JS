# preflight — reference edge function for supa-shield

Server-side scoring gate for `supa-shield`. Clients call this endpoint after passing their local honeypot + time-gate + interaction fingerprint checks. This function scores the submission across content, phone, email, zip, behavioral signals, and attribution, and issues an HMAC-signed token on pass.

The token is short-lived (2 min TTL) and tied to a nonce, so it can't be replayed or forged without the signing secret.

---

## Contract

**Endpoint:** `POST /functions/v1/preflight`

**Request body (sent by supa-shield.js):**

```json
{
  "js_token": "abc.xyz",
  "signals": {
    "elapsed_ms": 12345,
    "mouse": 48,
    "keys": 32,
    "touch": 0,
    "scrolls": 4,
    "typed_chars": 64,
    "paste_count": 0,
    "focus_changes": 3
  },
  "form_data": {
    "email": "jane@example.com",
    "phone": "5555551234",
    "message": "I'd like a quote on a pivot door."
  },
  "attribution": {
    "utm_source": "google",
    "utm_medium": "cpc",
    "gclid": "…",
    "first_landing_url": "https://your-site.com/"
  }
}
```

**Response on pass:**

```json
{ "ok": true, "token": "<exp>.<nonce>.<hmac-sig>" }
```

**Response on block:**

```json
{ "ok": false, "reason": "validation" }
```

The rejection reason is always the generic string `"validation"`. Detailed signal breakdowns are logged server-side (and visible in Supabase Dashboard → Functions → Logs) — never sent back to the client. That way bots can't iterate on specific signals to evade.

---

## Scoring model

Each signal family contributes to a total score (0–100+). A score ≥ `BLOCK_THRESHOLD` (default 50) rejects.

| Family | What's scored | Max contribution |
|---|---|---|
| User-Agent | Known bot/crawler/http-client patterns | +50 |
| JS Token | Missing token means not a real browser running supa-shield | +20 |
| Behavioral signals | Zero interaction, low interaction, no typing, paste-heavy, no field focus, fast submit | ~95 cumulative |
| Message content | SEO pitches (12 patterns, up to +60), generic solicitation phrases, URL counts, unusually long messages | ~100 capped |
| Phone | Invalid length, invalid area code, repeating digits, known-unassigned codes, sequential | ~100 capped |
| Email | SEO/marketing keywords, disposable domains | ~50 |
| Zip | Repeating or invalid zips | ~40 |
| Attribution | Missing or empty attribution data is weakly suspicious | +5 |

Message-field detection is heuristic: it matches common names (`message`, `comment`, `description`, `inquiry`, etc.) and falls back to the longest string value in the payload if no named field is found. Same for `email`, `phone`, `zip`. That means the function works without the caller having to tell it which field is which.

---

## Deploy

Requires the Supabase CLI.

```bash
# One-time
npm install -g supabase
supabase login

# From any directory linked to your Supabase project
supabase functions deploy preflight
```

Copy `index.ts` into your project's `supabase/functions/preflight/` directory first, or use `supabase functions new preflight` and replace the generated file.

### Required environment variable

```bash
supabase secrets set PREFLIGHT_SECRET="$(openssl rand -hex 32)"
```

Any long random string works — 32+ bytes of hex is a safe default. Keep it secret; never commit it.

### Optional environment variables

```bash
# Restrict which origins can call the function. Default "*" (open).
# Single origin:
supabase secrets set ALLOWED_ORIGIN="https://your-site.com"

# Or a comma-separated list:
supabase secrets set ALLOWED_ORIGIN="https://your-site.com,https://staging.your-site.com"

# Reject threshold. Score ≥ this number blocks. Default 50.
supabase secrets set BLOCK_THRESHOLD="50"

# Log every decision (including passes) instead of only rejections.
supabase secrets set VERBOSE="1"
```

---

## Client wiring (quick reference)

From your Webflow site or any HTML page with `supa-shield.iife.min.js` loaded:

```html
<form data-supa-shield
      data-supa-shield-preflight="https://YOUR-PROJECT.supabase.co/functions/v1/preflight"
      data-supa-shield-token-field="ursa_token"
      data-supa-shield-min-ms="3000">
  <input name="email" type="email" required>
  <input name="phone" type="tel">
  <textarea name="message" required></textarea>
  <button type="submit">Send</button>
</form>
```

The client auto-injects the honeypot, the interaction fingerprinting, and the hidden `ursa_token` field. On submit, it POSTs the payload shape above to your preflight URL. On pass, it drops the returned token into the hidden field and re-submits the form natively. On block, it raises a `supa:gate-blocked` event and (optionally) shows a fake-success state to prevent bots from iterating.

See the main supa-bind `examples/shield.html` for a fully-mocked end-to-end demo.

---

## Token verification (if you want to enforce it downstream)

If you're also ingesting form submissions via a second edge function or backend endpoint, you can verify the `ursa_token` before accepting the submission. Sketch:

```ts
async function verifyToken(token: string, secret: string): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [exp, nonce, sig] = parts;
  if (Date.now() > parseInt(exp, 10)) return false; // expired

  // Re-sign the payload and compare.
  const key = new TextEncoder().encode(secret);
  const data = new TextEncoder().encode(`${exp}.${nonce}`);
  const cryptoKey = await crypto.subtle.importKey(
    "raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const expectedBytes = await crypto.subtle.sign("HMAC", cryptoKey, data);
  const expected = btoa(String.fromCharCode(...new Uint8Array(expectedBytes)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return expected === sig;
}
```

This lets you run the preflight gate at form-submit time AND at form-receive time, with the token acting as the trust bridge.

---

## Customization

This function is a **reference implementation**, not a black box. Fork it for your project:

- The SEO-pitch pattern library is tuned to what most small business sites receive. Add patterns you actually see in your own form log.
- Phone scoring is US-oriented. If you target other regions, swap the area-code checks.
- Attribution scoring is deliberately lenient (+5 for missing). Tune up if your site always runs paid traffic.
- `BLOCK_THRESHOLD = 50` is conservative. Some operators run at 40 (more aggressive) or 65 (more permissive) depending on their spam volume.

Every time you get a false-positive rejection, check the logs for the specific flags and adjust the scoring weights. The function is intentionally small (~400 lines) so this is a quick edit.

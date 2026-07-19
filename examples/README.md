# supa-bind examples

Three pages exercising the modules that ship today.

| File | What it demonstrates |
|---|---|
| `list.html`        | `data-supa-list` with all three sources (edge / supabase-table / webflow), custom formatter, lifecycle events, programmatic reload — fully mocked, runs without a backend |
| `form.html`        | `data-supa-form` paired with `data-supa-list`. Edge contact form composing with validate + time-gate; Webflow create form auto-wrapping `fieldData` and reloading the list on success; PATCH edit via `data-supa-id`. Fully mocked. |
| `shield.html`      | Three-module composition: `data-supa-form` + `data-supa-shield` + `data-supa-attribution`. Server preflight is mocked and rejects SEO-spam content. Buttons demonstrate honeypot trigger, time-gate trigger, attribution capture, and clean submission. Fully mocked. |
| `validation.html`  | `data-supa-validate` (Constraint Validation API + accessible error rendering, live mode, async custom validator) |
| `auth-gate.html`   | `data-supa-auth` and `data-supa-role` (visibility by signed-in state and role membership) |
| `time-gate.html`   | `data-supa-time-gate` + honeypot (cheap bot protection) |

To run:

```bash
cd supa-bind
npm install
npm run build
# open examples/validation.html in a browser
```

Each example loads `../dist/supa-bind.iife.min.js` so you'll need to build first.

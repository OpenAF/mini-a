# Signed goal handoff (`POST /handoff`)

The handoff lets a trusted page on another origin open mini-a web in a **new tab** with a goal **pre-filled but not submitted**. oJob-common's `oJobSearch` "Continue in chat" button is one such page. The embed bridge ([WEB-EMBED.md](WEB-EMBED.md)) can't be used for this: it only accepts prompts from a same-origin parent iframe.

## Enable

```bash
mini-a-web.sh onport=8888 \
  webhandoffsecret="$HANDOFF_SECRET" \
  webhandofforigins=https://search.example
```

The equivalent array arguments are `webhandofforigins='["https://search.example"]'`
in JSON and `webhandofforigins="['https://search.example']"` in SLON. For
multiple origins, use a comma-separated list or a SLON array.

| Argument | Default | Description |
|---|---|---|
| `webhandoffsecret` | unset (disabled) | Shared HMAC-SHA256 secret, at least 16 characters. When unset, `/handoff` returns 404. |
| `webhandofforigins` | — | Exact `http(s)://host[:port]` origins allowed to post. Accepts a comma-separated list, a SLON array or a single-entry JSON array. Required. |
| `webhandoffttl` | `300` | Maximum age of a signed request in seconds (30–3600). |

## Protocol

The trusted page renders a form, usually with `target="_blank" rel="noopener"`, that POSTs `application/x-www-form-urlencoded` data to `<mini-a>/handoff`:

| Field | Value |
|---|---|
| `prompt` | Goal text, up to 8000 characters (or `maxpromptchars` if lower) |
| `ts` | Unix epoch seconds |
| `nonce` | 16–64 lowercase hex characters, random per request |
| `sig` | `hex(HMAC-SHA256(secret, "mini-a-handoff|" + ts + "|" + nonce + "|" + prompt))` |

mini-a accepts the request only if all of these hold:
- The `Origin` header is in `webhandofforigins`. A `Referer` origin is accepted only when `Origin` is missing.
- The signature matches, compared in constant time.
- `ts` is no older than `webhandoffttl` and no more than 30 s in the future.
- The nonce has not been used before. Nonces are tracked per process.
- The prompt is not blank and within the size limit.

Any failure returns `403 Handoff rejected`, and the reason is logged on the server.

On success, mini-a replies with a small page that cannot be framed and is not cached. That page stores the goal in the tab's `sessionStorage` (`mini_a_handoff_draft`) and redirects to `./`. The UI reads the draft once and removes it. It puts the draft in the prompt box only when the conversation is fresh, idle, not embedded and not resuming a `?uuid=`. **The goal is never submitted automatically and never appears in a URL.**

### Example: signing in OpenAF

```js
var ts = String(Math.floor(now() / 1000)), nonce = "<random hex>"
var mac = javax.crypto.Mac.getInstance("HmacSHA256")
mac.init(new javax.crypto.spec.SecretKeySpec(new java.lang.String(secret).getBytes("UTF-8"), "HmacSHA256"))
var sig = /* hex of */ mac.doFinal(new java.lang.String("mini-a-handoff|" + ts + "|" + nonce + "|" + prompt).getBytes("UTF-8"))
```

`oJobSearch` does this for you: set its `minia: { url, secret }`.

## Notes

- **Signing stays on the server.** The secret must stay server-side. Sign each form when the page is rendered, and refresh the fields before `webhandoffttl` runs out; oJobSearch does this every `ttl/2`.
- **webtoken.** If `webtoken` is set, the user still has to authenticate in mini-a, for example by already holding the token in that tab. The handoff never carries the web token.
- **Draft only.** A valid handoff can only fill the input box. The user reviews the goal and submits it.

Tests: `oaf -f tests/webHandoff.js`.

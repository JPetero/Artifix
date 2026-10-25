# Higgsfield REST API: engineering reference for `lib/higgsfield/`

Verified 2026-10-24 against the docs.higgsfield.ai snapshot in `_reference/hf-docs/` (every non-model page, `openapi.json`, `llms.txt`), the TypeScript SDK (`_reference/higgsfield-js`, package `@higgsfield/client` 0.2.6, `src/v2/**` and `src/*.ts`), the Python SDK (`_reference/higgsfield-client`, `higgsfield-client` 0.1.0) and the Studio template (`_reference/app-templates`).

**How to use this document.** Every statement here is labeled in one of these ways:

- **Docs:** a documented fact, with its docs URL.
- **SDK** or **Template:** what the reference code does. This is evidence, not a contract.
- **Observed:** a live, read-only check we ran, with its date. Evidence, not a contract.
- **Artifix decision:** a default we chose. These are marked as ours, never as Higgsfield behaviour.

Where the docs are silent, the text says **not documented**. Model endpoint paths, parameters, enums and limits are out of scope here. They come from `docs/higgsfield-model-schemas.json` and the per-model docs pages.

**Lead review (2026-10-25).** The Higgsfield facts in this file stand. Some **Artifix decision** lines are superseded by `docs/decisions.md` §13:
- Env names follow the brief (13.3). The examples' `HF_API_KEY_ID` / `HF_API_KEY_SECRET` become `HF_CREDENTIALS=id:secret`. The Standard Webhooks secret is `HF_WEBHOOK_SIGNING_SECRET`; `HF_WEBHOOK_SECRET` is our own URL-token HMAC secret. `APP_PUBLIC_URL` becomes `HF_WEBHOOK_BASE_URL`.
- The webhook URL is `?gid=…&t=…`, and the handler always re-fetches the status (13.4).
- The browser polls `GET /api/generations/status`, not a server action (13.5).
- Prices come from the brief's pure `priceFor`, seeded from the public console price list, with `/estimate` as a submit-time guard (13.13).

**Source priority (Docs, https://docs.higgsfield.ai/docs/llms.txt):**

- The selected model's documentation is authoritative for its endpoint and its request schema.
- The shared pages are authoritative for authentication, polling, webhooks and errors.
- `openapi.json` is "supplementary reference, not the authoritative model catalog". It contains only six model paths plus the shared `/requests/*` operations. It does not list `/files/generate-upload-url`, `/estimate/*` or `/models/usage`.

---

## 0. Quick reference

| Item | Value | Source |
| - | - | - |
| Base URL | `https://api.higgsfield.ai` | https://docs.higgsfield.ai/docs/how-to/introduction |
| Auth header | `Authorization: Key {key_id}:{key_secret}` (not Bearer) | https://docs.higgsfield.ai/docs/authentication |
| Submit | `POST {BASE}/{model-path}` with a JSON body | https://docs.higgsfield.ai/docs/concepts/requests |
| Status | `GET {BASE}/requests/{request_id}/status` | https://docs.higgsfield.ai/docs/api-reference/requests/get-request-status |
| Cancel | `POST {BASE}/requests/{request_id}/cancel` returns `202` with an empty body, or `400` once started | https://docs.higgsfield.ai/docs/api-reference/requests/cancel-a-queued-request; https://docs.higgsfield.ai/docs/concepts/requests#cancel-a-request |
| Delete data | `DELETE {BASE}/requests/{request_id}` returns `200 {"request_id","status":"deleted"}` | https://docs.higgsfield.ai/docs/api-reference/requests/delete-request-data |
| Upload | `POST {BASE}/files/generate-upload-url {"content_type"}`, then `PUT upload_url` with the returned `upload_headers` | https://docs.higgsfield.ai/docs/concepts/file-uploads |
| Estimate | `POST {BASE}/estimate/{model-path}` with the same body, returns `{"usd":"0.094"}` | https://docs.higgsfield.ai/docs/concepts/billing-and-retention |
| Usage analytics | `GET {BASE}/models/usage` (not a billing record) | https://docs.higgsfield.ai/docs/enterprise/usage-and-billing |
| Webhook | `?hf_webhook=<url-encoded https URL>` on the submit call | https://docs.higgsfield.ai/docs/how-to/webhooks |
| Webhook signing | Standard Webhooks: HMAC-SHA256, `webhook-id`, `webhook-timestamp`, `webhook-signature`, `whsec_` secret | https://docs.higgsfield.ai/docs/how-to/webhooks#verify-signatures |
| Idempotency | `Idempotency-Key` header (1 to 255 visible ASCII characters, no whitespace), generation submits only | https://docs.higgsfield.ai/docs/concepts/idempotency |
| Retention | Request data kept 7 days after the request finishes. `Hf-Expires-After` (3600 seconds up to the account retention) shortens it | https://docs.higgsfield.ai/docs/enterprise/data-retention |
| Statuses | `queued`, `in_progress`, `completed`, `failed`, `nsfw`, `canceled` | https://docs.higgsfield.ai/docs/concepts/requests |
| Free outcomes | `failed`, `nsfw`, a canceled queued request, a queue-full `429`, an idempotent replay | https://docs.higgsfield.ai/docs/concepts/billing-and-retention; https://docs.higgsfield.ai/docs/concepts/rate-limits#when-the-queue-is-full; https://docs.higgsfield.ai/docs/concepts/idempotency |

---

## 1. Base URL and hosts

- **Docs:** the base URL is `https://api.higgsfield.ai`.
  - https://docs.higgsfield.ai/docs/how-to/introduction
  - https://docs.higgsfield.ai/docs/api-reference/overview
  - https://docs.higgsfield.ai/docs/help/faq
  - `openapi.json` `servers[0].url`
- **Docs:** every one of the 84 documented model workflows uses `api.higgsfield.ai` (`docs/higgsfield-model-schemas.json`, field `endpointUrl`).
- **Docs:** submit responses return absolute `status_url` and `cancel_url`. Use the URLs from the response instead of constructing them manually (https://docs.higgsfield.ai/docs/concepts/requests).
- **Template:** `_reference/app-templates/.env.example` sets `HF_API_BASE_URL=https://api.higgsfield.ai`. `registry.json` and the README say the same. Nothing in the template or the docs uses `platform.higgsfield.ai`.
- **Docs:** credentials are managed in Higgsfield Console at https://console.higgsfield.ai (https://docs.higgsfield.ai/docs/authentication). The template's key dialog links to `https://open.higgsfield.ai/api-keys` instead (`components/studio/key-dialog.tsx`).
- **Observed (2026-10-24, HEAD request):** `https://console.higgsfield.ai` answers `301 Moved Permanently` with `Location: https://open.higgsfield.ai/`, so both hosts are the same Console. The docs FAQ also links `open.higgsfield.ai/contact-sales` (https://docs.higgsfield.ai/docs/help/faq). See Open question 15.
- **Docs:** the status page is https://status.higgsfield.ai. It covers the Console, the Models API and webhook delivery (https://docs.higgsfield.ai/docs/enterprise/reliability-and-support).

**Artifix decision:** read `HF_API_BASE_URL` on the server only, defaulting to `https://api.higgsfield.ai`. Store `request_id`, `status_url` and `cancel_url` from the submit response and use the stored URLs.

---

## 2. Authentication

Docs: https://docs.higgsfield.ai/docs/authentication and https://docs.higgsfield.ai/docs/api-reference/headers

```http
Authorization: Key YOUR_KEY_ID:YOUR_KEY_SECRET
```

- Each credential is a key ID plus a secret. The docs' examples use the environment variables `HF_API_KEY_ID` and `HF_API_KEY_SECRET`.
- The legacy headers `hf-api-key` and `hf-secret` are still accepted. New integrations should use `Authorization`.
- The FAQ says: "Do not use a Bearer token" (https://docs.higgsfield.ai/docs/help/faq).
- Server-side only. Never call the API from browser or mobile code. Never put credentials in URLs, logs or screenshots. Use separate keys for development and production.
- **Missing, malformed or invalid credentials** return `401` with `{"detail": "Invalid credentials"}`.
- **An expired key** returns `403` (https://docs.higgsfield.ai/docs/enterprise/access-control):

  ```json
  { "code": "api_key_expired", "detail": "This API key has expired.", "expires_at": "2026-09-21T12:00:00Z" }
  ```

- **A disabled key** returns `403` with `code: "api_key_disabled"`.
- Both of these `403` responses carry `Cache-Control: no-store` (https://docs.higgsfield.ai/docs/api-reference/headers).
- **Model access** is separate from authentication. A model unavailable to the account can return `404`, `423` or `503` depending on its operational state.
- **Key lifecycle:** keys can have an expiration date, tags and a last-used time, and can be disabled or deleted. Rotate by creating a new key, deploying it, then deleting the old one. In an organization only admins manage keys (https://docs.higgsfield.ai/docs/enterprise/access-control).
- **SDK:** both the v2 TypeScript client and the Python client send `Authorization: Key …`. The v1 TypeScript client (`src/client.ts`, lines 31–32) still sends the legacy `hf-api-key` and `hf-secret` headers.

**Artifix decision:**

- Store `HF_API_KEY_ID` and `HF_API_KEY_SECRET` in encrypted server environment variables. Build the header once in `lib/higgsfield/client.ts`.
- Map `401` and the `403` key errors to an operator alert ("platform credentials broken"). Never surface them to end users as their own fault.

---

## 3. Headers and query parameters

Docs: https://docs.higgsfield.ai/docs/api-reference/headers

### Request headers

| Header | Required | Applies to | Notes |
| - | - | - | - |
| `Authorization` | Yes | All endpoints | `Key <key-id>:<key-secret>` |
| `Content-Type` | When there is a body | Requests with a JSON body | `application/json` |
| `Idempotency-Key` | No | Generation submits only | 1 to 255 visible ASCII characters. A UUID is recommended. See §15. |
| `Hf-Expires-After` | No | Generation submits only | Seconds to keep the request's data after it finishes, from `3600` up to the account retention. It can only shorten retention. Out-of-range values return `422`. See §17. |

### Query parameters

| Parameter | Applies to | Notes |
| - | - | - |
| `hf_webhook` | Generation submits | A URL-encoded HTTPS endpoint. See §10. |

### Response headers

| Header | When | Notes |
| - | - | - |
| `X-Correlation-ID` | Every response | Record it with the `request_id`. Support asks for both. |
| `Retry-After` | `429` responses | Seconds to wait. |
| `Cache-Control: no-store` | `403` for a disabled or expired API key | Do not cache. |

### Webhook delivery headers

| Header | Notes |
| - | - |
| `webhook-id` | Stable across retries of one event. Use it to deduplicate. |
| `webhook-timestamp` | Unix seconds at signing time. |
| `webhook-signature` | Space-separated `v1,<base64>` entries. |
| `X-Webhook-Secret-Key` | Legacy. Only for integrations that passed a secret in the request body. It will be retired. |

---

## 4. Submit a generation

Docs:

- https://docs.higgsfield.ai/docs/index
- https://docs.higgsfield.ai/docs/quickstart
- https://docs.higgsfield.ai/docs/concepts/requests
- The per-model pages, for each path and body

This curl combines the documented webhook, idempotency and retention examples into one call (https://docs.higgsfield.ai/docs/how-to/webhooks, https://docs.higgsfield.ai/docs/concepts/idempotency, https://docs.higgsfield.ai/docs/enterprise/data-retention). No single docs page shows all four options together.

```bash
curl --request POST \
  --url "https://api.higgsfield.ai/higgsfield-ai/soul/v2/standard?hf_webhook=https%3A%2F%2Fexample.com%2Fwebhooks%2Fhiggsfield" \
  --header "Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: ${IDEMPOTENCY_KEY}" \
  --header "Hf-Expires-After: 3600" \
  --data '{"prompt": "Editorial portrait in soft daylight"}'
```

### Body

The body is the model's JSON input sent directly, not wrapped in `params`. Its schema comes from the model page and `docs/higgsfield-model-schemas.json`. **SDK:** the v2 `subscribe()` posts `{...input}` (`src/v2/client.ts` line 266). The deprecated v1 client wrapped the input in `{params, webhook}`.

### Response

The success status is `200` according to `openapi.json`. The prose pages do not state a status code.

```json
{
  "status": "queued",
  "request_id": "d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff",
  "status_url": "https://api.higgsfield.ai/requests/d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff/status",
  "cancel_url": "https://api.higgsfield.ai/requests/d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff/cancel",
  "expires_after": 604800
}
```

- `expires_after` is the number of seconds the request's data is kept after it finishes. It echoes `Hf-Expires-After` when that header was sent (https://docs.higgsfield.ai/docs/enterprise/data-retention). The per-model "Accepted" examples omit this field, so treat it as optional.
- `request_id` is a UUID (`openapi.json` `format: uuid`). It is the stable identifier for polling, cancellation, webhook deduplication and support. Store it as soon as the request is accepted.
- **Above the concurrency limit the request is still accepted** and returns `queued` (§16).
- **An idempotent replay** returns the original `request_id`. The receipt can say `"queued"` even if the request has already finished, so read `status_url` for the real state (§15).

### Submit errors

See §13.

| Status | Meaning |
| - | - |
| `400` | Invalid parameters |
| `401` | Bad credentials |
| `403` | Insufficient balance, or an expired or disabled key |
| `404` | Model not found for this account |
| `422` | Validation failure, an idempotency mismatch, or a bad `Hf-Expires-After` |
| `423` | Model blocked |
| `429` | `account_queue_full` |
| `500` | Server error |
| `503` | Model disabled, or `admission_control_unavailable` |

A webhook URL that is not HTTPS, does not resolve only to public IPs, or contains credentials is "rejected when the request is submitted" (https://docs.higgsfield.ai/docs/enterprise/webhook-security). The status code for that rejection is **not documented**.

### Endpoints that do not follow this shape

- **Batch outputs (Ads Studio)** (https://docs.higgsfield.ai/docs/models/ads-studio/generate):
  - One `request_id` covers the whole batch.
  - The completed status carries `images: [{index, url}]` plus an `errors: []` array for unsuccessful slots.
  - Process every image, not only `images[0]`.
  - Pricing is reconciled to actual usage on completion.
- **Soul ID training** (https://docs.higgsfield.ai/docs/models/soul-id/create-character):
  - `POST /v1/custom-references` with `{name, input_images:[{type:"image_url", image_url}], model_version}`.
  - Returns a character object with `id`, `name`, `model_version`, `status`, `thumbnail_url`, `created_at`, `in_progress_at` and `fail_reason`. There is **no `request_id`**.
  - Poll `GET /v1/custom-references/{id}`. States are `not_ready`, `queued`, `in_progress`, `completed` and `failed`.
  - When too many references are training at once it returns `429` with `Retry-After`, and nothing is charged.
  - This is not covered by the `/requests/*` lifecycle.
- **Helper GET endpoints** documented on model pages. They take the same auth and are not generations:

  | Endpoint | Model page |
  | - | - |
  | `/v1/text2image/soul-styles` | https://docs.higgsfield.ai/docs/models/soul-standard/generate |
  | `/v1/text2image/soul-styles/v2` | https://docs.higgsfield.ai/docs/models/soul-2/generate |
  | `/marketing-studio/image/presets` | https://docs.higgsfield.ai/docs/models/marketing-studio-image/generate-and-edit |
  | `/models/higgsfield/genjutsu/restyle/v1.0/presets` | https://docs.higgsfield.ai/docs/models/genjutsu/restyle |

  Their shapes belong to the model integration, not to this document.

---

## 5. Request lifecycle and statuses

Docs: https://docs.higgsfield.ai/docs/concepts/requests and the `openapi.json` `RequestStatus.status` enum.

| Status | Terminal | Meaning | Charged? |
| - | :-: | - | - |
| `queued` | No | Waiting to start. Can still be canceled. | Not yet. An amount may be reserved. |
| `in_progress` | No | Started. Can no longer be canceled. | Not yet |
| `completed` | Yes | Output URLs are available | Yes |
| `failed` | Yes | Generation failed. May include `error`. | No. Reserved amount refunded. |
| `nsfw` | Yes | Input or output rejected by moderation | No. Reserved amount refunded. |
| `canceled` | Yes | Canceled before processing started | No. Refunded. |

- Spelling: the value is `canceled`, with one "l". The Python SDK's class is named `Cancelled`, but its enum value is `canceled`.
- Timeouts: "Generation requests have model-specific timeout limits. If a request exceeds the timeout, it will be marked as failed and you will not be charged" (https://docs.higgsfield.ai/docs/help/faq). The per-model limits are **not documented**.
- The moderation policy varies by model (FAQ).
- **Artifix decision:** treat any status string outside the six as non-terminal, keep polling, and raise an alert.

---

## 6. Get request status

Docs:

- https://docs.higgsfield.ai/docs/api-reference/requests/get-request-status
- https://docs.higgsfield.ai/docs/concepts/requests
- https://docs.higgsfield.ai/docs/enterprise/data-retention
- `openapi.json` `#/components/schemas/RequestStatus`

`GET {status_url}`, which equals `GET https://api.higgsfield.ai/requests/{request_id}/status`.

| Code | Meaning |
| - | - |
| `200` | Current state, plus output when available |
| `401` | Bad credentials |
| `404` | The request does not exist or belongs to another account |

```json
{
  "status": "completed",
  "request_id": "d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff",
  "status_url": "https://api.higgsfield.ai/requests/d7e6c0f3-.../status",
  "cancel_url": "https://api.higgsfield.ai/requests/d7e6c0f3-.../cancel",
  "expires_at": "2026-10-31T12:05:12.481Z",
  "images": [ { "url": "https://cdn.example.com/image-1.jpg" }, { "url": "https://cdn.example.com/image-2.jpg" } ]
}
```

### Output fields by media type

| Media | Fields |
| - | - |
| Image | `images: [{url}]` |
| Video | `video: {url}` |
| Audio | `audio: {url}` and `audios: [{url}]` |

- Some video and 3D operations add `zip`, `mov`, `jsx`, `fbx` or `ply` artifacts. Their exact shape is **not documented**.
- Batch workflows (Ads Studio) add `images[].index` and `errors[]`.
- A failed request carries `error`, for example `"Generation failed"`.
- `expires_at` (ISO date-time) is present once the request has finished. After that time the files are deleted and the URLs stop working. The status endpoint keeps returning the request and its status.
- Schema contract from `openapi.json`: `status` and `request_id` are always present. Everything else is optional.
- `MediaOutput` is declared with only `url` and `additionalProperties: false`. The documented webhook payload adds `content_type` (https://docs.higgsfield.ai/docs/how-to/webhooks), and the documented Ads Studio status adds `index` (https://docs.higgsfield.ai/docs/models/ads-studio/generate). **Parse leniently.**

### Status type for `lib/higgsfield/types.ts`

The fields are docs-derived. Unknown keys are kept.

```ts
export type HfStatus = "queued" | "in_progress" | "completed" | "failed" | "nsfw" | "canceled";
export const HF_TERMINAL: ReadonlySet<HfStatus> = new Set(["completed", "failed", "nsfw", "canceled"]);

export interface HfMedia { url: string; content_type?: string; index?: number }

export interface HfSubmitReceipt {
  status: string;              // documented as "queued"; a replay receipt may say "queued" even when finished
  request_id: string;
  status_url: string;
  cancel_url: string;
  expires_after?: number;      // seconds; echoes Hf-Expires-After
}

export interface HfRequestStatus {
  status: HfStatus | (string & {}); // unknown values are non-terminal and raise an alert (§5)
  request_id: string;
  status_url?: string;
  cancel_url?: string;
  error?: string | null;
  expires_at?: string | null;  // present once finished
  images?: HfMedia[];
  video?: HfMedia;
  audio?: HfMedia;
  audios?: HfMedia[];
  errors?: unknown[];          // batch workflows (Ads Studio)
  [artifact: string]: unknown; // zip / mov / jsx / fbx / ply (shape not documented)
}
```

**Template:** `generation/platform.ts` `mapStatus` keeps only `images[].url`, `video.url` and `error`. It drops `audio`, `audios`, `expires_at` and the extra artifacts. Our client must not copy that limitation.

---

## 7. Polling

Docs: https://docs.higgsfield.ai/docs/concepts/polling

### Documented strategy

1. Start with a 2-second interval.
2. Increase it gradually, up to 10 seconds. The example multiplies by `1.5`.
3. Add random jitter when many workers poll. The example adds `uniform(0, 0.5)` seconds.
4. Stop on `completed`, `failed`, `nsfw` or `canceled`.
5. Set an application-level timeout suited to the model. The example uses a 30-second HTTP timeout for each status call.

### Retry decisions while polling

| Response | Action |
| - | - |
| `200` with a non-terminal status | Continue with backoff |
| `401` | Stop and fix the credentials |
| `404` | Stop and verify the request ID and account |
| `5xx` or a network failure | Retry the status request with exponential backoff |

- For long-running production workloads, use webhooks and keep polling as the recovery path.
- Rate limits on status polling are **not documented**. The docs say only "Keep polling traffic separate from generation submission concurrency" (https://docs.higgsfield.ai/docs/concepts/rate-limits).

### What the reference code does

- **SDK (TypeScript v2)** (`src/v2/client.ts` lines 186–223, `src/config.ts`):
  - Fixed `pollInterval` of 2000 ms.
  - `maxPollTime` of 300000 ms, so the SDK throws `TimeoutError` after 5 minutes.
  - Its terminal set is only `completed`, `nsfw` and `failed`. A `canceled` request is polled until timeout.
- **SDK (Python):** fixed 0.5-second delay (`DEFAULT_POLLING_DELAY`). Its done set includes `canceled`.
- **Template** (`generation/poll.ts`):
  - Fixed 4-second interval.
  - 10-minute default deadline per request (`POLL_DEADLINE_MS`). `lib/studio/use-runs.ts` passes `createdAt + 15 min` instead, and the deadline marks the run failed.
  - Status calls are batched in one server action.
  - Its terminal set includes `canceled`.

---

## 8. Cancel a queued request

Docs:

- https://docs.higgsfield.ai/docs/api-reference/requests/cancel-a-queued-request
- https://docs.higgsfield.ai/docs/concepts/requests#cancel-a-request
- https://docs.higgsfield.ai/docs/concepts/billing-and-retention

```bash
curl --request POST --url "https://api.higgsfield.ai/requests/${REQUEST_ID}/cancel" \
  --header "Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}"
```

| Code | Meaning |
| - | - |
| `202 Accepted` | Canceled. Empty body. |
| `400 Bad Request` | Processing already started. Body is `ErrorResponse`. |
| `401` | Bad credentials |
| `404` | The request does not exist or belongs to another account |

- Cancellation works only "while every job in the request remains queued".
- A successfully canceled queued request is refunded.
- Idempotency keys do not apply to cancel. Cancellation and the other non-submit calls "use their existing retry behavior" (https://docs.higgsfield.ai/docs/concepts/idempotency).
- The docs' curl sends no body. **Template:** `platform.ts` sends `{}` with `Content-Type: application/json`, and its comment says the status then turns `canceled`.
- No webhook is documented for `canceled` (§10). Our own cancel call, or polling, is the source of truth for that state.

---

## 9. Delete request data

Docs:

- https://docs.higgsfield.ai/docs/api-reference/requests/delete-request-data
- https://docs.higgsfield.ai/docs/enterprise/data-retention#delete-a-request-now

`DELETE https://api.higgsfield.ai/requests/{request_id}` returns:

```json
{ "request_id": "d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff", "status": "deleted" }
```

| Code | Meaning |
| - | - |
| `200` | Deleted. Repeating the call returns the same response, so it is idempotent. |
| `401` | Bad credentials |
| `404` | The request does not exist or belongs to another account |
| `409` | Still `queued` or `in_progress`. Cancel it or wait. |
| `503` | Temporarily unavailable. Retry later with backoff. |

### What is deleted and what is kept

| Deleted | Kept |
| - | - |
| Output files (images, videos, audio, other artifacts) | Request ID, model, status, timestamps |
| Input files Higgsfield stored for the request | Cost and billing records |
| Prompt and other request parameters | |
| Webhook URL and its secret | |

- No further webhook deliveries are made after deletion.

---

## 10. Webhooks: delivery

Docs:

- https://docs.higgsfield.ai/docs/how-to/webhooks
- https://docs.higgsfield.ai/docs/enterprise/webhook-security#endpoint-requirements

- **Enable** by passing `hf_webhook=<URL-encoded HTTPS URL>` as a query parameter on the generation submit. The URL counts toward the idempotency fingerprint (§15).
- **Trigger:** Higgsfield sends "one or more HTTP `POST` deliveries after the request reaches `completed`, `failed`, or `nsfw`". **`canceled` is not listed.**
- **Endpoint requirements:**
  - Publicly reachable over HTTPS.
  - Resolves only to public IP addresses.
  - No credentials in the URL.
  - Accepts a JSON body.
  - Responds within **10 seconds**.
  - Other URLs are rejected at submit time.
- **Acknowledge:** return any `2xx` after durably recording the event.
- **Retries:**
  - Network failures and `5xx` responses are retried "for up to two hours".
  - `4xx` responses are permanent and are not retried.
  - The retry schedule and intervals are **not documented**.
- **Duplicates are possible:**
  - Deduplicate by `webhook-id`.
  - For unsigned deliveries, deduplicate by `request_id` plus the terminal `status`.
  - Acknowledge valid duplicates with `2xx`.
  - Reject bodies that do not match the documented envelope.
- **Fallback:** if delivery fails permanently, use the status endpoint. No deliveries are made after a request's data is deleted. If retention is shorter than the retry window, keep polling.
- IP allowlists, `User-Agent`, and whether `X-Correlation-ID` appears on deliveries are all **not documented**.

### Envelope

All deliveries share the same top level:

```json
{
  "request_id": "9417a243-e457-4075-895b-b68f3cda5303",
  "status": "completed",
  "error": null,
  "expires_at": "2026-10-31T12:05:12.481Z",
  "payload": {
    "images": [ { "url": "https://cdn.example.com/generated-image.jpg", "content_type": "image/jpeg" } ]
  }
}
```

| Case | Shape |
| - | - |
| Video | `payload.video: {url, content_type}`. The docs' video example omits `expires_at`, so treat it as optional. |
| Audio | `payload.audio` |
| Extra artifacts | Some video and 3D operations can include `zip`, `mov`, `jsx`, `fbx` or `ply` |
| Failed | `{"status":"failed","error":"Generation failed","payload":null}` |
| NSFW | `{"status":"nsfw","error":null,"payload":null}` |

**Note the nesting difference.** Media sits under `payload` in webhooks, but at the top level in the status response. Normalize both into one internal shape.

```ts
export interface HfWebhookEnvelope {
  request_id: string;
  status: "completed" | "failed" | "nsfw";
  error: string | null;
  expires_at?: string;
  payload: { images?: HfMedia[]; video?: HfMedia; audio?: HfMedia; [artifact: string]: unknown } | null;
}
```

---

## 11. Webhooks: signature verification

Docs:

- https://docs.higgsfield.ai/docs/how-to/webhooks#verify-signatures
- https://docs.higgsfield.ai/docs/enterprise/webhook-security
- https://docs.higgsfield.ai/docs/enterprise/organizations

The build plan said the docs describe no signature. **That is no longer true.**

### Scheme

| Aspect | Documented value |
| - | - |
| Standard | [Standard Webhooks](https://www.standardwebhooks.com/) |
| Headers | `webhook-id` (stable across retries), `webhook-timestamp` (Unix seconds at signing), `webhook-signature` (space-separated `v1,<base64>` entries) |
| Algorithm | HMAC-SHA256, base64-encoded |
| Signed content | `{webhook-id}.{webhook-timestamp}.{raw body}`. Verify the **raw** body before parsing. Re-serialized JSON does not match. |
| Key | The secret starts with `whsec_`. Strip the prefix and base64-decode the rest to get the HMAC key. |
| Comparison | Constant-time, against each `v1,` entry. Accept if any entry matches. |
| Timestamp tolerance | Reject when `webhook-timestamp` is more than 5 minutes from current time |
| Secret source | Higgsfield Console, then **Settings**, then reveal the webhook signing secret |
| Secret creation | Created the first time it is revealed. **Until then, deliveries for the account are not signed.** |
| Secret scope | One secret per account (personal or organization), covering every API key and every request |
| Who can reveal or rotate | In an organization, only admins. Members can see only whether a secret exists. |
| Rotation | In Settings. The new secret takes effect immediately and the previous one keeps working for 24 hours. During that window `webhook-signature` carries one signature per secret. At most two secrets are valid at once. |
| Legacy | Integrations that pass a secret in the request body still receive it in `X-Webhook-Secret-Key`. That header will be retired, so use signatures. |
| Availability | **Every account.** The how-to page documents it for all integrations, and the security page says the secret belongs to "the account, personal or organization". The Enterprise section groups the controls, but "The Higgsfield API gives every account the same endpoints" (https://docs.higgsfield.ai/docs/enterprise/overview). |

### Library

Use `npm install standardwebhooks` (or `pip install standardwebhooks`). The library checks the signature and the 5-minute tolerance.

### Implementation sketch for a Next.js App Router route

This uses the documented library API. It is a sketch for our code, not something Higgsfield publishes.

```ts
// app/api/webhooks/higgsfield/route.ts
import { Webhook } from "standardwebhooks";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const raw = await req.text();                        // raw body, before any JSON.parse
  const headers = Object.fromEntries(req.headers);     // lower-cased: webhook-id, webhook-timestamp, webhook-signature
  let event: unknown;
  try {
    event = new Webhook(process.env.HF_WEBHOOK_SECRET!).verify(raw, headers);
  } catch {
    return new Response(null, { status: 400 });        // 4xx = permanent, Higgsfield will not retry
  }
  // validate envelope -> upsert by webhook-id (unique) -> enqueue R2 copy -> 2xx within 10 s
  return new Response(null, { status: 204 });
}
```

### Manual verification, if we ever drop the library

1. `key = base64decode(secret.replace(/^whsec_/, ""))`
2. `expected = base64(HMAC_SHA256(key, `${id}.${ts}.${rawBody}`))`
3. Compare `expected` against every `v1,<sig>` entry in `webhook-signature`, splitting on spaces, using `crypto.timingSafeEqual`.
4. Reject if `|now - ts| > 300` seconds.

### SDK webhook behaviour

- **SDK (TypeScript v2):** `subscribe(…, {webhook: {url, secret}})` types `secret` as required but **never sends it**. Only `?hf_webhook=<url>` is appended (`src/v2/client.ts` lines 24–31 and 268–273).
- **SDK (TypeScript v1):** `generate()` sends `{webhook: {url, secret}}` in the body. This is the legacy mechanism behind `X-Webhook-Secret-Key`.
- **SDK (Python):** `submit(…, webhook_url=…)` appends `?hf_webhook=` and has no secret parameter.

---

## 12. File uploads

Docs:

- https://docs.higgsfield.ai/docs/concepts/file-uploads
- https://docs.higgsfield.ai/docs/enterprise/data-retention#what-is-deleted

You only need this when the input is not already reachable at a public HTTPS URL.

### Step 1: create an upload URL (server, authenticated)

```http
POST https://api.higgsfield.ai/files/generate-upload-url
Authorization: Key …
Content-Type: application/json

{"content_type": "image/jpeg"}
```

```json
{
  "public_url": "https://cdn.example.com/input/example.jpeg",
  "upload_url": "https://storage.example.com/presigned-upload-url",
  "content_type": "image/jpeg",
  "upload_headers": { "Content-Type": "image/jpeg", "x-amz-tagging": "retention=temporary" }
}
```

- The success status code is **not documented**. The docs' curl only uses `--fail-with-body`.
- The upload URL **expires after one hour**.

### Step 2: upload the bytes

- Send `PUT upload_url` with **every header in `upload_headers`**. These include `x-amz-tagging`, which the curl example sends explicitly.
- **Do not send Higgsfield credentials to the presigned storage URL.**
- The content type used for the upload must match the value used to create the URL.
- Uploading from a browser, and the storage host's CORS policy, are **not documented**. **Template precedent:** `generation/upload.ts` does a browser `PUT` with `headers: ticket.upload_headers` and `credentials: "omit"`.

### Step 3: use the public URL

Pass `public_url` in the model's input-URL field, such as `image_url`, `video_url`, `audio_url` or `image_urls[]`, as the model schema specifies.

### Supported content types (exact list)

| Kind | Content types |
| - | - |
| Image | `image/jpeg`, `image/jpg`, `image/png`, `image/webp`, `image/gif` |
| Audio | `audio/wav`, `audio/x-wav` |
| Video | `video/mp4` |

MP3, MOV and WebM uploads are not in the list.

### Size limits

The upload endpoint has **no documented size limit.** Model pages document per-model input limits. For example:

- Kling motion control: character image up to 10 MB, and videos over 100 MB are compressed (https://docs.higgsfield.ai/docs/models/kling-3-motion-control/pro).
- Kling O3 and Omni video edit: source video up to 200 MB (https://docs.higgsfield.ai/docs/models/kling-o3/video-edit).
- Genjutsu restyle: source video up to 200 MiB (https://docs.higgsfield.ai/docs/models/genjutsu/restyle).

### Lifetime and other notes

- **Lifetime:** files uploaded this way "are stored independently of a single request and are deleted within seven days".
- **Idempotency:** not applicable to uploads (https://docs.higgsfield.ai/docs/concepts/idempotency).
- **Rate limit:** **not documented**. **Template:** `app/api/upload/route.ts` handles a `429` anyway.

### What the reference code does

| Code | Behaviour |
| - | - |
| Python SDK `upload()` (`http/client.py` lines 309–360) | Sends `upload_headers` verbatim, falling back to `{"Content-Type": content_type}`. Uses a separate HTTP client with no auth headers. The tests confirm extra headers such as `x-amz-meta-*` are preserved. |
| TypeScript v1 `upload()` (`src/client.ts` lines 139–161) | **Ignores `upload_headers`** and sends only `Content-Type`. This contradicts the docs. The v2 client has no upload helper. Agent media upload (`/v1/agent/media`) is a different API. |
| Template (`generation/upload-contract.ts`) | Validates the content type against the exact list above. Requires an HTTPS `upload_url` and `public_url` with no userinfo, and a `content_type` echo that equals the request. Rejects `upload_headers` that contain `Authorization` or `Cookie`. Requires `upload_headers` content-type to equal the requested type. The ticket is validated on the server (`platform.createUpload`) and again in the browser (`generation/upload.ts`). Separately, `generation/platform.ts` leaves the upload response body, which holds the signed URL, out of its logs. |

---

## 13. Errors

Docs:

- https://docs.higgsfield.ai/docs/concepts/errors
- https://docs.higgsfield.ai/docs/concepts/rate-limits
- https://docs.higgsfield.ai/docs/enterprise/access-control
- https://docs.higgsfield.ai/docs/enterprise/organizations#permissions (the member `403`)
- https://docs.higgsfield.ai/docs/authentication

### Error body shapes

Most errors use the FastAPI envelope, but `detail` varies:

```jsonc
{ "detail": "Invalid credentials" }                                          // string
{ "detail": [ /* validation items */ ] }                                     // list (validation)
{ "detail": { "code": "account_queue_full", "message": "Too many queued generations for this account",
              "retryable": true, "limit": 40, "retry_after_seconds": 30 } }  // object (429 queue full)
{ "code": "api_key_expired", "detail": "This API key has expired.", "expires_at": "2026-09-21T12:00:00Z" } // top-level code (403)
```

- The shape of validation items is **not documented**. **SDK:** the TypeScript `ValidationError` types them as FastAPI `{type, loc[], msg, input?, ctx?}`.
- `openapi.json` declares `ErrorResponse.detail` as a string. That is narrower than the documented `429` and `403` bodies, so parse leniently.
- "Do not parse human-readable messages to make permanent business decisions."

### Status codes

| Status | Meaning (docs) | Retry? (docs) |
| - | - | - |
| `400` | Invalid parameters or rejected input. Also cancel after the request started. | After correcting the request |
| `401` | Missing or invalid credentials | No |
| `403` | Insufficient balance. Also `api_key_expired` or `api_key_disabled`, and admin-only operations by a member (Console operations, not generation). | After adding funds |
| `404` | Request or model not found for this account | No |
| `409` | The request is still running, for example a DELETE while queued or in progress | After it finishes |
| `422` | Validation failed, an `Idempotency-Key` was reused with different parameters, or `Hf-Expires-After` is out of range | No |
| `423` | Model temporarily blocked | Later |
| `429` | `account_queue_full`, or an endpoint limit (Soul ID training) | After `Retry-After` |
| `500` | Unexpected server error | Yes, with backoff |
| `503` | Model disabled or not ready, or `admission_control_unavailable` (`retryable: true`). Also for DELETE. | Later, with backoff |

- **Correlation:** every response carries `X-Correlation-ID`. Log it with `request_id`.
- **Support:** for support requests, include the `request_id`, the `X-Correlation-ID`, the model or endpoint, and the UTC time. Use [Discord](https://discord.gg/BEea92KeR9) for technical questions and support@higgsfield.ai for billing (https://docs.higgsfield.ai/docs/help/support).
- **Terminal failures** arrive later as `failed` or `nsfw` on an accepted request (§5).

---

## 14. Retry policy

### Documented policy

Sources: https://docs.higgsfield.ai/docs/concepts/errors#safe-retry-policy, https://docs.higgsfield.ai/docs/enterprise/reliability-and-support and https://docs.higgsfield.ai/docs/enterprise/capacity

- Retry `GET` status requests after network failures and `5xx`.
- Do not retry authentication or validation failures without changing the request.
- Use exponential backoff with jitter, with a maximum number of attempts and a total deadline.
- Send an `Idempotency-Key` with **every** generation submission.
- After an ambiguous timeout, network failure or `5xx`, **repeat the same generation request with the same key.**
- On `429`, wait `Retry-After` seconds, then resubmit with the same key. Never retry in a tight loop.

### Artifix retry matrix

This is our decision, derived from the policy above.

| Call | Retry on | Do not retry | Notes |
| - | - | - | - |
| Submit | Network error or timeout, `500`, `502`, `503`, `504` (including `admission_control_unavailable`): backoff 1 s, 2 s, 4 s with full jitter, at most 4 attempts and a 60-second deadline, **same `Idempotency-Key`**. `429`: sleep for `Retry-After`, then the same key. | `400`, `401`, `403`, `404`, `409`, `422`, `423` | If the deadline passes, leave the job in `submitting` for the reconciler, which retries with the same key. Never mint a new key automatically. |
| Status | Network error, `5xx`: backoff | `401` (alert), `404` (mark the job lost only after it persists for 3 looks over 3 minutes, and alert on 5+ in one tick — decisions 13.26) | Uses the polling cadence in §7 |
| Cancel | Network error, `5xx`: up to 3 attempts | `400` (already started, so keep the job running) | |
| Delete | `503` and network errors: backoff | `404` (treat as done), `409` (cancel or wait first) | Idempotent |
| Upload URL | Network error, `5xx`: up to 2 attempts | `4xx` | |
| Estimate | Network error, `5xx`: up to 2 attempts | `4xx` | Error codes are not documented |

---

## 15. Idempotency

Docs:

- https://docs.higgsfield.ai/docs/concepts/idempotency
- https://docs.higgsfield.ai/docs/api-reference/headers
- https://docs.higgsfield.ai/docs/quickstart

- **Header:** `Idempotency-Key: <1–255 visible ASCII characters, no whitespace>`. UUIDs are recommended, and the quickstart lower-cases `uuidgen` output. It is optional, but the docs say to send it with every generation submission.
- **Scope:** "one generation intent within your account". API key rotation does not change the identity.
- **Replay:** sending the same key with the same request returns the **original `request_id`** "without creating or charging for another generation". The replay receipt can say `"status": "queued"` even if the request has finished, so read `status_url`.
- **Fingerprint:** the endpoint, the JSON body, the webhook (`hf_webhook`) and the `Hf-Expires-After` header.
  - JSON object field order does not matter.
  - Array order, omitted fields, explicit `null` values and different URLs **do** matter.
- **Terminal requests keep their identity.** Retrying a `completed`, `failed`, `nsfw` or `canceled` request does not restart it.
- **Rejected before acceptance:** an authentication or validation failure does not consume the key.
- **Mismatch:** sending the same key with different parameters returns `422` with `{"detail": "Idempotency-Key was already used with different request parameters"}`.
  - Do **not** handle this by generating a new key automatically.
  - First decide whether the change is a deliberate new generation or a client bug.
- **New intent means a new key,** even when the parameters are identical.
- **Coverage:** generation submission endpoints only. Status, cancellation, uploads, estimates and webhook deliveries keep their existing retry behaviour.
- **TTL and retention of keys: not documented.** The behaviour of two concurrent in-flight requests with the same key is also **not documented**.
- **SDK:** neither SDK sends `Idempotency-Key`.
  - The TypeScript v2 client can only set it globally through `config.headers`, which is useless for per-request keys.
  - Both SDKs still retry POST submissions (§19).

**Artifix decision:**

- Generate a lower-case UUIDv4 when the generation document is created in MongoDB, before the first POST.
- Persist it alongside the exact serialized body, the webhook URL and the `Hf-Expires-After` value, so every retry is byte-for-byte the same intent.
- Map a `422` whose `detail` equals the documented mismatch string to an internal bug alert. This is the one place we compare a message, and it is for alerting only.

---

## 16. Rate limits and capacity

Docs:

- https://docs.higgsfield.ai/docs/concepts/rate-limits
- https://docs.higgsfield.ai/docs/enterprise/capacity
- https://docs.higgsfield.ai/docs/help/faq

- **The primary limit is concurrency:** the number of requests processing at the same time.
  - **Account concurrency** covers all models.
  - **Some models** also have their own concurrency limit, independent of the account limit.
  - The values are shown in Higgsfield Console.
- **Above the concurrency limit,** generation requests are **still accepted**. They return `queued` and start automatically when a running request finishes. "You do not need to retry them."
- **The queue limit** is "a multiple of your account's concurrency limit", and each output of a batch counts separately. The multiplier is **not documented**; the example shows `limit: 40`.
- **When the queue is full:**
  - The response is `429 Too Many Requests` with a `Retry-After` header, and nothing is created or charged.
  - The body is `{"detail": {"code": "account_queue_full", "message": …, "retryable": true, "limit": 40, "retry_after_seconds": 30}}`.
  - Wait for `Retry-After`, then submit again with the same `Idempotency-Key`.
- **Queue admission unavailable** returns `503` with `"code": "admission_control_unavailable"` and `"retryable": true`. Retry with backoff.
- **Endpoint-specific limits** apply to `POST /v1/custom-references`, which limits concurrent Soul ID trainings. Excess requests get `429` with `Retry-After` and `{"detail": "Maximum number of concurrent requests (2) has been reached"}`.
- **No rate-limit headers:** "Successful responses do not yet include rate-limit headers with your remaining capacity." Treat the dashboard values as authoritative.
- **Docs recommendations:**
  - Limit submissions with a worker pool or semaphore so the queue never reaches its limit.
  - Track every `request_id` until it is terminal.
  - Keep polling separate from submission concurrency.
  - Before a planned traffic increase, ask in [Discord](https://discord.gg/BEea92KeR9) or email support@higgsfield.ai. Dedicated capacity is available for enterprise.

**Artifix decision:** all users share one key, so one user can fill the account queue for everyone.

- Enforce a **global submit semaphore** sized from Console (`HF_MAX_CONCURRENCY`) plus a small multiple for queue headroom.
- Add a **per-user in-flight cap** in MongoDB.
- Hold excess jobs in our own queue instead of letting Higgsfield return `429`.

---

## 17. Retention, expiry and deletion

Docs:

- https://docs.higgsfield.ai/docs/enterprise/data-retention
- https://docs.higgsfield.ai/docs/concepts/billing-and-retention#output-retention
- https://docs.higgsfield.ai/docs/concepts/requests
- https://docs.higgsfield.ai/docs/index
- https://docs.higgsfield.ai/docs/help/faq

### Retention periods

| Source | Range | Applies to |
| - | - | - |
| Default | 7 days | Every request |
| Account retention | 1 hour to 7 days, configured by Higgsfield on request | Every new request of the account |
| `Hf-Expires-After` header | `3600` seconds up to the account retention. It can only shorten. | One request |

- **The clock starts when the request finishes** (`completed`, `failed`, `nsfw` or `canceled`). The period is fixed at creation, so later account changes do not affect existing requests.
- **Wording varies across pages.** The index page says outputs are "available for at least seven days". The FAQ says "a minimum of 7 days from the time of creation … may be removed at any time after". The concepts and enterprise pages say "kept for seven days after the request finishes, then deleted". Treat **`expires_at`** as authoritative.
- **Signals:**
  - The submit response carries `expires_after` (seconds).
  - The status response, once finished, carries `expires_at`.
  - The webhook carries `expires_at`.
- **After `expires_at`:** URLs stop working. The status endpoint still returns the request and its status.
- **What is purged depends on the retention:**
  - With the **default 7-day** retention, files are deleted but the prompt and parameters stay with the request record.
  - With a **shorter** retention or a `DELETE`, the prompt, parameters and webhook URL are removed too. Billing records always stay.
- **Header rules:** out-of-range `Hf-Expires-After` returns `422`. The header is part of the idempotency fingerprint. It applies to the generation models in the Model API reference.
- **Webhook interaction:** with retention shorter than the 2-hour webhook retry window, deliveries stop once data is deleted. Keep polling.
- **Uploads:** uploaded input files are deleted within 7 days, independently of requests.
- **Third parties:** requests processed by third-party model providers are also subject to the provider's own data policy.
- **Training:** a separate Console setting can exclude outputs from training. It is off by default, applies per account, and is independent of retention (https://docs.higgsfield.ai/docs/enterprise/model-training).

**Artifix decision:**

- On `completed`, copy every output URL to R2 right away. Run this asynchronously from the webhook acknowledgement and track the copy state per output.
- Do not send `Hf-Expires-After` at launch. The 7-day default gives the R2 copy job and the reconciler the most recovery margin.
- Make it a config knob (`HF_EXPIRES_AFTER_SECONDS`, at least 3600). Read it once per generation and persist it so retries keep the same fingerprint.
- Call `DELETE /requests/{id}` when a user deletes a generation or their account.
- Turn on the training opt-out in Console, because these are our users' outputs.

---

## 18. Billing, pricing and estimates

Docs:

- https://docs.higgsfield.ai/docs/concepts/billing-and-retention
- https://docs.higgsfield.ai/docs/concepts/errors#terminal-failures
- https://docs.higgsfield.ai/docs/enterprise/usage-and-billing
- https://docs.higgsfield.ai/docs/help/faq
- https://docs.higgsfield.ai/docs/models/ads-studio/generate
- https://docs.higgsfield.ai/docs/models/genjutsu/restyle

### How charging works

- Higgsfield charges **successful** generation requests to the account balance. The cost depends on the model and the parameters.
- The default is pay-as-you-go: you top up a balance. Invoice billing is available for committed-use or enterprise contracts.
- **Balance expiry:** funds expire **one year after they are added**.

### What is free

| Outcome | Billing |
| - | - |
| `failed` and `nsfw` | Not charged. "If an amount was reserved when the request was accepted, it is refunded automatically." |
| A canceled queued request | Refunded |
| A timeout | Ends as `failed`, so not charged |
| A `429` queue-full rejection | Nothing created or charged |
| An idempotent replay | Not charged again |

### Insufficient balance

Insufficient balance returns `403` (https://docs.higgsfield.ai/docs/concepts/errors). **SDK:** the TypeScript v2 client maps every `403` to `NotEnoughCreditsError` (`src/v2/client.ts` lines 169–170). That is misleading, because expired or disabled keys also return `403` (https://docs.higgsfield.ai/docs/enterprise/access-control).

### Estimate endpoint

```bash
curl --request POST --url https://api.higgsfield.ai/estimate/higgsfield-ai/soul/v2/standard \
  --header "Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}" \
  --header "Content-Type: application/json" \
  --data '{"prompt": "Editorial portrait in soft daylight"}'
```

The response is `{"usd": "0.094"}`. The value is a **string**, illustrative in the docs.

- "Use the estimate returned for your authenticated account as the authoritative amount."
- The endpoint is not in `openapi.json`.
- Its error codes, its rate limits, and whether it supports every model are **not documented**.

### Where prices live

- The per-model price comes from the estimate endpoint, and from the Console and Playground ("Consult the current model pricing in the Playground").
- Some model pages publish approximate pricing:
  - Ads Studio publishes token rates and roughly $0.084 per image. "The initial charge is an estimate reconciled to actual rendering usage on completion."
  - Genjutsu Restyle publishes per-second rates by resolution, rounded up to whole seconds.
- These are budgeting examples, not fixed prices.

### Usage analytics

`GET /models/usage` takes these parameters:

| Parameter | Default | Notes |
| - | - | - |
| `start`, `end` | Last 24 hours | ISO 8601, at most 31 days |
| `timeframe` | `hour` | `hour`, `day`, `week` or `month` |
| `bound_to_timeframe` | `true` | |
| `model` | All models | Repeatable |
| `expand` | `time_series` | `auth_method` adds a breakdown by API key |
| `page`, `limit` | `1`, `50` | `limit` is at most 100 |

- It returns `time_series[].results[]` entries with `model`, `unit`, `quantity`, `unit_price`, `cost`, `currency` and `auth_method`.
- **It is not a billing record.** Data can lag and can be incomplete. Only completed generations are counted.

**Artifix decision:** use the estimate as the price source for each job.

1. Call `/estimate/{path}` with the exact submit body.
2. Convert USD to Artifix credits with our margin, then reserve those credits in MongoDB in a transaction.
3. Submit the generation.
4. Capture the reservation on `completed`.
5. Release it on `failed`, `nsfw` or `canceled`, and on any rejection before acceptance.

Higgsfield-side reconciliation (as with Ads Studio) means our charge can differ slightly from the real cost. Accept that margin risk, and reconcile monthly against invoices, not `/models/usage`. Treat `403` insufficient balance as a platform outage: page the operator and refund the user's reservation.

---

## 19. SDKs: what they actually do, and the recommendation

Docs: https://docs.higgsfield.ai/docs/how-to/sdk. The page says the official SDKs "handle authentication, submission, polling, cancellation, and file uploads".

### TypeScript `@higgsfield/client/v2` (0.2.6)

```ts
import { config, higgsfield } from "@higgsfield/client/v2";
config({ credentials: process.env.HF_CREDENTIALS });               // "KEY_ID:KEY_SECRET"
const result = await higgsfield.subscribe("higgsfield-ai/soul/v2/standard", {
  input: { prompt: "Editorial portrait in soft daylight" },
  withPolling: true,                                               // default true
  webhook: { url: "https://…", secret: "…" },                      // optional
});
if (result.status === "completed") console.log(result.images?.[0]?.url);
```

The following findings come from reading the code in `_reference/higgsfield-js/src`:

1. **Only `subscribe()` and `configure()` exist.**
   - There is no `submit`, `status`, `result` or `cancel` method, and no upload, estimate or delete either.
   - The docs table "Existing request ID → status, result, or cancel" applies to the Python SDK only.
   - Agent APIs (`client.agents`) are unrelated to model generation.
2. **No per-request headers.** You cannot send `Idempotency-Key` or `Hf-Expires-After` for each request. `config.headers` is global.
3. **POST submissions are retried without an idempotency key** (`retryWithBackoff`, with `maxRetries` 3 and backoff `1000·2^n + rand(1000)` ms, capped at 60 s).
   - The response interceptor (`v2/client.ts` lines 150–181) converts every HTTP error into `APIError`, `AuthenticationError`, `NotEnoughCreditsError`, `ValidationError` or `BadInputError`.
   - None of these is an `AxiosError`, so `retry.ts` skips its retryable check (`error instanceof AxiosError`, line 27). The effect is that **every HTTP error, including `400`, `401`, `403`, `422` and `429`, is retried up to 3 times**, and `Retry-After` is ignored.
   - A `5xx` that arrives after acceptance can therefore create **duplicate, double-billed generations**.
4. **Polling** (`pollV2Request`):
   - It uses a fixed 2-second interval and a `maxPollTime` of 300 seconds, so `TimeoutError` hits normal video jobs.
   - It stops only on `completed`, `nsfw` and `failed`, so a `canceled` request spins until timeout.
   - Its "continue on 5xx" branch is dead code, for the same interceptor reason, so one `5xx` during polling throws.
5. **The webhook `secret` is ignored.** Only `?hf_webhook=` is appended.
6. **The `V2Response` type** (`v2/types.ts`) lacks `canceled`, `error`, `expires_at`, `audio` and `audios`. Its status union has five values.
7. **Other details:**
   - It depends on axios.
   - It throws `BrowserNotSupportedError` when `window` exists.
   - Credentials must contain exactly one `:`.
   - The README still documents a `JobSet` return value, but the code returns `V2Response`.

### TypeScript v1 `HiggsfieldClient` (deprecated)

- Sends the legacy `hf-api-key` and `hf-secret` headers.
- Has a `webhook` in the request body (the legacy secret).
- Uses job-set polling against `/v1/job-sets/{id}`.
- `upload()` ignores `upload_headers`.
- Do not use it.

### Python `higgsfield-client` (0.1.0)

- Offers `submit`, `subscribe`, `status`, `result`, `cancel`, `upload`, `upload_file` and `upload_image`, in both sync and async forms.
- Builds the auth header as `Key {HF_KEY}` and polls with a fixed 0.5-second delay.
- **Retries:** it retries **every** request, including the submit POST, on `408`, `429`, `500`, `502`, `503` and `504`.
  - That is 3 attempts in total, with delays of 0.2 s and 0.4 s.
  - There is no idempotency key and it ignores `Retry-After`.
  - Transport exceptions such as connection errors are **not** retried (`http/transport.py`, `http/retry.py`).
- **Uploads** pass `upload_headers` through correctly.

### Recommendation: a thin `fetch` client in `lib/higgsfield/`

Do not adopt `@higgsfield/client`. The template does the same (`generation/platform.ts`, about 180 lines). The SDK's unsafe POST retries, missing idempotency and retention headers, 5-minute polling cap, missing cancel and upload, and incomplete types all conflict with the documented production guidance. The REST surface is small:

| Module | Contents |
| - | - |
| `client.ts` | `submit(path, body, {idempotencyKey, webhookUrl?, expiresAfter?})`, `status(statusUrl)`, `cancel(cancelUrl)`, `deleteRequest(id)`, `estimate(path, body)`, `createUpload(contentType)`. Each captures `X-Correlation-ID` and `Retry-After`. |
| `errors.ts` | `HfApiError {status, code?, detail, correlationId, retryAfter?}` plus a `classify()` function implementing the §14 matrix |
| `types.ts` | The §6 and §10 types, plus a normalizer from the webhook `payload` and the status response to one internal output list |
| `webhook.ts` | `standardwebhooks` verification (§11) and envelope validation |
| `poll.ts` | The 2 s, ×1.5, 10 s cap with 0–0.5 s jitter cadence, used by the reconciler |

Use only `standardwebhooks` as a dependency.

---

## 20. Artifix integration defaults (summary)

Every item here is an **Artifix decision** built on the documented behaviour in §2–§18. Docs basis: https://docs.higgsfield.ai/docs/authentication, https://docs.higgsfield.ai/docs/concepts/idempotency, https://docs.higgsfield.ai/docs/concepts/rate-limits, https://docs.higgsfield.ai/docs/how-to/webhooks, https://docs.higgsfield.ai/docs/concepts/file-uploads and https://docs.higgsfield.ai/docs/enterprise/data-retention. Where `docs/decisions.md` overrides an item, the item says so; the decision log wins.

1. **Configuration.**
   - Server-only `HF_API_BASE_URL` (default `https://api.higgsfield.ai`), `HF_API_KEY_ID`, `HF_API_KEY_SECRET`, `HF_WEBHOOK_SECRET` (`whsec_…`) and `HF_MAX_CONCURRENCY`.
   - Optional `HF_EXPIRES_AFTER_SECONDS` and `APP_PUBLIC_URL`.
2. **Submit flow:**
   1. Validate the input against the model schema.
   2. Get the estimate and reserve credits.
   3. Create the generation document with `idempotencyKey`, the serialized body, the webhook URL and the expiry value.
   4. Acquire the global and per-user semaphores.
   5. POST, retrying per §14.
   6. Store `request_id`, `status_url`, `cancel_url`, `expires_after` and `X-Correlation-ID`.
3. **Webhook URL:**
   - Use `${APP_PUBLIC_URL}/api/webhooks/higgsfield?gen=<generationId>`. The value must be stable per generation, because it is part of the idempotency fingerprint.
   - `gen` is only a lookup hint for the case where the submit response was lost. Always cross-check `request_id`.
   - In local development, where URLs are not public, omit `hf_webhook` and rely on polling.
4. **Webhook handler:**
   - Verify the signature on the raw body. Once `HF_WEBHOOK_SECRET` is set, **reject unsigned deliveries**.
   - Validate the envelope, then insert into a collection with a unique index on `webhook-id`. A duplicate gets `2xx`.
   - Apply an idempotent state transition, enqueue the R2 copy, and return `204` within a few seconds.
   - Return `5xx` only for transient failures on our side, such as the database being down, so that Higgsfield retries.
5. **Reconciler:**
   - A cron or worker polls every non-terminal generation with the §7 cadence and finishes `submitting` jobs using the same key.
   - It has a hard ceiling per media type and then alerts. Server-side model timeouts are not documented, so the ceiling is our choice.
   - The browser polls **our** API, never Higgsfield.
6. **Cancel:**
   - POST to the stored `cancel_url`.
   - On `202`, mark the job `canceled` and release the credits.
   - On `400`, show "already started" and keep tracking it.
7. **Uploads** (superseded in part by `docs/decisions.md` 3.10, which makes R2 the asset store):
   - Our authenticated `/api/upload` route (the template's route name, kept) enforces the exact MIME allowlist from §12 plus Artifix size caps. The caps are our policy, because Higgsfield documents none for uploads.
   - Per decisions 3.10 the route returns an **R2 presigned PUT** ticket in the same `{upload_url, public_url, content_type, upload_headers}` shape. `/files/generate-upload-url` is only a server-side fallback for a model that cannot fetch from R2, and the server then PUTs with every `upload_headers` entry.
   - The browser PUTs with exactly the returned `upload_headers` and `credentials: "omit"`.
   - Never log `upload_url`.
   - A Higgsfield `public_url` is gone within 7 days, so it is never stored as a library item.
8. **Observability:** log `request_id` and `X-Correlation-ID` on every call. Never log credentials, the webhook secret or presigned URLs.

---

## 21. Differences from the build plan

| # | Plan assumed | Verdict | Documented truth | Source |
| - | - | - | - | - |
| 1 | Base URL `https://api.higgsfield.ai`; template uses `https://platform.higgsfield.ai` | **CONFIRMED** for the base URL, **DIFFERENT** for the template | The base URL is `https://api.higgsfield.ai`. The template also uses `HF_API_BASE_URL=https://api.higgsfield.ai`, and `platform.higgsfield.ai` appears nowhere. The template's key link points to `open.higgsfield.ai`, while the docs point to `console.higgsfield.ai`, which 301-redirects to `open.higgsfield.ai` (observed 2026-10-24, §1). | https://docs.higgsfield.ai/docs/how-to/introduction; `_reference/app-templates/.env.example` |
| 2 | `Authorization: Key {key_id}:{key_secret}` | **CONFIRMED** | Exact. Not Bearer. Legacy `hf-api-key`/`hf-secret` still accepted. `401` returns `{"detail":"Invalid credentials"}`. Expired or disabled keys return `403` with `code`. | https://docs.higgsfield.ai/docs/authentication; https://docs.higgsfield.ai/docs/enterprise/access-control |
| 3 | Submit `POST {BASE}/{model-path}` returns `{status:"queued", request_id, status_url, cancel_url}` | **CONFIRMED + additions** | Also `expires_after` (seconds, optional), HTTP `200` (`openapi.json`). Use the returned URLs. A replay receipt can say `queued` for a finished request. Batch workflows return one handle per batch. Soul ID training (`/v1/custom-references`) does not follow this lifecycle. | https://docs.higgsfield.ai/docs/concepts/requests; https://docs.higgsfield.ai/docs/models/soul-id/create-character |
| 4 | Webhook `?hf_webhook=`; payload `{request_id,status,error,payload}`; terminal statuses completed, failed, nsfw; retries about 2 h on network or 5xx, none on 4xx; duplicates possible; reply within 10 s | **CONFIRMED + additions** | The envelope can also carry `expires_at`. Media objects carry `content_type`. No webhook is documented for `canceled` (open question 4). The URL must be HTTPS, public-IP-only and credential-free, or the submit is rejected. Dedupe by `webhook-id` (fallback: `request_id` plus status). No deliveries after data deletion. The webhook is part of the idempotency fingerprint. The retry schedule is not documented. | https://docs.higgsfield.ai/docs/how-to/webhooks; https://docs.higgsfield.ai/docs/enterprise/webhook-security |
| 5 | "The docs don't describe a webhook signature" | **DIFFERENT** | Standard Webhooks signing, described in §11: HMAC-SHA256 over `{webhook-id}.{webhook-timestamp}.{raw body}`, key from the base64 of the `whsec_` secret minus its prefix, `webhook-signature` as space-separated `v1,<b64>`, 5-minute tolerance. The secret is per account, revealed in Console Settings (org admins only). Deliveries are **unsigned until it is first revealed**. Rotation keeps both secrets for 24 h. Legacy `X-Webhook-Secret-Key`. **Applies to all accounts**, not only enterprise. | https://docs.higgsfield.ai/docs/how-to/webhooks#verify-signatures; https://docs.higgsfield.ai/docs/enterprise/webhook-security |
| 6 | `GET {BASE}/requests/{id}/status` returns `{status, request_id, images?[{url}], video?{url}, error?}` | **CONFIRMED + additions** | Also `status_url`, `cancel_url`, `expires_at` (once finished), `audio`, `audios`, possible `zip`/`mov`/`jsx`/`fbx`/`ply`, and in batches `images[].index` plus `errors[]`. `404` means not found or another account's request. | https://docs.higgsfield.ai/docs/concepts/requests; `openapi.json` |
| 7 | Statuses queued, in_progress, completed, failed, nsfw, canceled; failed and nsfw not charged | **CONFIRMED + addition** | Canceled queued requests are also refunded. Timeouts end as `failed` and are free. Reserved amounts are refunded automatically. | https://docs.higgsfield.ai/docs/concepts/billing-and-retention; https://docs.higgsfield.ai/docs/help/faq |
| 8 | Cancel `POST /requests/{id}/cancel` returns 202 while queued, 400 once started | **CONFIRMED** | `202` with an empty body. `400` once processing has started. Also `401` and `404`. Only while every job in the request is queued. | https://docs.higgsfield.ai/docs/api-reference/requests/cancel-a-queued-request |
| 9 | Uploads `POST /files/generate-upload-url {content_type}` returns `{upload_url, public_url, content_type, upload_headers}`; browser PUTs with those headers; JPEG/PNG/WebP/GIF/MP4/WAV; size limits | **CONFIRMED** for flow and types; **NOT DOCUMENTED** for size limits and browser CORS | Exact MIME list includes `image/jpg` and `audio/x-wav`. The upload URL expires after **1 h**. `upload_headers` includes `x-amz-tagging` and must be sent in full. Never send credentials to the storage URL. Uploaded files are deleted within 7 days. Only per-model input limits are documented (for example 10 MB images and 200 MB video on certain Kling and Genjutsu workflows). | https://docs.higgsfield.ai/docs/concepts/file-uploads; https://docs.higgsfield.ai/docs/enterprise/data-retention |
| 10 | Errors plus retry policy (429 and 5xx backoff) | **CONFIRMED with corrections** | On `429`, wait for **`Retry-After`** (not plain backoff), then resubmit with the **same `Idempotency-Key`**. `503 admission_control_unavailable` and `500` get backoff. `423` means later. `403` covers balance or key problems. `detail` can be a string, a list or an object. `X-Correlation-ID` is on every response. | https://docs.higgsfield.ai/docs/concepts/errors; https://docs.higgsfield.ai/docs/concepts/rate-limits |
| 11 | Idempotency key support (header, semantics, TTL, conflict) | **CONFIRMED**; **TTL NOT DOCUMENTED** | `Idempotency-Key`, 1 to 255 visible ASCII characters, account-scoped. The fingerprint covers endpoint, body, `hf_webhook` and `Hf-Expires-After`. A replay returns the original `request_id` and is free. A conflict returns `422` with "Idempotency-Key was already used with different request parameters". Pre-acceptance rejections do not consume the key. Submits only. Concurrent duplicate behaviour is not documented. | https://docs.higgsfield.ai/docs/concepts/idempotency |
| 12 | Rate limits (account and model, headers) | **DIFFERENT** | The limits are **concurrency** limits (account plus some per-model). Above the limit, requests are **queued, not rejected**. A full queue (a multiple of concurrency) returns `429 account_queue_full` with `Retry-After`. **There are no rate-limit headers on successful responses.** Values are in Console. | https://docs.higgsfield.ai/docs/concepts/rate-limits; https://docs.higgsfield.ai/docs/enterprise/capacity |
| 13 | Retention "at least seven days" plus `Hf-Expires-After`, `expires_at`, delete request data | **CONFIRMED with nuance** | The default is 7 days **after the request finishes** (the FAQ says from creation and "minimum", so the pages disagree; use `expires_at`). `Hf-Expires-After` runs from 3600 to the account retention, only shortens, returns `422` out of range, and is in the idempotency fingerprint. The submit response echoes `expires_after`. `DELETE /requests/{id}` returns `200`, `404`, `409` or `503`, and is idempotent. | https://docs.higgsfield.ai/docs/enterprise/data-retention |
| 14 | Billing: how charges are computed, prices in Console, what is free | **CONFIRMED + additions** | Charged on success, by model and parameters. **`POST /estimate/{model-path}` returns `{"usd":"…"}`** and is authoritative per account. Pricing is in Console and Playground. Some models reconcile at completion. Free: failed, nsfw, canceled, `429` queue-full, idempotent replays. **Balance expires 1 year after it is added.** `GET /models/usage` is analytics only. | https://docs.higgsfield.ai/docs/concepts/billing-and-retention; https://docs.higgsfield.ai/docs/enterprise/usage-and-billing |
| 15 | SDK v2 usage (`config({credentials})`, `subscribe`, `withPolling`, webhook options); recommend SDK or thin client | **CONFIRMED API; DIFFERENT capability** | The usage matches the docs, but v2 has only `subscribe`: no idempotency, no `Hf-Expires-After`, no cancel, upload or estimate. The webhook `secret` is ignored. Polling stops at 5 min and ignores `canceled`. POSTs are retried on every HTTP error without a key. **Use a thin fetch client.** | https://docs.higgsfield.ai/docs/how-to/sdk; `_reference/higgsfield-js/src/v2/client.ts`, `src/utils/retry.ts` |

---

## 22. Open questions

Each question names the docs page whose silence or ambiguity raises it.

1. **Idempotency-Key TTL:** how long a key is remembered, and what happens when two requests with the same key are in flight at once (https://docs.higgsfield.ai/docs/concepts/idempotency).
2. **Webhook retry schedule:** the intervals between retries, and whether a response slower than 10 s counts as a failure and is retried (https://docs.higgsfield.ai/docs/how-to/webhooks#delivery-and-retries).
3. **Webhook source:** source IP ranges or an allowlist, the `User-Agent`, and whether deliveries carry `X-Correlation-ID`. The headers page says the webhook headers are sent "with every" delivery (https://docs.higgsfield.ai/docs/api-reference/headers), while the webhooks page says "each signed delivery" (https://docs.higgsfield.ai/docs/how-to/webhooks#verify-signatures). Are unsigned deliveries missing `webhook-id`?
4. **Webhook for canceled requests:** is a webhook ever sent for `canceled`? The docs list only completed, failed and nsfw (https://docs.higgsfield.ai/docs/how-to/webhooks).
5. **Rejected webhook URL:** the HTTP status and body returned when `hf_webhook` is rejected at submit (not HTTPS, a private IP, or credentials in the URL) (https://docs.higgsfield.ai/docs/enterprise/webhook-security#endpoint-requirements).
6. **Upload limits:** the size limit for each content type on `/files/generate-upload-url`, the CORS policy of `upload_url` for browser PUTs (the template relies on it working), and any rate limit on the upload endpoint (https://docs.higgsfield.ai/docs/concepts/file-uploads).
7. **Inputs hosted in R2:** whether our own public or presigned R2 URLs are accepted as model inputs for every model. Model pages ask for publicly accessible, directly downloadable URLs (for example https://docs.higgsfield.ai/docs/index and https://docs.higgsfield.ai/docs/models/genjutsu/restyle, which accepts "an unexpired signed HTTPS URL").
8. **Estimate endpoint:** whether it works for every model path, its error codes and rate limits, and how far the final charge can drift from it for models that reconcile, such as Ads Studio (https://docs.higgsfield.ai/docs/concepts/billing-and-retention, https://docs.higgsfield.ai/docs/models/ads-studio/generate).
9. **Extra artifacts:** the field names and shape of `zip`, `mov`, `jsx`, `fbx` and `ply` (https://docs.higgsfield.ai/docs/concepts/requests). Also, whether batch workflows other than Ads Studio, such as Soul `batch_size: 4`, can return partial results plus `errors[]`.
10. **Queue headroom:** the queue-limit multiplier, plus our account's concurrency values and any per-model limits (read these from Console before launch) (https://docs.higgsfield.ai/docs/concepts/rate-limits).
11. **Telling 422s apart:** how to distinguish the idempotency-mismatch `422` from a validation `422` without parsing the message. The docs advise against parsing messages (https://docs.higgsfield.ai/docs/concepts/errors).
12. **Server-side timeouts:** the per-model timeout after which a request becomes `failed`. We need it to size reconciler deadlines (https://docs.higgsfield.ai/docs/help/faq).
13. **`expires_after`:** whether it is always present on submit receipts. The per-model "Accepted" examples, the index page and the quickstart omit it (https://docs.higgsfield.ai/docs/concepts/requests, https://docs.higgsfield.ai/docs/quickstart).
14. **Account-level retention:** shorter account retention and invoice billing need a request to support@higgsfield.ai. Decide whether we want either (https://docs.higgsfield.ai/docs/enterprise/overview).
15. **Key host (resolved):** the template links to `open.higgsfield.ai/api-keys`, while the docs say `console.higgsfield.ai` (https://docs.higgsfield.ai/docs/authentication). `console.higgsfield.ai` 301-redirects to `open.higgsfield.ai` (observed 2026-10-24, §1), so it is one Console; decisions.md 3.2 records this. The `Key id:secret` format is confirmed when the owner creates the key.
16. **Status polling limits:** any rate limit on `GET /requests/{id}/status` for a reconciler polling many jobs (https://docs.higgsfield.ai/docs/concepts/rate-limits).

# JUST TALK TAMIL – Cloudflare starter package

## Files
- `index.html` – frontend
- `worker.js` – Cloudflare Worker API
- `schema.sql` – D1 tables

## 1. Create D1 database
Cloudflare Dashboard → Workers & Pages → D1 → Create database.
Run all SQL in `schema.sql` in the D1 Console.

## 2. Worker bindings
Worker Settings → Bindings:
- D1 database binding name: `DB`
- R2 bucket binding name: `MEDIA`

Create an R2 bucket, then bind it as `MEDIA`.

## 3. Email OTP
This Worker uses Resend API from a Cloudflare Worker:
- Verify a sending domain in Resend.
- Create a Resend API key.
- Add Worker secrets:
  - `RESEND_API_KEY` = your secret key
  - `FROM_EMAIL` = verified sender, e.g. `JUST TALK TAMIL <noreply@yourdomain.com>`
  - `APP_ORIGIN` = exact website origin, e.g. `https://your-site.pages.dev`
Do not put API keys in `index.html` or GitHub.

## 4. Deploy Worker
Create/replace Worker code with `worker.js`, save and deploy.
Set Worker URL in `index.html` constant `API`.

## 5. Publish frontend
Upload `index.html` to GitHub repository root. Enable GitHub Pages, or connect the repository to Cloudflare Pages. Set `APP_ORIGIN` to the exact deployed site URL.

## Important limitations of this initial integrated version
- Temporary account cap currently counts all temporary accounts created on the current UTC date; it is not a per-IP/device abuse-proof system.
- Temporary account cleanup after logout is not yet implemented.
- Public and private text chat APIs are implemented. Group room membership/creation and access control need to be added before public launch.
- Photo/voice upload stores files in R2 and enforces the last 5 photos / last 2 voice files per user across all chats. Media listing, authenticated download and chat attachment display need to be added.
- Live Voice button only requests microphone access; it is NOT yet a real multi-user WebRTC call. A signaling server, call invitations, room membership, and peer connection UI are required.
- Badge display lists the 15 thresholds, but verified active-time tracking and cross-device anti-cheat accounting are not implemented.
- Password reset request sends OTP but reset completion is not implemented.
- The requested five-day inactive-account deletion policy, chat auto-expiry, admin moderation, reports/blocks, and privacy controls are not implemented.
- Do not launch publicly until authentication rate limits, abuse protection, data retention/deletion, media access control, group authorization, and privacy policy are completed and tested.

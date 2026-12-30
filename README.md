# White Velvet — premium Three.js website

A production-oriented Next.js rebuild for White Velvet in Västerås.

## Highlights

- A fixed Three.js / React Three Fiber fabric scene that continues through the **entire website** and reacts to scroll + pointer movement.
- Graceful fallback to a static background for reduced motion and devices without WebGL.
- Premium Scandinavian responsive UI.
- Real White Velvet service / before-after imagery referenced from the current site.
- Multi-step booking request flow with client validation, honeypot spam field and server-side validation.
- Optional booking email delivery via Resend HTTP API (no SDK required).
- SEO metadata, LocalBusiness JSON-LD, sitemap and robots.
- GDPR-oriented privacy / cookie placeholders.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

Before pushing, run:

```bash
npm run typecheck
npm run lint
npm run build
```

## Production booking delivery

Set these environment variables in Vercel:

```bash
RESEND_API_KEY=...
BOOKING_FROM_EMAIL=White Velvet <booking@your-verified-domain.se>
BOOKING_TO_EMAIL=info@white-velvet.com
```

Without those variables, the booking route validates requests and logs a reference in development. In production it returns `503`, so the form shows an error instead of silently losing bookings.

The route sends the business email first and treats that as the result of the request; the customer confirmation is best-effort. Requests are limited per IP and per email address, but the counters are in memory and per server instance. For stricter limits, move them to a shared store.

## Loopia hosting

`npm run build:loopia` builds the site as plain files with a PHP booking script. See [loopia/README.md](loopia/README.md).

## Content that should be confirmed before launch

The current White Velvet site is inconsistent about `Båt & husbil` vs `Garagerengöring`. This build preserves both as booking options while presenting Båt & husbil as the fourth visible service. Confirm the final service list with the client before launch.

Legal text under `/integritet` and `/cookies` is intentionally a launch placeholder, not legal advice.

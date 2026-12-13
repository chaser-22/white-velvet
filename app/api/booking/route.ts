import { NextResponse } from "next/server";
import { bookingServices, timeSlots } from "@/lib/content";

export const runtime = "nodejs";

const allowedServices = new Set(bookingServices);
const allowedTimes = new Set(timeSlots);

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 5;
const MAX_REQUESTS_PER_EMAIL = 3;
const MAX_TRACKED_KEYS = 5000;

// Best-effort abuse protection: counters live per server instance, so on
// serverless they reset on cold starts and are not shared between instances.
const rateCounters = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(key: string, max: number) {
  const now = Date.now();

  if (rateCounters.size >= MAX_TRACKED_KEYS) {
    for (const [existing, entry] of rateCounters) {
      if (entry.resetAt <= now) rateCounters.delete(existing);
    }
    if (rateCounters.size >= MAX_TRACKED_KEYS) rateCounters.clear();
  }

  const entry = rateCounters.get(key);
  if (!entry || entry.resetAt <= now) {
    rateCounters.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }

  entry.count += 1;
  return entry.count > max;
}

function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip") || "";
}

function clean(value: unknown, max = 1000) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[<>]/g, "").slice(0, max);
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function validEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;

  // Round-trip so impossible dates such as 2026-02-31 are rejected.
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return false;

  // The sv-SE locale formats as YYYY-MM-DD, so plain string comparison is safe.
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date());
  return date >= today;
}

type EmailMessage = {
  to: string;
  replyTo: string;
  subject: string;
  html: string;
};

async function deliverEmail(label: string, message: EmailMessage) {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.BOOKING_FROM_EMAIL,
        to: [message.to],
        reply_to: message.replyTo,
        subject: message.subject,
        html: message.html,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) console.error("Booking email rejected", { label, status: response.status });
    return response.ok;
  } catch (error) {
    console.error("Booking email failed", { label, error: error instanceof Error ? error.name : "unknown" });
    return false;
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();

    // Honeypot field: real users never see this.
    if (clean(body.company, 200)) return NextResponse.json({ ok: true, reference: "WV-OK" });

    const payload = {
      service: clean(body.service, 100),
      details: clean(body.details),
      size: clean(body.size, 300),
      address: clean(body.address, 300),
      postalCode: clean(body.postalCode, 20),
      city: clean(body.city, 100),
      date: clean(body.date, 20),
      time: clean(body.time, 50),
      name: clean(body.name, 150),
      phone: clean(body.phone, 80),
      email: clean(body.email, 200).toLowerCase(),
      message: clean(body.message, 2000),
      consent: body.consent === true,
    };

    if (payload.email && !validEmail(payload.email)) {
      return NextResponse.json({ error: "Ange en giltig e-postadress." }, { status: 400 });
    }

    if (payload.date && !validDate(payload.date)) {
      return NextResponse.json({ error: "Välj ett giltigt datum, tidigast dagens datum." }, { status: 400 });
    }

    if (
      !allowedServices.has(payload.service) ||
      !payload.address ||
      !payload.city ||
      !payload.date ||
      !allowedTimes.has(payload.time) ||
      !payload.name ||
      !payload.phone ||
      !payload.email ||
      !payload.consent
    ) {
      return NextResponse.json({ error: "Kontrollera de obligatoriska fälten." }, { status: 400 });
    }

    // Checked after validation so correcting a typo does not use up an attempt.
    const ip = clientIp(request);
    if (
      (ip && isRateLimited(`ip:${ip}`, MAX_REQUESTS_PER_IP)) ||
      isRateLimited(`email:${payload.email}`, MAX_REQUESTS_PER_EMAIL)
    ) {
      return NextResponse.json(
        { error: "För många förfrågningar. Försök igen senare eller ring oss direkt." },
        { status: 429 },
      );
    }

    const reference = `WV-${Date.now().toString().slice(-7)}`;

    // Optional production email delivery using Resend's HTTPS API.
    // Set RESEND_API_KEY, BOOKING_FROM_EMAIL and BOOKING_TO_EMAIL in Vercel.
    if (process.env.RESEND_API_KEY && process.env.BOOKING_FROM_EMAIL && process.env.BOOKING_TO_EMAIL) {
      const e = Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, typeof value === "string" ? escapeHtml(value) : value]));

      const adminHtml = `
        <h2>Ny bokningsförfrågan ${reference}</h2>
        <p><strong>Tjänst:</strong> ${e.service}</p>
        <p><strong>Kund:</strong> ${e.name} · ${e.phone} · ${e.email}</p>
        <p><strong>Plats:</strong> ${e.address}, ${e.postalCode} ${e.city}</p>
        <p><strong>Önskad tid:</strong> ${e.date} · ${e.time}</p>
        <p><strong>Omfattning:</strong> ${e.size || "—"}</p>
        <p><strong>Behov:</strong> ${e.details || "—"}</p>
        <p><strong>Meddelande:</strong> ${e.message || "—"}</p>
      `;

      // Only validated, non-free-text values go here: the recipient address is
      // unverified, so this email must not be able to carry a sender's message.
      const customerHtml = `
        <h2>Tack för din förfrågan</h2>
        <p>Vi har tagit emot din bokningsförfrågan hos White Velvet.</p>
        <p><strong>Referens:</strong> ${reference}</p>
        <p><strong>Tjänst:</strong> ${e.service}</p>
        <p><strong>Önskad tid:</strong> ${e.date} · ${e.time}</p>
        <p>Tiden är inte bekräftad ännu. White Velvet återkommer så snart som möjligt med en bekräftelse eller ett alternativ.</p>
      `;

      // The business copy decides success. Sending it first means a bad customer
      // address cannot report failure for a request that was actually received.
      const adminDelivered = await deliverEmail("admin", {
        to: process.env.BOOKING_TO_EMAIL,
        replyTo: payload.email,
        subject: `Ny bokningsförfrågan · ${payload.service} · ${reference}`,
        html: adminHtml,
      });

      if (!adminDelivered) {
        return NextResponse.json({ error: "Förfrågan kunde inte levereras." }, { status: 502 });
      }

      await deliverEmail("customer", {
        to: payload.email,
        replyTo: process.env.BOOKING_TO_EMAIL,
        subject: `White Velvet · vi har tagit emot din förfrågan (${reference})`,
        html: customerHtml,
      });
    } else if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Bokningskanalen är inte konfigurerad ännu." }, { status: 503 });
    } else {
      console.info("Development booking received", { reference, service: payload.service });
    }

    return NextResponse.json({ ok: true, reference });
  } catch {
    return NextResponse.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  }
}

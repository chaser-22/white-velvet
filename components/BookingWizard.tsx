"use client";

import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { CSSProperties, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { bookingServices, timeSlots } from "@/lib/content";

const labels = ["Tjänst", "Detaljer", "Plats", "Tid", "Kontakt", "Klart"];
const genericError = "Förfrågan kunde inte skickas. Försök igen eller ring oss direkt.";

type FormData = {
  service: string;
  details: string;
  size: string;
  address: string;
  postalCode: string;
  city: string;
  date: string;
  time: string;
  name: string;
  phone: string;
  email: string;
  message: string;
  consent: boolean;
  company: string;
};

const initial: FormData = {
  service: "",
  details: "",
  size: "",
  address: "",
  postalCode: "",
  city: "Västerås",
  date: "",
  time: "",
  name: "",
  phone: "",
  email: "",
  message: "",
  consent: false,
  company: "",
};

export default function BookingWizard() {
  const [step, setStep] = useState(0);
  const [data, setData] = useState<FormData>(initial);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [reference, setReference] = useState("");
  const [errorMessage, setErrorMessage] = useState(genericError);
  const [today, setToday] = useState("");
  const [transitioning, setTransitioning] = useState(false);
  const [direction, setDirection] = useState<"forward" | "backward">("forward");
  const reducedMotion = useRef(false);
  const transitionTimer = useRef<number | null>(null);

  useEffect(() => {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
    setToday(local.toISOString().slice(0, 10));
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      reducedMotion.current = media.matches;
    };

    sync();
    media.addEventListener("change", sync);

    return () => {
      media.removeEventListener("change", sync);
      if (transitionTimer.current !== null) window.clearTimeout(transitionTimer.current);
    };
  }, []);

  const update = <K extends keyof FormData>(key: K, value: FormData[K]) => setData((d) => ({ ...d, [key]: value }));

  function moveToStep(next: number, nextDirection: "forward" | "backward") {
    if (transitioning || next === step) return;

    // Functional update: after a retry this closure can still hold the old "error".
    setStatus((current) => (current === "error" ? "idle" : current));
    setDirection(nextDirection);

    if (reducedMotion.current) {
      setStep(next);
      return;
    }

    setTransitioning(true);
    if (transitionTimer.current !== null) window.clearTimeout(transitionTimer.current);

    transitionTimer.current = window.setTimeout(() => {
      setStep(next);
      setTransitioning(false);
      transitionTimer.current = null;
    }, 170);
  }

  const canNext = useMemo(() => {
    if (step === 0) return Boolean(data.service);
    if (step === 2) return Boolean(data.address && data.city);
    if (step === 3) return Boolean(data.date && data.time);
    if (step === 4) return Boolean(data.name && data.phone && data.email && data.consent);
    return true;
  }, [data, step]);

  async function submit(event: FormEvent) {
    event.preventDefault();

    // Pressing Enter in an earlier step's field can submit the form implicitly.
    if (step !== 4 || status === "loading") return;

    setStatus("loading");
    try {
      const response = await fetch("/api/booking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (!response.ok) {
        setErrorMessage(typeof result.error === "string" ? result.error : genericError);
        setStatus("error");
        return;
      }
      setReference(result.reference);
      setStatus("success");
      moveToStep(5, "forward");
    } catch {
      setErrorMessage(genericError);
      setStatus("error");
    }
  }

  return (
    <div className="section-shell booking" id="boka">
      <div className="booking-shell">
        <div className="booking-heading">
          <h2>Boka på några minuter.</h2>
          <p>Välj tjänst och önskad tid. White Velvet bekräftar bokningen efteråt.</p>
        </div>

        <form
          onSubmit={submit}
          className="booking-card"
          noValidate
          aria-busy={transitioning || status === "loading"}
        >
          <div
            className="booking-progress"
            aria-label={`Steg ${step + 1} av ${labels.length}`}
            style={{ "--booking-progress": `${(step / (labels.length - 1)) * 100}%` } as CSSProperties}
          >
            {labels.map((label, i) => (
              <div className={i <= step ? "active" : ""} key={label} aria-current={i === step ? "step" : undefined}>
                <span key={i < step ? "done" : "number"}>{i < step ? <Check size={13} /> : i + 1}</span>
                <small>{label}</small>
              </div>
            ))}
          </div>

          <div className="booking-step" aria-live="polite">
            <div
              className={`booking-step-panel direction-${direction} ${transitioning ? "is-exiting" : ""}`}
              key={step}
            >
            {step === 0 && (
              <>
                <h3>Vad vill du boka?</h3>
                <div className="choice-grid">
                  {bookingServices.map((service) => (
                    <button
                      type="button"
                      key={service}
                      className={data.service === service ? "choice selected" : "choice"}
                      onClick={() => update("service", service)}
                      aria-pressed={data.service === service}
                    >
                      <span>{service}</span>
                      {data.service === service && <Check size={17} />}
                    </button>
                  ))}
                </div>
              </>
            )}

            {step === 1 && (
              <>
                <h3>Berätta lite mer.</h3>
                <div className="field-grid">
                  <label>
                    <span>Omfattning / antal</span>
                    <input value={data.size} onChange={(e) => update("size", e.target.value)} placeholder="Ex. 1 soffa + 2 fåtöljer" />
                  </label>
                  <label>
                    <span>Fläckar eller särskilda behov</span>
                    <input value={data.details} onChange={(e) => update("details", e.target.value)} placeholder="Ex. kaffe, lukt, husdjur" />
                  </label>
                </div>
                <label>
                  <span>Övriga detaljer</span>
                  <textarea value={data.message} onChange={(e) => update("message", e.target.value)} placeholder="Allt som kan hjälpa oss att förbereda uppdraget." rows={4} />
                </label>
              </>
            )}

            {step === 2 && (
              <>
                <h3>Var ska vi komma?</h3>
                <label><span>Adress *</span><input required value={data.address} onChange={(e) => update("address", e.target.value)} placeholder="Gatuadress" /></label>
                <div className="field-grid">
                  <label><span>Postnummer</span><input value={data.postalCode} onChange={(e) => update("postalCode", e.target.value)} placeholder="72X XX" inputMode="numeric" /></label>
                  <label><span>Ort *</span><input required value={data.city} onChange={(e) => update("city", e.target.value)} /></label>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <h3>När passar det?</h3>
                <p className="step-note">Välj en önskad tid. Detta är ännu inte en bekräftad bokning.</p>
                <div className="field-grid">
                  <label><span>Önskat datum *</span><input required type="date" min={today || undefined} value={data.date} onChange={(e) => update("date", e.target.value)} /></label>
                  <label>
                    <span>Tidsfönster *</span>
                    <select required value={data.time} onChange={(e) => update("time", e.target.value)}>
                      <option value="">Välj tid</option>
                      {timeSlots.map((slot) => <option key={slot}>{slot}</option>)}
                    </select>
                  </label>
                </div>
              </>
            )}

            {step === 4 && (
              <>
                <h3>Hur når vi dig?</h3>
                <div className="field-grid">
                  <label><span>Namn *</span><input required value={data.name} onChange={(e) => update("name", e.target.value)} autoComplete="name" /></label>
                  <label><span>Telefon *</span><input required value={data.phone} onChange={(e) => update("phone", e.target.value)} autoComplete="tel" inputMode="tel" /></label>
                </div>
                <label><span>E-post *</span><input required type="email" value={data.email} onChange={(e) => update("email", e.target.value)} autoComplete="email" /></label>
                <label className="hidden-field" aria-hidden="true">Company<input tabIndex={-1} value={data.company} onChange={(e) => update("company", e.target.value)} autoComplete="off" /></label>
                <label className="consent-row">
                  <input type="checkbox" checked={data.consent} onChange={(e) => update("consent", e.target.checked)} />
                  <span>Jag godkänner att White Velvet använder mina uppgifter för att hantera denna bokningsförfrågan enligt <Link href="/integritet" target="_blank">integritetspolicyn</Link>. *</span>
                </label>
              </>
            )}

            {step === 5 && status === "success" && (
              <div className="success-state" role="status">
                <div className="success-icon"><Check size={28} /></div>
                <p className="step-kicker">FÖRFRÅGAN MOTTAGEN</p>
                <h3>Tack, {data.name.split(" ")[0]}.</h3>
                <p>Din bokningsförfrågan är registrerad. White Velvet återkommer för att bekräfta datum och tid.</p>
                <div className="summary-box">
                  <div><span>Tjänst</span><strong>{data.service}</strong></div>
                  <div><span>Önskad tid</span><strong>{data.date} · {data.time}</strong></div>
                  <div><span>Referens</span><strong>{reference}</strong></div>
                </div>
              </div>
            )}
            </div>
          </div>

          {step < 5 && (
            <div className="booking-controls">
              <button type="button" className="button button-ghost" disabled={step === 0 || status === "loading" || transitioning} onClick={() => moveToStep(Math.max(0, step - 1), "backward")}>
                <ArrowLeft size={16} /> Tillbaka
              </button>
              {/* Browser translators move text into their own elements. React then crashes if it
                  has to remove that text itself, so changing labels are swapped as whole elements (by key). */}
              {step < 4 ? (
                <button key="next" type="button" className="button button-light" disabled={!canNext || transitioning} onClick={() => moveToStep(step + 1, "forward")}>
                  Fortsätt <ArrowRight size={16} />
                </button>
              ) : (
                <button key="send" type="submit" className="button button-light" disabled={!canNext || status === "loading" || transitioning}>
                  {status === "loading" ? (
                    <span key="sending" style={{ display: "contents" }}><Loader2 className="spin" size={16} /> Skickar…</span>
                  ) : (
                    <span key="idle" style={{ display: "contents" }}>Skicka förfrågan <ArrowRight size={16} /></span>
                  )}
                </button>
              )}
            </div>
          )}
          {status === "error" && <p className="form-error" role="alert">{errorMessage}</p>}
        </form>
      </div>
    </div>
  );
}

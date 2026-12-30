import type { Metadata } from "next";
import Link from "next/link";
import { contact } from "@/lib/content";

export const metadata: Metadata = {
  title: "Integritetspolicy",
  alternates: { canonical: "/integritet" },
  openGraph: { url: "/integritet" },
};

// TODO: add the company's legal name and organisation number (e-handelslagen 8 §).
export default function PrivacyPage() {
  return (
    <main className="legal-page">
      <Link href="/" className="legal-back">← White Velvet</Link>
      <p className="eyebrow">INTEGRITET</p>
      <h1>Integritets&shy;policy</h1>
      <p>
        White Velvet, {contact.address}, 723 49 {contact.city}, ansvarar för dina personuppgifter. Du når oss på{" "}
        <a href={`mailto:${contact.email}`}>{contact.email}</a> eller{" "}
        <a href={`tel:${contact.phoneHref}`}>{contact.phoneDisplay}</a>.
      </p>
      <h2>Vad vi använder och varför</h2>
      <p>När du bokar eller kontaktar oss använder vi uppgifterna du lämnar, till exempel namn, telefon, e-post och adress, för att svara, boka och utföra uppdraget (avtal) och för fakturering och bokföring (lagkrav). För att stoppa missbruk av formuläret och för kontakten med företagskunder stöder vi oss på berättigat intresse. Utan uppgifterna kan vi inte ta emot din förfrågan.</p>
      <h2>Vem som får dem</h2>
      <p>Vi säljer dem aldrig. Loopia AB driver vår webbplats och e-post. Vid behov delar vi uppgifter med vår redovisningskonsult och med myndigheter.</p>
      <h2>Hur länge</h2>
      <p>Förfrågningar som inte leder till uppdrag sparas i högst 12 månader, uppgifter om utförda uppdrag i två år och bokföringsunderlag i sju år.</p>
      <h2>Dina rättigheter</h2>
      <p>
        Du kan begära att få se, rätta eller radera dina uppgifter, begränsa eller invända mot användningen och få ut dem för att flytta dem. Du kan också klaga till Integritetsskyddsmyndigheten, <a href="https://www.imy.se">imy.se</a>.
      </p>
    </main>
  );
}

// מדמון – הפקת טיוטת חשבונית מס-קבלה בסאמיט מתוך הזמנה ביומן.
// מפתח סאמיט נשמר בסודות של Supabase (SUMIT_COMPANY_ID, SUMIT_API_KEY) ולא יוצא לדפדפן.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type Pay = { kind?: string; amount?: number; method?: string; note?: string; at?: string };

const pad = (n: number) => String(n).padStart(2, "0");
const dmy = (s: string) => { const [y, m, d] = s.split("-"); return `${d}/${m}/${y}`; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function paymentEntry(p: Pay) {
  const amount = Math.round((Number(p.amount) || 0) * 100) / 100;
  const note = String(p.note || "").trim();
  const due = (p.at || "").slice(0, 10) || today();
  if (p.method === "cash") return { Amount: amount, Details_Cash: {} };
  if (p.method === "transfer") return { Amount: amount, Details_BankTransfer: { Reference: note || null, DueDate: due } };
  if (p.method === "credit") {
    const last4 = (note.match(/(?:^|\D)(\d{4})(?!\d)/) || [])[1] || null;
    return { Amount: amount, Details_CreditCard: { Last4Digits: last4, Payments: 1 } };
  }
  return { Amount: amount, Details_Other: { Type: "אחר", Description: note || null, DueDate: due } };
}

const METHOD: Record<string, string> = { cash: "מזומן", transfer: "העברה", credit: "אשראי" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ ok: false, message: "POST בלבד" }, 405);
  try {
    // רק חברי היומן (אותה רשימת מורשים של האפליקציה)
    const auth = req.headers.get("Authorization") || "";
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: member, error: mErr } = await sb.rpc("is_member");
    if (mErr || member !== true) return reply({ ok: false, code: "forbidden", message: "אין הרשאה להפיק חשבונית" }, 403);

    const companyId = Number(Deno.env.get("SUMIT_COMPANY_ID") || 0);
    const apiKey = Deno.env.get("SUMIT_API_KEY") || "";
    if (!companyId || !apiKey) {
      return reply({ ok: false, code: "missing_keys", message: "פרטי החיבור לסאמיט עדיין לא הוזנו (מספר חברה ומפתח API)" });
    }

    const { booking: b, unitName, dryRun } = await req.json();
    if (!b || b.type === "block") return reply({ ok: false, code: "bad_request", message: "הזמנה לא תקינה" }, 400);
    const total = Math.round((Number(b.total) || 0) * 100) / 100;
    const pays: Pay[] = Array.isArray(b.payments) ? b.payments.filter((p: Pay) => (Number(p.amount) || 0) > 0) : [];
    const paid = Math.round(pays.reduce((a, p) => a + (Number(p.amount) || 0), 0) * 100) / 100;
    if (total <= 0) return reply({ ok: false, code: "no_total", message: "להזמנה אין מחיר" });
    if (!pays.length) return reply({ ok: false, code: "no_payments", message: "אין תשלומים רשומים בהזמנה" });
    if (Math.abs(paid - total) > 0.009) {
      return reply({ ok: false, code: "mismatch", message: `סכום התשלומים (${paid} ₪) לא שווה למחיר ההזמנה (${total} ₪)` });
    }

    const nights = Number(b.nights) || 1;
    const line = `${unitName || "צימר"} · ${dmy(b.arrival)}–${dmy(b.departure)} · ${nights === 1 ? "לילה אחד" : nights + " לילות"}`;
    const payNotes = pays
      .filter((p) => String(p.note || "").trim())
      .map((p) => `${METHOD[p.method || ""] || "תשלום"} ${p.amount} ₪: ${String(p.note).trim()}`);
    const descParts = [String(b.notes || "").trim(), ...payNotes].filter(Boolean);

    // כרטיס הלקוח מהיומן (כתובת, עיר, ת.ז/ח.פ, מייל) – מהמסד, כך שזה עובד גם בגרסאות ישנות של האפליקציה
    let cust: Record<string, any> = {};
    const cid = String(b.customerId || "").trim();
    if (cid) {
      const { data: rows } = await sb.from("docs").select("collection,data").in("collection", ["olr_customers", "customers"]).eq("id", cid);
      for (const c of ["olr_customers", "customers"]) {
        const r = (rows || []).find((x: any) => x.collection === c);
        if (r && r.data) cust = { ...cust, ...r.data };
      }
    }
    const str = (v: unknown) => String(v ?? "").trim();
    // טלפון ראשון בלבד (בצ'ק-אין לפעמים רשומים כמה מספרים בשדה אחד)
    const firstPhone = (v: unknown) => (str(v).split(/[\/,;|\n]+|\s{2,}|\sאו\s/).map((x) => x.trim()).find((x) => x.replace(/\D/g, "").length >= 9) || str(v));
    const phone = firstPhone(b.phone) || firstPhone(cust.phone);
    const address = str(cust.address);
    const city = str(cust.city);
    const idNum = str(cust.idNum).replace(/[^\d]/g, "");
    const body = {
      Credentials: { CompanyID: companyId, APIKey: apiKey },
      Details: {
        Type: 1, // InvoiceAndReceipt – חשבונית מס-קבלה
        IsDraft: true,
        Customer: {
          Name: String(b.guestName || "").trim() || "לקוח",
          Phone: phone || null,
          EmailAddress: str(b.email) || str(cust.email) || null,
          Address: address || null,
          City: city || null,
          CompanyNumber: idNum || null,
          SearchMode: phone ? 5 : 0, // לפי טלפון, כדי לא לפתוח כרטיס לקוח כפול
        },
        Description: descParts.length ? descParts.join("\n") : null,
      },
      Items: [{ Quantity: 1, UnitPrice: total, TotalPrice: total, Item: { Name: "לינה", SearchMode: 0 }, Description: line }],
      Payments: pays.map(paymentEntry),
      VATIncluded: true,
    };
    if (dryRun) {
      const safe = { ...body, Credentials: { CompanyID: companyId, APIKey: "***" } };
      return reply({ ok: true, dryRun: true, body: safe });
    }

    const r = await fetch("https://api.sumit.co.il/accounting/documents/create/", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Language": "he" },
      body: JSON.stringify(body),
    });
    const out = await r.json().catch(() => null);
    const success = out && (out.Status === 0 || out.Status === "Success");
    if (!success || !out.Data) {
      console.error("sumit error", r.status, out && out.Status, out && out.TechnicalErrorDetails);
      return reply({ ok: false, code: "sumit", message: (out && out.UserErrorMessage) || `שגיאה מסאמיט (${r.status})` });
    }
    const d = out.Data;
    return reply({
      ok: true,
      documentId: d.DocumentID,
      documentNumber: d.DocumentNumber ?? null,
      customerId: d.CustomerID ?? null,
      url: d.DocumentDownloadURL ?? null,
    });
  } catch (e) {
    console.error(e);
    return reply({ ok: false, code: "exception", message: "תקלה בהפקת החשבונית" }, 500);
  }
});


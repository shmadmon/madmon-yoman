// מדמון – "עזרה": שאלות חופשיות על המידע ביומן (הזמנות, לקוחות, הכנסות).
// קורא בלבד. המפתח של Claude נשמר בסודות של Supabase (ANTHROPIC_API_KEY) ולא יוצא לדפדפן.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MODEL = Deno.env.get("ASK_MODEL") || "claude-sonnet-5-5";
const BCOLS = "id,guest_name,phone,customer_id,unit_id,arrival,departure,nights,total,paid_sum,paid_flag,status,adults,kids,babies,source,notes,internal_notes,group_of";

const tools = [
  {
    name: "search_bookings",
    description:
      "חיפוש הזמנות ביומן (כולל כל ההיסטוריה מהמערכת הישנה). כל הפרמטרים אופציונליים ומצטרפים ב-AND. " +
      "name = חלק משם האורח (למשל שם משפחה). phone = ספרות מהטלפון. unit_id = מזהה יחידה (u1..u11). " +
      "from/to = הזמנות שחופפות לטווח התאריכים (YYYY-MM-DD). order: arrival_desc (ברירת מחדל) או arrival_asc. limit עד 100. " +
      "הערה: group_of מסמן יחידה נוספת של הזמנה קבוצתית – המחיר רשום רק על ההזמנה הראשית. paid_flag=true או paid_sum>=total = שולם.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" }, phone: { type: "string" }, unit_id: { type: "string" },
        from: { type: "string" }, to: { type: "string" },
        order: { type: "string", enum: ["arrival_desc", "arrival_asc"] }, limit: { type: "integer" },
      },
    },
  },
  {
    name: "search_customers",
    description: "חיפוש לקוחות לפי חלק מהשם או ספרות מהטלפון, או לפי דירוג (bad / regular / vip). מחזיר פרטי קשר, עיר, דירוג והערות.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string" }, phone: { type: "string" }, rating: { type: "string", enum: ["bad", "vip"] }, limit: { type: "integer" } },
    },
  },
  {
    name: "stats",
    description:
      "סיכום מספרי של הזמנות שתאריך ההגעה שלהן בטווח from..to (כולל): מספר הזמנות, לילות, סך מחירים (total), סך ששולם. " +
      "group_by: none / unit / month / source. מתעלם מהזמנות מבוטלות.",
    input_schema: {
      type: "object",
      properties: { from: { type: "string" }, to: { type: "string" }, group_by: { type: "string", enum: ["none", "unit", "month", "source"] } },
      required: ["from", "to"],
    },
  },
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ ok: false, message: "POST בלבד" }, 405);
  try {
    const auth = req.headers.get("Authorization") || "";
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: member, error: mErr } = await sb.rpc("is_member");
    if (mErr || member !== true) return reply({ ok: false, code: "forbidden", message: "אין הרשאה" }, 403);

    const apiKey = Deno.env.get("ANTHROPIC_API_KEY") || "";
    if (!apiKey) return reply({ ok: false, code: "missing_key", message: "העזרה עוד לא הופעלה – חסר מפתח של Claude (ANTHROPIC_API_KEY) בהגדרות של Supabase." });

    const { question, history } = await req.json();
    const q = String(question || "").trim().slice(0, 1000);
    if (!q) return reply({ ok: false, message: "לא נכתבה שאלה" }, 400);

    // יחידות
    const { data: cfg } = await sb.from("docs").select("data").eq("collection", "config").eq("id", "settings").maybeSingle();
    const units: { id: string; name: string }[] = (cfg?.data?.units && Array.isArray(cfg.data.units)) ? cfg.data.units :
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ id: "u" + n, name: "צימר " + n })).concat([{ id: "u11", name: "צימר 10" }, { id: "u10", name: "חדר אוכל" }]);
    const uname = (id: string) => (units.find((u) => u.id === id) || { name: id }).name;

    const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");
    const like = (s: string) => "%" + s.replace(/[%_,()]/g, " ").trim() + "%";

    async function run(name: string, inp: any): Promise<unknown> {
      if (name === "search_bookings") {
        let x = sb.from("v_bookings").select(BCOLS);
        if (inp.name) x = x.ilike("guest_name", like(inp.name));
        if (inp.phone && digits(inp.phone)) x = x.ilike("phone_digits", "%" + digits(inp.phone) + "%");
        if (inp.unit_id) x = x.eq("unit_id", inp.unit_id);
        if (inp.from) x = x.gt("departure", inp.from);
        if (inp.to) x = x.lte("arrival", inp.to);
        x = x.order("arrival", { ascending: inp.order === "arrival_asc" }).limit(Math.min(Number(inp.limit) || 30, 100));
        const { data, error } = await x;
        if (error) return { error: error.message };
        return (data || []).map((b: any) => ({ ...b, unit: uname(b.unit_id) }));
      }
      if (name === "search_customers") {
        let x = sb.from("v_customers").select("id,name,phone,email,city,address,rating,rating_note,vip_old,blacklist_old,notes");
        if (inp.name) x = x.ilike("name", like(inp.name));
        if (inp.phone && digits(inp.phone)) x = x.ilike("phones_digits", "%" + digits(inp.phone) + "%");
        if (inp.rating === "vip") x = x.or("rating.eq.vip,and(rating.is.null,vip_old.eq.true)");
        if (inp.rating === "bad") x = x.or("rating.eq.bad,and(rating.is.null,blacklist_old.eq.true)");
        const { data, error } = await x.limit(Math.min(Number(inp.limit) || 20, 50));
        return error ? { error: error.message } : data;
      }
      if (name === "stats") {
        const rows: any[] = [];
        for (let off = 0; off < 20000; off += 1000) {
          const { data, error } = await sb.from("v_bookings").select("unit_id,arrival,nights,total,paid_sum,paid_flag,status,source,group_of")
            .gte("arrival", inp.from).lte("arrival", inp.to).neq("status", "cancelled").range(off, off + 999);
          if (error) return { error: error.message };
          rows.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
        const key = (r: any) => inp.group_by === "unit" ? uname(r.unit_id) : inp.group_by === "month" ? String(r.arrival).slice(0, 7) : inp.group_by === "source" ? (r.source || "לא צוין") : "הכל";
        const g: Record<string, any> = {};
        for (const r of rows) {
          const k = key(r);
          const o = g[k] ||= { bookings: 0, unit_nights: 0, total: 0, paid: 0 };
          o.unit_nights += Number(r.nights) || 0;
          if (r.group_of) continue; // יחידה נוספת של הזמנה קבוצתית – לא נספרת כהזמנה נפרדת
          o.bookings++;
          o.total += Number(r.total) || 0;
          o.paid += r.paid_flag ? Number(r.total) || 0 : Number(r.paid_sum) || 0;
        }
        return { range: [inp.from, inp.to], groups: g };
      }
      return { error: "unknown tool" };
    }

    const now = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Jerusalem" }).slice(0, 10);
    const system =
      `אתה העוזר של יומן ההזמנות של "מדמון במירון" – מתחם צימרים במושב מירון. היום ${now}.\n` +
      `היחידות: ${units.map((u) => `${u.id}=${u.name}`).join(", ")}.\n` +
      "ענה בעברית, קצר וברור, רק על סמך מה שהכלים מחזירים. אם צריך – הפעל כמה חיפושים (למשל קודם לקוח לפי שם ואז הזמנות לפי טלפון שלו). " +
      "שמות ביומן לפעמים כתובים עם שם פרטי, בלי, או בכתיב שונה – נסה וריאציות (רק שם משפחה). " +
      "תאריכים כתוב בפורמט dd/mm/yyyy, וסכומים עם ₪. אם לא נמצא מידע – אמור זאת. אל תמציא. אתה רק קורא מידע ולא יכול לשנות כלום.";

    const msgs: any[] = [];
    for (const h of (Array.isArray(history) ? history.slice(-6) : [])) {
      if (h && h.q && h.a) { msgs.push({ role: "user", content: String(h.q).slice(0, 1000) }); msgs.push({ role: "assistant", content: String(h.a).slice(0, 3000) }); }
    }
    msgs.push({ role: "user", content: q });

    for (let step = 0; step < 8; step++) {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: MODEL, max_tokens: 1500, system, tools, messages: msgs }),
      });
      const out = await r.json().catch(() => null);
      if (!r.ok || !out) {
        console.error("anthropic", r.status, out && out.error);
        return reply({ ok: false, code: "api", message: "התשובה נכשלה (" + r.status + ")" + (out?.error?.message ? ": " + out.error.message : "") });
      }
      msgs.push({ role: "assistant", content: out.content });
      if (out.stop_reason !== "tool_use") {
        const text = (out.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").trim();
        return reply({ ok: true, answer: text || "לא נמצאה תשובה." });
      }
      const results = [];
      for (const c of out.content) {
        if (c.type !== "tool_use") continue;
        let res: unknown;
        try { res = await run(c.name, c.input || {}); } catch (e) { res = { error: String(e) }; }
        results.push({ type: "tool_result", tool_use_id: c.id, content: JSON.stringify(res).slice(0, 60000) });
      }
      msgs.push({ role: "user", content: results });
    }
    return reply({ ok: true, answer: "השאלה מורכבת מדי – נסה לנסח אותה בצורה ממוקדת יותר." });
  } catch (e) {
    console.error(e);
    return reply({ ok: false, code: "exception", message: "תקלה בעזרה" }, 500);
  }
});

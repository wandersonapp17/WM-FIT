// WM FIT — lembretes por notificação push (Supabase Edge Function).
// Chamada a cada 5 minutos pelo agendador (pg_cron). Não precisa editar nada aqui:
// as chaves ficam nos "Secrets" da função (VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT, CRON_SECRET).
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

// ---- decide-begin
const WD: any = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function localParts(now: Date, tz: string): any {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  });
  const p: any = {};
  for (const x of f.formatToParts(now)) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute, dow: WD[p.weekday] };
}

function daysBetween(a: string, b: string): number {
  return (Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5;
}

// Decide quais lembretes enviar agora para uma assinatura.
function decide(row: any, now: Date, ctx: any): any[] {
  const pr = row.prefs || {}, sent = row.sent || {}, data = ctx.data || {};
  const L = localParts(now, row.tz || "America/Sao_Paulo"), out: any[] = [];
  const due = (t: string) => {
    if (!t) return false;
    const [h, m] = t.split(":").map(Number);
    const d = L.min - (h * 60 + m);
    return d >= 0 && d < 10;
  };
  const once = (k: string) => sent[k] !== L.date;

  const t = pr.treino;
  if (t && t.on && (t.days || []).includes(L.dow) && due(t.time) && once("treino")) {
    const done = Object.values(data.sessions || {}).some((s: any) => s.date === L.date && s.fin);
    if (!done) {
      const day = (data.plan || [])[L.dow - 1];
      out.push({ key: "treino", title: "Hora do treino", body: day ? `Hoje: ${day.title}` : "Bora treinar!", url: "./index.html#workout" });
    }
  }
  const p = pr.peso;
  if (p && p.on && p.day === L.dow && due(p.time) && once("peso")) {
    const recent = (data.measures || []).some((m: any) => m.weight && daysBetween(m.date, L.date) <= 6);
    if (!recent) out.push({ key: "peso", title: "Dia de pesagem", body: "Registre seu peso e suas medidas da semana.", url: "./index.html#progress" });
  }
  const f = pr.fotos;
  if (f && f.on && f.day === L.dow && due(f.time) && once("fotos")) {
    if (!ctx.lastPhoto || daysBetween(ctx.lastPhoto, L.date) >= 13) {
      out.push({ key: "fotos", title: "Fotos de evolução", body: "Faz mais de duas semanas da última foto. Tire as de hoje.", url: "./index.html#progress" });
    }
  }
  const r = pr.relatorio;
  if (r && r.on && r.day === L.dow && due(r.time) && once("relatorio")) {
    out.push({ key: "relatorio", title: "Relatório da semana pronto", body: "Veja como foram seus treinos, sua dieta e sua evolução.", url: "./index.html#report" });
  }
  return out;
}
// ---- decide-end

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") || "mailto:eu@example.com",
  Deno.env.get("VAPID_PUBLIC")!,
  Deno.env.get("VAPID_PRIVATE")!,
);

const J = (o: any, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } });

async function deliver(row: any, n: any): Promise<boolean> {
  try {
    await webpush.sendNotification(row.sub, JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.key }));
    return true;
  } catch (e: any) {
    if (e.statusCode === 404 || e.statusCode === 410) await sb.from("wmfit_push").delete().eq("endpoint", row.endpoint);
    console.error("push falhou", e.statusCode, e.body);
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return J({});
  const body: any = await req.json().catch(() => ({}));

  // Botão "Enviar notificação de teste" do app (autenticado com o login do usuário).
  if (body.test) {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
    const { data: u } = await sb.auth.getUser(token);
    if (!u || !u.user) return J({ error: "não autorizado" }, 401);
    const { data: rows } = await sb.from("wmfit_push").select("*").eq("user_id", u.user.id);
    let ok = 0;
    for (const r of rows || []) if (await deliver(r, { key: "teste", title: "WM FIT", body: "Notificações funcionando! 💪", url: "./index.html" })) ok++;
    return J({ sent: ok, devices: (rows || []).length });
  }

  // Chamada do agendador.
  if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) return J({ error: "não autorizado" }, 401);
  const now = new Date();
  const { data: rows } = await sb.from("wmfit_push").select("*");
  const cache: any = {};
  let sent = 0;
  for (const row of rows || []) {
    const c = cache[row.user_id] ||= {};
    if (c.data === undefined) {
      const { data: b } = await sb.from("wmfit_backup").select("data").eq("user_id", row.user_id).maybeSingle();
      c.data = b ? b.data : null;
      const { data: ph } = await sb.from("wmfit_photos").select("date").eq("user_id", row.user_id).order("date", { ascending: false }).limit(1);
      c.lastPhoto = ph && ph[0] ? ph[0].date : null;
    }
    const todo = decide(row, now, c);
    if (!todo.length) continue;
    const L = localParts(now, row.tz || "America/Sao_Paulo");
    const mark = { ...(row.sent || {}) };
    for (const n of todo) if (await deliver(row, n)) { mark[n.key] = L.date; sent++; }
    await sb.from("wmfit_push").update({ sent: mark }).eq("endpoint", row.endpoint);
  }
  return J({ ok: true, devices: (rows || []).length, sent });
});

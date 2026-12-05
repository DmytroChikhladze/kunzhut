// План роботи «Кунжут» — серверна частина (Supabase Edge Function «board»).
//
// Кожен запит із додатка несе initData від Telegram. Функція перевіряє підпис
// токеном бота, тож підробити користувача неможливо. Далі — перевірка, що
// людина є в таблиці workers (доступ дає код ACCESS_CODE, який вводиться один раз).
//
// Потрібні секрети (Edge Functions → Secrets):
//   BOT_TOKEN    — токен бота від @BotFather
//   ACCESS_CODE  — код для нових працівників (придумай сам, 6+ символів)
// SUPABASE_URL і SUPABASE_SERVICE_ROLE_KEY Supabase підставляє автоматично.

import { createClient } from "jsr:@supabase/supabase-js@2";

const BOT_TOKEN = Deno.env.get("BOT_TOKEN") ?? "";
const ACCESS_CODE = (Deno.env.get("ACCESS_CODE") ?? "").trim().toLowerCase();
const MAX_AGE_SEC = 60 * 60 * 48; // initData дійсні 48 годин

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const LISTS = new Set(["tasks", "buy", "stop"]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}

class HttpError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

// ---------- Перевірка Telegram initData ----------

const enc = new TextEncoder();

async function hmac(key: Uint8Array, msg: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}

function hex(buf: Uint8Array) {
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

type TgUser = { id: number; name: string; username?: string };

async function verifyInitData(initData: string): Promise<TgUser> {
  if (!BOT_TOKEN) throw new HttpError(500, "no_bot_token");
  if (!initData) throw new HttpError(401, "no_init_data");

  const params = new URLSearchParams(initData);
  const hash = params.get("hash") ?? "";
  params.delete("hash");
  const checkString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secret = await hmac(enc.encode("WebAppData"), BOT_TOKEN);
  const expected = hex(await hmac(secret, checkString));
  if (!safeEqual(expected, hash)) throw new HttpError(401, "bad_signature");

  const authDate = Number(params.get("auth_date") ?? 0);
  if (!authDate || Date.now() / 1000 - authDate > MAX_AGE_SEC) throw new HttpError(401, "expired");

  const u = JSON.parse(params.get("user") ?? "null");
  if (!u?.id) throw new HttpError(401, "no_user");
  const name = [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.username || `ID ${u.id}`;
  return { id: u.id, name, username: u.username };
}

// ---------- Допоміжне ----------

function kyivToday() {
  // YYYY-MM-DD за київським часом
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kiev" }).format(new Date());
}

function cleanText(v: unknown, max: number) {
  const t = String(v ?? "").replace(/\s+/g, " ").trim();
  if (!t) throw new HttpError(400, "empty_text");
  return t.slice(0, max);
}

function cleanMultiline(v: unknown, max: number) {
  const t = String(v ?? "").replace(/\r/g, "").trim();
  if (!t) throw new HttpError(400, "empty_text");
  return t.slice(0, max);
}

function must<T>(res: { data: T; error: unknown }) {
  if (res.error) {
    console.error(res.error);
    throw new HttpError(500, "db_error");
  }
  return res.data;
}

async function loadState() {
  const [items, plans] = await Promise.all([
    db.from("items").select("*").order("created_at", { ascending: false }).limit(1000),
    db.from("plans").select("*").order("day", { ascending: false }).limit(90),
  ]);
  return { items: must(items), plans: must(plans), today: kyivToday() };
}

// ---------- Обробник ----------

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const user = await verifyInitData(String(body.initData ?? ""));
    const action = String(body.action ?? "state");

    const worker = must(
      await db.from("workers").select("telegram_id").eq("telegram_id", user.id).maybeSingle(),
    );

    // Новий працівник: вхід за кодом
    if (!worker) {
      if (action !== "join") return json({ needCode: true, me: { name: user.name } });
      const code = String(body.code ?? "").trim().toLowerCase();
      if (!ACCESS_CODE || !safeEqual(code, ACCESS_CODE)) {
        await new Promise((r) => setTimeout(r, 1200)); // гальмуємо підбір
        return json({ needCode: true, wrongCode: true, me: { name: user.name } });
      }
      must(await db.from("workers").upsert({ telegram_id: user.id, name: user.name, username: user.username }));
      return json({ me: { name: user.name }, ...(await loadState()) });
    }

    // Оновлюємо ім'я, якщо людина змінила його в Telegram
    await db.from("workers").update({ name: user.name, username: user.username }).eq("telegram_id", user.id);

    switch (action) {
      case "state":
      case "join":
        break;

      case "add": {
        const list = String(body.list);
        if (!LISTS.has(list)) throw new HttpError(400, "bad_list");
        must(await db.from("items").insert({ list, text: cleanText(body.text, 500), created_by: user.name }));
        break;
      }

      case "edit": {
        must(await db.from("items").update({ text: cleanText(body.text, 500) }).eq("id", Number(body.id)));
        break;
      }

      case "toggle": {
        const done = Boolean(body.done);
        must(
          await db.from("items")
            .update({ done, done_by: done ? user.name : null, done_at: done ? new Date().toISOString() : null })
            .eq("id", Number(body.id)),
        );
        break;
      }

      case "remove": {
        must(await db.from("items").delete().eq("id", Number(body.id)));
        break;
      }

      case "clearDone": {
        const list = String(body.list);
        if (list !== "tasks" && list !== "buy") throw new HttpError(400, "bad_list");
        must(await db.from("items").delete().eq("list", list).eq("done", true));
        break;
      }

      case "plan": {
        must(
          await db.from("plans").upsert({
            day: kyivToday(),
            text: cleanMultiline(body.text, 2000),
            updated_by: user.name,
            updated_at: new Date().toISOString(),
          }),
        );
        break;
      }

      default:
        throw new HttpError(400, "bad_action");
    }

    return json({ me: { name: user.name }, ...(await loadState()) });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code }, e.status);
    console.error(e);
    return json({ error: "server" }, 500);
  }
});

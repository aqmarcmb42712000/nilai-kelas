import { defineHandler } from "nitro/h3";

// Sinkronisasi data nilai ke Cloudflare D1. Hanya untuk satu pemilik.
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

export default defineHandler(async (event) => {
  const req = event.req as Request & { runtime?: { cloudflare?: { env?: Record<string, any> } } };
  const env = req.runtime?.cloudflare?.env;
  if (!env?.DB || !env.SYNC_PASSWORD || env.SYNC_PASSWORD.length < 12) return reply({ error: "Kata sandi server belum diatur (minimal 12 karakter)." }, 503);
  const db = env.DB;
  const guard = await db.prepare("SELECT fails, until FROM guard WHERE id=1").first();
  if (guard && guard.until > Date.now()) return reply({ error: "Terlalu banyak percobaan. Tunggu 15 menit." }, 429);
  const [a, b] = await Promise.all([hash(req.headers.get("x-sandi") ?? ""), hash(encodeURIComponent(env.SYNC_PASSWORD))]);
  if (a.reduce((d, x, i) => d | (x ^ b[i]!), 0) !== 0) {
    const fails = (guard?.fails ?? 0) + 1;
    await db.prepare("INSERT OR REPLACE INTO guard VALUES(1,?,?)").bind(fails >= 5 ? 0 : fails, fails >= 5 ? Date.now() + 900000 : 0).run();
    return reply({ error: "Kata sandi salah." }, 401);
  }
  if (guard?.fails) await db.prepare("DELETE FROM guard").run();
  const row = await db.prepare("SELECT data, version, updated_at FROM snapshot WHERE id=1").first();
  if (req.method === "GET") return reply(row ? { data: JSON.parse(row.data), version: row.version, updatedAt: row.updated_at } : { version: 0 });
  if (req.method !== "PUT") return reply({ error: "Metode tidak didukung." }, 405);
  const text = await req.text();
  if (text.length > 1_500_000) return reply({ error: "Data terlalu besar." }, 413);
  const body = JSON.parse(text);
  if (typeof body?.data?.buku !== "string") return reply({ error: "Data tidak valid." }, 400);
  if (body.version !== (row?.version ?? 0)) return reply({ error: "Data di server lebih baru. Klik Ambil dari server dulu." }, 409);
  const version = body.version + 1;
  await db.prepare("INSERT OR REPLACE INTO snapshot VALUES(1,?,?,?)").bind(JSON.stringify(body.data), version, new Date().toISOString()).run();
  return reply({ version });
});

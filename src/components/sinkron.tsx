import { useState } from "react";

const KEYS = { buku: "nilai-kelas-v1", rapor: "nilai-kelas-rapor-v1" };
const VERSION = "nilai-kelas-versi-server";
const box = { border: "1px solid #94a3b8", borderRadius: 6, padding: "8px 12px", background: "#fff", color: "#111" } as const;

export function Sinkron() {
  const [open, setOpen] = useState(false);
  const [sandi, setSandi] = useState("");
  const [pesan, setPesan] = useState("");

  const call = async (body?: unknown) => {
    const res = await fetch("/api/sync", { method: body ? "PUT" : "GET", headers: { "x-sandi": encodeURIComponent(sandi) }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({ error: "Server tidak menjawab." }));
    if (!res.ok) throw new Error(json.error ?? "Gagal.");
    return json;
  };
  const run = async (task: () => Promise<void>) => {
    setPesan("Memproses…");
    try { await task(); } catch (e) { setPesan((e as Error).message); }
  };
  const kirim = () => run(async () => {
    const data = { buku: localStorage.getItem(KEYS.buku), rapor: localStorage.getItem(KEYS.rapor) };
    if (!data.buku) return setPesan("Belum ada data untuk dikirim.");
    const out = await call({ data, version: Number(localStorage.getItem(VERSION) ?? 0) });
    localStorage.setItem(VERSION, String(out.version));
    setPesan("Tersimpan di server.");
  });
  const ambil = () => run(async () => {
    const out = await call();
    if (!out.data) return setPesan("Server masih kosong.");
    if (!confirm("Data di perangkat ini diganti dengan data server. Lanjutkan?")) return setPesan("");
    localStorage.setItem(KEYS.buku, out.data.buku);
    if (out.data.rapor) localStorage.setItem(KEYS.rapor, out.data.rapor);
    localStorage.setItem(VERSION, String(out.version));
    location.reload();
  });

  return (
    <div className="no-print" style={{ position: "fixed", right: 12, bottom: 12, zIndex: 40, display: "grid", gap: 8, justifyItems: "end" }}>
      {open && (
        <div style={{ ...box, display: "grid", gap: 8, width: "min(300px, calc(100vw - 24px))", boxShadow: "0 4px 16px #0003" }}>
          <input type="password" aria-label="Kata sandi server" placeholder="Kata sandi server" value={sandi} onChange={(e) => setSandi(e.target.value)} style={box} />
          <button type="button" style={box} onClick={kirim}>Kirim ke server</button>
          <button type="button" style={box} onClick={ambil}>Ambil dari server</button>
          <p role="status" style={{ fontSize: 13 }}>{pesan}</p>
        </div>
      )}
      <button type="button" style={{ ...box, background: "#1f3a4d", color: "#fff" }} onClick={() => setOpen(!open)}>{open ? "Tutup" : "Sinkron"}</button>
    </div>
  );
}

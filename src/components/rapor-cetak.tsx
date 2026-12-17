import { useState } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { bookReports, formatScore, predicateLabel, studentKey, type ClassReport, type RankedStudent } from "@/lib/grades/model";
import { useGradebook } from "@/lib/grades/store";

type Data = Record<string, string>;
const useRapor = create<{ data: Record<string, Data>; set: (k: string, f: string, v: string) => void }>()(
  persist((set) => ({ data: {}, set: (k, f, v) => set((s) => ({ data: { ...s.data, [k]: { ...s.data[k], [f]: v } } })) }), { name: "nilai-kelas-rapor-v1" }),
);
const ASPEK = [
  ["Perkembangan Ibadah & Spiritual", "Kebiasaan ibadah harian|Kedisiplinan ibadah harian|Kesungguhan menjalankan ibadah|Kesadaran beribadah tanpa harus selalu diingatkan"],
  ["Perkembangan Adab & Akhlak", "Adab kepada guru dan tenaga kependidikan|Adab kepada teman|Adab terhadap lingkungan|Kesantunan berbicara|Kejujuran dan tanggung jawab|Kemampuan menghargai orang lain"],
  ["Perkembangan Kedisiplinan", "Ketepatan waktu mengikuti kegiatan|Ketaatan terhadap tata tertib|Kedisiplinan bangun dan tidur|Kerapian diri dan perlengkapan|Konsistensi menjalankan tugas harian"],
  ["Perkembangan Kemandirian", "Mengurus pakaian dan perlengkapan|Menjaga kebersihan diri|Mengelola kebutuhan pribadi|Menyelesaikan tugas tanpa bergantung pada orang lain|Mengelola waktu dan tanggung jawab"],
  ["Perkembangan Sosial & Emosional", "Kemampuan bergaul dan bekerja sama|Kemampuan mengendalikan emosi|Kemampuan menyelesaikan konflik|Kepedulian terhadap teman|Kemampuan beradaptasi dengan lingkungan|Keberanian menyampaikan pendapat"],
  ["Perkembangan Kompetensi & Potensi", "Kemampuan kepemimpinan|Kemampuan berbicara di depan umum|Keterampilan organisasi|Kemampuan bekerja dalam tim|Minat dan bakat yang mulai terlihat|Keberanian mengambil amanah"],
].map(([title, list]) => ({ title, list: list.split("|") }));
const NOTES = ["Pelanggaran dan frekuensi", "Latar belakang dan pembinaan", "Respons dan perkembangan santri", "Adaptasi, emosi dan relasi sekamar", "Kesehatan dan pendampingan", "Kebiasaan yang diperkuat di rumah", "Kesepakatan dan target berikutnya"];
const BIO = ["NIS", "Tempat, tanggal lahir", "Jenis kelamin", "Orang tua/wali", "Kamar", "Tingkat (MA/MTS)"];
const SET = ["Alamat dan kontak", "Kota", "Tanggal", "Semester", "Tahun ajaran", "Wali kelas", "Koordinator program", "Kepala pengasuhan"];

const CSS = `#cetak{position:fixed;inset:0;z-index:50;overflow:auto;background:#fff;color:#111;padding:16px}
#cetak input,#cetak select{border:1px solid #999;padding:4px;margin:2px;background:#fff}#cetak button{border:1px solid #1a365d;padding:6px 12px;margin:2px}
#cetak label{display:block}#cetak .doc{max-width:760px;margin:16px auto;font:11px/1.35 Arial,sans-serif}
#cetak h1{background:#1a365d;color:#fff;text-align:center;font-size:14px;font-weight:700;padding:8px}
#cetak table{width:100%;border-collapse:collapse;margin:8px 0}#cetak th,#cetak td{border:1px solid #94a3b8;padding:2px 6px}#cetak th{background:#dbeafe}
#cetak .two{display:grid;grid-template-columns:1fr 1fr;gap:2px 16px}#cetak .signs{display:grid;grid-template-columns:repeat(3,1fr);text-align:center;margin-top:12px;break-inside:avoid}
#cetak td input{width:56px;border:0;text-align:center}
@media print{body>*:not(#cetak){display:none!important}#cetak{position:static;padding:0;overflow:visible;print-color-adjust:exact}#cetak .noprint{display:none}#cetak .doc{break-after:page;margin:0;max-width:none}@page{size:A4;margin:10mm}}`;

function Signs({ items }: { items: [string, string?][] }) {
  return <div className="signs">{items.map(([role, name]) => <div key={role}>{role}<br /><br /><br /><br />( {name || "................................"} )</div>)}</div>;
}
function Info({ items }: { items: [string, string | number | undefined][] }) {
  return <div className="two">{items.map(([k, v]) => <div key={k}><b>{k}</b>: {v || "................"}</div>)}</div>;
}

export function RaporCetak() {
  const book = useGradebook();
  const { data, set } = useRapor();
  const [open, setOpen] = useState(false);
  const [kelas, setKelas] = useState("");
  const [sid, setSid] = useState("");
  const [jenis, setJenis] = useState("rapor");
  const [mapel, setMapel] = useState("");
  const [all, setAll] = useState(false);
  const button = <button type="button" className="press min-h-11 rounded-sm border border-line-strong bg-surface px-3 text-sm font-medium" onClick={() => setOpen(true)}>Rapor &amp; laporan</button>;
  if (!open) return button;
  const reports = bookReports({ ...book, rankBy: "average" });
  const report: ClassReport | undefined = reports.find((r) => r.kelas === kelas) ?? reports[0];
  const student = report?.rows.find((r) => r.id === sid) ?? report?.rows[0];
  const subject = report?.subjects.includes(mapel) ? mapel : (report?.subjects[0] ?? "");
  const g = data.umum ?? {};

  const field = (key: string, name: string, label = name) => (
    <label key={name}>{label} <input value={data[key]?.[name] ?? ""} onChange={(e) => set(key, name, e.target.value)} /></label>
  );
  const rapor = (s: RankedStudent) => {
    const b = data[studentKey(s)] ?? {};
    return (
      <article className="doc" key={s.id}>
        <h1>{book.schoolName}<br />PROGRAM TAKHASSUS<br />RAPOR AKADEMIK SEMESTER {g.Semester?.toUpperCase()}</h1>
        <Info items={[["Nama Siswa", s.name], ["Kelas", s.kelas], ["NIS", b.NIS || s.nis], ["Semester", g.Semester], ["Tempat, Tgl Lahir", b["Tempat, tanggal lahir"]], ["Tahun Ajaran", g["Tahun ajaran"]], ["Jenis Kelamin", b["Jenis kelamin"]], ["KKM", book.kkm], ["Orang Tua/Wali", b["Orang tua/wali"]], ["Peringkat Kelas", s.rank ?? "–"]]} />
        <table><thead><tr><th>No.</th><th>Mata Pelajaran</th><th>Nilai</th><th>Predikat</th><th>Keterangan</th></tr></thead><tbody>
          {report!.subjects.map((m, i) => { const v = s.scores[m]; const has = typeof v === "number"; return <tr key={m}><td>{i + 1}</td><td>{m}</td><td>{has ? v : "–"}</td><td>{has ? predicateLabel(v) : "–"}</td><td>{has ? (v >= book.kkm ? "Tuntas" : "Belum Tuntas") : "–"}</td></tr>; })}
          <tr><th colSpan={2}>JUMLAH NILAI</th><th>{report!.subjects.reduce((t, m) => t + (s.scores[m] ?? 0), 0)}</th><th colSpan={2} /></tr>
          <tr><th colSpan={2}>RATA-RATA</th><th>{formatScore(s.average)}</th><th>{s.predicate}</th><th>{s.tuntas == null ? "–" : s.tuntas ? "Tuntas" : "Belum Tuntas"}</th></tr>
        </tbody></table>
        <p>Predikat: Sangat Baik ≥ 90 | Baik 80–89 | Cukup 70–79 | Kurang &lt; 70.</p>
        <p><b>Catatan wali kelas:</b> {b.catatan}</p>
        <p>{g.Kota}, {g.Tanggal}</p>
        <Signs items={[["Orang Tua / Wali", b["Orang tua/wali"]], ["Wali Kelas", g["Wali kelas"]], ["Koordinator Program", g["Koordinator program"]]]} />
      </article>
    );
  };
  const laporan = (s: RankedStudent) => {
    const b = data[studentKey(s)] ?? {};
    return (
      <article className="doc" key={s.id}>
        <h1>{book.schoolName}<br />LAPORAN PERKEMBANGAN PENGASUHAN SANTRI</h1>
        <p>{g["Alamat dan kontak"]}</p>
        <Info items={[["Nama Santri", s.name], ["Semester", g.Semester], ["NIS / Kamar", [b.NIS || s.nis, b.Kamar].filter(Boolean).join(" / ")], ["Tahun Ajaran", g["Tahun ajaran"]], ["Kelas", s.kelas], ["Musyrif / Wali Asuh", g["Wali kelas"]]]} />
        <p>SB = Sangat Baik | B = Baik | C = Cukup | PB = Perlu Bimbingan</p>
        <table><thead><tr><th>Indikator</th><th>SB</th><th>B</th><th>C</th><th>PB</th><th>Catatan</th></tr></thead><tbody>
          {ASPEK.map((a, n) => [<tr key={a.title}><th colSpan={6}>{n + 1}. {a.title}</th></tr>, ...a.list.map((x) => <tr key={x}><td>{x}</td>{["SB", "B", "C", "PB"].map((v) => <td key={v}>{b[x] === v ? "☑" : "☐"}</td>)}<td>{b["c:" + x]}</td></tr>)])}
        </tbody></table>
        <table><tbody>{NOTES.map((x) => <tr key={x}><td>{x}</td><td>{b[x] || <><br /><br /></>}</td></tr>)}</tbody></table>
        <p>{g.Kota}, {g.Tanggal}</p>
        <Signs items={[["Orang Tua / Wali", b["Orang tua/wali"]], ["Kepala Pengasuhan / Pimpinan", g["Kepala pengasuhan"]], ["Musyrif / Wali Asuh", g["Wali kelas"]]]} />
      </article>
    );
  };
  const daftar = () => {
    const tk = (s: RankedStudent) => data[studentKey(s)]?.["Tingkat (MA/MTS)"] ?? "";
    const rows = [...report!.rows].sort((a, b) => Number(tk(a).toUpperCase() !== "MA") - Number(tk(b).toUpperCase() !== "MA") || a.name.localeCompare(b.name, "id"));
    return (
      <article className="doc">
        <h1>DAFTAR NILAI TAKHASSUS TINGKAT {report!.kelas.toUpperCase()}</h1>
        <p><b>USTADZ/USTADZAH: {g["ustadz:" + subject]}<br />MATA PELAJARAN: {subject.toUpperCase()}</b></p>
        <table><thead><tr><th>NO</th><th>NAMA</th><th>TINGKAT</th><th>NILAI</th></tr></thead><tbody>
          {rows.map((s, i) => <tr key={s.id}><td>{i + 1}</td><td>{s.name}</td><td>{tk(s)}</td><td>
            <input inputMode="numeric" aria-label={"Nilai " + s.name} value={s.scores[subject] ?? ""} onChange={(e) => {
              const text = e.target.value.trim(); const n = Number(text);
              if (text && !(n >= 0 && n <= 100)) return;
              const original = book.students.find((x) => x.id === s.id)!;
              const scores = { ...original.scores };
              if (text) scores[subject] = n; else delete scores[subject];
              book.upsertStudent({ ...original, scores }, [subject]);
            }} /></td></tr>)}
        </tbody></table>
      </article>
    );
  };
  const print = (every: boolean) => { setAll(every); setTimeout(() => window.print(), 100); };
  const backup = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify({ buku: localStorage.getItem("nilai-kelas-v1"), rapor: localStorage.getItem("nilai-kelas-rapor-v1") })], { type: "application/json" }));
    link.download = "cadangan-nilai.json"; link.click(); URL.revokeObjectURL(link.href);
  };
  const restore = async (file?: File) => {
    if (!file || !confirm("Ganti seluruh data dengan isi cadangan?")) return;
    const saved = JSON.parse(await file.text());
    if (!saved.buku) return alert("Bukan file cadangan.");
    localStorage.setItem("nilai-kelas-v1", saved.buku);
    if (saved.rapor) localStorage.setItem("nilai-kelas-rapor-v1", saved.rapor);
    location.reload();
  };
  const key = student ? studentKey(student) : "";

  return <>{button}{createPortal(
    <div id="cetak">
      <style>{CSS}</style>
      <div className="noprint">
        <button onClick={() => setOpen(false)}>Tutup</button>
        <select aria-label="Kelas" value={report?.kelas} onChange={(e) => setKelas(e.target.value)}>{reports.map((r) => <option key={r.kelas}>{r.kelas}</option>)}</select>
        <select aria-label="Jenis dokumen" value={jenis} onChange={(e) => setJenis(e.target.value)}><option value="rapor">Rapor akademik</option><option value="laporan">Laporan perkembangan</option><option value="daftar">Daftar nilai per mapel</option></select>
        {jenis === "daftar"
          ? <select aria-label="Mapel" value={subject} onChange={(e) => setMapel(e.target.value)}>{report?.subjects.map((m) => <option key={m}>{m}</option>)}</select>
          : <select aria-label="Santri" value={student?.id} onChange={(e) => setSid(e.target.value)}>{report?.rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>}
        <button onClick={() => print(false)}>Cetak</button>
        {jenis !== "daftar" && <button onClick={() => print(true)}>Cetak sekelas</button>}
        <button onClick={backup}>Unduh cadangan</button>
        <label>Pulihkan cadangan <input type="file" accept=".json" onChange={(e) => void restore(e.target.files?.[0])} /></label>
        <details><summary>Kop dan penanda tangan</summary>{SET.map((x) => field("umum", x))}{jenis === "daftar" && field("umum", "ustadz:" + subject, "Ustadz mapel ini")}</details>
        {student && jenis !== "daftar" && <details key={key + jenis}><summary>Isian untuk {student.name}</summary>
          {BIO.map((x) => field(key, x))}
          {jenis === "rapor" ? field(key, "catatan", "Catatan wali kelas") : <>
            {ASPEK.flatMap((a) => a.list).map((x) => <label key={x}>{x} <select value={data[key]?.[x] ?? ""} onChange={(e) => set(key, x, e.target.value)}>{["", "SB", "B", "C", "PB"].map((v) => <option key={v}>{v}</option>)}</select><input aria-label={"Catatan " + x} placeholder="catatan" value={data[key]?.["c:" + x] ?? ""} onChange={(e) => set(key, "c:" + x, e.target.value)} /></label>)}
            {NOTES.map((x) => field(key, x))}
          </>}
        </details>}
      </div>
      {!report || !student ? <p>Belum ada data santri.</p> : jenis === "daftar" ? daftar() : (all ? report.rows : [student]).map(jenis === "rapor" ? rapor : laporan)}
    </div>, document.body)}</>;
}

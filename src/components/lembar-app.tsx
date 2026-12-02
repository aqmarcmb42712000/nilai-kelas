import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ClipboardPaste,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast, Toaster } from "sonner";
import { cn } from "@/lib/cn";
import { downloadWorkbook } from "@/lib/grades/excel";
import {
  RANK_AVERAGE,
  bookReports,
  bookSummary,
  classNames,
  formatScore,
  type RankedStudent,
  type Student,
} from "@/lib/grades/model";
import {
  buildExampleDocx,
  cleanClass,
  cleanName,
  combineResults,
  mergeIncoming,
  parseDelimitedText,
  parseScore,
  parseUpload,
  studentsFromRoles,
  suggestLayout,
  type ColumnRole,
  type ParseResult,
  type ReviewTable,
} from "@/lib/grades/parse";
import { useGradebook } from "@/lib/grades/store";

const field =
  "min-h-11 w-full rounded-sm border border-line-strong bg-surface px-3 text-base font-normal text-ink outline-none placeholder:text-faint";
const quietButton =
  "press inline-flex min-h-11 items-center justify-center gap-2 rounded-sm border border-line-strong bg-surface px-3 text-sm font-medium text-ink";
const primaryButton =
  "press inline-flex min-h-11 items-center justify-center gap-2 rounded-sm bg-accent px-3 text-sm font-medium text-accent-fg";

function subjectsForStudent(
  student: Student | "new",
  students: Student[],
  subjectsByClass: Record<string, string[]> = {},
): string[] {
  if (student === "new") return [];
  if (Object.prototype.hasOwnProperty.call(subjectsByClass, student.kelas)) {
    return [...subjectsByClass[student.kelas]];
  }
  return [...new Set(students.filter((item) => item.kelas === student.kelas).flatMap((item) => Object.keys(item.scores)))];
}

function roleKind(role: ColumnRole): ColumnRole["kind"] {
  return role.kind;
}

export function LembarApp() {
  const book = useGradebook();
  const fileRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("first");
  const [drag, setDrag] = useState(0);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ParseResult | null>(null);
  const [replaceImport, setReplaceImport] = useState(false);
  const [scaleKeys, setScaleKeys] = useState<string[] | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteKelas, setPasteKelas] = useState("");
  const [pasteMapel, setPasteMapel] = useState("");
  const [student, setStudent] = useState<Student | "new" | null>(null);
  const [subjectsOpen, setSubjectsOpen] = useState(false);
  const [classesOpen, setClassesOpen] = useState(false);
  const [chartComp, setChartComp] = useState<
    typeof import("@/components/class-chart").ClassChart | null
  >(null);
  const [confirm, setConfirm] = useState<"clear" | "load-sample" | "drop-sample" | "delete-selected" | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    void useGradebook.persist.rehydrate();
    void import("@/components/class-chart").then((mod) => {
      setChartComp(() => mod.ClassChart);
    });
  }, []);

  const classes = classNames(book.students);
  const active = picked === "all" ? "all" : classes.includes(picked) ? picked : (classes[0] ?? "all");
  const reports = bookReports(book);
  const activeSubjects = active === "all"
    ? [...new Set(reports.flatMap((report) => report.subjects))]
    : reports.find((report) => report.kelas === active)?.subjects ?? [];
  const activeRankBy = book.rankBy === RANK_AVERAGE || activeSubjects.includes(book.rankBy)
    ? book.rankBy
    : RANK_AVERAGE;
  const visible = active === "all" ? reports : reports.filter((report) => report.kelas === active);
  const summary = bookSummary(visible);
  const needle = query.trim().toLowerCase();
  const selectedCount = selectedIds.filter((id) => book.students.some((student) => student.id === id)).length;
  const toggleStudent = (id: string, checked: boolean) => {
    setSelectedIds((current) => checked ? [...new Set([...current, id])] : current.filter((item) => item !== id));
  };

  const chart = useMemo(() => {
    if (visible.length === 1) {
      return {
        title: "Sebaran peringkat",
        asScore: false,
        points: visible[0].distribution,
      };
    }
    if (visible.length > 1) {
      return {
        title: "Rata-rata tiap kelas",
        asScore: true,
        points: visible
          .filter((report) => report.average != null)
          .map((report) => ({ label: report.kelas, jumlah: report.average as number })),
      };
    }
    return null;
  }, [visible]);

  async function ingestFiles(list: FileList | File[]) {
    const files = [...list];
    if (!files.length) return;
    setBusy(true);
    try {
      const results = [];
      for (const file of files) results.push(await parseUpload(file));
      const combined = combineResults(results);
      openParsed(combined);
    } catch {
      toast.error("Berkas tidak bisa dibaca. Simpan Word sebagai .docx lalu coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  function openParsed(result: ParseResult) {
    if (!result.students.length && !result.review.length) {
      toast.error(result.issues[0]?.message ?? "Tidak ada nilai yang terbaca dari berkas itu.");
      return;
    }
    if (result.students.length && !result.review.length) {
      commit(result, book.usingSample);
      return;
    }
    setReplaceImport(book.usingSample);
    setPending(result);
  }

  function commit(result: ParseResult, replace: boolean) {
    const reviewed = result.review.flatMap((table) =>
      studentsFromRoles(table.matrix, table.headerIndex, table.headerRows, table.roles, table.context),
    );
    const students = mergeIncoming([...result.students, ...reviewed]);
    if (!students.length) {
      toast.error("Masih belum ada siswa yang terbaca. Periksa kolom nama dan nilai.");
      return;
    }
    book.pushUndo();
    const keys = book.importStudents({
      students,
      subjects: [...result.subjects, ...reviewed.flatMap((item) => Object.keys(item.scores))],
      school: result.school,
      exam: result.exam,
      replace,
    });
    setPending(null);
    setScaleKeys(result.maybeScale10 || reviewedScoresLookLikeScale10(students) ? keys : null);
    const kelasCount = new Set(students.map((item) => item.kelas)).size;
    const warn = result.issues.find((issue) => issue.level === "warning");
    toast.success(`${students.length} siswa masuk · ${kelasCount} kelas`, {
      description: warn?.message,
      action: {
        label: "Batalkan",
        onClick: () => {
          if (!useGradebook.getState().undo()) toast.error("Impor ini sudah tidak bisa dibatalkan.");
          else setScaleKeys(null);
        },
      },
    });
  }

  async function exportExcel() {
    if (!book.students.length) {
      toast.error("Belum ada nilai untuk diekspor.");
      return;
    }
    await downloadWorkbook(book);
    toast.success("Excel peringkat sudah diunduh.");
  }

  async function downloadExample() {
    const blob = await buildExampleDocx();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "contoh-nilai-ujian.docx";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className="min-h-screen bg-paper text-ink"
      onDragEnter={(event) => {
        event.preventDefault();
        setDrag((count) => count + 1);
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        setDrag((count) => Math.max(0, count - 1));
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        setDrag(0);
        if (event.dataTransfer.files.length) void ingestFiles(event.dataTransfer.files);
      }}
    >
      <div className="h-1 bg-accent" />
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-xl">
              <p className="text-sm font-medium text-muted">Buku nilai</p>
              <h1 className="font-display text-4xl leading-tight font-medium tracking-tight text-balance">
                Nilai Kelas
              </h1>
              <p className="mt-2 text-pretty text-muted">
                Masukkan tabel nilai dari Word. Peringkat per kelas langsung tersusun, lalu unduh sebagai Excel.
              </p>
            </div>
            <div className="no-print flex flex-wrap gap-2">
              <button type="button" className={primaryButton} onClick={() => fileRef.current?.click()} disabled={busy}>
                <Upload className="size-4" aria-hidden="true" />
                {busy ? "Membaca…" : "Unggah Word"}
              </button>
              <button type="button" className={quietButton} onClick={() => void exportExcel()}>
                <FileSpreadsheet className="size-4" aria-hidden="true" />
                Unduh Excel
              </button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium text-muted">
              Sekolah
              <input
                className={field}
                value={book.schoolName}
                onChange={(event) => book.setSchool(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-muted">
              Nama ujian
              <input className={field} value={book.examTitle} onChange={(event) => book.setExam(event.target.value)} />
            </label>
          </div>
        </div>
      </header>

      <input
        ref={fileRef}
        className="sr-only"
        type="file"
        multiple
        accept=".docx,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/csv"
        onChange={(event) => {
          if (event.target.files) void ingestFiles(event.target.files);
          event.target.value = "";
        }}
      />

      <main className="app-grid mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <aside className="no-print flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-xl border border-line bg-surface p-3">
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-sm font-medium text-muted">Kelas</h2>
              <span className="text-sm tabular-nums text-faint">{classes.length}</span>
            </div>
            <div className="flex gap-2 overflow-x-auto lg:flex-col">
              <ClassButton current={active === "all"} onClick={() => setPicked("all")} label="Semua kelas" meta={`${book.students.length}`} />
              {classes.map((kelas) => (
                <ClassButton
                  key={kelas}
                  current={active === kelas}
                  onClick={() => setPicked(kelas)}
                  label={kelas}
                  meta={`${book.students.filter((item) => item.kelas === kelas).length}`}
                />
              ))}
            </div>
          </div>

          <div className="grid gap-3 rounded-xl border border-line bg-surface p-3">
            <label className="grid gap-1 text-sm font-medium text-muted">
              KKM
              <input
                className={field}
                inputMode="numeric"
                value={book.kkm}
                onChange={(event) => book.setKkm(Number(event.target.value))}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-muted">
              Peringkat berdasarkan
              <select className={field} value={activeRankBy} onChange={(event) => book.setRankBy(event.target.value)}>
                <option value={RANK_AVERAGE}>Rata-rata</option>
                {activeSubjects.map((subject) => (
                  <option key={subject} value={subject}>
                    {subject}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium text-muted">
              Cari siswa
              <span className="relative">
                <Search className="pointer-events-none absolute top-3 left-3 size-4 text-faint" aria-hidden="true" />
                <input
                  className={cn(field, "pl-9")}
                  value={query}
                  placeholder="Nama atau NIS"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </span>
            </label>
          </div>

          <div className="grid gap-2">
            <button type="button" className={quietButton} onClick={() => setStudent("new")}>
              <Plus className="size-4" aria-hidden="true" />
              Tambah siswa
            </button>
            <button type="button" className={quietButton} onClick={() => setPasteOpen(true)}>
              <ClipboardPaste className="size-4" aria-hidden="true" />
              Tempel dari Word
            </button>
            <button type="button" className={quietButton} onClick={() => setClassesOpen(true)}>
              Kelola kelas
            </button>
            <button type="button" className={quietButton} onClick={() => active === "all" ? toast.error("Pilih satu kelas untuk mengelola mata pelajarannya.") : setSubjectsOpen(true)}>
              Kelola mapel
            </button>
            <button type="button" className={quietButton} onClick={() => void downloadExample()}>
              Unduh contoh Word
            </button>
            <button type="button" className={quietButton} onClick={() => setConfirm(book.usingSample ? "drop-sample" : "clear")}>
              <Trash2 className="size-4" aria-hidden="true" />
              {book.usingSample ? "Hapus data contoh" : "Kosongkan nilai"}
            </button>
            {!book.usingSample && (
              <button type="button" className={quietButton} onClick={() => setConfirm("load-sample")}>
                Muat data contoh
              </button>
            )}
          </div>

          <details className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">
            <summary className="cursor-pointer font-medium text-ink">Format yang dikenali</summary>
            <div className="mt-3 space-y-2 text-pretty">
              <p>Tabel berisi kolom Nama, lalu nilai. NIS dan Kelas boleh ikut.</p>
              <p>Satu kolom per mapel, atau satu kolom Nilai dengan baris “Mata Pelajaran: …” di atas tabel.</p>
              <p>Tulis “Kelas: VII-A” di atas tabel bila satu berkas hanya untuk satu kelas.</p>
              <p>Excel dan CSV dengan susunan kolom yang sama juga bisa diunggah.</p>
            </div>
          </details>
        </aside>

        <section className="flex min-w-0 flex-col gap-4">
          {book.usingSample && (
            <p className="rounded-lg border border-line bg-inset px-4 py-3 text-sm text-muted">
              Data contoh supaya peringkat terlihat. Unggah Word Anda untuk menggantinya. Nilai diolah di perangkat ini, tidak dikirim ke server.
            </p>
          )}
          {scaleKeys && (
            <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-sm">
              <p className="max-w-xl text-pretty text-muted">
                Semua nilai yang baru masuk tidak lebih dari 10. Kalikan 10 hanya jika dokumen memakai skala 10.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={primaryButton}
                  onClick={() => {
                    book.pushUndo();
                    book.scaleKeys(scaleKeys);
                    setScaleKeys(null);
                    toast.success("Nilai dikalikan 10.", {
                      action: {
                        label: "Batalkan",
                        onClick: () => useGradebook.getState().undo(),
                      },
                    });
                  }}
                >
                  Kalikan 10
                </button>
                <button type="button" className={quietButton} onClick={() => setScaleKeys(null)}>
                  Biarkan
                </button>
              </div>
            </div>
          )}

          {selectedCount > 0 && (
            <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3">
              <p className="text-sm text-muted">{selectedCount} siswa ditandai.</p>
              <div className="flex gap-2">
                <button type="button" className={quietButton} onClick={() => setSelectedIds([])}>Batal tandai</button>
                <button type="button" className={primaryButton} onClick={() => setConfirm("delete-selected")}>
                  <Trash2 className="size-4" aria-hidden="true" /> Hapus yang ditandai
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Siswa" value={String(summary.count)} />
            <Stat label="Rata-rata" value={formatScore(summary.average)} />
            <Stat label="Tuntas" value={String(summary.tuntas)} />
            <Stat label="Belum tuntas" value={String(summary.belum)} />
          </div>

          {chart && chartComp && chart.points.some((point) => point.jumlah > 0) && (
            <div className="chart-slot">
              {chartComp({ title: chart.title, points: chart.points, asScore: chart.asScore })}
            </div>
          )}

          {visible.length === 0 && (
            <div className="rounded-xl border border-dashed border-line-strong bg-surface px-6 py-16 text-center">
              <p className="font-display text-2xl text-balance">Belum ada nilai</p>
              <p className="mx-auto mt-2 max-w-md text-pretty text-muted">
                Unggah dokumen Word yang berisi tabel nama dan nilai, atau tempel tabelnya langsung.
              </p>
              <button type="button" className={cn(primaryButton, "mt-5")} onClick={() => fileRef.current?.click()}>
                <Upload className="size-4" aria-hidden="true" />
                Unggah Word
              </button>
            </div>
          )}

          {visible.map((report) => {
            const rows = report.rows.filter((row) => {
              if (!needle) return true;
              return row.name.toLowerCase().includes(needle) || row.nis.toLowerCase().includes(needle);
            });
            return (
              <article key={report.kelas} className="rounded-xl border border-line bg-surface">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-4 py-4">
                  <div>
                    <h2 className="font-display text-3xl leading-tight font-medium">{report.kelas}</h2>
                    <p className="mt-1 text-sm text-muted">
                      {report.count} siswa · tertinggi {formatScore(report.highest)} · terendah {formatScore(report.lowest)}
                    </p>
                  </div>
                  <p className="text-sm text-muted">
                    KKM {book.kkm} · {book.rankBy !== RANK_AVERAGE && report.subjects.includes(book.rankBy) ? `peringkat dari ${book.rankBy}` : "peringkat dari rata-rata"}
                  </p>
                </div>
                {report.subjectAverages.length > 0 && (
                  <dl className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-4">
                    {report.subjectAverages.map((item) => (
                      <div key={item.subject} className="bg-surface px-4 py-3">
                        <dt className="text-sm text-muted">{item.subject}</dt>
                        <dd className="font-medium tabular-nums">{formatScore(item.average)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                <div className="overflow-x-auto">
                  <table className="rank-table w-full border-collapse text-sm">
                    <caption className="sr-only">Peringkat kelas {report.kelas}</caption>
                    <thead className="text-left text-muted">
                      <tr className="border-b border-line">
                        <th className="no-print px-3 py-3 font-medium">Tandai</th>
                        <th className="px-3 py-3 font-medium">Peringkat</th>
                        <th className="px-3 py-3 font-medium">Nama</th>
                        <th className="px-3 py-3 font-medium">NIS</th>
                        {report.subjects.map((subject) => (
                          <th key={subject} className="px-3 py-3 font-medium">
                            {subject}
                          </th>
                        ))}
                        <th className="px-3 py-3 font-medium">Rata-rata</th>
                        <th className="px-3 py-3 font-medium">Predikat</th>
                        <th className="no-print px-3 py-3 font-medium">
                          <span className="sr-only">Ubah</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.length === 0 && (
                        <tr>
                          <td colSpan={7 + report.subjects.length} className="px-4 py-8 text-center text-muted">
                            Tidak ada siswa yang cocok dengan pencarian.
                          </td>
                        </tr>
                      )}
                      {rows.map((row) => (
                        <RankRow
                          key={row.id}
                          row={row}
                          subjects={report.subjects}
                          kkm={book.kkm}
                          onEdit={() => setStudent(row)}
                          selected={selectedIds.includes(row.id)}
                          onSelect={(checked) => toggleStudent(row.id, checked)}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="border-t border-line px-4 py-3 text-sm text-faint">
                  Nilai sama mendapat peringkat yang sama. Predikat mengikuti rata-rata, tuntas mengikuti KKM.
                </p>
              </article>
            );
          })}
          <p className="no-print text-sm text-pretty text-faint">
            File Word dan Excel diproses di peramban ini. Daftar nilai tersimpan di perangkat Anda.
          </p>
        </section>
      </main>

      {drag > 0 && (
        <div className="pointer-events-none fixed inset-4 z-30 grid place-items-center rounded-xl border-2 border-dashed border-accent bg-paper/95">
          <p className="font-display text-3xl">Lepaskan file Word</p>
        </div>
      )}

      <ImportDialog
        pending={pending}
        replaceImport={replaceImport}
        forceReplace={book.usingSample}
        onReplace={setReplaceImport}
        onClose={() => setPending(null)}
        onChangeReview={(id, next) =>
          setPending((current) =>
            current
              ? { ...current, review: current.review.map((table) => (table.id === id ? next : table)) }
              : current,
          )
        }
        onCommit={() => pending && commit(pending, book.usingSample || replaceImport)}
      />

      <PasteDialog
        open={pasteOpen}
        text={pasteText}
        kelas={pasteKelas}
        mapel={pasteMapel}
        onText={setPasteText}
        onKelas={setPasteKelas}
        onMapel={setPasteMapel}
        onClose={() => setPasteOpen(false)}
        onRead={() => {
          const result = parseDelimitedText(
            pasteText,
            {
              kelas: pasteKelas.trim() || undefined,
              mapel: pasteMapel.trim() || undefined,
            },
            "Tempelan",
          );
          if (!result.students.length && !result.review.length) {
            toast.error(result.issues[0]?.message ?? "Tabel tidak terbaca. Salin bersama baris judulnya.");
            return;
          }
          setPasteOpen(false);
          setReplaceImport(book.usingSample);
          setPending(result);
        }}
      />

      <StudentDialog
        key={student === "new" ? "new" : student?.id ?? "closed"}
        draft={student}
        subjects={student && student !== "new" ? subjectsForStudent(student, book.students, book.subjectsByClass ?? {}) : activeSubjects}
        classes={classes}
        onClose={() => setStudent(null)}
        onSave={(next, extraSubjects) => {
          book.pushUndo();
          book.upsertStudent(next, extraSubjects);
          setStudent(null);
          setPicked(next.kelas);
          toast.success(student === "new" ? "Siswa ditambahkan." : "Nilai diperbarui.", {
            action: { label: "Batalkan", onClick: () => useGradebook.getState().undo() },
          });
        }}
        onDelete={(id) => {
          book.pushUndo();
          book.removeStudent(id);
          setStudent(null);
          toast.success("Siswa dihapus.", {
            action: { label: "Batalkan", onClick: () => useGradebook.getState().undo() },
          });
        }}
      />

      <ClassDialog
        open={classesOpen}
        classes={classes}
        counts={Object.fromEntries(classes.map((kelas) => [kelas, book.students.filter((student) => student.kelas === kelas).length]))}
        onClose={() => setClassesOpen(false)}
        onRename={(from, to) => {
          book.pushUndo();
          if (!book.renameClass(from, to)) {
            toast.error("Nama kelas sudah digunakan atau kosong.");
            return;
          }
          if (picked === from) setPicked(to);
          toast.success("Nama kelas diperbarui.", {
            action: { label: "Batalkan", onClick: () => useGradebook.getState().undo() },
          });
        }}
      />

      <SubjectDialog
        open={subjectsOpen}
        subjects={activeSubjects}
        kelas={active === "all" ? "" : active}
        onClose={() => setSubjectsOpen(false)}
        onAdd={(name) => {
          if (!active || !book.addSubject(active, name)) toast.error("Mapel itu sudah ada atau kosong.");
        }}
        onRename={(from, to) => {
          if (!active || !book.renameSubject(active, from, to)) toast.error("Nama mapel bentrok atau kosong.");
        }}
        onRemove={(name) => { if (active) book.removeSubject(active, name); }}
      />

      <ConfirmDialog
        mode={confirm}
        onClose={() => setConfirm(null)}
        selectedCount={selectedCount}
        onYes={() => {
          if (confirm === "delete-selected") {
            const ids = selectedIds.filter((id) => book.students.some((student) => student.id === id));
            book.pushUndo();
            book.removeStudents(ids);
            setSelectedIds([]);
            toast.success(`${ids.length} siswa yang ditandai dihapus.`, {
              action: { label: "Batalkan", onClick: () => useGradebook.getState().undo() },
            });
          } else if (confirm === "clear" || confirm === "drop-sample") {
            book.pushUndo();
            book.clearStudents();
            toast.success(confirm === "clear" ? "Nilai dikosongkan." : "Data contoh dihapus.", {
              action: { label: "Batalkan", onClick: () => useGradebook.getState().undo() },
            });
          } else if (confirm === "load-sample") {
            book.loadSample();
            setPicked("first");
            toast.success("Data contoh dimuat.");
          }
          setConfirm(null);
          setScaleKeys(null);
        }}
      />
      <Toaster
        position="top-center"
        toastOptions={{
          style: {
            background: "var(--color-surface)",
            color: "var(--color-ink)",
            border: "1px solid var(--color-line)",
            fontFamily: "var(--font-sans)",
          },
        }}
      />
    </div>
  );
}

function reviewedScoresLookLikeScale10(students: { scores: Record<string, number> }[]) {
  const scores = students.flatMap((student) => Object.values(student.scores));
  return scores.length >= 3 && scores.every((score) => score <= 10);
}

function ClassButton({
  current,
  onClick,
  label,
  meta,
}: {
  current: boolean;
  onClick: () => void;
  label: string;
  meta: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={current}
      onClick={onClick}
      className={cn(
        "press flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-sm px-3 text-left text-sm font-medium lg:w-full",
        current ? "bg-accent text-accent-fg" : "text-ink hover:bg-inset",
      )}
    >
      <span className="truncate">{label}</span>
      <span className={cn("tabular-nums", current ? "text-accent-fg" : "text-faint")}>{meta}</span>
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-4 py-3">
      <div className="text-sm text-muted">{label}</div>
      <div className="font-display text-3xl leading-tight tabular-nums">{value}</div>
    </div>
  );
}

function RankRow({
  row,
  subjects,
  kkm,
  onEdit,
  selected,
  onSelect,
}: {
  row: RankedStudent;
  subjects: string[];
  kkm: number;
  onEdit: () => void;
  selected: boolean;
  onSelect: (checked: boolean) => void;
}) {
  return (
    <tr className="border-b border-line last:border-0">
      <td className="no-print px-3 py-3">
        <input type="checkbox" aria-label={`Tandai ${row.name}`} checked={selected} onChange={(event) => onSelect(event.target.checked)} />
      </td>
      <td
        className={cn(
          "px-3 py-3 font-display text-xl tabular-nums",
          row.rank != null && row.rank <= 3 ? "border-l-2 border-accent" : "border-l-2 border-transparent",
        )}
      >
        {row.rank ?? "—"}
      </td>
      <td className="px-3 py-3 font-medium">{row.name}</td>
      <td className="px-3 py-3 tabular-nums text-muted">{row.nis || "—"}</td>
      {subjects.map((subject) => {
        const score = row.scores[subject];
        const low = typeof score === "number" && score < kkm;
        return (
          <td key={subject} className={cn("px-3 py-3 tabular-nums", low && "text-fail")}>
            {formatScore(score)}
          </td>
        );
      })}
      <td className={cn("px-3 py-3 font-medium tabular-nums", row.tuntas === false && "text-fail")}>
        {formatScore(row.average)}
      </td>
      <td className="px-3 py-3">
        <div>{row.predicate}</div>
        {row.tuntas != null && (
          <div className={cn("text-xs", row.tuntas ? "text-pass" : "text-fail")}>
            {row.tuntas ? "Tuntas" : "Belum tuntas"}
          </div>
        )}
      </td>
      <td className="no-print px-3 py-3 text-right">
        <button type="button" className="min-h-11 px-2 text-sm font-medium text-accent" onClick={onEdit}>
          Ubah
        </button>
      </td>
    </tr>
  );
}

function DialogShell({
  open,
  title,
  description,
  onClose,
  children,
  wide,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/40" />
        <Dialog.Content className={cn("dialog-content", wide && "dialog-wide")}>
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="font-display text-2xl leading-tight font-medium">{title}</Dialog.Title>
              {description && (
                <Dialog.Description className="mt-1 text-sm text-pretty text-muted">{description}</Dialog.Description>
              )}
            </div>
            <Dialog.Close className="press grid size-11 place-items-center rounded-sm text-muted hover:bg-inset" aria-label="Tutup">
              <X className="size-4" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ImportDialog({
  pending,
  replaceImport,
  forceReplace,
  onReplace,
  onClose,
  onChangeReview,
  onCommit,
}: {
  pending: ParseResult | null;
  replaceImport: boolean;
  forceReplace: boolean;
  onReplace: (value: boolean) => void;
  onClose: () => void;
  onChangeReview: (id: string, next: ReviewTable) => void;
  onCommit: () => void;
}) {
  const ready = useMemo(() => {
    if (!pending) return [];
    const reviewed = pending.review.flatMap((table) =>
      studentsFromRoles(table.matrix, table.headerIndex, table.headerRows, table.roles, table.context),
    );
    return mergeIncoming([...pending.students, ...reviewed]);
  }, [pending]);

  return (
    <DialogShell
      open={pending != null}
      wide
      title="Periksa hasil baca"
      description="Nilai yang sudah dikenali bisa langsung masuk. Tabel yang ambigu perlu peran kolomnya dicek."
      onClose={onClose}
    >
      {pending && (
        <div className="flex flex-col gap-4">
          {pending.issues.map((issue, index) => (
            <p key={index} className="text-sm text-muted">
              {issue.message}
            </p>
          ))}
          {pending.students.length > 0 && (
            <p className="text-sm">
              {pending.students.length} siswa terbaca otomatis
              {pending.school ? ` · ${pending.school}` : ""}
              {pending.exam ? ` · ${pending.exam}` : ""}.
            </p>
          )}
          <ul className="max-h-36 overflow-auto text-sm text-muted">
            {ready.slice(0, 8).map((item) => (
              <li key={`${item.kelas}-${item.nis}-${item.name}`}>
                {item.name} · {item.kelas} · {Object.keys(item.scores).length} mapel
              </li>
            ))}
            {ready.length > 8 && <li>dan {ready.length - 8} siswa lain</li>}
          </ul>
          {pending.review.map((table) => (
            <ReviewEditor key={table.id} table={table} onChange={(next) => onChangeReview(table.id, next)} />
          ))}
          {!forceReplace && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={replaceImport}
                onChange={(event) => onReplace(event.target.checked)}
              />
              Ganti semua nilai yang sudah ada
            </label>
          )}
          {forceReplace && <p className="text-sm text-muted">Data contoh akan diganti.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={quietButton} onClick={onClose}>
              Batal
            </button>
            <button type="button" className={primaryButton} disabled={!ready.length} onClick={onCommit}>
              Masukkan {ready.length} siswa
            </button>
          </div>
        </div>
      )}
    </DialogShell>
  );
}

function ReviewEditor({ table, onChange }: { table: ReviewTable; onChange: (next: ReviewTable) => void }) {
  const preview = studentsFromRoles(table.matrix, table.headerIndex, table.headerRows, table.roles, table.context);
  return (
    <fieldset className="rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-medium">{table.label}</legend>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm text-muted">
          Baris judul
          <select
            className={field}
            value={table.headerIndex}
            onChange={(event) => {
              const headerIndex = Number(event.target.value);
              const layout = suggestLayout(table.matrix, headerIndex, table.context);
              onChange({
                ...table,
                headerIndex,
                headerRows: layout.headerRows,
                headers: layout.headers,
                roles: layout.roles,
              });
            }}
          >
            {table.matrix.slice(0, 8).map((row, index) => (
              <option key={index} value={index}>
                Baris {index + 1}: {row.filter(Boolean).slice(0, 3).join(" · ") || "(kosong)"}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm text-muted">
          Tingkat kelas bila tidak ada di dokumen
          <input
            className={field}
            value={table.context.kelas ?? ""}
            onChange={(event) => onChange({ ...table, context: { ...table.context, kelas: event.target.value } })}
            placeholder="Ula’, Wustha, atau Ulya’"
          />
        </label>
      </div>
      <div className="mt-3 grid gap-2">
        {table.roles.map((role, index) => (
          <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_minmax(0,1fr)]">
            <div className="truncate text-sm text-muted">{table.headers[index] || `Kolom ${index + 1}`}</div>
            <select
              className={field}
              value={roleKind(role)}
              onChange={(event) => {
                const kind = event.target.value as ColumnRole["kind"];
                const nextRole: ColumnRole =
                  kind === "score"
                    ? { kind, subject: table.headers[index] || table.context.mapel || "Nilai" }
                    : { kind };
                const roles = table.roles.map((item, roleIndex) => {
                  if (roleIndex === index) return nextRole;
                  if (kind !== "score" && kind !== "ignore" && item.kind === kind) return { kind: "ignore" } as ColumnRole;
                  return item;
                });
                onChange({ ...table, roles });
              }}
            >
              <option value="ignore">Abaikan</option>
              <option value="name">Nama</option>
              <option value="nis">NIS</option>
              <option value="kelas">Tingkat kelas</option>
              <option value="group">Kelompok MA/MTs</option>
              <option value="no">Nomor</option>
              <option value="score">Nilai</option>
            </select>
            {role.kind === "score" ? (
              <input
                className={field}
                aria-label={`Nama mapel kolom ${index + 1}`}
                value={role.subject}
                onChange={(event) => {
                  const roles = table.roles.slice();
                  roles[index] = { kind: "score", subject: event.target.value };
                  onChange({ ...table, roles });
                }}
              />
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted">{preview.length} siswa dari tabel ini.</p>
    </fieldset>
  );
}

function PasteDialog({
  open,
  text,
  kelas,
  mapel,
  onText,
  onKelas,
  onMapel,
  onClose,
  onRead,
}: {
  open: boolean;
  text: string;
  kelas: string;
  mapel: string;
  onText: (value: string) => void;
  onKelas: (value: string) => void;
  onMapel: (value: string) => void;
  onClose: () => void;
  onRead: () => void;
}) {
  return (
    <DialogShell
      open={open}
      title="Tempel tabel"
      description="Salin tabel dari Word atau Excel, lalu tempel di sini bersama baris judulnya."
      onClose={onClose}
    >
      <div className="flex flex-col gap-3">
        <textarea className={cn(field, "min-h-40 py-2")} value={text} onChange={(event) => onText(event.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm text-muted">
            Kelas, jika tidak ada di tabel
            <input className={field} value={kelas} onChange={(event) => onKelas(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm text-muted">
            Mapel, jika kolomnya hanya Nilai
            <input className={field} value={mapel} onChange={(event) => onMapel(event.target.value)} />
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className={quietButton} onClick={onClose}>
            Batal
          </button>
          <button type="button" className={primaryButton} onClick={onRead}>
            Baca tabel
          </button>
        </div>
      </div>
    </DialogShell>
  );
}

function StudentDialog({
  draft,
  subjects,
  classes,
  onClose,
  onSave,
  onDelete,
}: {
  draft: Student | "new" | null;
  subjects: string[];
  classes: string[];
  onClose: () => void;
  onSave: (student: Student, extraSubjects: string[]) => void;
  onDelete: (id: string) => void;
}) {
  const opening = draft && draft !== "new" ? draft : null;
  const [name, setName] = useState(opening?.name ?? "");
  const [nis, setNis] = useState(opening?.nis ?? "");
  const [kelas, setKelas] = useState(opening?.kelas ?? classes[0] ?? "");
  const [scores, setScores] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      subjects.map((subject) => [subject, opening?.scores[subject]?.toString().replace(".", ",") ?? ""]),
    ),
  );
  const [extra, setExtra] = useState("");
  const [error, setError] = useState("");
  const isNew = draft === "new";
  const scoreFields = [...new Set([...subjects, ...Object.keys(scores)])];

  return (
    <DialogShell
      open={draft != null}
      title={isNew ? "Tambah siswa" : "Ubah nilai"}
      onClose={onClose}
    >
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const nextScores: Record<string, number> = {};
          for (const [subject, raw] of Object.entries(scores)) {
            if (!raw.trim()) continue;
            const value = parseScore(raw);
            if (value == null) {
              setError("Setiap nilai harus antara 0 dan 100.");
              return;
            }
            nextScores[subject] = value;
          }
          const nextName = cleanName(name);
          const nextClass = cleanClass(kelas);
          if (!nextName || nextClass === "Belum dibagi") {
            setError("Nama dan kelas wajib diisi.");
            return;
          }
          const id = draft && draft !== "new" ? draft.id : crypto.randomUUID();
          onSave({ id, name: nextName, nis: nis.trim(), kelas: nextClass, scores: nextScores }, Object.keys(scores));
        }}
      >
        <label className="grid gap-1 text-sm text-muted">
          Nama
          <input className={field} value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm text-muted">
            NIS
            <input className={field} value={nis} onChange={(event) => setNis(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm text-muted">
            Kelas
            <input className={field} list="daftar-kelas" value={kelas} onChange={(event) => setKelas(event.target.value)} required />
          </label>
        </div>
        <datalist id="daftar-kelas">
          {classes.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
        <div className="grid gap-3 sm:grid-cols-2">
          {scoreFields.map((subject) => (
            <label key={subject} className="grid gap-1 text-sm text-muted">
              {subject}
              <input
                className={field}
                inputMode="decimal"
                value={scores[subject] ?? ""}
                onChange={(event) => setScores((current) => ({ ...current, [subject]: event.target.value }))}
              />
            </label>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            className={field}
            placeholder="Mapel baru"
            value={extra}
            onChange={(event) => setExtra(event.target.value)}
          />
          <button
            type="button"
            className={quietButton}
            onClick={() => {
              const subject = extra.trim();
              if (!subject) return;
              setScores((current) => ({ ...current, [subject]: current[subject] ?? "" }));
              setExtra("");
            }}
          >
            Tambah
          </button>
        </div>
        {error && <p className="text-sm text-fail">{error}</p>}
        <div className="flex flex-wrap justify-between gap-2">
          {!isNew && draft && (
            <button type="button" className={quietButton} onClick={() => onDelete(draft.id)}>
              Hapus siswa
            </button>
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" className={quietButton} onClick={onClose}>
              Batal
            </button>
            <button type="submit" className={primaryButton}>
              Simpan
            </button>
          </div>
        </div>
      </form>
    </DialogShell>
  );
}

function ClassDialog({
  open,
  classes,
  counts,
  onClose,
  onRename,
}: {
  open: boolean;
  classes: string[];
  counts: Record<string, number>;
  onClose: () => void;
  onRename: (from: string, to: string) => void;
}) {
  return (
    <DialogShell
      open={open}
      title="Kelola kelas"
      description="Ubah nama kelompok kelas. Semua data siswa dan nilai di kelas tersebut ikut diperbarui."
      onClose={onClose}
    >
      {classes.length ? (
        <ul className="flex flex-col gap-2">
          {classes.map((kelas) => (
            <ClassRow key={kelas} name={kelas} count={counts[kelas] ?? 0} onRename={onRename} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">Kelas akan muncul setelah data siswa ditambahkan atau diimpor.</p>
      )}
    </DialogShell>
  );
}

function ClassRow({
  name,
  count,
  onRename,
}: {
  name: string;
  count: number;
  onRename: (from: string, to: string) => void;
}) {
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name]);
  return (
    <li className="flex items-center gap-2">
      <input
        className={field}
        value={value}
        aria-label={`Nama kelas ${name}`}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          if (value.trim() && value.trim() !== name) onRename(name, value);
          else setValue(name);
        }}
      />
      <span className="shrink-0 text-xs text-muted">{count} siswa</span>
    </li>
  );
}

function SubjectDialog({
  open,
  subjects,
  kelas,
  onClose,
  onAdd,
  onRename,
  onRemove,
}: {
  open: boolean;
  subjects: string[];
  kelas: string;
  onClose: () => void;
  onAdd: (name: string) => void;
  onRename: (from: string, to: string) => void;
  onRemove: (name: string) => void;
}) {
  const [name, setName] = useState("");
  return (
    <DialogShell open={open} title={`Mapel — ${kelas}`} description="Daftar ini hanya berlaku untuk kelas yang dipilih. Perubahan tidak memengaruhi kelas lain." onClose={onClose}>
      <ul className="flex flex-col gap-2">
        {subjects.map((subject) => (
          <SubjectRow key={subject} name={subject} onRename={onRename} onRemove={onRemove} />
        ))}
      </ul>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          onAdd(name);
          setName("");
        }}
      >
        <input className={field} value={name} placeholder="Nama mapel" onChange={(event) => setName(event.target.value)} />
        <button type="submit" className={primaryButton}>
          Tambah
        </button>
      </form>
    </DialogShell>
  );
}

function SubjectRow({
  name,
  onRename,
  onRemove,
}: {
  name: string;
  onRename: (from: string, to: string) => void;
  onRemove: (name: string) => void;
}) {
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name]);
  return (
    <li className="flex gap-2">
      <input
        className={field}
        value={value}
        aria-label={`Nama mapel ${name}`}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          if (value.trim() && value.trim() !== name) onRename(name, value);
          else setValue(name);
        }}
      />
      <button type="button" className={quietButton} onClick={() => onRemove(name)} aria-label={`Hapus mapel ${name}`}>
        <Trash2 className="size-4" />
      </button>
    </li>
  );
}

function ConfirmDialog({
  mode,
  onClose,
  onYes,
  selectedCount,
}: {
  mode: "clear" | "load-sample" | "drop-sample" | "delete-selected" | null;
  onClose: () => void;
  onYes: () => void;
  selectedCount: number;
}) {
  const title =
    mode === "clear" ? "Kosongkan nilai?" : mode === "load-sample" ? "Muat data contoh?" : mode === "drop-sample" ? "Hapus data contoh?" : mode === "delete-selected" ? `Hapus ${selectedCount} siswa yang ditandai?` : "Konfirmasi";
  const body =
    mode === "clear"
      ? "Semua siswa dihapus. Nama sekolah, ujian, dan mapel tetap."
      : mode === "load-sample"
        ? "Nilai yang sedang tersimpan diganti dengan data contoh."
        : mode === "delete-selected"
          ? "Hanya siswa yang ditandai beserta seluruh nilai dan riwayat nilainya yang akan dihapus. Siswa lain dan kelas lain tetap aman."
          : "Contoh siswa dihapus supaya Anda bisa mulai dari daftar kosong.";
  return (
    <DialogShell open={mode != null} title={title} onClose={onClose}>
      <p className="text-sm text-pretty text-muted">{body}</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={quietButton} onClick={onClose}>
          Batal
        </button>
        <button type="button" className={primaryButton} onClick={onYes}>
          Lanjut
        </button>
      </div>
    </DialogShell>
  );
}

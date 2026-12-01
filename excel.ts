import {
  RANK_AVERAGE,
  bookReports,
  round2,
  type Gradebook,
  type RankedStudent,
} from "./model.ts";

export type SheetModel = {
  name: string;
  rows: (string | number)[][];
  headerIndex: number;
};

function basisLabel(rankBy: string): string {
  return rankBy === RANK_AVERAGE ? "Rata-rata" : rankBy;
}

function statusOf(row: RankedStudent): string {
  if (row.tuntas == null) return "Belum ada nilai";
  return row.tuntas ? "Tuntas" : "Belum tuntas";
}

function sheetName(raw: string, used: Set<string>): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, " ").trim() || "Kelas";
  let name = cleaned.slice(0, 31);
  let n = 2;
  while (used.has(name)) {
    const suffix = ` ${n}`;
    n += 1;
    name = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(name);
  return name;
}

function header(subjects: string[], withClass: boolean): string[] {
  return [
    "Peringkat",
    "Nama siswa",
    "NIS",
    ...(withClass ? ["Kelas"] : []),
    ...subjects,
    "Rata-rata",
    "Predikat",
    "Keterangan",
  ];
}

function line(row: RankedStudent, subjects: string[], withClass: boolean): (string | number)[] {
  return [
    row.rank ?? "",
    row.name,
    row.nis,
    ...(withClass ? [row.kelas] : []),
    ...subjects.map((subject) => (typeof row.scores[subject] === "number" ? row.scores[subject] : "")),
    row.average ?? "",
    row.predicate,
    statusOf(row),
  ];
}

function intro(book: Gradebook, kelasLabel: string): (string | number)[][] {
  return [
    [book.schoolName || "Sekolah"],
    [book.examTitle || "Nilai ujian"],
    [kelasLabel],
    [`KKM: ${book.kkm}`],
    [`Peringkat berdasarkan: ${basisLabel(book.rankBy)}`],
  ];
}

export function buildSheets(book: Gradebook): SheetModel[] {
  const reports = bookReports(book);
  const used = new Set<string>();
  const sheets: SheetModel[] = [];
  const summaryIntro = intro(book, "Ringkasan per kelas");
  const summaryHeader = [
    "Kelas",
    "Siswa",
    "Rata-rata",
    "Tertinggi",
    "Terendah",
    "Tuntas",
    "Belum tuntas",
    "Persen tuntas",
  ];
  const summaryRows: (string | number)[][] = [
    ...summaryIntro,
    summaryHeader,
    ...reports.map((report) => {
      const percent = report.scored ? round2((report.tuntas / report.scored) * 100) : "";
      return [
        report.kelas,
        report.count,
        report.average ?? "",
        report.highest ?? "",
        report.lowest ?? "",
        report.tuntas,
        report.belum,
        percent === "" ? "" : `${percent}%`,
      ];
    }),
  ];
  sheets.push({
    name: sheetName("Ringkasan", used),
    rows: summaryRows,
    headerIndex: summaryIntro.length,
  });

  for (const report of reports) {
    const lead = intro(book, `Kelas: ${report.kelas}`);
    const head = header(book.subjects, false);
    sheets.push({
      name: sheetName(report.kelas, used),
      headerIndex: lead.length,
      rows: [...lead, head, ...report.rows.map((row) => line(row, book.subjects, false))],
    });
  }

  const flat = reports.flatMap((report) => report.rows);
  const rekapLead = intro(book, "Rekap semua kelas");
  sheets.push({
    name: sheetName("Rekap", used),
    headerIndex: rekapLead.length,
    rows: [...rekapLead, header(book.subjects, true), ...flat.map((row) => line(row, book.subjects, true))],
  });

  return sheets;
}

function columnWidths(rows: (string | number)[][]) {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  return Array.from({ length: width }, (_, index) => {
    let chars = 10;
    for (const row of rows) chars = Math.max(chars, String(row[index] ?? "").length);
    return { wch: Math.min(36, chars + 2) };
  });
}

export function workbookFilename(book: Gradebook): string {
  const slug = (book.examTitle || "nilai")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `peringkat-${slug || "nilai"}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}.xlsx`;
}

export async function downloadWorkbook(book: Gradebook) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  for (const sheet of buildSheets(book)) {
    const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
    ws["!cols"] = columnWidths(sheet.rows);
    const lastCol = Math.max(0, (sheet.rows[sheet.headerIndex]?.length ?? 1) - 1);
    const lastRow = Math.max(sheet.headerIndex, sheet.rows.length - 1);
    ws["!autofilter"] = {
      ref: XLSX.utils.encode_range({
        s: { r: sheet.headerIndex, c: 0 },
        e: { r: lastRow, c: lastCol },
      }),
    };
    XLSX.utils.book_append_sheet(wb, ws, sheet.name);
  }
  XLSX.writeFile(wb, workbookFilename(book));
}

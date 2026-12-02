export type Student = {
  id: string;
  name: string;
  nis: string;
  kelas: string;
  scores: Record<string, number>;
};

export type Gradebook = {
  schoolName: string;
  examTitle: string;
  kkm: number;
  subjects: string[];
  /** Daftar mapel per kelas; data lama tetap dibaca dari skor siswa. */
  subjectsByClass?: Record<string, string[]>;
  students: Student[];
  usingSample: boolean;
  rankBy: string;
};

export type RankedStudent = Student & {
  average: number | null;
  rankKey: number | null;
  rank: number | null;
  predicate: string;
  tuntas: boolean | null;
};

export type ClassReport = {
  kelas: string;
  subjects: string[];
  rows: RankedStudent[];
  count: number;
  scored: number;
  average: number | null;
  highest: number | null;
  lowest: number | null;
  tuntas: number;
  belum: number;
  distribution: { label: string; jumlah: number }[];
  subjectAverages: { subject: string; average: number | null }[];
};

export const RANK_AVERAGE = "average";

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatScore(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n);
}

export function studentKey(s: { name: string; nis: string; kelas: string }): string {
  const kelas = s.kelas.trim().toLowerCase();
  const nis = s.nis.trim().toLowerCase();
  if (nis) return `${kelas}::nis::${nis}`;
  return `${kelas}::nm::${s.name.trim().toLowerCase()}`;
}

export function mean(values: number[]): number | null {
  if (!values.length) return null;
  return round2(values.reduce((sum, n) => sum + n, 0) / values.length);
}

export function scoreOf(student: Student, subjects: string[], rankBy: string): number | null {
  if (rankBy === RANK_AVERAGE) {
    const vals = subjects
      .map((subject) => student.scores[subject])
      .filter((n): n is number => typeof n === "number" && !Number.isNaN(n));
    return mean(vals);
  }
  const n = student.scores[rankBy];
  return typeof n === "number" && !Number.isNaN(n) ? round2(n) : null;
}

export function predicateLabel(avg: number): string {
  if (avg >= 90) return "Sangat baik";
  if (avg >= 80) return "Baik";
  if (avg >= 70) return "Cukup";
  return "Kurang";
}

export function rankStudents(
  students: Student[],
  subjects: string[],
  kkm: number,
  rankBy: string,
): RankedStudent[] {
  const base = students.map((student) => {
    const average = scoreOf(student, subjects, RANK_AVERAGE);
    const rankKey = scoreOf(student, subjects, rankBy);
    return {
      ...student,
      scores: { ...student.scores },
      average,
      rankKey,
      rank: null as number | null,
      predicate: average == null ? "Belum ada nilai" : predicateLabel(average),
      tuntas: average == null ? null : average >= kkm,
    };
  });

  base.sort((a, b) => {
    if (a.rankKey == null && b.rankKey == null) return a.name.localeCompare(b.name, "id");
    if (a.rankKey == null) return 1;
    if (b.rankKey == null) return -1;
    if (b.rankKey !== a.rankKey) return b.rankKey - a.rankKey;
    return a.name.localeCompare(b.name, "id");
  });

  let i = 0;
  while (i < base.length) {
    if (base[i].rankKey == null) {
      i += 1;
      continue;
    }
    let j = i;
    while (j + 1 < base.length && base[j + 1].rankKey === base[i].rankKey) j += 1;
    for (let k = i; k <= j; k += 1) base[k].rank = i + 1;
    i = j + 1;
  }

  return base;
}

const DIST_LABELS = ["< 70", "70–79", "80–89", "90–100"] as const;

function bucket(n: number): (typeof DIST_LABELS)[number] {
  if (n < 70) return "< 70";
  if (n < 80) return "70–79";
  if (n < 90) return "80–89";
  return "90–100";
}

export function reportForClass(
  kelas: string,
  students: Student[],
  subjects: string[],
  kkm: number,
  rankBy: string,
): ClassReport {
  const rows = rankStudents(students, subjects, kkm, rankBy);
  const scoredRows = rows.filter((row) => row.average != null);
  const keys = rows.map((row) => row.rankKey).filter((n): n is number => n != null);
  const dist = Object.fromEntries(DIST_LABELS.map((label) => [label, 0])) as Record<
    (typeof DIST_LABELS)[number],
    number
  >;
  for (const row of rows) {
    if (row.rankKey == null) continue;
    dist[bucket(row.rankKey)] += 1;
  }
  return {
    kelas,
    subjects: [...subjects],
    rows,
    count: rows.length,
    scored: scoredRows.length,
    average: mean(keys),
    highest: keys.length ? round2(Math.max(...keys)) : null,
    lowest: keys.length ? round2(Math.min(...keys)) : null,
    tuntas: rows.filter((row) => row.tuntas === true).length,
    belum: rows.filter((row) => row.tuntas === false).length,
    distribution: DIST_LABELS.map((label) => ({ label, jumlah: dist[label] })),
    subjectAverages: subjects.map((subject) => ({
      subject,
      average: mean(
        students
          .map((student) => student.scores[subject])
          .filter((n): n is number => typeof n === "number"),
      ),
    })),
  };
}

export function classNames(students: Student[]): string[] {
  const names = [...new Set(students.map((student) => student.kelas))];
  return names.sort((a, b) => a.localeCompare(b, "id", { numeric: true }));
}

export function subjectsForClass(
  students: Student[],
  kelas: string,
  subjectsByClass: Record<string, string[]> = {},
): string[] {
  const inClass = students.filter((student) => student.kelas === kelas);
  if (Object.prototype.hasOwnProperty.call(subjectsByClass, kelas)) {
    return [...subjectsByClass[kelas]];
  }
  return [...new Set(inClass.flatMap((student) => Object.keys(student.scores)))];
}

export function bookReports(book: Gradebook): ClassReport[] {
  return classNames(book.students).map((kelas) => {
    const students = book.students.filter((student) => student.kelas === kelas);
    const subjects = subjectsForClass(book.students, kelas, book.subjectsByClass ?? {});
    const rankBy = book.rankBy === RANK_AVERAGE || subjects.includes(book.rankBy)
      ? book.rankBy
      : RANK_AVERAGE;
    return reportForClass(kelas, students, subjects, book.kkm, rankBy);
  });
}

export function bookSummary(reports: ClassReport[]) {
  const count = reports.reduce((sum, report) => sum + report.count, 0);
  const scored = reports.reduce((sum, report) => sum + report.scored, 0);
  const tuntas = reports.reduce((sum, report) => sum + report.tuntas, 0);
  const belum = reports.reduce((sum, report) => sum + report.belum, 0);
  const avgs = reports
    .map((report) => report.average)
    .filter((n): n is number => n != null);
  return {
    classes: reports.length,
    count,
    scored,
    tuntas,
    belum,
    average: mean(avgs),
  };
}

function s(
  id: string,
  name: string,
  nis: string,
  kelas: string,
  mtk: number,
  bin: number,
  ipa: number,
  bing: number,
): Student {
  return {
    id,
    name,
    nis,
    kelas,
    scores: {
      Matematika: mtk,
      "Bahasa Indonesia": bin,
      IPA: ipa,
      "Bahasa Inggris": bing,
    },
  };
}

export const SAMPLE_SUBJECTS = ["Matematika", "Bahasa Indonesia", "IPA", "Bahasa Inggris"];

export function sampleBook(): Gradebook {
  return {
    schoolName: "SMP Negeri 4 Mentari",
    examTitle: "PTS Ganjil 2026/2027",
    kkm: 75,
    subjects: [...SAMPLE_SUBJECTS],
    subjectsByClass: {},
    usingSample: true,
    rankBy: RANK_AVERAGE,
    students: [
      s("smp-1", "Sari Melati", "24001", "VII-A", 96, 92, 94, 90),
      s("smp-2", "Dimas Pratama", "24002", "VII-A", 88, 84, 90, 86),
      s("smp-3", "Aulia Rahma", "24003", "VII-A", 91, 95, 88, 92),
      s("smp-4", "Farhan Nugraha", "24004", "VII-A", 76, 80, 74, 78),
      s("smp-5", "Intan Permata", "24005", "VII-A", 84, 86, 82, 88),
      s("smp-6", "Bagus Setiawan", "24006", "VII-A", 68, 72, 70, 66),
      s("smp-7", "Maya Kusuma", "24007", "VII-A", 90, 87, 85, 89),
      s("smp-8", "Raka Aditya", "24008", "VII-A", 62, 70, 64, 60),
      s("smp-9", "Nadia Putri", "24011", "VII-B", 82, 90, 78, 85),
      s("smp-10", "Galih Wirawan", "24012", "VII-B", 95, 88, 92, 90),
      s("smp-11", "Citra Ayu", "24013", "VII-B", 70, 74, 68, 72),
      s("smp-12", "Hasan Basri", "24014", "VII-B", 86, 80, 84, 82),
      s("smp-13", "Lestari Wulan", "24015", "VII-B", 93, 96, 90, 94),
      s("smp-14", "Omar Fadil", "24016", "VII-B", 77, 75, 80, 73),
      s("smp-15", "Putri Nabila", "24017", "VII-B", 88, 85, 91, 87),
      s("smp-16", "Bella Safitri", "24021", "VIII-A", 89, 92, 86, 90),
      s("smp-17", "Chandra Wijaya", "24022", "VIII-A", 74, 78, 80, 76),
      s("smp-18", "Dewi Anggraini", "24023", "VIII-A", 98, 94, 96, 95),
      s("smp-19", "Eko Prasetyo", "24024", "VIII-A", 65, 60, 72, 68),
      s("smp-20", "Fitri Handayani", "24025", "VIII-A", 83, 81, 79, 85),
      s("smp-21", "Hendra Maulana", "24026", "VIII-A", 91, 88, 90, 86),
    ],
  };
}

export function emptyBook(): Gradebook {
  const sample = sampleBook();
  return {
    ...sample,
    students: [],
    usingSample: false,
    subjects: [...SAMPLE_SUBJECTS],
    subjectsByClass: {},
  };
}

import { XMLParser } from "fast-xml-parser";
import JSZip from "jszip";

export type IncomingStudent = {
  name: string;
  nis: string;
  kelas: string;
  scores: Record<string, number>;
};

export type ColumnRole =
  | { kind: "ignore" }
  | { kind: "name" }
  | { kind: "nis" }
  | { kind: "kelas" }
  | { kind: "group" }
  | { kind: "no" }
  | { kind: "score"; subject: string };

export type DocContext = {
  kelas?: string;
  kelompok?: string;
  mapel?: string;
  school?: string;
  exam?: string;
};

export type ReviewTable = {
  id: string;
  label: string;
  matrix: string[][];
  headerIndex: number;
  headerRows: number;
  headers: string[];
  roles: ColumnRole[];
  context: DocContext;
};

export type ParseIssue = { level: "info" | "warning"; message: string };

export type ParseResult = {
  students: IncomingStudent[];
  subjects: string[];
  school?: string;
  exam?: string;
  issues: ParseIssue[];
  review: ReviewTable[];
  maybeScale10: boolean;
};

type OrderedNode = Record<string, unknown>;

type Block = { type: "p"; text: string } | { type: "table"; rows: string[][] };

const UNASSIGNED = "Belum dibagi";

export function parseScore(raw: string): number | null {
  let t = raw.trim().replace(/\s+/g, "").replace(/%$/g, "");
  if (!t || t === "-" || t === "—" || t === "–") return null;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (t.includes(",") && t.includes(".")) {
    if (t.lastIndexOf(",") > t.lastIndexOf(".")) t = t.replace(/\./g, "").replace(",", ".");
    else t = t.replace(/,/g, "");
  } else if (t.includes(",")) t = t.replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100) / 100;
}

export function normHeader(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanClass(raw: string): string {
  let t = raw.replace(/\s+/g, " ").trim().replace(/^kelas\s+/i, "");
  t = t.replace(/[.;,]+$/g, "").trim();
  if (t.length > 40) t = t.slice(0, 40).trim();
  return t || UNASSIGNED;
}

export function cleanName(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/^\d+\s*[.)-]\s*/, "")
    .trim();
}

export function cleanSubject(raw: string): string {
  let t = raw.replace(/\s+/g, " ").trim().replace(/^nilai\s+/i, "").trim();
  if (!t) t = raw.replace(/\s+/g, " ").trim();
  if (t.length > 3 && t === t.toUpperCase() && /[A-ZÀ-ÿ]/.test(t)) {
    t = t.toLowerCase().replace(/(^|[\s./-])([a-zà-ÿ])/g, (m) => m.toUpperCase());
  }
  return t;
}

const JUNK_NAMES = new Set([
  "jumlah",
  "total",
  "rata rata",
  "rerata",
  "jumlah siswa",
  "jumlah nilai",
  "siswa",
  "nama",
  "nama siswa",
  "keterangan",
  "nilai",
  "laki laki",
  "perempuan",
  "no",
  "nis",
]);

function isPlausibleName(name: string): boolean {
  if (name.length < 2 || name.length > 80) return false;
  if (!/[a-z]/i.test(name)) return false;
  return !JUNK_NAMES.has(normHeader(name));
}

function isNameHeader(n: string): boolean {
  if (
    [
      "nama",
      "nama siswa",
      "nama lengkap",
      "nama peserta",
      "nama peserta didik",
      "nama pd",
      "siswa",
      "peserta didik",
      "student",
      "name",
    ].includes(n)
  ) {
    return true;
  }
  return n.startsWith("nama ") && !/sekolah|ujian|mapel|pelajaran|guru|kelas|kepala/.test(n);
}

function isNisHeader(n: string): boolean {
  return (
    ["nis", "nisn", "nipd", "no induk", "nomor induk", "no induk siswa", "nomor induk siswa"].includes(n) ||
    n.startsWith("nis ") ||
    n.startsWith("nisn ")
  );
}

function isGroupHeader(n: string): boolean {
  return ["tingkat", "kelompok", "jenjang pendidikan", "program"].includes(n);
}

function isClassHeader(n: string): boolean {
  return (
    n === "kelas" ||
    n === "rombel" ||
    n === "rombongan belajar" ||
    n === "class" ||
    n.startsWith("kelas ")
  );
}

function normalizeGroup(raw: string): string {
  const value = normHeader(raw);
  if (value === "ma" || value === "madrasah aliyah") return "MA";
  if (value === "mts" || value === "m ts" || value === "madrasah tsanawiyah") return "MTs";
  return raw.trim();
}

function classLabel(kelas: string, kelompok?: string): string {
  const level = cleanClass(kelas);
  const group = kelompok ? normalizeGroup(kelompok) : "";
  if (!group) return level;
  return `${level} · ${group}`;
}

function isNoHeader(n: string): boolean {
  return ["no", "nomor", "no absen", "no urut", "absen", "no abs"].includes(n);
}

function isIgnoreHeader(n: string): boolean {
  if (!n) return false;
  const exact = new Set([
    "jk",
    "jenis kelamin",
    "l p",
    "lp",
    "gender",
    "ket",
    "keterangan",
    "catatan",
    "paraf",
    "ttd",
    "tanda tangan",
    "predikat",
    "huruf",
    "nilai huruf",
    "peringkat",
    "ranking",
    "rank",
    "no peringkat",
    "rata rata",
    "rata",
    "rerata",
    "nilai rata rata",
    "rata2",
    "jumlah",
    "total",
    "jumlah nilai",
    "status",
    "tuntas",
    "ketercapaian",
    "agama",
    "alamat",
    "ttl",
    "tempat lahir",
    "tanggal lahir",
    "email",
    "hp",
    "no hp",
    "telepon",
    "guru",
    "wali kelas",
  ]);
  if (exact.has(n)) return true;
  return n.startsWith("rata ") || n.startsWith("keterangan ") || n.startsWith("predikat ");
}

function isGenericScore(n: string): boolean {
  return [
    "nilai",
    "skor",
    "score",
    "poin",
    "point",
    "nilai akhir",
    "nilai ujian",
    "nilai uh",
    "nilai harian",
    "nilai pts",
    "nilai pas",
    "nilai tugas",
    "hasil",
    "uh",
    "pts",
    "pas",
  ].includes(n);
}

export function trimMatrix(rows: string[][]): string[][] {
  const filtered = rows
    .map((row) => row.map((cell) => String(cell ?? "").replace(/\s+/g, " ").trim()))
    .filter((row) => row.some((cell) => cell !== ""));
  let width = 0;
  for (const row of filtered) {
    for (let i = row.length - 1; i >= 0; i -= 1) {
      if (row[i]) {
        width = Math.max(width, i + 1);
        break;
      }
    }
  }
  return filtered.map((row) => row.slice(0, width));
}

function rowIsSubheader(header: string[], next: string[]): boolean {
  if (next.some((cell) => parseScore(cell) !== null)) return false;
  const nameIndex = header.findIndex((cell) => isNameHeader(normHeader(cell)));
  if (nameIndex >= 0 && isPlausibleName(cleanName(next[nameIndex] || ""))) return false;
  return next.some((cell) => cell.trim());
}

function findHeaderIndex(rows: string[][]): number {
  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i += 1) {
    if (rows[i].some((cell) => isNameHeader(normHeader(cell)))) return i;
  }
  for (let i = 0; i < limit; i += 1) {
    const cells = rows[i].filter(Boolean);
    if (!cells.length) continue;
    const numeric = cells.filter((cell) => parseScore(cell) !== null).length;
    if (numeric / cells.length < 0.5) return i;
  }
  return 0;
}

function mergeHeaders(top: string[], bottom: string[]): string[] {
  const width = Math.max(top.length, bottom.length);
  const headers: string[] = [];
  for (let i = 0; i < width; i += 1) {
    const a = (top[i] || "").trim();
    const b = (bottom[i] || "").trim();
    if (b && isGenericScore(normHeader(a))) headers.push(b);
    else if (a && b && normHeader(a) !== normHeader(b)) headers.push(b);
    else headers.push(b || a);
  }
  return headers;
}

function columnMostlyNumeric(rows: string[][], index: number): boolean {
  let filled = 0;
  let numeric = 0;
  for (const row of rows) {
    const value = (row[index] || "").trim();
    if (!value) continue;
    filled += 1;
    if (parseScore(value) !== null) numeric += 1;
  }
  if (!filled) return false;
  return numeric / filled >= 0.6;
}

export type TableLayout = {
  headerIndex: number;
  headerRows: number;
  headers: string[];
  roles: ColumnRole[];
  students: IncomingStudent[];
  meta: DocContext;
};

function uniqueSubject(name: string, used: Set<string>): string {
  const base = name || "Nilai";
  if (!used.has(base.toLowerCase())) {
    used.add(base.toLowerCase());
    return base;
  }
  let i = 2;
  while (used.has(`${base} ${i}`.toLowerCase())) i += 1;
  const next = `${base} ${i}`;
  used.add(next.toLowerCase());
  return next;
}

export function layoutTable(matrixIn: string[][], ctx: DocContext, headerOverride?: number): TableLayout {
  const matrix = trimMatrix(matrixIn);
  const meta: DocContext = { ...ctx };
  if (!matrix.length) {
    return { headerIndex: 0, headerRows: 1, headers: [], roles: [], students: [], meta };
  }
  const headerIndex = Math.min(headerOverride ?? findHeaderIndex(matrix), Math.max(0, matrix.length - 1));
  for (let i = 0; i < headerIndex; i += 1) absorbLine(matrix[i].filter(Boolean).join(" "), meta);

  let headerRows = 1;
  if (headerIndex + 1 < matrix.length && rowIsSubheader(matrix[headerIndex], matrix[headerIndex + 1])) {
    headerRows = 2;
  }
  const headers =
    headerRows === 2 ? mergeHeaders(matrix[headerIndex], matrix[headerIndex + 1]) : matrix[headerIndex].slice();
  const dataRows = matrix.slice(headerIndex + headerRows);
  const preliminary: Array<ColumnRole | "maybe"> = headers.map((header, index) => {
    const n = normHeader(header);
    if (isNameHeader(n)) return { kind: "name" };
    if (isNisHeader(n)) return { kind: "nis" };
    if (isGroupHeader(n)) return { kind: "group" };
    if (isClassHeader(n)) return { kind: "kelas" };
    if (isNoHeader(n)) return { kind: "no" };
    if (isIgnoreHeader(n)) return { kind: "ignore" };
    if (columnMostlyNumeric(dataRows, index) || isGenericScore(n)) return "maybe";
    return { kind: "ignore" };
  });

  if (!preliminary.some((role) => role !== "maybe" && role.kind === "name")) {
    let best = -1;
    let bestScore = 0;
    headers.forEach((_, index) => {
      const role = preliminary[index];
      if (role !== "maybe" && role.kind !== "ignore") return;
      const names = dataRows.filter((row) => isPlausibleName(cleanName(row[index] || ""))).length;
      if (names > bestScore) {
        bestScore = names;
        best = index;
      }
    });
    if (best >= 0 && bestScore >= 1) preliminary[best] = { kind: "name" };
  }

  const scoreSlots = preliminary
    .map((role, index) => (role === "maybe" ? index : -1))
    .filter((index) => index >= 0);
  const used = new Set<string>();
  const roles: ColumnRole[] = preliminary.map((role, index) => {
    if (role !== "maybe") return role;
    const n = normHeader(headers[index] || "");
    let subject: string;
    if (meta.mapel && (isGenericScore(n) || scoreSlots.length === 1)) subject = meta.mapel;
    else subject = cleanSubject(headers[index] || "") || meta.mapel || "Nilai";
    if (isGenericScore(normHeader(subject)) && meta.mapel) subject = meta.mapel;
    return { kind: "score", subject: uniqueSubject(subject, used) };
  });

  const nameCol = roles.findIndex((role) => role.kind === "name");
  const nisCol = roles.findIndex((role) => role.kind === "nis");
  const classCol = roles.findIndex((role) => role.kind === "kelas");
  const groupCol = roles.findIndex((role) => role.kind === "group");
  const students: IncomingStudent[] = [];
  for (const row of dataRows) {
    const name = nameCol >= 0 ? cleanName(row[nameCol] || "") : "";
    if (!isPlausibleName(name)) continue;
    const scores: Record<string, number> = {};
    roles.forEach((role, index) => {
      if (role.kind !== "score") return;
      const value = parseScore(row[index] || "");
      if (value != null) scores[role.subject] = value;
    });
    if (!Object.keys(scores).length) continue;
    const nis = nisCol >= 0 ? (row[nisCol] || "").trim() : "";
    const fromCell = classCol >= 0 ? (row[classCol] || "").trim() : "";
    const fromGroup = groupCol >= 0 ? (row[groupCol] || "").trim() : meta.kelompok || "";
    const level = fromCell ? cleanClass(fromCell) : meta.kelas ? cleanClass(meta.kelas) : UNASSIGNED;
    const kelas = level === UNASSIGNED ? UNASSIGNED : classLabel(level, fromGroup);
    students.push({ name, nis, kelas, scores });
  }

  return { headerIndex, headerRows, headers, roles, students, meta };
}

function tagOf(node: OrderedNode): string | null {
  for (const key of Object.keys(node)) {
    if (key === ":@" || key === "#text") continue;
    const cut = key.indexOf(":");
    return cut >= 0 ? key.slice(cut + 1) : key;
  }
  return null;
}

function kids(node: OrderedNode): OrderedNode[] {
  const tag = tagOf(node);
  if (!tag) return [];
  const rawKey = Object.keys(node).find((key) => key !== ":@" && key !== "#text");
  const value = rawKey ? node[rawKey] : undefined;
  if (Array.isArray(value)) return value as OrderedNode[];
  if (typeof value === "string" || typeof value === "number") return [{ "#text": String(value) }];
  return [];
}

function attr(node: OrderedNode, name: string): string | undefined {
  const bag = node[":@"];
  if (!bag || typeof bag !== "object") return undefined;
  const rec = bag as Record<string, unknown>;
  const value = rec[`@_${name}`] ?? rec[`@_w:${name}`] ?? rec[name];
  return value == null ? undefined : String(value);
}

function textOf(nodes: OrderedNode[]): string {
  let out = "";
  for (const node of nodes) {
    if (typeof node["#text"] === "string" || typeof node["#text"] === "number") {
      out += String(node["#text"]);
      continue;
    }
    const tag = tagOf(node);
    if (!tag || tag === "del" || tag === "delText" || tag === "instrText") continue;
    if (tag === "tab") {
      out += " ";
      continue;
    }
    if (tag === "br" || tag === "cr") {
      out += " ";
      continue;
    }
    out += textOf(kids(node));
  }
  return out;
}

function walkCollect(nodes: OrderedNode[], want: string, out: OrderedNode[]) {
  for (const node of nodes) {
    const tag = tagOf(node);
    if (!tag) continue;
    if (tag === want) out.push(node);
    else if (tag !== "tbl" && tag !== "p") walkCollect(kids(node), want, out);
  }
}

type RawCell = { text: string; span: number; vMerge: "restart" | "continue" | null };

function cellOf(tc: OrderedNode): RawCell {
  const parts = kids(tc);
  let span = 1;
  let vMerge: RawCell["vMerge"] = null;
  const tcPr = parts.find((node) => tagOf(node) === "tcPr");
  if (tcPr) {
    for (const prop of kids(tcPr)) {
      const tag = tagOf(prop);
      if (tag === "gridSpan") {
        const n = Number.parseInt(attr(prop, "val") || "1", 10);
        if (n > 1) span = n;
      }
      if (tag === "vMerge") vMerge = attr(prop, "val") === "restart" ? "restart" : "continue";
    }
  }
  const texts: string[] = [];
  for (const part of parts) {
    const tag = tagOf(part);
    if (tag === "p") texts.push(textOf(kids(part)));
    else if (tag && tag !== "tcPr" && tag !== "tbl") texts.push(textOf(kids(part)));
  }
  return { text: texts.join(" ").replace(/\s+/g, " ").trim(), span, vMerge };
}

function tableMatrix(tbl: OrderedNode): string[][] {
  const trs: OrderedNode[] = [];
  walkCollect(kids(tbl), "tr", trs);
  const grid: string[][] = [];
  for (const tr of trs) {
    const tcs: OrderedNode[] = [];
    walkCollect(kids(tr), "tc", tcs);
    const row: string[] = [];
    const flags: Array<RawCell["vMerge"]> = [];
    for (const tc of tcs) {
      const cell = cellOf(tc);
      row.push(cell.text);
      flags.push(cell.vMerge);
      for (let extra = 1; extra < cell.span; extra += 1) {
        row.push("");
        flags.push(cell.vMerge);
      }
    }
    if (grid.length) {
      for (let c = 0; c < row.length; c += 1) {
        if (flags[c] === "continue") row[c] = grid[grid.length - 1][c] || row[c];
      }
    }
    if (row.some((cell) => cell.trim())) grid.push(row);
  }
  return trimMatrix(grid);
}

function walkBlocks(nodes: OrderedNode[], out: Block[]) {
  for (const node of nodes) {
    const tag = tagOf(node);
    if (!tag || tag === "sectPr" || tag === "bookmarkStart" || tag === "bookmarkEnd") continue;
    if (tag === "p") {
      const text = textOf(kids(node)).replace(/\s+/g, " ").trim();
      if (text) out.push({ type: "p", text });
    } else if (tag === "tbl") {
      const rows = tableMatrix(node);
      if (rows.length) out.push({ type: "table", rows });
    } else walkBlocks(kids(node), out);
  }
}

function findTag(nodes: OrderedNode[], tag: string): OrderedNode | undefined {
  for (const node of nodes) {
    if (tagOf(node) === tag) return node;
    const nested = findTag(kids(node), tag);
    if (nested) return nested;
  }
  return undefined;
}

export function parseDocumentXml(xml: string): Block[] {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    removeNSPrefix: true,
    preserveOrder: true,
    trimValues: false,
    processEntities: true,
  });
  const tree = parser.parse(xml) as OrderedNode[];
  const document = Array.isArray(tree) ? findTag(tree, "document") : undefined;
  if (!document) return [];
  const body = findTag(kids(document), "body") ?? document;
  const blocks: Block[] = [];
  walkBlocks(kids(body), blocks);
  return blocks;
}

function absorbLine(raw: string, ctx: DocContext) {
  const line = raw.replace(/\s+/g, " ").trim();
  if (!line) return;
  if (line.includes("  ") || line.includes("|")) {
    const parts = line.split(/\s{2,}|\s+\|\s+/).map((part) => part.trim()).filter(Boolean);
    if (parts.length > 1) {
      parts.forEach((part) => absorbLine(part, ctx));
      return;
    }
  }
  const kelas = line.match(
    /(?:kelas|tingkat)\s*[:\-–]?\s*(ula'?|ula|wustha|wusta|ulya'?|ulya)\b/i,
  );
  if (kelas?.[1]) {
    const raw = kelas[1].toLowerCase().replace("'", "");
    ctx.kelas = raw === "ula" ? "Ula’" : raw === "wusta" ? "Wustha" : raw === "ulya" ? "Ulya’" : raw === "ula" ? "Ula’" : raw[0].toUpperCase() + raw.slice(1);
  } else {
    const generic = line.match(/(?:kelas|rombel)\s*[:\-–]\s*([A-Za-z0-9][A-Za-z0-9 ./-]{0,24})/i);
    if (generic?.[1]) ctx.kelas = cleanClass(generic[1]);
  }
  const kelompok = line.match(/(?:kelompok|jenjang pendidikan)\s*[:\-–]\s*(MA|MTs|Madrasah Aliyah|Madrasah Tsanawiyah)\b/i);
  if (kelompok?.[1]) ctx.kelompok = normalizeGroup(kelompok[1]);
  const mapel = line.match(
    /(?:mata\s*pelajaran|mapel|pelajaran)\s*[:\-–]\s*([A-Za-z0-9][A-Za-z0-9 ./-]{0,40})/i,
  );
  if (mapel?.[1]) ctx.mapel = cleanSubject(mapel[1]);
  if (
    !ctx.school &&
    /^(sd|smp|sma|smk|mi|mts|ma|madrasah|sekolah)\b/i.test(line) &&
    line.length < 90 &&
    !/kelas|nilai|daftar|mapel/i.test(line)
  ) {
    ctx.school = cleanSubject(line);
  }
  if (
    !ctx.exam &&
    line.length >= 8 &&
    line.length <= 80 &&
    !/nama siswa|daftar hadir/i.test(line) &&
    /(pts|pas|sts|sas|ujian|ulangan|penilaian tengah|penilaian akhir|sumatif|formatif|tengah semester|akhir semester)/i.test(
      line,
    )
  ) {
    ctx.exam = line.replace(/^daftar nilai\s*/i, "").trim();
  }
}

function subjectsOf(students: IncomingStudent[]): string[] {
  const subjects: string[] = [];
  for (const student of students) {
    for (const subject of Object.keys(student.scores)) {
      if (!subjects.some((item) => item.toLowerCase() === subject.toLowerCase())) subjects.push(subject);
    }
  }
  return subjects;
}

function studentKey(s: IncomingStudent): string {
  const kelas = s.kelas.trim().toLowerCase();
  const nis = s.nis.trim().toLowerCase();
  if (nis) return `${kelas}::nis::${nis}`;
  return `${kelas}::nm::${s.name.trim().toLowerCase()}`;
}

export function mergeIncoming(list: IncomingStudent[]): IncomingStudent[] {
  const map = new Map<string, IncomingStudent>();
  const order: string[] = [];
  for (const student of list) {
    const key = studentKey(student);
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...student, scores: { ...student.scores } });
      order.push(key);
    } else {
      prev.scores = { ...prev.scores, ...student.scores };
      if (!prev.nis && student.nis) prev.nis = student.nis;
      if (prev.kelas === UNASSIGNED && student.kelas !== UNASSIGNED) prev.kelas = student.kelas;
    }
  }
  return order.map((key) => map.get(key)!);
}

function withScaleFlag(students: IncomingStudent[], result: Omit<ParseResult, "maybeScale10" | "students" | "subjects"> & {
  students: IncomingStudent[];
}): ParseResult {
  const merged = mergeIncoming(students);
  const scores = merged.flatMap((student) => Object.values(student.scores));
  return {
    ...result,
    students: merged,
    subjects: subjectsOf(merged),
    maybeScale10: scores.length >= 3 && scores.every((score) => score <= 10),
  };
}

let reviewSeq = 0;

function tablesFromBlocks(blocks: Block[], ctx: DocContext, labelPrefix: string): ParseResult {
  const students: IncomingStudent[] = [];
  const review: ReviewTable[] = [];
  const issues: ParseIssue[] = [];
  let tableNo = 0;
  for (const block of blocks) {
    if (block.type === "p") {
      absorbLine(block.text, ctx);
      continue;
    }
    tableNo += 1;
    const layout = layoutTable(block.rows, ctx);
    if (layout.meta.school && !ctx.school) ctx.school = layout.meta.school;
    if (layout.meta.exam && !ctx.exam) ctx.exam = layout.meta.exam;
    if (layout.students.length) {
      students.push(...layout.students);
      continue;
    }
    if (block.rows.length >= 2 && block.rows[0].length >= 2) {
      review.push({
        id: `tbl-${reviewSeq += 1}`,
        label: `${labelPrefix} tabel ${tableNo}`,
        matrix: block.rows,
        headerIndex: layout.headerIndex,
        headerRows: layout.headerRows,
        headers: layout.headers,
        roles: layout.roles,
        context: { ...layout.meta },
      });
    } else {
      issues.push({
        level: "warning",
        message: `${labelPrefix} tabel ${tableNo} kosong atau bukan daftar nilai.`,
      });
    }
  }
  if (!tableNo) {
    issues.push({
      level: "warning",
      message: `${labelPrefix} tidak berisi tabel. Salin tabel dari Word, atau simpan ulang sebagai .docx.`,
    });
  } else if (!students.length && review.length) {
    issues.push({
      level: "warning",
      message: "Kolom nama atau nilai belum dikenali. Sesuaikan peran kolom sebelum dimasukkan.",
    });
  }
  return withScaleFlag(students, { school: ctx.school, exam: ctx.exam, issues, review });
}

export function parseBlocks(blocks: Block[], ctx: DocContext = {}, label = "Dokumen"): ParseResult {
  return tablesFromBlocks(blocks, { ...ctx }, label);
}

export function suggestLayout(matrix: string[][], headerIndex: number, context: DocContext): TableLayout {
  return layoutTable(matrix, context, headerIndex);
}

export function studentsFromRoles(
  matrixIn: string[][],
  headerIndex: number,
  headerRows: number,
  roles: ColumnRole[],
  context: DocContext,
): IncomingStudent[] {
  const matrix = trimMatrix(matrixIn);
  const dataRows = matrix.slice(headerIndex + Math.max(1, headerRows));
  const nameCol = roles.findIndex((role) => role.kind === "name");
  const nisCol = roles.findIndex((role) => role.kind === "nis");
  const classCol = roles.findIndex((role) => role.kind === "kelas");
  const groupCol = roles.findIndex((role) => role.kind === "group");
  const students: IncomingStudent[] = [];
  for (const row of dataRows) {
    const name = nameCol >= 0 ? cleanName(row[nameCol] || "") : "";
    if (!isPlausibleName(name)) continue;
    const scores: Record<string, number> = {};
    roles.forEach((role, index) => {
      if (role.kind !== "score") return;
      const subject = role.subject.trim();
      if (!subject) return;
      const value = parseScore(row[index] || "");
      if (value != null) scores[subject] = value;
    });
    if (!Object.keys(scores).length) continue;
    const nis = nisCol >= 0 ? (row[nisCol] || "").trim() : "";
    const fromCell = classCol >= 0 ? (row[classCol] || "").trim() : "";
    const fromGroup = groupCol >= 0 ? (row[groupCol] || "").trim() : context.kelompok || "";
    const level = fromCell ? cleanClass(fromCell) : context.kelas ? cleanClass(context.kelas) : UNASSIGNED;
    const kelas = level === UNASSIGNED ? UNASSIGNED : classLabel(level, fromGroup);
    students.push({ name, nis, kelas, scores });
  }
  return mergeIncoming(students);
}

export async function parseDocxBuffer(buffer: ArrayBuffer, filename = "dokumen.docx"): Promise<ParseResult> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return {
      students: [],
      subjects: [],
      issues: [
        {
          level: "warning",
          message: `${filename} bukan .docx yang bisa dibaca. File .doc lama perlu disimpan ulang sebagai .docx.`,
        },
      ],
      review: [],
      maybeScale10: false,
    };
  }
  const entry = zip.file(/word\/document\.xml$/i)[0];
  if (!entry) {
    return {
      students: [],
      subjects: [],
      issues: [{ level: "warning", message: `${filename} tidak berisi isi dokumen Word.` }],
      review: [],
      maybeScale10: false,
    };
  }
  const xml = await entry.async("string");
  const ctx: DocContext = {};
  const base = filename.replace(/\.docx$/i, "").replace(/[_-]+/g, " ");
  if (/kelas/i.test(base)) absorbLine(base, ctx);
  return parseBlocks(parseDocumentXml(xml), ctx, filename);
}

function isDefaultSheet(name: string): boolean {
  return /^(sheet\s*\d*|lembar\s*\d*|rekap|ringkasan|data)$/i.test(name.trim());
}

function looksLikeClassLabel(name: string): boolean {
  const t = name.trim().replace(/\s+/g, " ");
  if (!t || t.length > 18 || isDefaultSheet(t)) return false;
  return /^(?:kelas\s+)?(?:[ivx]{1,5}|\d{1,2})(?:\s*[.\-]?\s*[a-z0-9]{1,4})?(?:\s+(?:ipa|ips))?(?:\s+\d)?$/i.test(t);
}

export async function parseSpreadsheetBuffer(buffer: ArrayBuffer, filename: string): Promise<ParseResult> {
  const XLSX = await import("xlsx");
  const book = XLSX.read(buffer, { type: "array" });
  const parts: ParseResult[] = [];
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name];
    if (!sheet) continue;
    const raw = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      raw: false,
      defval: "",
    });
    const matrix = trimMatrix(raw.map((row) => (Array.isArray(row) ? row : []).map((cell) => String(cell ?? ""))));
    if (!matrix.length) continue;
    const ctx: DocContext = looksLikeClassLabel(name) ? { kelas: cleanClass(name) } : {};
    parts.push(parseBlocks([{ type: "table", rows: matrix }], ctx, `${filename} · ${name}`));
  }
  if (!parts.length) {
    return {
      students: [],
      subjects: [],
      issues: [{ level: "warning", message: `${filename} tidak berisi lembar nilai.` }],
      review: [],
      maybeScale10: false,
    };
  }
  return combineResults(parts);
}

export function parseDelimitedText(text: string, ctx: DocContext = {}, label = "Tempelan"): ParseResult {
  const lines = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((line) => line.trim());
  if (!lines.length) {
    return {
      students: [],
      subjects: [],
      issues: [{ level: "warning", message: "Tidak ada teks untuk dibaca." }],
      review: [],
      maybeScale10: false,
    };
  }
  const tabby = lines.filter((line) => line.includes("\t")).length >= lines.length * 0.6;
  const semi = lines.filter((line) => line.includes(";")).length >= lines.length * 0.6;
  const matrix = lines.map((line) => {
    if (tabby) return line.split("\t");
    if (semi) return line.split(";");
    if (line.includes("|")) return line.split("|").filter((cell, index, all) => !(cell.trim() === "" && (index === 0 || index === all.length - 1)));
    return line.split(/\s{2,}/);
  });
  return parseBlocks([{ type: "table", rows: trimMatrix(matrix) }], { ...ctx }, label);
}

export function combineResults(results: ParseResult[]): ParseResult {
  const students = mergeIncoming(results.flatMap((result) => result.students));
  const scores = students.flatMap((student) => Object.values(student.scores));
  return {
    students,
    subjects: subjectsOf(students),
    school: results.find((result) => result.school)?.school,
    exam: results.find((result) => result.exam)?.exam,
    issues: results.flatMap((result) => result.issues),
    review: results.flatMap((result) => result.review),
    maybeScale10: scores.length >= 3 && scores.every((score) => score <= 10),
  };
}

export async function parseUpload(file: File): Promise<ParseResult> {
  const buffer = await file.arrayBuffer();
  const name = file.name || "berkas";
  if (/\.docx$/i.test(name)) return parseDocxBuffer(buffer, name);
  if (/\.xlsx$|\.xls$/i.test(name)) return parseSpreadsheetBuffer(buffer, name);
  if (/\.csv$|\.txt$/i.test(name)) {
    const text = new TextDecoder("utf-8").decode(buffer).replace(/^\uFEFF/, "");
    return parseDelimitedText(text, {}, name);
  }
  return {
    students: [],
    subjects: [],
    issues: [
      {
        level: "warning",
        message: `${name} tidak didukung. Gunakan .docx, .xlsx, atau .csv.`,
      },
    ],
    review: [],
    maybeScale10: false,
  };
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "\u0026amp;")
    .replace(/</g, "\u0026lt;")
    .replace(/>/g, "\u0026gt;")
    .replace(/"/g, "\u0026quot;");
}

function docParagraph(text: string): string {
  return `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`;
}

function docCell(text: string): string {
  return `<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr><w:p><w:r><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p></w:tc>`;
}

function docRow(cells: string[]): string {
  return `<w:tr>${cells.map(docCell).join("")}</w:tr>`;
}

export function exampleDocumentXml(): string {
  const rows = [
    ["No", "Nama Siswa", "NIS", "Kelas", "Matematika", "Bahasa Indonesia", "IPA", "Bahasa Inggris"],
    ["1", "Nina Larasati", "25001", "IX-A", "88,5", "91", "85", "90"],
    ["2", "Omar Yusuf", "25002", "IX-A", "76", "80", "72", "78"],
    ["3", "Putri Kalista", "25003", "IX-B", "93", "89", "95", "92"],
  ];
  const single = [
    ["No", "Nama Siswa", "NIS", "Nilai"],
    ["1", "Reza Mahendra", "25004", "84"],
    ["2", "Sinta Dewi", "25005", "67"],
  ];
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${docParagraph("SMP Harapan Bahari")}
    ${docParagraph("PTS Ganjil 2026/2027")}
    ${docParagraph("Daftar nilai lebih dari satu kelas. Kolom Kelas memisahkan peringkat.")}
    <w:tbl>${rows.map(docRow).join("")}</w:tbl>
    ${docParagraph("Kelas: IX-C")}
    ${docParagraph("Mata Pelajaran: Matematika")}
    <w:tbl>${single.map(docRow).join("")}</w:tbl>
    <w:sectPr/>
  </w:body>
</w:document>`;
}

export async function buildExampleDocx(): Promise<Blob> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.folder("_rels")?.file(
    ".rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.folder("word")?.file("document.xml", exampleDocumentXml());
  zip.folder("word")?.folder("_rels")?.file(
    "document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`,
  );
  return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

export function importedKeys(students: IncomingStudent[]): string[] {
  return students.map((student) => studentKey(student));
}

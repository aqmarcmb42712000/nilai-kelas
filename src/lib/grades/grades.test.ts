import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bookReports, sampleBook, subjectsForClass, type Gradebook } from "./model.ts";
import { buildSheets } from "./excel.ts";
import {
  buildExampleDocx,
  exampleDocumentXml,
  parseDelimitedText,
  parseDocumentXml,
  parseDocxBuffer,
  parseBlocks,
} from "./parse.ts";

describe("peringkat", () => {
  it("ranks a class with ties and KKM", () => {
    const book = sampleBook();
    const [kelasA] = bookReports(book);
    assert.equal(kelasA.kelas, "VII-A");
    assert.equal(kelasA.rows[0].name, "Sari Melati");
    assert.equal(kelasA.rows[0].rank, 1);
    assert.equal(kelasA.rows[0].average, 93);
    assert.equal(kelasA.rows.at(-1)?.name, "Raka Aditya");
    assert.equal(kelasA.belum, 2);
    assert.equal(kelasA.tuntas, 6);
  });
});

describe("mata pelajaran per kelas", () => {
  it("keeps each class subject list independent", () => {
    const book: Gradebook = {
      ...sampleBook(),
      students: [
        { id: "u1", name: "Santri Ula", nis: "1", kelas: "Ula’", scores: { Nahwu: 90, Sharaf: 85 } },
        { id: "w1", name: "Santri Wustha", nis: "2", kelas: "Wustha", scores: { Fiqih: 88 } },
        { id: "y1", name: "Santri Ulya", nis: "3", kelas: "Ulya’", scores: { Balaghah: 92 } },
      ],
      subjectsByClass: {
        "Ula’": ["Nahwu", "Sharaf"],
        Wustha: ["Fiqih"],
        "Ulya’": ["Balaghah"],
      },
    };
    const reports = Object.fromEntries(bookReports(book).map((report) => [report.kelas, report]));
    assert.deepEqual(subjectsForClass(book.students, "Ula’", book.subjectsByClass ?? {}), ["Nahwu", "Sharaf"]);
    assert.deepEqual(reports["Wustha"].subjects, ["Fiqih"]);
    assert.deepEqual(reports["Ulya’"].subjects, ["Balaghah"]);
    assert.equal(reports["Ula’"].rows[0].average, 87.5);
    assert.equal(reports["Wustha"].rows[0].average, 88);
  });
});

describe("word", () => {
  it("reads a multi-class table and a single-subject table", () => {
    const result = parseBlocks(parseDocumentXml(exampleDocumentXml()));
    const byName = Object.fromEntries(result.students.map((student) => [student.name, student]));
    assert.equal(byName["Nina Larasati"].kelas, "IX-A");
    assert.equal(byName["Nina Larasati"].scores.Matematika, 88.5);
    assert.equal(byName["Nina Larasati"].scores["Bahasa Indonesia"], 91);
    assert.equal(byName["Omar Yusuf"].kelas, "IX-A");
    assert.equal(byName["Putri Kalista"].kelas, "IX-B");
    assert.equal(byName["Reza Mahendra"].kelas, "IX-C");
    assert.equal(byName["Reza Mahendra"].scores.Matematika, 84);
    assert.equal(byName["Sinta Dewi"].scores.Matematika, 67);
    assert.equal(Object.keys(byName["Sinta Dewi"].scores).length, 1);
    assert.equal(result.school, "SMP Harapan Bahari");
    assert.match(result.exam ?? "", /PTS/);
    assert.equal(result.review.length, 0);
    assert.equal(result.maybeScale10, false);
  });

  it("round-trips a generated docx", async () => {
    const blob = await buildExampleDocx();
    const result = await parseDocxBuffer(await blob.arrayBuffer(), "contoh-nilai-ujian.docx");
    assert.equal(result.students.length, 5);
    assert.ok(result.students.some((student) => student.name === "Putri Kalista" && student.kelas === "IX-B"));
  });

  it("ignores an average column and a totals row", () => {
    const text = [
      "Nama Siswa\tKelas\tMatematika\tRata-rata",
      "Bima Surya\tVIII-B\t80\t80",
      "Jumlah\t\t80\t80",
      "Citra Lestari\tVIII-B\t90\t90",
    ].join("\n");
    const result = parseDelimitedText(text);
    assert.deepEqual(
      result.students.map((student) => student.name).sort(),
      ["Bima Surya", "Citra Lestari"],
    );
    assert.deepEqual(result.subjects, ["Matematika"]);
    assert.equal(result.students[0].scores["Rata-rata"], undefined);
  });

  it("uses the second header row for subject names", () => {
    const result = parseBlocks([
      { type: "p", text: "Kelas: X-A" },
      {
        type: "table",
        rows: [
          ["No", "Nama Siswa", "Nilai", "", ""],
          ["", "", "Fisika", "Kimia", "Biologi"],
          ["1", "Dina Putri", "88", "91", "86"],
        ],
      },
    ]);
    assert.equal(result.students.length, 1);
    assert.equal(result.students[0].kelas, "X-A");
    assert.equal(result.students[0].scores.Fisika, 88);
    assert.equal(result.students[0].scores.Kimia, 91);
    assert.equal(result.students[0].scores.Biologi, 86);
  });

  it("ignores MA/MTs values in the TINGKAT column and uses the document level", () => {
    const result = parseBlocks([
      { type: "p", text: "TINGKAT WUSTHA" },
      { type: "p", text: "USTADZ/USTADZAH : H. MUHAMMAD IKBAL SYAMSUDIN" },
      { type: "p", text: "MATA PELAJARAN : USHUL FIQHI" },
      {
        type: "table",
        rows: [
          ["NO", "NAMA", "TINGKAT", "NILAI"],
          ["1", "MUH. YUSUF", "MA", "90"],
          ["2", "ALIF ALFAJRI", "MTS", "97"],
        ],
      },
    ]);
    const byName = Object.fromEntries(result.students.map((student) => [student.name, student]));
    assert.equal(byName["MUH. YUSUF"].kelas, "Wustha");
    assert.equal(byName["ALIF ALFAJRI"].kelas, "Wustha");
    assert.equal(byName["MUH. YUSUF"].scores["Ushul Fiqhi"], 90);
    assert.equal(byName["ALIF ALFAJRI"].scores["Ushul Fiqhi"], 97);
    assert.deepEqual(result.subjects, ["Ushul Fiqhi"]);
  });

  it("keeps the three pesantren levels separate for the same group", () => {
    const results = ["ULA", "WUSTHA", "ULYA"].map((level) =>
      parseBlocks([
        { type: "p", text: `TINGKAT ${level}` },
        { type: "p", text: "MATA PELAJARAN : NAHWU" },
        { type: "table", rows: [["NAMA", "TINGKAT", "NILAI"], ["AHMAD", "MA", "88"]] },
      ]),
    );
    assert.deepEqual(results.map((item) => item.students[0].kelas), [
      "Ula’", "Wustha", "Ulya’",
    ]);
  });

});

describe("excel", () => {
  it("builds one sheet per class plus summary and recap", () => {
    const sheets = buildSheets(sampleBook());
    const names = sheets.map((sheet) => sheet.name);
    assert.ok(names.includes("Ringkasan"));
    assert.ok(names.includes("VII-A"));
    assert.ok(names.includes("VII-B"));
    assert.ok(names.includes("VIII-A"));
    assert.ok(names.includes("Rekap"));
    const kelas = sheets.find((sheet) => sheet.name === "VII-A");
    assert.ok(kelas);
    const header = kelas.rows[kelas.headerIndex];
    assert.equal(header[0], "Peringkat");
    assert.equal(kelas.rows[kelas.headerIndex + 1][1], "Sari Melati");
  });
});

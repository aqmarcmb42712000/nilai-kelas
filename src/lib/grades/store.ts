import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  RANK_AVERAGE,
  emptyBook,
  sampleBook,
  studentKey,
  type Gradebook,
  type Student,
} from "./model.ts";
import { mergeIncoming, type IncomingStudent } from "./parse.ts";

export type GradeData = Gradebook;

function cloneData(state: GradeData): GradeData {
  return {
    schoolName: state.schoolName,
    examTitle: state.examTitle,
    kkm: state.kkm,
    subjects: [...state.subjects],
    students: state.students.map((student) => ({ ...student, scores: { ...student.scores } })),
    usingSample: state.usingSample,
    rankBy: state.rankBy,
  };
}

function sameSubject(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function withSubjects(current: string[], extra: string[]) {
  const next = [...current];
  for (const name of extra) {
    const clean = name.trim();
    if (!clean) continue;
    if (!next.some((item) => sameSubject(item, clean))) next.push(clean);
  }
  return next;
}

let undoSnapshot: GradeData | null = null;

type Actions = {
  pushUndo: () => void;
  undo: () => boolean;
  setSchool: (value: string) => void;
  setExam: (value: string) => void;
  setKkm: (value: number) => void;
  setRankBy: (value: string) => void;
  renameClass: (from: string, to: string) => boolean;
  importStudents: (input: {
    students: IncomingStudent[];
    subjects: string[];
    school?: string;
    exam?: string;
    replace: boolean;
  }) => string[];
  upsertStudent: (student: Student, extraSubjects?: string[]) => void;
  removeStudent: (id: string) => void;
  removeStudents: (ids: string[]) => void;
  addSubject: (name: string) => boolean;
  renameSubject: (from: string, to: string) => boolean;
  removeSubject: (name: string) => void;
  clearStudents: () => void;
  loadSample: () => void;
  scaleKeys: (keys: string[]) => void;
};

export const useGradebook = create<GradeData & Actions>()(
  persist(
    (set, get) => ({
      ...sampleBook(),
      pushUndo: () => {
        undoSnapshot = cloneData(get());
      },
      undo: () => {
        if (!undoSnapshot) return false;
        set(undoSnapshot);
        undoSnapshot = null;
        return true;
      },
      setSchool: (schoolName) => set({ schoolName }),
      setExam: (examTitle) => set({ examTitle }),
      setKkm: (value) => {
        if (!Number.isFinite(value)) return;
        set({ kkm: Math.min(100, Math.max(0, Math.round(value))) });
      },
      setRankBy: (rankBy) => set({ rankBy }),
      renameClass: (from, to) => {
        const next = to.trim();
        const state = get();
        if (!next || next === from || state.students.some((student) => student.kelas === next)) return false;
        set({
          students: state.students.map((student) =>
            student.kelas === from ? { ...student, kelas: next } : student,
          ),
          usingSample: false,
        });
        return true;
      },
      importStudents: (input) => {
        const state = get();
        const replace = input.replace || state.usingSample;
        const subjects = withSubjects(replace ? [] : state.subjects, input.subjects);
        const base = replace ? [] : state.students.map((student) => ({ ...student, scores: { ...student.scores } }));
        const index = new Map(base.map((student, i) => [studentKey(student), i]));
        const touched: string[] = [];
        for (const incoming of mergeIncoming(input.students)) {
          const key = studentKey(incoming);
          touched.push(key);
          const at = index.get(key);
          if (at == null) {
            base.push({
              id: crypto.randomUUID(),
              name: incoming.name,
              nis: incoming.nis,
              kelas: incoming.kelas,
              scores: { ...incoming.scores },
            });
            index.set(key, base.length - 1);
          } else {
            const current = base[at];
            current.name = incoming.name || current.name;
            current.nis = incoming.nis || current.nis;
            current.kelas = incoming.kelas || current.kelas;
            current.scores = { ...current.scores, ...incoming.scores };
          }
        }
        const rankBy =
          state.rankBy !== RANK_AVERAGE && !subjects.some((subject) => subject === state.rankBy)
            ? RANK_AVERAGE
            : state.rankBy;
        set({
          students: base,
          subjects: subjects.length ? subjects : state.subjects,
          usingSample: false,
          rankBy,
          schoolName: replace && input.school ? input.school : state.schoolName,
          examTitle: replace && input.exam ? input.exam : state.examTitle,
        });
        return touched;
      },
      upsertStudent: (student, extraSubjects = []) =>
        set((state) => {
          const subjects = withSubjects(state.subjects, [...extraSubjects, ...Object.keys(student.scores)]);
          const exists = state.students.some((item) => item.id === student.id);
          return {
            subjects,
            usingSample: false,
            students: exists
              ? state.students.map((item) => (item.id === student.id ? student : item))
              : [...state.students, student],
          };
        }),
      removeStudent: (id) =>
        set((state) => ({
          usingSample: false,
          students: state.students.filter((student) => student.id !== id),
        })),
      removeStudents: (ids) => {
        const selected = new Set(ids);
        if (!selected.size) return;
        set((state) => ({
          usingSample: false,
          students: state.students.filter((student) => !selected.has(student.id)),
        }));
      },
      addSubject: (name) => {
        const clean = name.trim();
        if (!clean) return false;
        const state = get();
        if (state.subjects.some((subject) => sameSubject(subject, clean))) return false;
        set({ subjects: [...state.subjects, clean], usingSample: false });
        return true;
      },
      renameSubject: (from, to) => {
        const next = to.trim();
        const state = get();
        if (!next || sameSubject(from, next)) return false;
        if (state.subjects.some((subject) => sameSubject(subject, next))) return false;
        set({
          usingSample: false,
          subjects: state.subjects.map((subject) => (sameSubject(subject, from) ? next : subject)),
          rankBy: sameSubject(state.rankBy, from) ? next : state.rankBy,
          students: state.students.map((student) => {
            const scores: Record<string, number> = {};
            for (const [key, value] of Object.entries(student.scores)) {
              scores[sameSubject(key, from) ? next : key] = value;
            }
            return { ...student, scores };
          }),
        });
        return true;
      },
      removeSubject: (name) =>
        set((state) => {
          const subjects = state.subjects.filter((subject) => !sameSubject(subject, name));
          return {
            subjects,
            usingSample: false,
            rankBy:
              state.rankBy !== RANK_AVERAGE && !subjects.includes(state.rankBy) ? RANK_AVERAGE : state.rankBy,
            students: state.students.map((student) => {
              const scores = { ...student.scores };
              for (const key of Object.keys(scores)) {
                if (sameSubject(key, name)) delete scores[key];
              }
              return { ...student, scores };
            }),
          };
        }),
      clearStudents: () => set({ students: [], usingSample: false }),
      loadSample: () => set(sampleBook()),
      scaleKeys: (keys) =>
        set((state) => {
          const wanted = new Set(keys);
          return {
            students: state.students.map((student) => {
              if (!wanted.has(studentKey(student))) return student;
              const scores: Record<string, number> = {};
              for (const [subject, value] of Object.entries(student.scores)) {
                scores[subject] = value <= 10 ? Math.round(value * 1000) / 100 : value;
              }
              return { ...student, scores };
            }),
          };
        }),
    }),
    {
      name: "nilai-kelas-v1",
      version: 2,
      migrate: (persisted: unknown) => {
        const data = persisted as GradeData;
        return {
          ...data,
          students: (data.students ?? []).map((student) => {
            const kelas = student.kelas.replace(/\s*[·|–-]\s*(MA|MTs|Madrasah Aliyah|Madrasah Tsanawiyah)$/i, "").trim();
            const normalized = kelas.toLowerCase().replace(/[’']/g, "");
            const canonical = normalized === "ula" ? "Ula’" : normalized === "wustha" || normalized === "wusta" ? "Wustha" : normalized === "ulya" ? "Ulya’" : kelas;
            return { ...student, kelas: canonical };
          }),
        };
      },
      skipHydration: true,
      partialize: (state) => ({
        schoolName: state.schoolName,
        examTitle: state.examTitle,
        kkm: state.kkm,
        subjects: state.subjects,
        students: state.students,
        usingSample: state.usingSample,
        rankBy: state.rankBy,
      }),
    },
  ),
);

export function blankBook(): Gradebook {
  return emptyBook();
}

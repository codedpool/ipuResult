import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// ── grade points (mirror of the parser / result viewer) ───────────────
const GRADE_POINTS = { O: 10, 'A+': 9, A: 8, 'B+': 7, B: 6, C: 5, P: 4, F: 0 };

function gpFromMarks(m) {
  if (m == null) return 0;
  if (m >= 90) return 10;
  if (m >= 75) return 9;
  if (m >= 65) return 8;
  if (m >= 55) return 7;
  if (m >= 50) return 6;
  if (m >= 45) return 5;
  if (m >= 40) return 4;
  return 0;
}
// returns null when the paper has no usable result (excluded from SGPA)
function gradePoint(grade, total) {
  if (grade && GRADE_POINTS[grade] !== undefined) return GRADE_POINTS[grade];
  if (total == null) return null;
  return gpFromMarks(total);
}

const STUDENT_FIELDS = new Set(['name', 'roll_number', 'sid', 'scheme_id']);

const studentInclude = {
  college: true,
  programme: true,
  batch: true,
  studentResults: {
    include: { paper: true, examSession: true },
    orderBy: [{ examSession: { semester: 'asc' } }, { paper: { code: 'asc' } }],
  },
  sgpaHistory: true,
};

function toIntOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

// Recompute every affected semester SGPA + the CGPA for a student (in a tx).
async function recomputeForStudent(tx, studentId) {
  const results = await tx.studentResult.findMany({
    where: { studentId },
    include: { paper: true, examSession: true },
  });
  // group by semester
  const bySem = new Map();
  for (const r of results) {
    const sem = r.examSession?.semester || 'N/A';
    if (!bySem.has(sem)) bySem.set(sem, []);
    bySem.get(sem).push(r);
  }
  for (const [semester, rows] of bySem) {
    let num = 0,
      den = 0;
    for (const r of rows) {
      const gp = gradePoint(r.grade, r.total_marks);
      if (gp == null) continue;
      num += gp * (r.paper?.credits || 0);
      den += r.paper?.credits || 0;
    }
    const sgpa = den > 0 ? +(num / den).toFixed(2) : 0;
    await tx.studentSgpa.upsert({
      where: { student_id_semester: { student_id: studentId, semester } },
      update: { sgpa, total_credits: den },
      create: { student_id: studentId, semester, sgpa, total_credits: den },
    });
  }
  const sgpas = await tx.studentSgpa.findMany({ where: { student_id: studentId } });
  let ws = 0,
    tc = 0;
  for (const s of sgpas) {
    ws += s.sgpa * s.total_credits;
    tc += s.total_credits;
  }
  const cgpa = tc > 0 ? +(ws / tc).toFixed(2) : null;
  await tx.student.update({ where: { id: studentId }, data: { cgpa } });
}

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request body' }, { status: 400 });
  }

  try {
    // ── edit a student identity field ──────────────────────────────
    if (body.op === 'student') {
      const { roll_number, field, value } = body;
      if (!STUDENT_FIELDS.has(field)) {
        return NextResponse.json({ ok: false, error: `Field "${field}" is not editable` }, { status: 400 });
      }
      const v = typeof value === 'string' ? value.trim() : value;
      if (field === 'roll_number' && !v) {
        return NextResponse.json({ ok: false, error: 'Enrollment number cannot be empty' }, { status: 400 });
      }
      const existing = await prisma.student.findUnique({ where: { roll_number } });
      if (!existing) {
        return NextResponse.json({ ok: false, error: 'Student not found' }, { status: 404 });
      }
      try {
        await prisma.student.update({ where: { id: existing.id }, data: { [field]: v } });
      } catch (e) {
        if (e.code === 'P2002') {
          return NextResponse.json({ ok: false, error: 'That enrollment number already exists' }, { status: 409 });
        }
        throw e;
      }
      const student = await prisma.student.findUnique({
        where: { id: existing.id },
        include: studentInclude,
      });
      return NextResponse.json({ ok: true, student });
    }

    // ── edit a result's marks / grade ──────────────────────────────
    if (body.op === 'result') {
      const { resultId, fields } = body;
      const existing = await prisma.studentResult.findUnique({ where: { id: resultId } });
      if (!existing) {
        return NextResponse.json({ ok: false, error: 'Result not found' }, { status: 404 });
      }
      const data = {};
      if ('internal_marks' in fields) data.internal_marks = toIntOrNull(fields.internal_marks);
      if ('external_marks' in fields) data.external_marks = toIntOrNull(fields.external_marks);
      if ('total_marks' in fields) {
        const t = toIntOrNull(fields.total_marks);
        data.total_marks = t == null ? existing.total_marks : t;
      }
      if ('grade' in fields) {
        const g = typeof fields.grade === 'string' ? fields.grade.trim().toUpperCase() : fields.grade;
        data.grade = g || existing.grade;
      }
      data.has_internal = (data.internal_marks ?? existing.internal_marks) != null;

      const studentId = existing.studentId;
      await prisma.$transaction(async (tx) => {
        await tx.studentResult.update({ where: { id: resultId }, data });
        await recomputeForStudent(tx, studentId);
      });
      const student = await prisma.student.findUnique({
        where: { id: studentId },
        include: studentInclude,
      });
      return NextResponse.json({ ok: true, student });
    }

    return NextResponse.json({ ok: false, error: 'Unknown operation' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}

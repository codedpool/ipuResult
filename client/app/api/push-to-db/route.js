import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

// Give this route a larger connection pool so the concurrent student writes
// aren't bottlenecked on Prisma's small default pool. (Isolated to this route.)
function withParams(url, params) {
  if (!url) return url;
  return url + (url.includes('?') ? '&' : '?') + params;
}
const prisma = new PrismaClient({
  datasources: {
    db: { url: withParams(process.env.DATABASE_URL, 'connection_limit=21&pool_timeout=30') },
  },
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// run `fn` over items with a fixed concurrency
async function mapLimit(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

// retry transient Neon/connection errors — patient enough for a cold start
// (Neon auto-suspends when idle and takes a few seconds to wake).
async function withRetry(fn, tries = 6) {
  let last;
  for (let t = 0; t < tries; t++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (!/reach|connection|P1001|P1017|ECONN|terminat/i.test(e.message || '')) throw e;
      await sleep(Math.min(500 * 2 ** t, 5000));
    }
  }
  throw last;
}

// wake the database before the real work so a cold start doesn't fail the batch
async function warmup() {
  await withRetry(() => prisma.$queryRaw`SELECT 1`);
}

const examNameOf = (s) =>
  `${s.page_examination_month_year} ${s.page_examination_type}`;
const examKeyOf = (s) =>
  `${examNameOf(s)}|${s.page_programme_code}|${s.page_semester_num}|${s.page_batch}`;
const paperKeyOf = (code, progCode) => `${code}|${progCode}`;

export async function POST(req) {
  const stats = {
    students: 0,
    papers: 0,
    results: 0,
    sgpa_records: 0,
    cgpa_records: 0,
    errors: [],
  };

  let students, metadata;
  try {
    ({ students = [], metadata } = await req.json());
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request body' });
  }
  if (!Array.isArray(students) || students.length === 0) {
    return NextResponse.json({ ok: true, stats });
  }

  try {
    await warmup();

    // ── 1. De-duplicate and upsert the shared lookups ONCE ──────────
    const colleges = new Map(); // code -> name
    const programmes = new Map(); // code -> name
    const batches = new Set(); // year
    const exams = new Map(); // examKey -> {exam_name, progCode, semester, batch, type}
    const papers = new Map(); // `${code}|${progCode}` -> {code, name, credits, progCode, semester}

    for (const s of students) {
      if (s.college_code) colleges.set(s.college_code, s.college_name);
      if (s.page_programme_code) programmes.set(s.page_programme_code, s.page_programme_name);
      if (s.page_batch) batches.add(s.page_batch);
      if (s.page_programme_code) {
        exams.set(examKeyOf(s), {
          exam_name: examNameOf(s),
          progCode: s.page_programme_code,
          semester: s.page_semester_num,
          batch: s.page_batch,
          type: s.page_examination_type,
        });
        for (const p of s.papers || []) {
          const k = paperKeyOf(p.paper_code, s.page_programme_code);
          if (!papers.has(k)) {
            papers.set(k, {
              code: p.paper_code,
              name: p.paper_name ?? null,
              credits: p.credits,
              progCode: s.page_programme_code,
              semester: s.page_semester_num,
            });
          }
        }
      }
    }

    const collegeId = new Map();
    const progId = new Map();
    const batchId = new Map();
    const examId = new Map();
    const paperId = new Map();

    await mapLimit([...colleges], 8, async ([code, name]) => {
      const c = await withRetry(() =>
        prisma.college.upsert({ where: { code }, update: { name }, create: { code, name } })
      );
      collegeId.set(code, c.id);
    });
    await mapLimit([...programmes], 8, async ([code, name]) => {
      const p = await withRetry(() =>
        prisma.programme.upsert({ where: { code }, update: { name }, create: { code, name } })
      );
      progId.set(code, p.id);
    });
    await mapLimit([...batches], 8, async (year) => {
      const b = await withRetry(() =>
        prisma.batch.upsert({ where: { year }, update: {}, create: { year } })
      );
      batchId.set(year, b.id);
    });
    await mapLimit([...exams], 8, async ([key, e]) => {
      const ses = await withRetry(() =>
        prisma.examSession.upsert({
          where: {
            exam_name_programmeId_semester_batchId: {
              exam_name: e.exam_name,
              programmeId: progId.get(e.progCode),
              semester: e.semester,
              batchId: batchId.get(e.batch),
            },
          },
          update: {},
          create: {
            exam_name: e.exam_name,
            programmeId: progId.get(e.progCode),
            semester: e.semester,
            batchId: batchId.get(e.batch),
            examination_type: e.type,
            result_date: new Date(),
          },
        })
      );
      examId.set(key, ses.id);
    });
    await mapLimit([...papers], 10, async ([key, p]) => {
      const dbp = await withRetry(() =>
        prisma.paper.upsert({
          where: { code_programmeId: { code: p.code, programmeId: progId.get(p.progCode) } },
          update: {
            credits: p.credits,
            semester: p.semester,
            ...(p.name ? { name: p.name } : {}),
          },
          create: {
            code: p.code,
            name: p.name,
            credits: p.credits,
            programmeId: progId.get(p.progCode),
            semester: p.semester,
          },
        })
      );
      paperId.set(key, dbp.id);
    });

    // ── 2. Process students concurrently ────────────────────────────
    await mapLimit(students, 24, async (student) => {
      try {
        await withRetry(async () => {
          const cId = collegeId.get(student.college_code);
          const pId = progId.get(student.page_programme_code);
          const bId = batchId.get(student.page_batch);
          const eId = examId.get(examKeyOf(student));

          const dbstudent = await prisma.student.upsert({
            where: { roll_number: student.roll_number },
            update: {
              name: student.name,
              sid: student.sid,
              scheme_id: student.scheme_id,
              collegeId: cId,
              programmeId: pId,
              batchId: bId,
            },
            create: {
              roll_number: student.roll_number,
              name: student.name,
              sid: student.sid,
              scheme_id: student.scheme_id,
              collegeId: cId,
              programmeId: pId,
              batchId: bId,
            },
          });

          const resultRows = (student.papers || [])
            .map((p) => ({
              studentId: dbstudent.id,
              paperId: paperId.get(paperKeyOf(p.paper_code, student.page_programme_code)),
              examSessionId: eId,
              internal_marks: p.internal_marks,
              external_marks: p.external_marks,
              total_marks: p.total_marks,
              grade: p.grade,
              has_internal: p.has_internal,
              credits_secured: student.credits_secured,
            }))
            .filter((r) => r.paperId && r.examSessionId);

          // Results refresh and SGPA writes only depend on the student, so run
          // them in parallel to save a round-trip.
          await Promise.all(
            [
              eId &&
                prisma.$transaction([
                  prisma.studentResult.deleteMany({
                    where: { studentId: dbstudent.id, examSessionId: eId },
                  }),
                  ...(resultRows.length
                    ? [prisma.studentResult.createMany({ data: resultRows, skipDuplicates: true })]
                    : []),
                ]),
              ...(student.semester_sgpas || []).map((sg) =>
                prisma.studentSgpa.upsert({
                  where: {
                    student_id_semester: { student_id: dbstudent.id, semester: sg.semester },
                  },
                  update: { sgpa: sg.sgpa, total_credits: sg.total_credits },
                  create: {
                    student_id: dbstudent.id,
                    semester: sg.semester,
                    sgpa: sg.sgpa,
                    total_credits: sg.total_credits,
                  },
                })
              ),
            ].filter(Boolean)
          );

          const allSgpas = await prisma.studentSgpa.findMany({
            where: { student_id: dbstudent.id },
          });
          let ws = 0,
            tc = 0;
          for (const sg of allSgpas) {
            ws += sg.sgpa * sg.total_credits;
            tc += sg.total_credits;
          }
          const cgpa = tc > 0 ? +(ws / tc).toFixed(2) : null;
          await prisma.student.update({ where: { id: dbstudent.id }, data: { cgpa } });

          stats.students += 1;
          stats.papers += resultRows.length;
          stats.results += resultRows.length;
          stats.sgpa_records += (student.semester_sgpas || []).length;
          if (cgpa !== null) stats.cgpa_records += 1;
        });
      } catch (e) {
        stats.errors.push(`Student ${student.roll_number}: ${e.message}`);
      }
    });

    return NextResponse.json({ ok: true, stats });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message, stats });
  }
}

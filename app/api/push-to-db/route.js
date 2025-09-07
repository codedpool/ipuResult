import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export async function POST(req) {
  try {
    const body = await req.json();
    const { students, metadata } = body;

    let stats = {
      colleges: 0,
      programmes: 0,
      batches: 0,
      students: 0,
      papers: 0,
      examsessions: 0,
      results: 0,
      errors: [],
      sgpa_records: 0,
      cgpa_records: 0
    };

    for (const student of students) {
      try {
        let college = await prisma.college.upsert({
          where: { code: student.college_code },
          update: { name: student.college_name },
          create: { code: student.college_code, name: student.college_name }
        });

        let prog = await prisma.programme.upsert({
          where: { code: student.page_programme_code },
          update: { name: student.page_programme_name },
          create: { code: student.page_programme_code, name: student.page_programme_name }
        });

        let batch = await prisma.batch.upsert({
          where: { year: student.page_batch },
          update: {},
          create: { year: student.page_batch }
        });

        let dbstudent = await prisma.student.upsert({
          where: { roll_number: student.roll_number },
          update: {
            name: student.name,
            sid: student.sid,
            scheme_id: student.scheme_id,
            collegeId: college.id,
            programmeId: prog.id,
            batchId: batch.id
          },
          create: {
            roll_number: student.roll_number,
            name: student.name,
            sid: student.sid,
            scheme_id: student.scheme_id,
            collegeId: college.id,
            programmeId: prog.id,
            batchId: batch.id
          }
        });

        let esession = await prisma.examSession.upsert({
          where: {
            exam_name_programmeId_semester_batchId: {
              exam_name: student.page_examination_month_year + " " + student.page_examination_type,
              programmeId: prog.id,
              semester: student.page_semester_num,
              batchId: batch.id,
            }
          },
          update: {},
          create: {
            exam_name: student.page_examination_month_year + " " + student.page_examination_type,
            programmeId: prog.id,
            semester: student.page_semester_num,
            batchId: batch.id,
            examination_type: student.page_examination_type,
            result_date: new Date(),
          }
        });

        for (const paper of student.papers) {
          let dbpaper = await prisma.paper.upsert({
            where: { code_programmeId: { code: paper.paper_code, programmeId: prog.id } },
            update: { credits: paper.credits, semester: student.page_semester_num },
            create: {
              code: paper.paper_code,
              credits: paper.credits,
              programmeId: prog.id,
              semester: student.page_semester_num,
            }
          });
          await prisma.studentResult.upsert({
            where: {
              studentId_paperId_examSessionId: {
                studentId: dbstudent.id,
                paperId: dbpaper.id,
                examSessionId: esession.id,
              }
            },
            update: {
              internal_marks: paper.internal_marks,
              external_marks: paper.external_marks,
              total_marks: paper.total_marks,
              grade: paper.grade,
              has_internal: paper.has_internal,
              credits_secured: student.credits_secured,
            },
            create: {
              studentId: dbstudent.id,
              paperId: dbpaper.id,
              examSessionId: esession.id,
              internal_marks: paper.internal_marks,
              external_marks: paper.external_marks,
              total_marks: paper.total_marks,
              grade: paper.grade,
              has_internal: paper.has_internal,
              credits_secured: student.credits_secured,
            }
          });
          stats.papers += 1;
          stats.results += 1;
        }
        // Save semester SGPAs for this student
        if (student.semester_sgpas && Array.isArray(student.semester_sgpas)) {
          for (const sg of student.semester_sgpas) {
            await prisma.studentSgpa.upsert({
              where: {
                student_id_semester: {
                  student_id: dbstudent.id,
                  semester: sg.semester
                }
              },
              update: {
                sgpa: sg.sgpa,
                total_credits: sg.total_credits
              },
              create: {
                student_id: dbstudent.id,
                semester: sg.semester,
                sgpa: sg.sgpa,
                total_credits: sg.total_credits
              }
            });
            stats.sgpa_records += 1;
          }
        }
        // Fetch all SGPA records for this student from database for CGPA calculation
        const allSgpas = await prisma.studentSgpa.findMany({
          where: { student_id: dbstudent.id }
        });
        let allWeightedSum = 0;
        let allTotalCredits = 0;
        for (const sg of allSgpas) {
          allWeightedSum += sg.sgpa * sg.total_credits;
          allTotalCredits += sg.total_credits;
        }
        let cgpa = allTotalCredits > 0 ? +(allWeightedSum / allTotalCredits).toFixed(2) : null;
        await prisma.student.update({
          where: { id: dbstudent.id },
          data: { cgpa }
        });
        if (cgpa !== null) {
          stats.cgpa_records += 1;
        }

        stats.colleges++;
        stats.programmes++;
        stats.batches++;
        stats.students++;
        stats.examsessions++;
      } catch (e) {
        console.log(`[Error for student ${student.roll_number}]`, e);
        stats.errors.push("Student " + student.roll_number + ": " + e.message);
      }
    }
    console.log('[Push-to-db stats]', stats);
    return NextResponse.json({ ok: true, stats });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message });
  }
}

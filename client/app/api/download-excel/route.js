import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';
import * as XLSX from 'xlsx';

const prisma = new PrismaClient();

/* Every stored spelling of a semester number — so a coalesced request for
   "1" still matches results filed under "01" (and vice-versa). */
function semVariants(value) {
  const s = String(value ?? '').trim();
  const m = s.match(/\d+/);
  const bare = m ? String(parseInt(m[0], 10)) : s;
  return [...new Set([s, bare, bare.padStart(2, '0')])];
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const batch = searchParams.get('batch');
    const semester = searchParams.get('semester');
    const downloadAll = searchParams.get('downloadAll') === 'true';

    if (!batch) {
      return NextResponse.json({ error: 'Batch is required' }, { status: 400 });
    }

    // Get batch ID
    const batchRecord = await prisma.batch.findUnique({
      where: { year: batch }
    });

    if (!batchRecord) {
      return NextResponse.json({ error: 'Batch not found' }, { status: 404 });
    }

    // Build query filters
    const whereClause = {
      student: {
        batchId: batchRecord.id
      }
    };

    if (!downloadAll && semester) {
      whereClause.examSession = {
        semester: { in: semVariants(semester) }
      };
    }

    // Fetch student results
    const studentResults = await prisma.studentResult.findMany({
      where: whereClause,
      include: {
        student: {
          include: {
            college: true,
            programme: true,
            batch: true
          }
        },
        paper: true,
        examSession: true
      },
      orderBy: [
        { student: { roll_number: 'asc' } },
        { examSession: { semester: 'asc' } },
        { paper: { code: 'asc' } }
      ]
    });

    if (studentResults.length === 0) {
      return NextResponse.json({ error: 'No results found for the specified criteria' }, { status: 404 });
    }

    // Prepare data for Excel
    const excelData = studentResults.map(result => ({
      'Roll Number': result.student.roll_number,
      'Student Name': result.student.name,
      'SID': result.student.sid || 'N/A',
      'College Code': result.student.college.code,
      'College Name': result.student.college.name,
      'Programme Code': result.student.programme.code,
      'Programme Name': result.student.programme.name,
      'Batch': result.student.batch.year,
      'Semester': result.examSession.semester,
      'Exam Name': result.examSession.exam_name,
      'Paper Code': result.paper.code,
      'Credits': result.paper.credits,
      'Internal Marks': result.has_internal ? result.internal_marks : 'N/A',
      'External Marks': result.has_internal ? result.external_marks : 'N/A',
      'Total Marks': result.total_marks,
      'Grade': result.grade,
      'Credits Secured': result.credits_secured || 'N/A',
      'CGPA': result.student.cgpa || 'N/A'
    }));

    // Create workbook and worksheet
    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.json_to_sheet(excelData);

    // Auto-size columns
    const maxWidth = 50;
    const colWidths = Object.keys(excelData[0] || {}).map(key => {
      const maxLen = excelData.reduce((max, row) => {
        const len = String(row[key] || '').length;
        return Math.max(max, len);
      }, key.length);
      return { wch: Math.min(maxLen + 2, maxWidth) };
    });
    worksheet['!cols'] = colWidths;

    XLSX.utils.book_append_sheet(workbook, worksheet, 'Results');

    // Generate buffer
    const excelBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    // Create filename
    const filename = downloadAll 
      ? `Results_Batch_${batch}_All_Semesters.xlsx`
      : `Results_Batch_${batch}_Semester_${semester}.xlsx`;

    // Return Excel file
    return new NextResponse(excelBuffer, {
      status: 200,
      headers: {
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }
    });

  } catch (error) {
    console.error('Error generating Excel:', error);
    return NextResponse.json({ error: 'Failed to generate Excel file', details: error.message }, { status: 500 });
  } finally {
    await prisma.$disconnect();
  }
}

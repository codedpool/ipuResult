import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/* Canonical semester number — bare digits, no leading zero ("01" -> "1").
   The same semester can be stored as "01" or "1" depending on the source PDF. */
function normSem(value) {
  const m = String(value ?? '').match(/\d+/);
  return m ? String(parseInt(m[0], 10)) : String(value ?? '');
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const batch = searchParams.get('batch');

    if (!batch) {
      // Return all batches if no batch is specified
      const batches = await prisma.batch.findMany({
        orderBy: { year: 'desc' }
      });
      return NextResponse.json({ batches: batches.map(b => b.year) });
    }

    // Get batch ID
    const batchRecord = await prisma.batch.findUnique({
      where: { year: batch }
    });

    if (!batchRecord) {
      return NextResponse.json({ error: 'Batch not found' }, { status: 404 });
    }

    // Get all unique semesters for this batch
    const examSessions = await prisma.examSession.findMany({
      where: {
        batchId: batchRecord.id
      },
      select: {
        semester: true
      },
      distinct: ['semester'],
      orderBy: {
        semester: 'asc'
      }
    });

    // Coalesce inconsistent spellings of the same semester ("01" and "1" are
    // both Semester 1, declared in different exam sessions / PDF layouts).
    const seen = new Set();
    const semesters = [];
    for (const { semester } of examSessions) {
      const norm = normSem(semester);
      if (seen.has(norm)) continue;
      seen.add(norm);
      semesters.push(norm);
    }
    semesters.sort((a, b) => Number(a) - Number(b));

    return NextResponse.json({ semesters });

  } catch (error) {
    console.error('Error fetching batch info:', error);
    return NextResponse.json({ error: 'Failed to fetch batch info', details: error.message }, { status: 500 });
  } finally {
    await prisma.$disconnect();
  }
}

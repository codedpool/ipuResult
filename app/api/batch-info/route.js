import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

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

    const semesters = examSessions.map(session => session.semester);

    return NextResponse.json({ semesters });

  } catch (error) {
    console.error('Error fetching batch info:', error);
    return NextResponse.json({ error: 'Failed to fetch batch info', details: error.message }, { status: 500 });
  } finally {
    await prisma.$disconnect();
  }
}

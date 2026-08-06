import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export async function GET(req, { params }) {
  const { rollno } = await params;
  // Find the student by roll_number
  const student = await prisma.student.findUnique({
    where: { roll_number: rollno },
    include: {
      college: true,
      programme: true,
      batch: true,
      studentResults: {
        include: {
          paper: true,
          examSession: true,
        },
        orderBy: [
          { examSession: { semester: 'asc' } },
          { paper: { code: 'asc' } }
        ]
      },
      sgpaHistory: true
    }
  });

  if (!student) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }
  return NextResponse.json({ student });
}

"""ORM models mirroring client/prisma/schema.prisma.

Prisma's default naming maps model → table and field → column verbatim, so
table names are PascalCase ("StudentResult") and columns are the mixed
camel/snake case the schema declares (collegeId, roll_number). Keep these in
exact sync with schema.prisma — Prisma remains the source of truth for
migrations.
"""
from datetime import datetime
from typing import List, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class College(Base):
    __tablename__ = "College"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String, unique=True)
    name: Mapped[str] = mapped_column(String)

    students: Mapped[List["Student"]] = relationship(back_populates="college")


class Programme(Base):
    __tablename__ = "Programme"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String, unique=True)
    name: Mapped[str] = mapped_column(String)

    papers: Mapped[List["Paper"]] = relationship(back_populates="programme")
    students: Mapped[List["Student"]] = relationship(back_populates="programme")


class Batch(Base):
    __tablename__ = "Batch"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    year: Mapped[str] = mapped_column(String, unique=True)

    students: Mapped[List["Student"]] = relationship(back_populates="batch")


class Paper(Base):
    __tablename__ = "Paper"
    __table_args__ = (UniqueConstraint("code", "programmeId"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String)
    name: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    credits: Mapped[int] = mapped_column(Integer)
    semester: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    programmeId: Mapped[int] = mapped_column(ForeignKey("Programme.id"))

    programme: Mapped["Programme"] = relationship(back_populates="papers")


class Student(Base):
    __tablename__ = "Student"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    roll_number: Mapped[str] = mapped_column(String, unique=True)
    name: Mapped[str] = mapped_column(String)
    sid: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    scheme_id: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    collegeId: Mapped[int] = mapped_column(ForeignKey("College.id"))
    programmeId: Mapped[int] = mapped_column(ForeignKey("Programme.id"))
    batchId: Mapped[int] = mapped_column(ForeignKey("Batch.id"))
    cgpa: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    college: Mapped["College"] = relationship(back_populates="students")
    programme: Mapped["Programme"] = relationship(back_populates="students")
    batch: Mapped["Batch"] = relationship(back_populates="students")
    studentResults: Mapped[List["StudentResult"]] = relationship(
        back_populates="student"
    )
    sgpaHistory: Mapped[List["StudentSgpa"]] = relationship(back_populates="student")


class ExamSession(Base):
    __tablename__ = "ExamSession"
    __table_args__ = (
        UniqueConstraint("exam_name", "programmeId", "semester", "batchId"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    exam_name: Mapped[str] = mapped_column(String)
    semester: Mapped[str] = mapped_column(String)
    batchId: Mapped[Optional[int]] = mapped_column(ForeignKey("Batch.id"), nullable=True)
    examination_type: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    result_date: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    programmeId: Mapped[int] = mapped_column(ForeignKey("Programme.id"))


class StudentResult(Base):
    __tablename__ = "StudentResult"
    __table_args__ = (UniqueConstraint("studentId", "paperId", "examSessionId"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    studentId: Mapped[int] = mapped_column(ForeignKey("Student.id"))
    paperId: Mapped[int] = mapped_column(ForeignKey("Paper.id"))
    examSessionId: Mapped[int] = mapped_column(ForeignKey("ExamSession.id"))
    internal_marks: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    external_marks: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    total_marks: Mapped[int] = mapped_column(Integer)
    grade: Mapped[str] = mapped_column(String)
    has_internal: Mapped[bool] = mapped_column(Boolean)
    credits_secured: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    inserted_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime, nullable=True, server_default=func.now()
    )

    student: Mapped["Student"] = relationship(back_populates="studentResults")
    paper: Mapped["Paper"] = relationship()
    examSession: Mapped["ExamSession"] = relationship()


class StudentSgpa(Base):
    __tablename__ = "StudentSgpa"
    __table_args__ = (UniqueConstraint("student_id", "semester"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("Student.id"))
    semester: Mapped[str] = mapped_column(String)
    sgpa: Mapped[float] = mapped_column(Float)
    total_credits: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    student: Mapped["Student"] = relationship(back_populates="sgpaHistory")

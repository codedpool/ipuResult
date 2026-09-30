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
    sections: Mapped[List["Section"]] = relationship(back_populates="college")
    administrators: Mapped[List["AdminUser"]] = relationship(back_populates="college")


class AdminUser(Base):
    __tablename__ = "AdminUser"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String, unique=True)
    passwordHash: Mapped[str] = mapped_column(String)
    role: Mapped[str] = mapped_column(String)
    collegeId: Mapped[Optional[int]] = mapped_column(
        ForeignKey("College.id"), nullable=True
    )
    createdAt: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updatedAt: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), onupdate=func.now()
    )

    college: Mapped[Optional["College"]] = relationship(back_populates="administrators")


class Programme(Base):
    __tablename__ = "Programme"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String, unique=True)
    name: Mapped[str] = mapped_column(String)

    papers: Mapped[List["Paper"]] = relationship(back_populates="programme")
    students: Mapped[List["Student"]] = relationship(back_populates="programme")
    branches: Mapped[List["Branch"]] = relationship(back_populates="programme")
    schemes: Mapped[List["Scheme"]] = relationship(back_populates="programme")


class Batch(Base):
    __tablename__ = "Batch"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    year: Mapped[str] = mapped_column(String, unique=True)

    students: Mapped[List["Student"]] = relationship(back_populates="batch")
    sections: Mapped[List["Section"]] = relationship(back_populates="batch")
    currentStudents: Mapped[List["MasterStudent"]] = relationship(
        back_populates="currentBatch"
    )


class MasterStudent(Base):
    __tablename__ = "MasterStudent"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    enrollment_number: Mapped[str] = mapped_column(String, unique=True)
    name: Mapped[str] = mapped_column(String)
    sid: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    current_status: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    currentBatchId: Mapped[Optional[int]] = mapped_column(
        ForeignKey("Batch.id", ondelete="SET NULL"), nullable=True, index=True
    )

    students: Mapped[List["Student"]] = relationship(back_populates="masterStudent")
    currentBatch: Mapped[Optional["Batch"]] = relationship(
        back_populates="currentStudents"
    )


class Branch(Base):
    __tablename__ = "Branch"
    __table_args__ = (UniqueConstraint("programmeId", "name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    programmeId: Mapped[int] = mapped_column(ForeignKey("Programme.id"))

    programme: Mapped["Programme"] = relationship(back_populates="branches")
    students: Mapped[List["Student"]] = relationship(back_populates="branch")
    schemes: Mapped[List["Scheme"]] = relationship(back_populates="branch")
    sections: Mapped[List["Section"]] = relationship(back_populates="branch")


class Section(Base):
    __tablename__ = "Section"
    __table_args__ = (UniqueConstraint("collegeId", "branchId", "batchId", "name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    collegeId: Mapped[int] = mapped_column(ForeignKey("College.id"))
    branchId: Mapped[int] = mapped_column(ForeignKey("Branch.id"))
    batchId: Mapped[int] = mapped_column(ForeignKey("Batch.id"))

    college: Mapped["College"] = relationship(back_populates="sections")
    branch: Mapped["Branch"] = relationship(back_populates="sections")
    batch: Mapped["Batch"] = relationship(back_populates="sections")
    students: Mapped[List["Student"]] = relationship(back_populates="section")


class Scheme(Base):
    __tablename__ = "Scheme"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String, unique=True)
    programmeId: Mapped[int] = mapped_column(ForeignKey("Programme.id"))
    branchId: Mapped[Optional[int]] = mapped_column(ForeignKey("Branch.id"), nullable=True)

    programme: Mapped["Programme"] = relationship(back_populates="schemes")
    branch: Mapped[Optional["Branch"]] = relationship(back_populates="schemes")
    papers: Mapped[List["SchemePaper"]] = relationship(back_populates="scheme")
    students: Mapped[List["Student"]] = relationship(back_populates="scheme")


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
    masterStudentId: Mapped[Optional[int]] = mapped_column(
        ForeignKey("MasterStudent.id"), nullable=True
    )
    collegeId: Mapped[int] = mapped_column(ForeignKey("College.id"))
    programmeId: Mapped[int] = mapped_column(ForeignKey("Programme.id"))
    batchId: Mapped[int] = mapped_column(ForeignKey("Batch.id"))
    branchId: Mapped[Optional[int]] = mapped_column(ForeignKey("Branch.id"), nullable=True)
    sectionId: Mapped[Optional[int]] = mapped_column(ForeignKey("Section.id"), nullable=True)
    schemeId: Mapped[Optional[int]] = mapped_column(ForeignKey("Scheme.id"), nullable=True)
    academic_status: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    cgpa: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    college: Mapped["College"] = relationship(back_populates="students")
    programme: Mapped["Programme"] = relationship(back_populates="students")
    batch: Mapped["Batch"] = relationship(back_populates="students")
    masterStudent: Mapped[Optional["MasterStudent"]] = relationship(back_populates="students")
    branch: Mapped[Optional["Branch"]] = relationship(back_populates="students")
    section: Mapped[Optional["Section"]] = relationship(back_populates="students")
    scheme: Mapped[Optional["Scheme"]] = relationship(back_populates="students")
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
    schemePaperId: Mapped[Optional[int]] = mapped_column(
        ForeignKey("SchemePaper.id"), nullable=True
    )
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
    schemePaper: Mapped[Optional["SchemePaper"]] = relationship(back_populates="results")
    examSession: Mapped["ExamSession"] = relationship()


class SchemePaper(Base):
    __tablename__ = "SchemePaper"
    __table_args__ = (
        UniqueConstraint("schemeId", "official_code"),
        UniqueConstraint("schemeId", "legacy_code"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    schemeId: Mapped[int] = mapped_column(ForeignKey("Scheme.id"))
    official_code: Mapped[str] = mapped_column(String)
    legacy_code: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    name: Mapped[str] = mapped_column(String)
    credits: Mapped[int] = mapped_column(Integer)
    semester: Mapped[Optional[str]] = mapped_column(String, nullable=True)

    scheme: Mapped["Scheme"] = relationship(back_populates="papers")
    results: Mapped[List["StudentResult"]] = relationship(back_populates="schemePaper")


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

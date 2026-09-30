"""Build a print-ready, explicitly unofficial semester grade sheet."""
import re
from datetime import date
from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    KeepTogether,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)


INK = colors.HexColor("#161616")
RULE = colors.HexColor("#6E6E6E")
PALE = colors.HexColor("#F1F1EF")
MUTED = colors.HexColor("#666666")


def _display(value, fallback="-"):
    if value is None or str(value).strip() == "":
        return fallback
    return str(value)


def _number(value):
    if value is None or value == "":
        return "-"
    try:
        number = float(value)
        return str(int(number)) if number.is_integer() else f"{number:g}"
    except (TypeError, ValueError):
        return str(value)


def _credits(row):
    return row.schemePaper.credits if row.schemePaper else row.paper.credits


def _paper_name(row):
    return row.schemePaper.name if row.schemePaper else row.paper.name


def _grade_points(row):
    points = {"O": 10, "A+": 9, "A": 8, "B+": 7, "B": 6, "C": 5, "P": 4, "F": 0}
    grade = str(row.grade or "").strip().upper()
    if grade in points:
        return points[grade]
    try:
        marks = float(row.total_marks)
    except (TypeError, ValueError):
        return "-"
    return next((point for minimum, point in [
        (90, 10), (75, 9), (65, 8), (55, 7), (50, 6), (45, 5), (40, 4), (0, 0)
    ] if marks >= minimum), 0)


def _secured_credits(row):
    if row.credits_secured is not None:
        return row.credits_secured
    grade = str(row.grade or "").strip().upper()
    try:
        passed = float(row.total_marks) >= 40 and grade not in {"F", "RL", "ABS", "CAN"}
    except (TypeError, ValueError):
        passed = grade in {"O", "A+", "A", "B+", "B", "C", "P"}
    return _credits(row) if passed else 0


def _styles():
    base = getSampleStyleSheet()
    return {
        "title": ParagraphStyle(
            "SheetTitle", parent=base["Title"], fontName="Times-Bold",
            fontSize=15, leading=18, alignment=TA_CENTER, textColor=INK,
            spaceAfter=2,
        ),
        "subtitle": ParagraphStyle(
            "SheetSubtitle", parent=base["Normal"], fontName="Times-Bold",
            fontSize=10, leading=12, alignment=TA_CENTER, textColor=INK,
        ),
        "body": ParagraphStyle(
            "SheetBody", parent=base["Normal"], fontName="Times-Roman",
            fontSize=8.5, leading=11, textColor=INK,
        ),
        "small": ParagraphStyle(
            "SheetSmall", parent=base["Normal"], fontName="Times-Roman",
            fontSize=7, leading=9, textColor=INK,
        ),
        "label": ParagraphStyle(
            "SheetLabel", parent=base["Normal"], fontName="Times-Roman",
            fontSize=7, leading=9, textColor=MUTED,
        ),
        "table_head": ParagraphStyle(
            "SheetTableHead", parent=base["Normal"], fontName="Times-Bold",
            fontSize=7, leading=8, alignment=TA_CENTER, textColor=INK,
        ),
        "table_left": ParagraphStyle(
            "SheetTableLeft", parent=base["Normal"], fontName="Times-Roman",
            fontSize=7.3, leading=8.6, alignment=TA_LEFT, textColor=INK,
        ),
        "table_center": ParagraphStyle(
            "SheetTableCenter", parent=base["Normal"], fontName="Times-Roman",
            fontSize=7.3, leading=8.6, alignment=TA_CENTER, textColor=INK,
        ),
        "right": ParagraphStyle(
            "SheetRight", parent=base["Normal"], fontName="Times-Roman",
            fontSize=8, leading=10, alignment=TA_RIGHT, textColor=INK,
        ),
        "center": ParagraphStyle(
            "SheetCenter", parent=base["Normal"], fontName="Times-Roman",
            fontSize=8, leading=10, alignment=TA_CENTER, textColor=INK,
        ),
    }


def _p(value, style):
    return Paragraph(escape(_display(value)), style)


def _semester_label(value):
    number = int(value) if str(value).isdigit() else None
    words = {
        1: "FIRST", 2: "SECOND", 3: "THIRD", 4: "FOURTH", 5: "FIFTH",
        6: "SIXTH", 7: "SEVENTH", 8: "EIGHTH", 9: "NINTH", 10: "TENTH",
    }
    if number in words:
        return words[number]
    if number is not None:
        suffix = "th" if 10 <= number % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(number % 10, "th")
        return f"{number}{suffix.upper()}"
    return str(value).upper()


def create_semester_pdf(student, semester, rows, latest_session) -> bytes:
    """Return an A4 semester result PDF with no fabricated official marks."""
    buffer = BytesIO()
    width, height = A4
    left = right = 12 * mm
    top = 11 * mm
    bottom = 14 * mm
    doc = BaseDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=left,
        rightMargin=right,
        topMargin=top,
        bottomMargin=bottom,
        title=f"Semester {semester} Grade Sheet - {student.roll_number}",
        author="IPU Result Portal",
    )
    frame = Frame(left, bottom, width - left - right, height - top - bottom, id="sheet")
    doc.addPageTemplates(PageTemplate(id="grade-sheet", frames=frame, onPage=_page_chrome))

    st = _styles()
    story = []
    program = _display(student.programme.name)
    masthead = Table(
        [[
            Paragraph("IPU", ParagraphStyle(
                "MarkEmblem", fontName="Times-Bold", fontSize=12,
                alignment=TA_CENTER, textColor=INK,
            )),
            [
                Paragraph("GURU GOBIND SINGH INDRAPRASTHA UNIVERSITY, DELHI", st["title"]),
                Paragraph(escape(program.upper()), st["subtitle"]),
                Paragraph(f"SEMESTER {_semester_label(semester)} GRADE SHEET", st["subtitle"]),
            ],
            Paragraph("STUDENT<br/>COPY", st["small"]),
        ]],
        colWidths=[18 * mm, 148 * mm, 20 * mm],
    )
    masthead.setStyle(TableStyle([
        ("BOX", (0, 0), (0, 0), 0.8, INK),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ALIGN", (0, 0), (0, 0), "CENTER"),
        ("ALIGN", (-1, 0), (-1, 0), "RIGHT"),
        ("LEFTPADDING", (0, 0), (-1, -1), 3),
        ("RIGHTPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.extend([masthead, Spacer(1, 4 * mm)])

    detail_rows = [
        [_p("Name", st["label"]), _p(student.name, st["body"]),
         _p("Year / Semester", st["label"]), _p(f"SEMESTER {_semester_label(semester)}", st["body"])],
        [_p("Enrollment No.", st["label"]), _p(student.roll_number, st["body"]),
         _p("Admission Year", st["label"]), _p(student.batch.year, st["body"])],
        [_p("School / Institution", st["label"]),
         _p(student.college.name, st["body"]),
         _p("Programme", st["label"]), _p(program, st["body"])],
    ]
    details = Table(detail_rows, colWidths=[25 * mm, 72 * mm, 27 * mm, 62 * mm])
    details.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 2),
        ("RIGHTPADDING", (0, 0), (-1, -1), 2),
        ("TOPPADDING", (0, 0), (-1, -1), 2.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
    ]))
    story.extend([details, Spacer(1, 2 * mm)])

    exam_name = latest_session.exam_name if latest_session else "-"
    exam_type = latest_session.examination_type if latest_session else "-"
    declared = latest_session.result_date.strftime("%d-%b-%Y") if latest_session and latest_session.result_date else "-"
    exam_info = Table(
        [[_p(f"Examination: {exam_name}", st["small"]),
          _p(f"Declared Date: {declared}", st["small"]),
          _p(f"Result Type: {exam_type}", st["small"])]],
        colWidths=[85 * mm, 55 * mm, 46 * mm],
    )
    exam_info.setStyle(TableStyle([
        ("LINEBELOW", (0, 0), (-1, -1), 0.6, INK),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 2),
        ("RIGHTPADDING", (0, 0), (-1, -1), 2),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.extend([exam_info, Spacer(1, 1.5 * mm)])

    headers = ["Paper Code", "Paper", "Credit", "INT", "EXT", "Total", "CS", "Grade", "GP"]
    table_data = [[_p(head, st["table_head"]) for head in headers]]
    for row in rows:
        table_data.append([
            _p(row.paper.code, st["table_left"]),
            _p(_paper_name(row), st["table_left"]),
            _p(_number(_credits(row)), st["table_center"]),
            _p(_number(row.internal_marks), st["table_center"]),
            _p(_number(row.external_marks), st["table_center"]),
            _p(_number(row.total_marks), st["table_center"]),
            _p(_number(_secured_credits(row)), st["table_center"]),
            _p(row.grade, st["table_center"]),
            _p(_number(_grade_points(row)), st["table_center"]),
        ])

    content_width = width - left - right
    col_widths = [16 * mm, 75 * mm, 13 * mm, 13 * mm, 13 * mm, 15 * mm, 12 * mm, 17 * mm, 10 * mm]
    col_widths[-1] += content_width - sum(col_widths)
    marks = Table(table_data, colWidths=col_widths, repeatRows=1, hAlign="LEFT")
    marks.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.45, RULE),
        ("BACKGROUND", (0, 0), (-1, 0), PALE),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ALIGN", (2, 0), (-1, -1), "CENTER"),
        ("LEFTPADDING", (0, 0), (-1, -1), 3),
        ("RIGHTPADDING", (0, 0), (-1, -1), 3),
        ("TOPPADDING", (0, 0), (-1, 0), 4),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 4),
        ("TOPPADDING", (0, 1), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 3),
    ]))
    story.extend([marks, Spacer(1, 2 * mm)])

    semester_sgpas = {}
    for item in student.sgpaHistory:
        key = _normal_sem(item.semester)
        current = semester_sgpas.get(key)
        if current is None or (item.total_credits or 0) > (current.total_credits or 0):
            semester_sgpas[key] = item
    sgpa_entry = semester_sgpas.get(semester)
    semester_credits = sgpa_entry.total_credits if sgpa_entry else sum(_credits(row) or 0 for row in rows)
    cumulative_credits = sum(item.total_credits or 0 for item in semester_sgpas.values())
    cumulative_gpa = f"{student.cgpa:.2f}" if student.cgpa is not None else "-"
    current_gpa = f"{sgpa_entry.sgpa:.2f}" if sgpa_entry and sgpa_entry.sgpa is not None else "-"
    summary = Table([
        [_p("CURRENT SEMESTER RECORD", st["table_head"]),
         _p("CUMULATIVE RECORD", st["table_head"])],
        [_p(f"TOTAL CREDITS: {_number(semester_credits)}    SGPA: {current_gpa}", st["center"]),
         _p(f"TOTAL CREDITS: {_number(cumulative_credits)}    CGPA: {cumulative_gpa}", st["center"])],
    ], colWidths=[content_width / 2, content_width / 2])
    summary.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 0.6, INK),
        ("INNERGRID", (0, 0), (-1, -1), 0.45, RULE),
        ("BACKGROUND", (0, 0), (-1, 0), PALE),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    explanation = Paragraph(
        "INT: Internal Marks; EXT: External Marks; CS: Credits Secured; GP: Grade Point. "
        "This student copy is generated from records available in the portal and is not an "
        "official University-issued marksheet.",
        st["small"],
    )
    signatures = Table([
        [Paragraph("Date of Print: " + date.today().strftime("%d-%b-%Y"), st["small"]), "", ""],
        [Spacer(1, 11 * mm), Spacer(1, 11 * mm), Spacer(1, 11 * mm)],
        [Paragraph("Place: Delhi, India", st["small"]),
         Paragraph("Student Copy", st["center"]),
         Paragraph("Not valid as an official document", st["right"])],
    ], colWidths=[content_width / 3] * 3)
    signatures.setStyle(TableStyle([
        ("LINEABOVE", (0, 2), (-1, 2), 0.6, RULE),
        ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
    ]))
    story.extend([KeepTogether([summary, Spacer(1, 2 * mm), explanation]), Spacer(1, 2 * mm), signatures])
    doc.build(story)
    return buffer.getvalue()


def _normal_sem(value):
    match = re.search(r"\d+", str(value or ""))
    return str(int(match.group())) if match else str(value or "")


def _page_chrome(canvas, doc):
    canvas.saveState()
    canvas.setFillColor(colors.HexColor("#C6C6C6"))
    canvas.setFont("Times-Bold", 44)
    canvas.translate(A4[0] / 2, A4[1] / 2)
    canvas.rotate(35)
    canvas.drawCentredString(0, 0, "UNOFFICIAL COPY")
    canvas.restoreState()
    canvas.saveState()
    canvas.setFillColor(MUTED)
    canvas.setFont("Times-Roman", 7)
    canvas.drawRightString(A4[0] - 12 * mm, 7 * mm, f"Page {doc.page}")
    canvas.restoreState()

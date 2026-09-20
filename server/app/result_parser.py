import re
import sys
import json
import bisect
import traceback
import pandas as pd
from typing import List, Dict, Optional, Any
import PyPDF2
import fitz  # PyMuPDF - alternative PDF reader
from collections import defaultdict, Counter
from pathlib import Path

# Resolved from this file, not the working directory, so the parser behaves the
# same whether it's imported by the API or run from the command line.
SERVER_ROOT = Path(__file__).resolve().parent.parent
INPUT_DIR = SERVER_ROOT / 'data' / 'input'
OUTPUT_DIR = SERVER_ROOT / 'data' / 'output'

class IPUResultParser:
    # Official IPU grade -> grade point scale
    GRADE_POINTS = {'O': 10, 'A+': 9, 'A': 8, 'B+': 7, 'B': 6, 'C': 5, 'P': 4, 'F': 0}

    def __init__(self):
        self.students = []
        self.result_metadata = {}
        self.overview: Dict[str, Any] = {}
        self.scheme_names: Dict[tuple, str] = {}
        self.scheme_papers: Dict[tuple, Dict[str, Any]] = {}
        self.scheme_paper_codes: Dict[tuple, Dict[str, Any]] = {}
        self.format = 'old'

    # ------------ GRADE POINT CALCULATION ------------
    @classmethod
    def grade_point_from_grade(cls, grade: Optional[str]) -> Optional[int]:
        """Grade point from the official printed grade letter (authoritative,
        handles grace marks/moderation). Returns None for unknown/blank grades."""
        return cls.GRADE_POINTS.get(grade) if grade else None

    @staticmethod
    def grade_point(marks: Optional[int]) -> int:
        """Fallback: derive grade point from marks when no printed grade exists."""
        if marks is None: return 0
        if marks >= 90: return 10
        if marks >= 75: return 9
        if marks >= 65: return 8
        if marks >= 55: return 7
        if marks >= 50: return 6
        if marks >= 45: return 5
        if marks >= 40: return 4
        return 0

    @staticmethod
    def norm_sem(value: Any) -> str:
        """Canonical semester number: bare digits, no leading zero ('01' -> '1').
        Different PDF layouts print the semester differently ('01' vs '1');
        normalising here keeps one semester from splitting into two."""
        s = str(value or '').strip()
        m = re.search(r'\d+', s)
        return str(int(m.group(0))) if m else s

    def extract_text_from_pdf(self, pdf_path: str, method: str = 'pymupdf') -> str:
        text = ""
        if method == 'pymupdf':
            try:
                doc = fitz.open(pdf_path)
                for page in doc:
                    text += page.get_text() + "\f"
                doc.close()
            except Exception as e:
                print(f"Error with PyMuPDF: {e}")
                return self.extract_text_from_pdf(pdf_path, 'pypdf2')
        elif method == 'pypdf2':
            try:
                with open(pdf_path, 'rb') as file:
                    pdf_reader = PyPDF2.PdfReader(file)
                    for page in pdf_reader.pages:
                        text += page.extract_text() + "\f"
            except Exception as e:
                print(f"Error with PyPDF2: {e}")
                raise
        return text

    def extract_metadata(self, text: str) -> Dict[str, Any]:
        metadata = {}
        patterns = {
            'result_prepared': r'Result Prepared on: ([\d/]+)',
            'result_declared': r'Result Declared on: ([\d/]+)',
            'programme_code': r'Programme Code: (\d+)',
            'programme_name': r'Programme Name: ([^\n]+)',
            'semester': r'Sem\./Year: ([^\n]+)',
            'batch': r'Batch: (\d+)',
            'examination': r'Examination: ([^\n]+)',
            'institution_code': r'Institution Code: (\d+)',
            'institution': r'Institution: ([^\n]+)'
        }
        for key, pattern in patterns.items():
            match = re.search(pattern, text)
            metadata[key] = match.group(1).strip() if match else ''
        return metadata

    def extract_page_header(self, page_text: str) -> Dict[str, str]:
        header = {
            'page_programme_code': '',
            'page_programme_name': '',
            'page_stream': '',
            'page_semester_num': '',
            'page_semester_name': '',
            'page_batch': '',
            'page_examination_type': '',
            'page_examination_month_year': '',
        }
        header_line_match = re.search(r'Result of Programme Code:[^\n]+', page_text)
        if not header_line_match:
            return header
        line = header_line_match.group(0)
        code_match = re.search(r'Result of Programme Code:\s*([0-9]+)', line)
        header['page_programme_code'] = code_match.group(1) if code_match else ""
        pname_stream_match = re.search(
            r'Programme Name:\s*([A-Z ]+)\s*\(([^)]+)\)', line)
        if pname_stream_match:
            header['page_programme_name'] = pname_stream_match.group(1).strip()
            header['page_stream'] = pname_stream_match.group(2).strip()
        else:
            pname_match = re.search(r'Programme Name:\s*([A-Z ]+)', line)
            header['page_programme_name'] = pname_match.group(1).strip() if pname_match else ""
            header['page_stream'] = ""
        sem_match = re.search(r'Sem\./Year:\s*([0-9]+)\s*([A-Z]+)', line)
        header['page_semester_num'] = self.norm_sem(sem_match.group(1)) if sem_match else ""
        header['page_semester_name'] = sem_match.group(2) if sem_match else ""
        batch_match = re.search(r'Batch:\s*([0-9]{4})', line)
        header['page_batch'] = batch_match.group(1) if batch_match else ""
        exam_match = re.search(r'Examination:\s*(.+)', line)
        months_re = r'(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|JUL(?:Y)?|AUG(?:UST)?|SEP(?:T)?(?:EMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)'
        if exam_match:
            exam_field = exam_match.group(1)
            month_match = re.search(months_re, exam_field, re.IGNORECASE)
            if month_match:
                idx = month_match.start()
                exam_type = exam_field[:idx]
                exam_month_year = exam_field[idx:]
                exam_type = re.sub(r'\s+', ' ', exam_type).strip()
                exam_type = exam_type.replace("R EAPPEAR", "REAPPEAR") # Fix common bug 
                exam_month_year = re.sub(r'\s+', ' ', exam_month_year).strip().replace(" ,", ",")
                header['page_examination_type'] = exam_type
                header['page_examination_month_year'] = exam_month_year
            else:
                exam_type = exam_field.strip()
                exam_type = re.sub(r'\s+', ' ', exam_type)
                header['page_examination_type'] = exam_type
                header['page_examination_month_year'] = ""
        return header

    def extract_college_on_page(self, page_text: str) -> Dict[str, str]:
        college_pattern = r'Institution Code:\s*(\d+)\s+Institution:\s*([^\n]+)'
        match = re.search(college_pattern, page_text)
        if match:
            return {'college_code': match.group(1).strip(), 'college_name': match.group(2).strip()}
        return {'college_code': '', 'college_name': ''}

    def parse_student_record(self, raw_text: str, context: dict) -> Optional[Dict[str, Any]]:
        student = {}
        roll_match = re.search(r'^(\d{11})', raw_text.strip())
        if not roll_match:
            return None
        student['roll_number'] = roll_match.group(1)
        lines = raw_text.strip().split('\n')
        student['name'] = lines[1].strip() if len(lines) > 1 else ''
        sid_match = re.search(r'SID: (\d+)', raw_text)
        student['sid'] = sid_match.group(1) if sid_match else ''
        scheme_match = re.search(r'SchemeID: (\d+)', raw_text)
        student['scheme_id'] = scheme_match.group(1) if scheme_match else ''
        student['papers'] = self.parse_papers(raw_text)
        cs_match = re.search(r'\n\s*(\d{1,2})\s*$', raw_text)
        student['credits_secured'] = int(cs_match.group(1)) if cs_match else 0
        for k, v in context.items():
            student[k] = v
        return student

    # Markers used in the old-format mark columns instead of a numeric value
    # (A: Absent, RL: Result Later, C: Cancelled, D: Detained).
    _OLD_MARKERS = {'A': 'Absent', 'RL': 'Result Later', 'C': 'Cancelled', 'D': 'Detained'}
    # One paper = code(credit) internal external total(grade). Any of
    # internal/external/total may be a marker letter, and the grade may be absent
    # (e.g. "RL/RL/RL", "20/A/A", "A/2/A(F)"). Whitespace (incl. newlines)
    # separates the fields. A numeric paper matches exactly as the old regexes did.
    _paper_re_old = re.compile(
        r'(\d{6})\((\d+)\)'                          # 1 code, 2 credits
        r'\s+(\d+|-|[A-Z]{1,3})'                     # 3 internal (num, '-', or marker)
        r'\s+(\d+|[A-Z]{1,3})'                       # 4 external (num or marker)
        r'\s+(\d+|[A-Z]{1,3})(?:\(([A-Z+]+)\))?'     # 5 total (num/marker), 6 grade (optional)
    )

    def parse_papers(self, text: str) -> List[Dict[str, Any]]:
        def to_int(tok: str) -> Optional[int]:
            return int(tok) if tok.isdigit() else None
        papers = []
        for m in self._paper_re_old.finditer(text):
            code, credits, internal, external, total, grade = m.groups()
            internal_marks = to_int(internal)
            # Derive an absence/cancellation status from whichever field is a marker.
            status = None
            for tok in (total, external, internal):
                if tok and tok != '-' and not tok.isdigit():
                    status = self._OLD_MARKERS.get(tok, tok)
                    break
            papers.append({
                'paper_code': code,
                'credits': int(credits),
                'internal_marks': internal_marks,
                'external_marks': to_int(external),
                'total_marks': to_int(total),
                'grade': grade,
                'has_internal': internal_marks is not None,
                'status': status,
            })
        return papers

    def calculate_sgpa(self, papers: List[Dict[str, Any]]) -> Dict[str, Any]:
        numerator = 0
        denominator = 0
        for p in papers:
            gp = self.grade_point_from_grade(p.get('grade'))
            if gp is None:
                # No usable grade letter. If marks exist, derive the point from
                # them; otherwise the paper has no result yet (Absent/Result Later)
                # and is excluded from SGPA rather than counted as a zero.
                if p.get('total_marks') is None:
                    continue
                gp = self.grade_point(p.get('total_marks'))
            numerator += gp * p['credits']
            denominator += p['credits']
        sgpa = round(numerator / denominator, 2) if denominator > 0 else 0.0
        return {"sgpa": sgpa, "total_credits": denominator}

    def detect_format(self, text: str) -> str:
        """Detect the PDF layout.

        'new' = Dec2023-style tabulation (papers listed BEFORE the student's
                identity block, alphanumeric paper codes, 'Sem./Year/EU:' header).
        'old' = fullres-style ('Result of Programme Code:' header, roll-first
                blocks, 6-digit paper codes).
        """
        if 'Sem./Year/EU:' in text or "Student's Details" in text:
            return 'new'
        return 'old'

    def extract_scheme_names(self, text: str) -> Dict[tuple, str]:
        """Parse the 'Scheme of Examinations' tables into a paper-name lookup.

        Each scheme row is ``S.No / PaperID(6-digit) / Code(letters) / Name /
        Credit / Type ...``. Old-format student records reference the 6-digit
        Paper ID; new-format records reference the letter Code — so both are
        keyed to the name. Codes repeat across curriculum versions, so the map
        is scoped by SchemeID (which both the scheme header and each student
        carry), giving a collision-free key of ``(scheme_id, code)``.
        """
        lines = text.split('\n')
        names: Dict[tuple, str] = {}
        current_scheme = ""
        i, n = 0, len(lines)
        header_re = re.compile(
            r'(?:Scheme of Programme Code:|Prg\.?\s*Code:).*?SchemeID:\s*(\d+)'
        )
        while i < n:
            line = lines[i].strip()
            hdr = header_re.search(line)
            if hdr:
                current_scheme = hdr.group(1)
            if (re.fullmatch(r'\d{6}', line) and i + 1 < n
                    and re.fullmatch(r'[A-Z]+\d+', lines[i + 1].strip())):
                paper_id = line
                letter_code = lines[i + 1].strip()
                j, parts = i + 2, []
                while j < n:
                    tok = lines[j].strip()
                    if re.fullmatch(r'\d{1,2}', tok):       # the Credit column ends the name
                        break
                    if not tok:
                        j += 1
                        continue
                    if re.fullmatch(r'\d{6}', tok) or 'Programme' in tok or 'Prg.' in tok:
                        break
                    parts.append(tok)
                    j += 1
                name = re.sub(r'\s+', ' ', ' '.join(parts)).strip()
                if name and current_scheme:
                    paper = {
                        'scheme_code': current_scheme,
                        'official_code': paper_id,
                        'legacy_code': letter_code,
                        'name': name,
                        'credits': int(tok) if tok.isdigit() else 0,
                    }
                    self.scheme_papers[(current_scheme, paper_id)] = paper
                    self.scheme_paper_codes[(current_scheme, paper_id)] = paper
                    self.scheme_paper_codes[(current_scheme, letter_code)] = paper
                    names[(current_scheme, paper_id)] = name
                    names[(current_scheme, letter_code)] = name
                i = j
                continue
            i += 1
        return names

    def _attach_paper_names(self) -> None:
        """Add a ``paper_name`` to every paper using its student's SchemeID."""
        for student in self.students:
            scheme = student.get('scheme_id', '')
            for paper in student['papers']:
                definition = self.scheme_paper_codes.get((scheme, paper['paper_code']))
                paper['paper_name'] = definition['name'] if definition else None
                if definition:
                    paper['scheme_paper_code'] = definition['official_code']
                    paper['legacy_paper_code'] = definition['legacy_code']

    def parse_pdf(self, pdf_path: str) -> Dict[str, Any]:
        print(f"Extracting text from {pdf_path}...")
        text = self.extract_text_from_pdf(pdf_path)
        if not text.strip():
            raise ValueError("No text could be extracted from PDF")
        self.format = self.detect_format(text)
        print(f"Detected layout: {self.format}")
        print("Extracting metadata...")
        if self.format == 'new':
            self.result_metadata = self.extract_metadata_new(text)
        else:
            self.result_metadata = self.extract_metadata(text)
        print("Reading scheme of examinations...")
        self.scheme_names = self.extract_scheme_names(text)
        print(f"Found {len(self.scheme_names)} paper names in scheme tables")
        print("Parsing student records...")

        self.students = []
        if self.format == 'new':
            self._parse_students_new(text)
        else:
            self._parse_students_old(text)
        print(f"Successfully parsed {len(self.students)} student records")

        self._attach_paper_names()
        self._compute_semester_sgpas()
        self.overview = self.build_overview()
        return {
            'metadata': self.result_metadata,
            'overview': self.overview,
            'students': self.students,
            'scheme_papers': list(self.scheme_papers.values()),
        }

    def _parse_students_old(self, text: str) -> None:
        pages = text.split('\f')
        for page_text in pages:
            page_header = self.extract_page_header(page_text)
            college_header = self.extract_college_on_page(page_text)
            context = dict(page_header)
            context.update(college_header)
            student_blocks = re.split(r'\n(?=\d{11})', page_text)
            for block in student_blocks:
                if len(block.strip()) < 50:
                    continue
                student = self.parse_student_record(block, context)
                if student:
                    self.students.append(student)

    def _compute_semester_sgpas(self) -> None:
        # ---------- SGPA Calculation Per Student Per Semester ----------
        # Key on (roll, sid) so a student split across pages is merged, but two
        # distinct students who happen to share a roll number are not.
        def key_of(student):
            return (student['roll_number'], student.get('sid', ''))

        student_sem_papers = defaultdict(lambda: defaultdict(list))
        for student in self.students:
            sem = student.get("page_semester_num")
            if not sem:
                continue
            student_sem_papers[key_of(student)][sem].extend(student['papers'])

        for student in self.students:
            sem_sgpas = []
            sem_map = student_sem_papers[key_of(student)]
            for sem, papers in sem_map.items():
                calc = self.calculate_sgpa(papers)
                sem_sgpas.append({"semester": sem, "sgpa": calc["sgpa"], "total_credits": calc["total_credits"]})
            student["semester_sgpas"] = sem_sgpas

    def build_overview(self) -> Dict[str, Any]:
        """Accurate document-wide summary derived from the parsed students,
        rather than just the first page's header."""
        def dist(field: str) -> Dict[str, int]:
            return dict(Counter(s.get(field, '') for s in self.students).most_common())
        return {
            'detected_format': self.format,
            'total_students': len(self.students),
            'total_papers': sum(len(s['papers']) for s in self.students),
            'programmes': dist('page_programme_name'),
            'streams': dist('page_stream'),
            'colleges': dist('college_name'),
            'batches': dist('page_batch'),
            'semesters': dist('page_semester_num'),
            'examination_types': dist('page_examination_type'),
        }

    # ============================================================
    #  NEW FORMAT (Dec2023-style) PARSING
    # ============================================================
    _SEM_WORDS = {
        'FIRST': '1', 'SECOND': '2', 'THIRD': '3', 'FOURTH': '4', 'FIFTH': '5',
        'SIXTH': '6', 'SEVENTH': '7', 'EIGHTH': '8', 'NINTH': '9', 'TENTH': '10',
    }
    _MONTHS_RE = (
        r'(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|'
        r'JUL(?:Y)?|AUG(?:UST)?|SEP(?:T)?(?:EMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)'
    )
    # In this layout the papers are printed BEFORE the identity block, which is:
    #   roll / name / SID: / SchemeID: / S.No / CS(or remark)
    _identity_re_new = re.compile(
        r'(\d{11})\n'            # roll number
        r'([^\n]+)\n'            # name
        r'SID:\s*(\d+)\n'        # SID
        r'SchemeID:\s*(\d+)\n'   # SchemeID
        r'(\d+)\n'               # S.No
        r'([^\n]*)'              # CS / Remarks
    )
    # One paper = code(credit) / internal / total(grade) / external.
    # Marks may be a number, '-', 'ABS' or 'CAN'.
    _paper_re_new = re.compile(
        r'([A-Z]+\d+)\s*\((\d+)\)\s*\n'                 # paper code, credits
        r'\s*(\d+|-|ABS|CAN)\s*\n'                       # internal
        r'\s*(\d+|ABS|CAN)\s*\(\s*([A-Z+]+)\s*\)\s*\n'   # total (grade)
        r'\s*(\d+|ABS|CAN)'                              # external
    )
    _prog_header_re_new = re.compile(r'Programme Code:\s*\d+\s+Programme Name:[^\n]+')
    _inst_re_new = re.compile(r'Institution Code:\s*(\d+)\s+Institution:\s*([^\n]+)')

    def _sem_word_to_num(self, txt: str) -> str:
        t = txt.upper()
        for word, num in self._SEM_WORDS.items():
            if word in t:
                return num
        m = re.search(r'\d+', t)
        return m.group(0) if m else ''

    def extract_metadata_new(self, text: str) -> Dict[str, Any]:
        def grab(pattern: str) -> str:
            m = re.search(pattern, text)
            return m.group(1).strip() if m else ''
        return {
            'result_prepared': grab(r'Printed On:\s*([0-9A-Za-z-]+)'),
            'result_declared': grab(r'Result Declared Date\s*:\s*([0-9A-Za-z-]+)'),
            'programme_code': grab(r'Programme Code:\s*(\d+)'),
            'programme_name': grab(r'Programme Name:\s*([A-Z][A-Za-z &]+?)\s*(?:\(|\s{2,})'),
            'semester': grab(r'Sem\./Year/EU:\s*([A-Za-z0-9 ]+?)\s{2,}'),
            'batch': grab(r'Batch:\s*(\d+)'),
            'examination': grab(r'Examination:\s*(.+?)\s{2,}(?:Result Declared|$)'),
            'institution_code': grab(r'Institution Code:\s*(\d+)'),
            'institution': grab(r'Institution:\s*([^\n]+)'),
        }

    def extract_page_header_new(self, line: str) -> Dict[str, str]:
        header = {k: '' for k in (
            'page_programme_code', 'page_programme_name', 'page_stream',
            'page_semester_num', 'page_semester_name', 'page_batch',
            'page_examination_type', 'page_examination_month_year',
        )}
        code = re.search(r'Programme Code:\s*(\d+)', line)
        header['page_programme_code'] = code.group(1) if code else ''
        pn = re.search(r'Programme Name:\s*([A-Z][A-Za-z &]+?)\s*\(([^)]+)\)', line)
        if pn:
            header['page_programme_name'] = pn.group(1).strip()
            header['page_stream'] = pn.group(2).strip()
        else:
            pn2 = re.search(r'Programme Name:\s*([A-Z][A-Za-z &]+?)\s{2,}', line)
            header['page_programme_name'] = pn2.group(1).strip() if pn2 else ''
        sem = re.search(r'Sem\./Year/EU:\s*([A-Za-z0-9 ]+?)\s{2,}', line)
        sem_txt = sem.group(1).strip() if sem else ''
        header['page_semester_name'] = sem_txt
        header['page_semester_num'] = self.norm_sem(self._sem_word_to_num(sem_txt))
        batch = re.search(r'Batch:\s*(\d+)', line)
        header['page_batch'] = batch.group(1) if batch else ''
        exam = re.search(r'Examination:\s*(.+?)\s{2,}(?:Result Declared|$)', line)
        if not exam:
            exam = re.search(r'Examination:\s*(.+)$', line)
        if exam:
            exam_field = exam.group(1).strip()
            month_match = re.search(self._MONTHS_RE, exam_field, re.IGNORECASE)
            if month_match:
                idx = month_match.start()
                header['page_examination_type'] = re.sub(r'\s+', ' ', exam_field[:idx]).strip()
                header['page_examination_month_year'] = (
                    re.sub(r'\s+', ' ', exam_field[idx:]).strip().replace(' ,', ',')
                )
            else:
                header['page_examination_type'] = re.sub(r'\s+', ' ', exam_field).strip()
        return header

    def parse_papers_new(self, text: str) -> List[Dict[str, Any]]:
        def to_int(tok: str) -> Optional[int]:
            return int(tok) if tok.isdigit() else None
        papers = []
        for m in self._paper_re_new.finditer(text):
            code, credits, internal, total, grade, external = m.groups()
            internal_marks = to_int(internal)
            papers.append({
                'paper_code': code,
                'credits': int(credits),
                'internal_marks': internal_marks,
                'external_marks': to_int(external),
                'total_marks': int(total) if total.isdigit() else 0,
                'grade': grade,
                'has_internal': internal_marks is not None,
                'status': total if total in ('ABS', 'CAN') else None,
            })
        return papers

    def _parse_students_new(self, text: str) -> None:
        # Pre-compute page-level context (programme header + institution) with their
        # positions so each student inherits the most recent header before it. This is
        # robust even when a student's block straddles a page boundary.
        prog_headers = [(m.start(), self.extract_page_header_new(m.group(0)))
                        for m in self._prog_header_re_new.finditer(text)]
        inst_headers = [(m.start(), {'college_code': m.group(1).strip(),
                                     'college_name': m.group(2).strip()})
                        for m in self._inst_re_new.finditer(text)]
        prog_starts = [h[0] for h in prog_headers]
        inst_starts = [h[0] for h in inst_headers]
        empty_prog = self.extract_page_header_new('')
        empty_inst = {'college_code': '', 'college_name': ''}

        def context_at(pos: int) -> Dict[str, str]:
            ctx: Dict[str, str] = {}
            i = bisect.bisect_right(prog_starts, pos) - 1
            ctx.update(prog_headers[i][1] if i >= 0 else empty_prog)
            j = bisect.bisect_right(inst_starts, pos) - 1
            ctx.update(inst_headers[j][1] if j >= 0 else empty_inst)
            return ctx

        prev_end = 0
        for m in self._identity_re_new.finditer(text):
            papers_segment = text[prev_end:m.start()]  # papers precede the identity block
            prev_end = m.end()
            cs_raw = m.group(6).strip()
            student = {
                'roll_number': m.group(1),
                'name': m.group(2).strip(),
                'sid': m.group(3),
                'scheme_id': m.group(4),
                'serial_no': m.group(5),
                'credits_secured': int(cs_raw) if cs_raw.lstrip('-').isdigit() else 0,
                'cs_remarks': cs_raw,
                'papers': self.parse_papers_new(papers_segment),
            }
            student.update(context_at(m.start()))
            self.students.append(student)

    def to_json(self, filename: str, indent: int = 2) -> None:
        data = {
            'metadata': self.result_metadata,
            'overview': self.overview,
            'students': self.students
        }
        with open(filename, 'w', encoding='utf-8') as f:
            json.dump(data, f, indent=indent, ensure_ascii=False)
        print(f"Data exported to {filename}")

    def to_csv(self, filename: str) -> None:
        if not self.students:
            print("No student data to export")
            return
        csv_data = []
        for student in self.students:
            base_info = {
                'roll_number': student['roll_number'],
                'name': student['name'],
                'sid': student['sid'],
                'scheme_id': student['scheme_id'],
                'credits_secured': student['credits_secured'],
                'college_code': student.get('college_code', ''),
                'college_name': student.get('college_name', ''),
                'page_programme_code': student.get('page_programme_code', ''),
                'page_programme_name': student.get('page_programme_name', ''),
                'page_stream': student.get('page_stream', ''),
                'page_semester_num': student.get('page_semester_num', ''),
                'page_semester_name': student.get('page_semester_name', ''),
                'page_batch': student.get('page_batch', ''),
                'page_examination_type': student.get('page_examination_type', ''),
                'page_examination_month_year': student.get('page_examination_month_year', ''),
            }
            for paper in student['papers']:
                paper_prefix = f"paper_{paper['paper_code']}"
                base_info.update({
                    f"{paper_prefix}_credits": paper['credits'],
                    f"{paper_prefix}_internal": paper['internal_marks'],
                    f"{paper_prefix}_external": paper['external_marks'],
                    f"{paper_prefix}_total": paper['total_marks'],
                    f"{paper_prefix}_grade": paper['grade']
                })
            csv_data.append(base_info)
        df = pd.DataFrame(csv_data)
        df.to_csv(filename, index=False)
        print(f"Data exported to {filename}")

    _STUDENT_COLS = [
        'roll_number', 'name', 'sid', 'scheme_id', 'credits_secured',
        'college_code', 'college_name', 'page_programme_code', 'page_programme_name',
        'page_stream', 'page_semester_num', 'page_semester_name', 'page_batch',
        'page_examination_type', 'page_examination_month_year',
    ]
    _PAPER_COLS = ['paper_code', 'paper_name', 'paper_credits', 'internal_marks',
                   'external_marks', 'total_marks', 'grade', 'status']

    def to_long_csv(self, filename: str) -> None:
        """Tidy/long export: one row per student-paper (analysis-friendly).
        Students with no papers still get one row so they are not lost."""
        if not self.students:
            print("No student data to export")
            return
        rows = []
        for student in self.students:
            base = {c: student.get(c, '') for c in self._STUDENT_COLS}
            sem_sgpa = {x['semester']: x['sgpa'] for x in student.get('semester_sgpas', [])}
            base['sgpa'] = sem_sgpa.get(student.get('page_semester_num', ''), '')
            papers = student.get('papers') or [None]
            for paper in papers:
                row = dict(base)
                if paper is None:
                    row.update({c: '' for c in self._PAPER_COLS})
                else:
                    row.update({
                        'paper_code': paper['paper_code'],
                        'paper_name': paper.get('paper_name') or '',
                        'paper_credits': paper['credits'],
                        'internal_marks': paper['internal_marks'],
                        'external_marks': paper['external_marks'],
                        'total_marks': paper['total_marks'],
                        'grade': paper['grade'],
                        'status': paper.get('status'),
                    })
                rows.append(row)
        df = pd.DataFrame(rows, columns=self._STUDENT_COLS + ['sgpa'] + self._PAPER_COLS)
        # Keep integer marks as integers (blank for missing) instead of letting
        # pandas upcast columns with None to floats like "27.0".
        for col in ('paper_credits', 'internal_marks', 'external_marks', 'total_marks'):
            df[col] = pd.to_numeric(df[col], errors='coerce').astype('Int64')
        df.to_csv(filename, index=False)
        print(f"Data exported to {filename} ({len(rows)} rows)")

    def get_statistics(self) -> Dict[str, Any]:
        if not self.students:
            return {}
        grade_dist = Counter(
            p['grade'] if p.get('grade') else (p.get('status') or 'No Grade')
            for s in self.students for p in s['papers']
        )
        credits_list = [s['credits_secured'] for s in self.students]
        return {
            'total_students': len(self.students),
            'grade_distribution': dict(grade_dist),
            'credits_distribution': {
                'min': min(credits_list) if credits_list else 0,
                'max': max(credits_list) if credits_list else 0,
                'average': sum(credits_list) / len(credits_list) if credits_list else 0,
            },
        }

    def print_summary(self) -> None:
        print("\n" + "="*50)
        print("IPU RESULT PARSER SUMMARY")
        print("="*50)
        if self.result_metadata:
            print(f"Programme: {self.result_metadata.get('programme_name', 'N/A')}")
            print(f"Semester: {self.result_metadata.get('semester', 'N/A')}")
            print(f"Batch: {self.result_metadata.get('batch', 'N/A')}")
            print(f"Institution: {self.result_metadata.get('institution', 'N/A')}")
        print(f"\nTotal Students Parsed: {len(self.students)}")
        if self.students:
            stats = self.get_statistics()
            print(f"Credits Range: {stats['credits_distribution']['min']} - {stats['credits_distribution']['max']}")
            print(f"Average Credits: {stats['credits_distribution']['average']:.1f}")
            print("\nGrade Distribution:")
            for grade, count in sorted(stats['grade_distribution'].items()):
                print(f"  {grade}: {count}")
        ov = self.overview
        if ov:
            print("\nDocument Breakdown (all sections):")
            print(f"  Layout detected: {ov.get('detected_format')}")
            print(f"  Colleges: {len(ov.get('colleges', {}))}")
            for label in ('programmes', 'streams', 'batches', 'examination_types', 'semesters'):
                items = ov.get(label, {})
                if not items:
                    continue
                shown = ', '.join(f"{k or 'N/A'} ({v})" for k, v in list(items.items())[:6])
                more = '' if len(items) <= 6 else f" (+{len(items) - 6} more)"
                print(f"  {label.replace('_', ' ').title()}: {shown}{more}")

def main():
    parser = IPUResultParser()
    if len(sys.argv) > 1:
        pdf_file = Path(sys.argv[1])
        # A bare filename is looked up in data/input; a real path is used as given.
        if not pdf_file.exists() and not pdf_file.is_absolute():
            pdf_file = INPUT_DIR / pdf_file
        base = pdf_file.stem
    else:
        pdf_file = INPUT_DIR / "fullres.pdf"  # default
        base = "result_data"

    if not pdf_file.exists():
        print(f"No such PDF: {pdf_file}")
        print(f"Put source PDFs in {INPUT_DIR}")
        return

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    json_out = str(OUTPUT_DIR / f"{base}.json")
    csv_out = str(OUTPUT_DIR / f"{base}.csv")
    long_out = str(OUTPUT_DIR / f"{base}_papers.csv")
    pdf_file = str(pdf_file)
    try:
        parser.parse_pdf(pdf_file)
        parser.print_summary()
        parser.to_json(json_out)
        parser.to_csv(csv_out)
        parser.to_long_csv(long_out)
        print("\nParsing completed successfully!")
    except Exception:
        print("Error parsing PDF:")
        traceback.print_exc()

if __name__ == "__main__":
    main()

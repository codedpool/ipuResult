"""Ad-hoc extraction check: opens a source PDF and dumps page 80 with pattern hits.

Run from the server/ directory:
    python tests/test_extraction.py [pdf-name-or-path]

A bare filename is resolved against data/input/.
"""
import re
import sys
from pathlib import Path

SERVER_ROOT = Path(__file__).resolve().parent.parent
INPUT_DIR = SERVER_ROOT / 'data' / 'input'

DEFAULT_PDF = "Dec2023_S01_compressed.pdf"
PAGE = 80


def resolve_pdf() -> Path:
    given = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(DEFAULT_PDF)
    if not given.exists() and not given.is_absolute():
        given = INPUT_DIR / given
    return given


def check_patterns(text: str) -> None:
    print("\n--- Pattern checks ---")
    checks = [
        ("BS103", "BS103" in text),
        ("11 digits (roll)", bool(re.search(r'\d{11}', text))),
        ("SID pattern", bool(re.search(r'SID', text))),
        ("Grade letters", bool(re.search(r'[ABCFOP]', text))),
    ]
    for name, result in checks:
        print(f"{'✓' if result else '✗'} {name}")


def main() -> None:
    pdf = resolve_pdf()
    if not pdf.exists():
        print(f"✗ No such PDF: {pdf}")
        print(f"  Put source PDFs in {INPUT_DIR}")
        sys.exit(1)

    try:
        import fitz
        doc = fitz.open(pdf)
        print(f"✓ PDF opened successfully ({pdf.name})")
        print(f"  Total pages: {len(doc)}")

        page = doc[PAGE].get_text()
        print(f"\n✓ Page {PAGE} extracted")
        print(f"  Length: {len(page)} characters")

        print(f"\n--- First 800 characters of page {PAGE} ---")
        print(page[:800])
        print("--- End snippet ---")

        check_patterns(page)
        doc.close()

    except ImportError:
        print("✗ PyMuPDF (fitz) not available, trying PyPDF2...")
        try:
            import PyPDF2
            with open(pdf, 'rb') as fh:
                reader = PyPDF2.PdfReader(fh)
                print(f"✓ PDF opened with PyPDF2")
                print(f"  Total pages: {len(reader.pages)}")

                page = reader.pages[PAGE].extract_text()
                print(f"\n✓ Page {PAGE} extracted")
                print(f"  Length: {len(page)} characters")

                print(f"\n--- First 800 characters ---")
                print(page[:800])
                check_patterns(page)
        except Exception as e:
            print(f"✗ PyPDF2 also failed: {e}")

    except Exception as e:
        print(f"✗ Error: {e}")
        import traceback
        traceback.print_exc()


if __name__ == "__main__":
    main()

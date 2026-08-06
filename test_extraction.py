import sys

# Test 1: Check if PDF can be opened
try:
    import fitz
    doc = fitz.open("Dec2023_S01_compressed.pdf")
    print(f"✓ PDF opened successfully")
    print(f"  Total pages: {len(doc)}")

    # Extract from page 80 (should have student records)
    page_80 = doc[80].get_text()
    print(f"\n✓ Page 80 extracted")
    print(f"  Length: {len(page_80)} characters")

    # Show a snippet
    print(f"\n--- First 800 characters of page 80 ---")
    print(page_80[:800])
    print("--- End snippet ---")

    # Check for key patterns
    print(f"\n--- Pattern checks ---")
    import re

    checks = [
        ("BS103", "BS103" in page_80),
        ("11 digits (roll)", bool(re.search(r'\\d{11}', page_80))),
        ("SID pattern", bool(re.search(r'SID', page_80))),
        ("Grade letters", bool(re.search(r'[ABCFOP]', page_80))),
    ]

    for name, result in checks:
        status = "✓" if result else "✗"
        print(f"{status} {name}")

    doc.close()

except ImportError:
    print("✗ PyMuPDF (fitz) not available, trying PyPDF2...")
    try:
        import PyPDF2
        with open("Dec2023_S01_compressed.pdf", 'rb') as file:
            pdf_reader = PyPDF2.PdfReader(file)
            print(f"✓ PDF opened with PyPDF2")
            print(f"  Total pages: {len(pdf_reader.pages)}")

            page_80 = pdf_reader.pages[80].extract_text()
            print(f"\n✓ Page 80 extracted")
            print(f"  Length: {len(page_80)} characters")

            print(f"\n--- First 800 characters ---")
            print(page_80[:800])

    except Exception as e:
        print(f"✗ PyPDF2 also failed: {e}")

except Exception as e:
    print(f"✗ Error: {e}")
    import traceback
    traceback.print_exc()
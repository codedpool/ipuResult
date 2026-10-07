"""Unit tests for the SQL Academic Assistant's validate_sql() — pure function,
no DB, no LLM. Run from server/:

    pytest tests/test_sql_tool.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.agent.sql_tool import validate_sql  # noqa: E402

VALID = [
    "SELECT COUNT(*) FROM Student",
    "select id from `Student` limit 10",
    "WITH best AS (SELECT 1) SELECT * FROM best",
    "  SELECT 1;  ",
]

INVALID_KEYWORDS = [
    "INSERT INTO Student VALUES (1)",
    "UPDATE Student SET cgpa = 0",
    "DELETE FROM Student",
    "DROP TABLE Student",
    "ALTER TABLE Student ADD COLUMN x INT",
    "GRANT ALL ON Student TO 'x'",
    "TRUNCATE TABLE Student",
    "SET SESSION max_execution_time = 1",
]


def test_valid_statements_pass():
    for sql in VALID:
        assert validate_sql(sql) is None, f"expected valid: {sql!r}"


def test_multiple_statements_rejected():
    assert validate_sql("SELECT 1; SELECT 2") is not None


def test_non_select_rejected():
    assert validate_sql("EXPLAIN SELECT 1") is not None


def test_forbidden_keywords_rejected():
    for sql in INVALID_KEYWORDS:
        assert validate_sql(sql) is not None, f"expected rejected: {sql!r}"


def test_overlong_query_rejected():
    long_sql = "SELECT " + ", ".join(f"col{i}" for i in range(1000))
    assert len(long_sql) > 4000
    assert validate_sql(long_sql) is not None


if __name__ == "__main__":
    import traceback

    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    failed = 0
    for t in tests:
        try:
            t()
            print(f"OK   {t.__name__}")
        except AssertionError:
            failed += 1
            print(f"FAIL {t.__name__}")
            traceback.print_exc()
    if failed:
        sys.exit(1)
    print(f"\n{len(tests)} passed")

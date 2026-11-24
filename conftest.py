# Two corpus self-tests are scripts, run as `python -I -X utf8 corpus/tools/test_<name>.py`. They read
# corpus/raw/ while they are imported, and that folder is not in git, so pytest must not import them:
# without this, a fresh clone fails at collection before any test runs.
collect_ignore = ["corpus/tools/test_build_passages.py", "corpus/tools/test_crosscheck.py"]

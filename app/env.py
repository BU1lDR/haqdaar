"""Read a .env file into the environment, once, before anything reads it.

A name that is already set is never overridden (the real environment wins). Only names come back, never values, and nothing is
printed or logged. A line that is not NAME=value stops start-up; the error names its number and never its text.
"""
import os
import re
from pathlib import Path

_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


def load_env(path, environ=os.environ):
    path = Path(path)
    if not path.is_file():
        return []
    try:
        text = path.read_text(encoding="utf-8-sig")  # utf-8-sig drops a BOM; text mode turns CRLF and CR into LF
    except UnicodeDecodeError:
        raise ValueError(f"{path.name} is not UTF-8; save it as UTF-8 (PowerShell's > writes UTF-16)") from None
    found = {}
    for number, line in enumerate(text.split("\n"), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        name, equals, value = line.partition("=")
        name = name.strip()
        if not equals or not _NAME.fullmatch(name):
            raise ValueError(f"{path.name} line {number}: expected NAME=value")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        found[name] = value  # the last line for a name wins, an empty one included
    new = {name: value for name, value in found.items() if value and name not in environ}
    environ.update(new)  # only after the whole file parsed, so a bad line leaves the environment as it was
    return list(new)

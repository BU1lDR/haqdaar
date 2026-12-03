"""The page's scripts and stylesheets go out without their comments (web.shrunk): the files in the repository keep them for whoever reads the code, and a phone on a slow
connection does not pay for them. What the cut relies on is held here, so that a later edit to a file cannot break the page quietly."""
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import web
from app.main import create_app

STATIC = web.STATIC
JS = sorted(p for p in STATIC.rglob("*.js") if p.is_file())
CSS = sorted(p for p in STATIC.rglob("*.css") if p.is_file())


def test_a_script_loses_the_lines_that_hold_only_a_comment():
    assert web.shrunk("js", b"a();\n  // why\n\t// more\nb();\n") == b"a();\nb();\n"
    assert web.shrunk("js", b"// first line\na();\r\n// cr lf\r\nb();") == b"a();\r\nb();"  # a file's first line, the other kind of line end, a last line without one


def test_a_script_keeps_a_comment_that_follows_code_and_slashes_inside_a_line():
    kept = b"a(); // note\nconst url = 'http://x'; /* y */\nconst re = /a\\/\\/b/; // z\n"
    assert web.shrunk("js", kept) == kept


def test_a_stylesheet_loses_its_comments_and_the_line_a_comment_was_alone_on():
    css = b"/* head */\nbody { color: #123; /* why */ }\n  /* one\n     over lines */\na { b: c } /* tail */\n"
    assert web.shrunk("css", css) == b"body { color: #123; }\na { b: c }\n"


def test_other_files_go_out_as_they_are():
    for ext, body in (("html", b"<!-- x -->\n// y\n"), ("svg", b"<!-- x -->"), ("txt", b"// y\n")):
        assert web.shrunk(ext, body) == body


def test_the_server_sends_the_shrunk_file_and_a_tag_made_from_what_it_sends(tmp_path):
    root = tmp_path / "static"
    root.mkdir()
    (root / "app.js").write_bytes(b"// one\nexport const a = 1;\n")
    c = TestClient(create_app(static_dir=root, environ={}))
    first = c.get("/static/app.js")
    assert first.content == b"export const a = 1;\n"
    (root / "app.js").write_bytes(b"// another comment, longer\nexport const a = 1;\n")  # a comment edited: what is sent is as it was, so a browser that holds it is told so
    assert c.get("/static/app.js", headers={"If-None-Match": first.headers["etag"]}).status_code == 304
    (root / "app.js").write_bytes(b"// one\nexport const a = 2;\n")
    assert c.get("/static/app.js", headers={"If-None-Match": first.headers["etag"]}).content == b"export const a = 2;\n"


def test_the_browsers_copy_of_the_files_is_made_again_only_when_what_is_sent_changes(tmp_path):
    root = tmp_path / "static"
    root.mkdir()
    for name in ("index.html", "privacy.html", "style.css"):
        (root / name).write_bytes(b"x")
    (root / "app.js").write_bytes(b"// one\nexport const a = 1;\n")
    c = TestClient(create_app(static_dir=root, environ={}))
    version = lambda: re.search(r"VERSION = (\S+);", c.get("/sw.js").text)[1]
    before = version()
    (root / "app.js").write_bytes(b"// a longer comment\nexport const a = 1;\n")
    assert version() == before
    (root / "app.js").write_bytes(b"// one\nexport const a = 2;\n")
    assert version() != before


def test_the_real_page_is_sent_smaller_than_it_is_written_and_is_still_the_same_code():
    c = TestClient(create_app(static_dir=STATIC, environ={}))
    written = (STATIC / "app.js").read_bytes()
    sent = c.get("/static/app.js").content
    assert sent == web.shrunk("js", written) and len(sent) < len(written) * 0.7
    assert [l for l in written.decode().split("\n") if l.strip() and not l.lstrip().startswith("//")] == [l for l in sent.decode().split("\n") if l.strip()]


# What the cut relies on. A line that starts with // is a comment only when it is not inside a string, so no template literal may run over a line end; and a
# stylesheet's comment is a comment only when "/*" is not inside a string or a url(). Both are true of every file today; if an edit breaks one, this says which file.

@pytest.mark.parametrize("path", JS, ids=lambda p: p.relative_to(STATIC).as_posix())
def test_no_template_literal_in_a_script_runs_over_a_line_end(path):
    open_, start = False, 0
    for number, line in enumerate(path.read_text(encoding="utf-8").split("\n"), 1):
        if re.match(r"\s*//", line):
            continue
        for _ in re.findall(r"(?<!\\)`", line):
            open_ = not open_
            start = number if open_ else start
        assert not (open_ and number != start), f"{path.name}: a template literal runs from line {start} over a line end"
    assert not open_, f"{path.name}: a template literal is left open at line {start}"


@pytest.mark.parametrize("path", CSS, ids=lambda p: p.relative_to(STATIC).as_posix())
def test_no_string_or_url_in_a_stylesheet_holds_a_comment_mark(path):
    assert re.search(r"\"[^\"\n]*/\*[^\"\n]*\"|'[^'\n]*/\*[^'\n]*'|url\([^)]*/\*[^)]*\)", path.read_text(encoding="utf-8")) is None


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_every_script_still_parses_as_a_module_once_its_comment_lines_are_gone(tmp_path):
    bad = []
    for n, path in enumerate(JS):
        out = tmp_path / f"{n}.mjs"
        out.write_bytes(web.shrunk("js", path.read_bytes()))
        done = subprocess.run(["node", "--check", str(out)], capture_output=True, timeout=60)
        if done.returncode != 0:
            bad.append(f"{path.relative_to(STATIC).as_posix()}: {done.stderr.decode(errors='replace').strip().splitlines()[:3]}")
    assert bad == []

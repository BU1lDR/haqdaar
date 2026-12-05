"""Each page names, in its head, every script its first screen needs, so a slow connection fetches them side by side and not one after another.

A module is found only when the one that imports it has arrived, so without the list a page whose scripts are four imports deep costs four round trips
(at a round trip of two seconds, eight). The list is held to the files themselves: one that is missing from it only makes the page slower, and one that
no longer exists is a failed request. A script the page loads later, by a dynamic import (the extras), is not in the list on purpose. ASCII only."""
import re
from pathlib import Path

import pytest

STATIC = Path(__file__).resolve().parent.parent / "static"
PAGES = [("index.html", "app.js"), ("privacy.html", "privacy.js")]


def imports_of(name):
    """The files a module names in its own import lines, with or without names taken from them (not in a dynamic import())."""
    text = (STATIC / name).read_text(encoding="utf-8")
    return re.findall(r"^import\b(?:[^;]*?\bfrom)?\s*'\./([\w-]+\.js)'", text, flags=re.M)


def graph(entry):
    """Every module the entry brings in, by its imports and theirs, without the entry itself."""
    seen, todo = set(), [entry]
    while todo:
        for name in imports_of(todo.pop()):
            if name not in seen:
                seen.add(name)
                todo.append(name)
    return seen


def preloaded(page):
    html = (STATIC / page).read_text(encoding="utf-8")
    return re.findall(r'<link rel="modulepreload" href="/static/([\w-]+\.js)">', html)


def test_the_import_reader_finds_what_a_module_names():
    assert imports_of("app.js") and "answer.js" in imports_of("app.js")
    assert "api.js" in graph("letter-view.js") and "api.js" not in imports_of("letter-view.js")  # found two modules down (app.js names all of its own directly)
    assert "app.js" not in graph("app.js")
    assert "privacy-strings.js" in imports_of("privacy.js")  # an import that takes no names, only what the file does when it is loaded


@pytest.mark.parametrize("page,entry", PAGES)
def test_each_page_lists_every_module_its_first_screen_needs_and_no_other(page, entry):
    listed = preloaded(page)
    assert len(listed) == len(set(listed)), "a module is listed twice"
    assert set(listed) == graph(entry), "the list is not the entry's modules"


@pytest.mark.parametrize("page,entry", PAGES)
def test_the_list_comes_before_the_script_that_needs_it(page, entry):
    html = (STATIC / page).read_text(encoding="utf-8")
    assert html.index('rel="modulepreload"') < html.index(f'<script type="module" src="/static/{entry}">')

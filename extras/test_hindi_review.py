"""Word choices the Hindi review settled on 25 November 2026: the old forms must not come back anywhere in extras.

Every text file under `extras/` and `static/extras/` is read in Unicode NFC (so a different stored form of the same letters
cannot hide a match). This file lists the old forms, so it is the one file the word test skips. The keys are plain English so
that a failure reads on any console."""
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
THIS = Path(__file__).resolve()
DEVANAGARI = "ऀ-ॿ"

# Each key names the idea; the value is the old form as a pattern. The user chose: court न्यायालय, survivor जीवित, nominee नॉमिनी,
# page पेज, letter of administration "प्रशासन पत्र" with a space, Hindi हिंदी.
OLD_FORMS = {
    "court": "अदालत",  # also अदालती
    "survivor": "उत्तरजीवी",
    "nominee": "नामित",
    "page": f"(?<![{DEVANAGARI}])पन्न[ाेो]",  # पन्ना, पन्ने, पन्नों; the look-behind spares the end of a longer word such as सम्पन्न
    "letter of administration": "प्रशासन[-‐-―]पत्र",  # a hyphen-minus or any dash
    "Hindi": "हिन्दी",
}


def text_files():
    """Every text file under extras/ and static/extras/, with its text; a file that is not UTF-8 is not text."""
    for folder in ("extras", "static/extras"):
        for path in sorted((ROOT / folder).rglob("*")):
            if not path.is_file() or "__pycache__" in path.parts:
                continue
            try:
                yield path, path.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                continue


def test_the_words_the_user_replaced_are_gone():
    patterns = {idea: re.compile(unicodedata.normalize("NFC", old)) for idea, old in OLD_FORMS.items()}
    found = []
    for path, text in text_files():
        if path.resolve() == THIS:
            continue
        for number, line in enumerate(unicodedata.normalize("NFC", text).split("\n"), 1):
            found += [f"{path.relative_to(ROOT).as_posix()}:{number}: old word for '{idea}'" for idea, pattern in patterns.items() if pattern.search(line)]
    assert not found, "\n" + "\n".join(found)


def test_every_text_file_is_stored_in_unicode_nfc():
    """NFC splits a precomposed nukta letter (U+0958 to U+095F) into its base letter and U+093C. A file that stores the
    precomposed letter looks the same on screen but is a different string, so a test that pins a word letter for letter
    would disagree with it where nobody can see why."""
    assert [path.relative_to(ROOT).as_posix() for path, text in text_files() if unicodedata.normalize("NFC", text) != text] == []

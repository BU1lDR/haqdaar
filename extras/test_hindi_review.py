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
    # The review of 28 Nov 2026.
    "nominee, second form": "नामांकित",
    "governs": "नीति ही लागू होगी",  # now नीति ही मान्य है, here and in the counter sheet, whose closing must match the gathering list's
    "phone": "\u092b\u093c\u094b\u0928",  # the nukta letter as escapes, so this file stays NFC; फोन has none, also in माइक्रोफोन
    "third party": "तीसरे पक्ष",
    "text": "(?<!स्पीच-टू-)टेक्स्ट",  # the word is पाठ; स्पीच-टू-टेक्स्ट stays as it is
    "registered": "पंजीकृत",
    "above the limit": "सीमा से ऊपर",
    "something went wrong": "कुछ गलत हो गया",
    "which": "कौन ?से",  # always कौन-से
    "listed": "सूचीबद्ध",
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


BANK_NAMES_IN_DEVANAGARI = ("एसबीआई", "एचडीएफसी", "आईसीआईसीआई", "आरबीआई")


def test_the_texts_the_extras_show_keep_the_bank_names_and_rbi_in_latin():
    """Decision A of 28 Nov 2026. Not the sample sentences a person might type (extras/demo_server.py, the voice browser test): those are input."""
    shown = [(p, t) for p, t in text_files() if "static/extras/" in p.as_posix() or p.name == "strings.py"]
    assert shown, "found no file to check"
    found = [f"{p.relative_to(ROOT).as_posix()}: {name}" for p, t in shown for name in BANK_NAMES_IN_DEVANAGARI if name in unicodedata.normalize("NFC", t)]
    assert not found, "\n" + "\n".join(found)


def test_every_text_file_is_stored_in_unicode_nfc():
    """NFC splits a precomposed nukta letter (U+0958 to U+095F) into its base letter and U+093C. A file that stores the
    precomposed letter looks the same on screen but is a different string, so a test that pins a word letter for letter
    would disagree with it where nobody can see why."""
    assert [path.relative_to(ROOT).as_posix() for path, text in text_files() if unicodedata.normalize("NFC", text) != text] == []

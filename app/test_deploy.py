"""The deployment files, read as text (no Docker needed to run these). What matters: a secret file never reaches an image, the
image holds what the app reads at run time, and the start command keeps what the README asks of a host (one process, no access
log). docs/DEPLOY.md must keep the checks for deploy day. ASCII only.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCKERFILE = (ROOT / "Dockerfile").read_text(encoding="utf-8")
IGNORE = [x.strip() for x in (ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines() if x.strip() and not x.startswith("#")]
STEPS = [x.split(None, 1) for x in DOCKERFILE.splitlines() if x.strip() and not x.lstrip().startswith("#")]  # [word, rest]


def steps(word):
    return [rest for w, rest in STEPS if w.upper() == word]


def copied():
    return [rest.split()[0] for rest in steps("COPY")]


def test_no_secret_file_or_scratch_folder_can_reach_an_image():
    for name in (".env", ".env.*", ".git", ".venv", "corpus/raw"):
        assert name in IGNORE, name


def test_the_tests_stay_out_of_the_image():
    # The image copies whole folders, so this list is what keeps the tests out (a built image of 1 Dec 2026 held 70 test files and the node tests).
    for name in ("**/test_*.py", "**/conftest.py", "**/web_tests", "**/browser_tests"):
        assert name in IGNORE, name


def test_the_image_copies_named_folders_and_never_the_whole_context():
    assert copied() and "." not in copied() and "./" not in copied() and steps("ADD") == []
    for source in copied():
        assert (ROOT / source).exists(), source


def test_the_image_holds_everything_the_app_reads_at_run_time():
    wanted = {"app", "contract", "decode", "engine", "extras", "intake", "qa", "static", "requirements.txt", "corpus/passages.json",
              "corpus/checked-by-hand.json"}  # the second is the by-hand dates of the sources' stamps (app/readcheck.py)
    assert wanted <= set(copied()), wanted - set(copied())
    assert "corpus/raw" not in copied() and "corpus" not in copied()  # untrusted downloads, 37 MB, not needed


def test_the_image_sets_no_key_or_address_and_does_not_run_as_root():
    for name in [n for rest in steps("ENV") for n in re.findall(r"(\w+)=", rest)]:
        assert not re.search(r"KEY|URL|TOKEN|SECRET", name.upper()), name
    assert steps("USER") and steps("USER")[-1].strip() not in ("root", "0")


def test_the_start_command_is_one_process_with_no_access_log():
    cmd = " ".join(steps("CMD"))
    for part in ("--factory", "app.serve:build", "--no-access-log", "0.0.0.0", "PORT"):
        assert part in cmd, part
    assert not re.search(r"--workers|--reload", cmd)


def test_the_guide_keeps_the_checks_for_deploy_day():
    guide = (ROOT / "docs" / "DEPLOY.md").read_text(encoding="utf-8")
    for part in ("10000", "MODEL_TRUSTED_PROXY_HOPS", "--no-access-log", "VOICE_LEDGER_PATH", "31 Dec", "unverified", "frame-ancestors",
                 "MODEL_PER_DAY", "UptimeRobot", "/api/features"):  # the site's day for the public key, and the monitor that keeps the one instance awake
        assert part in guide, part


def test_no_doc_offers_hugging_face_spaces_as_a_host():
    # Its overview page (read 2 Dec 2026) says a Docker Space needs a paid plan to create, and the rule is completely free.
    for name in ("README.md", "docs/DEPLOY.md", "docs/READINESS.md"):
        text = (ROOT / name).read_text(encoding="utf-8")
        assert "Fallback: **Hugging Face" not in text and "two hosts" not in text, name
    assert "require a paid plan" in (ROOT / "docs" / "DEPLOY.md").read_text(encoding="utf-8")


def test_the_guide_records_what_the_owner_found_in_the_speech_console():
    # Owner's console check, 29 Nov 2026: no tier shown, a payment card on the account, content listed with no way to delete it.
    guide = (ROOT / "docs" / "DEPLOY.md").read_text(encoding="utf-8")
    for part in ("console check of 29 Nov 2026", "payment card", "no delete option", "no tier or data-use setting"):
        assert part in guide, part


def test_no_doc_calls_the_speech_balance_a_hard_stop_while_a_card_is_on_the_account():
    stale = (
        "the speech service's own balance is the hard stop.",
        "credit balance is the hard stop.",
        "credit balance, not the app's counters",
        "and the speech credits stop the spending regardless",
        "in the end by the speech account's credits, which the app cannot see",
    )
    for name in ("README.md", "docs/DEPLOY.md", "docs/READINESS.md", "extras/README.md"):
        text = (ROOT / name).read_text(encoding="utf-8")
        for part in stale:
            assert part not in text, (name, part)


def pins(name):
    """The requirements of one requirements file, one string each (a backslash at the end of a line joins it to the next); comments and -r lines left out."""
    lines = (ROOT / name).read_text(encoding="utf-8").replace("\\\n", " ").splitlines()
    return [x.strip() for x in lines if x.strip() and not x.lstrip().startswith(("#", "-"))]


def test_every_library_is_pinned_to_one_version_and_to_the_files_it_may_come_from():
    # With a hash on any line, pip checks every file it installs against the hashes listed and refuses a library that has none. The hashes are the SHA-256 of the
    # files PyPI lists for that version (taken 2 Dec 2026): they say a file is the one that was looked up then, not that it is harmless.
    for name in ("requirements.txt", "requirements-dev.txt"):
        found = pins(name)
        assert found, name
        for line in found:
            head, *hashes = re.split(r"\s+--hash=", line)
            assert re.fullmatch(r"[A-Za-z0-9_.-]+==[0-9][^\s;]*( ; .+)?", head), (name, head)
            assert hashes and all(re.fullmatch(r"sha256:[0-9a-f]{64}", h.strip()) for h in hashes), (name, head)


def test_the_image_installs_only_what_the_hashes_allow():
    install = [rest for rest in steps("RUN") if "pip install" in rest]
    assert len(install) == 1 and "--require-hashes" in install[0] and "requirements.txt" in install[0], install


def test_the_one_library_pytest_needs_on_windows_is_listed_there_and_the_app_needs_none_extra():
    # Hash checking covers every library pip installs, so one missing from the file stops a Windows install: pytest needs colorama there. click 8.5.1 does not,
    # so the file that runs the app has none.
    assert any(x.startswith("colorama==") and 'sys_platform == "win32"' in x for x in pins("requirements-dev.txt"))
    assert not any(x.startswith("colorama==") for x in pins("requirements.txt"))

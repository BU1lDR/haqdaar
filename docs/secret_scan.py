"""Look for secrets in the working tree (what git would add) and in every commit's diff. Prints only the KIND of match and where (file:line, commit),
never the matched text. Usage: python docs/secret_scan.py [repo]   (the current folder if none is given)"""
import re
import subprocess
import sys
from pathlib import Path

repo = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
KINDS = {
    "aws access key id": re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    "aws secret-looking value": re.compile(r"(?i)aws.{0,30}['\"][0-9a-zA-Z/+]{40}['\"]"),
    "private key block": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "github token": re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}"),
    "slack token": re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}"),
    "anthropic or openai style key": re.compile(r"\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}"),
    "google api key": re.compile(r"\bAIza[0-9A-Za-z_\-]{35}"),
    "x-api-key with a literal value": re.compile(r"(?i)x-api-key['\"]?\s*[:=]\s*['\"][A-Za-z0-9_\-]{12,}['\"]"),
    "bearer token with a literal value": re.compile(r"(?i)bearer\s+[A-Za-z0-9_\-.]{24,}"),
    "api gateway or lambda url": re.compile(r"(?i)[a-z0-9-]+\.(?:execute-api|lambda-url)\.[a-z0-9-]+\.(?:on\.aws|amazonaws\.com)"),
    "credentials inside a url": re.compile(r"(?i)https?://[^/\s:@]+:[^/\s@]+@"),
    "long quoted token (32+ of base64/hex characters)": re.compile(r"['\"][A-Za-z0-9+/=_\-]{32,}['\"]"),
    "password assignment with a literal": re.compile(r"(?i)\b(?:password|passwd|secret|api[_-]?key|token)\b\s*[:=]\s*['\"][^'\"\s]{8,}['\"]"),
}
# A long quoted token that is plainly something else (a hash of a corpus file, a CSS id): checked by hand, listed by kind and place only.


def git(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["git", "--no-optional-locks", "-C", str(repo), *args], capture_output=True)


def kinds_in(line: str) -> list[str]:
    return [name for name, rx in KINDS.items() if rx.search(line)]


found: dict[tuple, int] = {}

# 1. The working tree: tracked files and untracked files that are not ignored.
files = git("ls-files", "-co", "--exclude-standard", "-z").stdout.decode("utf-8", "replace").split("\0")
scanned = 0
for name in filter(None, files):
    path = repo / name
    if not path.is_file() or path.stat().st_size > 5_000_000:
        continue
    try:
        text = path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        continue  # a binary file
    scanned += 1
    for n, line in enumerate(text.splitlines(), 1):
        for kind in kinds_in(line):
            found[("tree", name, n, kind)] = 1
print(f"working tree: {scanned} text files scanned")

# 2. Every commit on every branch: lines added or removed.
commits = git("rev-list", "--all").stdout.decode().split()
log = subprocess.Popen(["git", "--no-optional-locks", "-C", str(repo), "log", "--all", "-p", "--no-color", "--format=commit %h", "-U0"], stdout=subprocess.PIPE)
commit = file = ""
lines_seen = 0
for raw in log.stdout:
    line = raw.decode("utf-8", "replace").rstrip("\n")
    if line.startswith("commit "):
        commit = line[7:]
    elif line.startswith("+++ b/"):
        file = line[6:]
    elif line[:1] in "+-" and not line.startswith(("+++", "---")):
        lines_seen += 1
        for kind in kinds_in(line):
            found[("history", f"{commit}:{file}", line[:1], kind)] = 1
log.wait()
print(f"history: {len(commits)} commits, {lines_seen} added or removed lines scanned")

# 3. The things that must not be in the repo at all.
tracked = git("ls-files").stdout.decode("utf-8", "replace").splitlines()
print("tracked files whose name looks like a secret store:", [f for f in tracked if re.search(r"(^|/)\.env($|\.(?!example))|\.pem$|\.key$|id_rsa|credentials", f)])
ignored = git("check-ignore", "-q", ".env").returncode == 0
print(".env is ignored by git:", ignored)
ever = git("log", "--all", "--oneline", "--", ".env").stdout.decode().strip()
print(".env was ever committed:", bool(ever))
remote = git("config", "--get-regexp", r"^remote\..*\.url$").stdout.decode().strip()
print("a remote url carries credentials:", bool(re.search(r"://[^/\s]+:[^/\s]+@|://[^/\s:]+@", remote)))

print(f"\n{len(found)} match(es) to look at (kind and place only):")
for key in sorted(found):
    print("  ", *key)

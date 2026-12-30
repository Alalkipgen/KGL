#!/usr/bin/env python3
"""Label Check: block numbered work labels in Kuki Galhang.

Work labels are phase, gate, step, stage, task, sprint, milestone, iteration, ticket, PR and decision
numbers, and short ids made of a letter and a number. Name the feature from docs/GLOSSARY.md instead.

  python3 tools/check-labels.py                    tracked file names and text (the default)
  python3 tools/check-labels.py --commits A..B     commit messages in a git range, or all of one ref
  python3 tools/check-labels.py --branch NAME      a branch name: main or work/<slug>
  python3 tools/check-labels.py --text -           text on stdin, e.g. a PR title and body
  python3 tools/check-labels.py --text "words"     the given text
  python3 tools/check-labels.py --self-test        the checker's own cases

--files adds the tracked files when other targets are given. Every hit is printed; exit 1 on any hit.
Standard library only, so CI needs nothing but python3.
"""
import re
import subprocess
import sys

# The glossary lists the old labels on purpose; this file holds the patterns.
EXEMPT_FILES = {"tools/check-labels.py", "docs/GLOSSARY.md", "package-lock.json"}
# Third-party data kept as fetched (map data and base64 models), generated packs and screenshot baselines.
EXEMPT_DIRS = ("data/raw/", "public/basis/", "public/packs/", "tests/e2e/baselines/", "tools/hd-pack/models/")
BINARY_EXT = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".svg", ".glb", ".bin", ".gz",
              ".zip", ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".ogg", ".wav", ".pdf")

WORDS = r"phase|gate|step|stage|task|sprint|milestone|iteration|decision|ticket"
NUM_END = r"(?![.,]?\d)(?!\w)"                    # "Step 2" is a label, "step 0.2 m" is not
NO_UNIT = r"(?!\s?(?:ms|s|m|km|cm|mm|px|dp|hz|fps|kb|mb|gb)\b)(?!\s?[%°×])"
LABEL = re.compile("|".join([
    r"(?i:\b(?:" + WORDS + r")[\s_#-]*\d+[a-z]?)" + NUM_END + NO_UNIT,   # Gate 1, phase-2, Step 3b
    r"\b(?:Phase|Gate|Stage|Track|Milestone)\s+[A-Z](?!\w)",             # Milestone A, Track B
    r"(?i:\bpr[\s_#-]*\d+[a-z]?)" + NUM_END,                             # PR 1, PR2a, PR #12, pr-3
    r"(?i:\bpull[\s-]+request\s*#?\s*\d+)",                              # pull request 12
    r"(?<![\w./#-])(?:T|D|G|M|S|F|P)-?\d{1,3}[a-z]?(?![\w-])",           # T3, D12, D-07, G1, S4c
    r"\bKGL-\d+",                                                        # ticket ids
    r"§\s?\d",                                                           # section numbers
]))
# Tokens that look like labels but are names or values (docs/GLOSSARY.md "Tokens that look like
# labels"). A token is allowed when it matches and the line has the context, or the context is None.
NOT_LABELS = [
    (r"P(?:50|90|95|99)", None),                                          # percentiles
    (r"S\d{1,2}", r"Galaxy|Samsung"),                                     # phone models
    (r"M\d", r"Apple|MacBook|iPad|\bMac\b|chip"),                         # Apple chips
    (r"F\d{1,2}", r"\bkeys?\b|keyboard"),                                 # function keys
    (r"G\d{1,3}", r"Mali|Adreno|Helio|MediaTek|Tensor|Exynos|GPU"),       # GPUs and SoCs
    (r"T\d{3}", r"Unisoc|Tiger|Spreadtrum"),                              # SoCs
    (r"P\d{2}", r"Helio|MediaTek"),                                       # SoCs
    (r"M4|G3", r"'(?:M4|G3)'|^\s*(?:M4|G3):|(?i:weapon|rifle|scope)"),       # weapon names
]
SVG_PATH = re.compile(r'\bd="[^"]*"')                                     # inline SVG path data

PATH_LABEL = re.compile(
    r"(?:^|[-_.])(?:" + WORDS + r"|pr)[-_]?\d+[a-z]?(?=$|[-_.])"
    r"|(?:^|[-_.])(?:t|d|g|m|s|f|p)\d{1,3}[a-z]?(?=$|[-_.])", re.I)
PATH_OK = re.compile(r"[-_.]?p(?:50|90|95|99)", re.I)
# The Weapon models are named after their Weapon, and two of those names look like labels.
WEAPON_FILE = re.compile(r"^(?:public/hd-pack/v2/models|tools/hd-pack)/weapons/(?:M4|G3)\.glb$")
BRANCH_OK = re.compile(r"^(?:main|work/[a-z0-9]+(?:-[a-z0-9]+)*)$")

# GitHub writes these lines itself: merge subjects, the squash suffix "(#12)" and trailers.
AUTO_LINE = re.compile(
    r"^(?:Merge pull request #\d+ from \S+"
    r"|Merge branch '[^']*'(?: of \S+)?(?: into \S+)?"
    r"|Merge remote-tracking branch '[^']*'(?: into \S+)?"
    r"|Merge [0-9a-f]{7,40} into [0-9a-f]{7,40}"
    r"|(?:Co-authored-by|Signed-off-by|Reviewed-by|Change-Id):.*)$")
SQUASH_SUFFIX = re.compile(r"\s\(#\d+\)$")

HELP_LINE = "Name the feature from docs/GLOSSARY.md instead of a numbered work label."


def git(*args):
    r = subprocess.run(["git", *args], capture_output=True, text=True, errors="replace")
    if r.returncode:
        sys.exit(f"git {' '.join(args)} failed: {r.stderr.strip()}")
    return r.stdout


def labels_in(line):
    line = SVG_PATH.sub("", line)
    hits = []
    for m in LABEL.finditer(line):
        tok = m.group(0)
        if any(re.fullmatch(t, tok) and (c is None or re.search(c, line)) for t, c in NOT_LABELS):
            continue
        hits.append(tok)
    return hits


def path_labels(path):
    if WEAPON_FILE.match(path):
        return []
    hits = []
    for part in path.split("/"):
        for m in PATH_LABEL.finditer(part):
            if not PATH_OK.fullmatch(m.group(0)):
                hits.append(m.group(0).strip("-_."))
    return hits


def text_hits(text, where):
    out = []
    for no, line in enumerate(text.split("\n"), 1):
        if len(line) > 4000:                    # minified or data line, not prose
            continue
        out += [(f"{where}:{no}", "label", t) for t in labels_in(line)]
    return out


def check_files():
    hits = []
    for path in [p for p in git("ls-files", "-z").split("\0") if p]:
        hits += [(path, "file name", t) for t in path_labels(path)]
        if path in EXEMPT_FILES or path.startswith(EXEMPT_DIRS) or path.lower().endswith(BINARY_EXT):
            continue
        try:
            with open(path, "rb") as f:
                data = f.read()
        except (IsADirectoryError, FileNotFoundError):
            continue
        if b"\0" in data[:8192]:
            continue
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            continue
        hits += text_hits(text, path)
    return hits


def message_hits(message, where):
    out = []
    for no, line in enumerate(message.strip("\n").split("\n"), 1):
        line = line.rstrip()
        if AUTO_LINE.match(line.strip()):
            continue
        if no == 1:
            line = SQUASH_SUFFIX.sub("", line)
        out += [(f"{where}:{no}", "label", t) for t in labels_in(line)]
    return out


def check_commits(rng):
    hits = []
    raw = git("log", "--format=%H%x1f%B%x1e", rng)
    for rec in raw.split("\x1e"):
        rec = rec.strip("\n")
        if not rec:
            continue
        sha, _, body = rec.partition("\x1f")
        hits += message_hits(body, f"commit {sha[:10]}")
    return hits


def check_branch(name):
    name = name.strip()
    if name.startswith("refs/heads/"):
        name = name[len("refs/heads/"):]
    hits = []
    if not BRANCH_OK.match(name):
        hits.append((f"branch {name}", "format", "use main or work/<slug> (lowercase words and hyphens)"))
    slug = name.split("/", 1)[1] if "/" in name else name
    hits += [(f"branch {name}", "label", t) for t in path_labels(slug)]
    return hits


def self_test():
    text_hit = ["Gate 1 exit", "finish gate-1", "PR2a", "PR #12", "see pr 3", "PR 1–3", "T3 done", "D12",
                "D-07", "M4 done", "Phase 1", "phase_2 code", "Step 2: build", "Milestone A", "§3", "KGL-12",
                "pull request 12", "(G1)", "Sprint 4", "Task 7b", "decision 9"]
    text_pass = ["Walk-Test Milestone", "World Pack", "p95 frame time", "P95 under 20 ms", "WGS84",
                 "WebGL2", "2.5D grid DDA", "Myanmar 4G CGNAT", "Mali-G52 GPU", "Galaxy S23", "Helio G85",
                 "Unisoc T606", "UTF-8 and SHA-256", "Closes #12", "move 0.1 m per step", "a step 0.2 m long",
                 "1u=1m", "S=24.1889, W=94.2914", "hFOV=95°", "World Pack format v1", "e2e job", "60Hz",
                 "2048² raster", "color #D3D3D3", '<path d="M3 2L4 5"/>', "Gate No. 2 crossing",
                 "at most 5 steps per frame", "gateway 3", "PRs welcome", "x86", "a 3D city", "name: 'M4',",
                 "  G3: { muzzle: [0, 1] },", "rifles M4, MK416 and G3"]
    path_hit = ["docs/phase-1.md", "src/pr2/world.ts", "tools/t3-fix.py", "notes/gate_2.md", "a/step3.ts"]
    path_pass = ["src/world/WorldQuery.ts", "public/icons/pwa-512.png", "docs/GLOSSARY.md", "tests/p95.json",
                 "src/render/e2e-hooks.ts", "tools/check-labels.py", "data/raw/osm-tamu.json",
                 "tools/hd-pack/weapons/G3.glb", "public/hd-pack/v2/models/weapons/M4.glb"]
    branch_hit = ["work/pr2-world-pack", "work/phase-1", "feature/world-pack", "work/World_Pack",
                  "work/gate-1-walk", "work/t3"]
    branch_pass = ["main", "work/foundation-docs", "work/tamu-world-pack", "work/player-controls-collision",
                   "refs/heads/work/scaffold-pwa"]
    commit_hit = ["Finish PR 3 collision", "Gate 1 prep", "Add T3 tests (#14)", "Add World Pack\n\nFor D12."]
    commit_pass = ["Add World Pack reader (#12)",
                   "Merge pull request #12 from Alalkipgen/work/tamu-world-pack\n\nAdd World Pack",
                   "Fix Look Drag after pointercancel\n\nCo-authored-by: A <a@example.com>",
                   "Merge 0123abc into 4567def"]
    fails = []
    fails += [f"text should hit: {s!r}" for s in text_hit if not labels_in(s)]
    fails += [f"text should pass: {s!r} -> {labels_in(s)}" for s in text_pass if labels_in(s)]
    fails += [f"path should hit: {s!r}" for s in path_hit if not path_labels(s)]
    fails += [f"path should pass: {s!r} -> {path_labels(s)}" for s in path_pass if path_labels(s)]
    fails += [f"branch should hit: {s!r}" for s in branch_hit if not check_branch(s)]
    fails += [f"branch should pass: {s!r} -> {check_branch(s)}" for s in branch_pass if check_branch(s)]
    fails += [f"commit should hit: {s!r}" for s in commit_hit if not message_hits(s, "c")]
    fails += [f"commit should pass: {s!r} -> {message_hits(s, 'c')}" for s in commit_pass
              if message_hits(s, "c")]
    for f in fails:
        print(f"FAIL {f}")
    total = len(text_hit + text_pass + path_hit + path_pass + branch_hit + branch_pass + commit_hit
                + commit_pass)
    print(f"self-test: {total - len(fails)}/{total} cases pass")
    return 1 if fails else 0


def main(argv):
    if "--self-test" in argv:
        return self_test()
    if "-h" in argv or "--help" in argv:
        print(__doc__)
        return 0
    hits, i, other = [], 0, False
    while i < len(argv):
        a = argv[i]
        if a in ("--commits", "--branch", "--text"):
            if i + 1 >= len(argv):
                sys.exit(f"{a} needs a value")
            v, other = argv[i + 1], True
            if a == "--commits":
                hits += check_commits(v)
            elif a == "--branch":
                hits += check_branch(v)
            else:
                hits += text_hits(sys.stdin.read() if v == "-" else v, "text")
            i += 2
        elif a == "--files":
            i += 1
        else:
            sys.exit(f"unknown option {a}; see --help")
    if "--files" in argv or not other:
        hits += check_files()
    for where, kind, tok in hits:
        print(f"{where}: {kind}: {tok}")
    if hits:
        print(f"{len(hits)} hit(s). {HELP_LINE}")
        return 1
    print("OK: no work labels")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

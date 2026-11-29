# HANDOFF — rubiks-cube-solver-01-run-20261129 (repo2, fresh build)

Built in a fresh session that started after the competition opened
(2026-11-29T12:00:00Z). The solver was written from scratch from the kit
only (RULES.txt, starter/main.ts, program/generator/subject/cube.mjs,
program/scorer/, baselines/two-phase for reference on the interface). The
first build's files, its HANDOFF.md and TUNING.md were never opened.

## What shipped

- `main.ts` (789 lines, Node 22, no dependencies): a from-scratch Kociemba
  two-phase solver. Phase 1 by iterative deepening into
  `<U, D, R2, F2, L2, B2>`, guided by three exact pairwise pruning tables
  (flip,slice), (twist,slice), (flip,twist); phase 2 takes the shortest
  completion for each phase-1 state, guided by two tables
  (slice,URFtoDLF,parity) and (slice,URtoDF,parity). It keeps searching for
  shorter solutions until a fixed node budget is spent — deterministic by
  node count, never the clock. Tables are built at startup by BFS
  (~3 s of the run).
- Budgets: **PER_CUBE = 90,000,000, GLOBAL = 900,000,000,
  RESERVE = 3,000,000** — an even split (90M per cube). This replaced the
  relayed 140M/900M/3M skew after measurement (see below): the skew starved
  the last cubes (22/21 moves at 3M nodes), while the even split only cost
  one move on one early cube.
- `README.md` (three make.fun badges, slug
  rubiks-cube-solver-01-run-20261129, owner Dark1Bot, ref 2bzckg9v),
  `LICENSE` (MIT), `.makefun/owner.json` exactly
  `{"wallet": "9g9nrE1pWJawJGnZDnamU31m4SQ6CWytzDsy6PK7ahEt"}`.
- Repo total: about 35 KB (limit 1 MiB), 5 files including this HANDOFF.md.

## Scores (kit scorer, `program/scorer/score.ts`)

| set | this entry | house baseline two-phase 1.0.0 | moves per cube |
| --- | --- | --- | --- |
| practice | **686,322** | 564,967 | 16, 20, 19, 20, 18, 19, 20, 19, 19, 20 |
| fresh1 | **720,720** | 596,139 | 19, 19, 19, 20, 19, 20, 19, 16, 20, 16 |
| fresh2 | **713,255** | 583,304 | 18, 19, 19, 19, 17, 19, 20, 18, 19, 20 |
| fresh3 | **728,371** | 602,361 | 21, 16, 20, 19, 17, 18, 20, 19, 16, 17 |

3-set fresh average: **720,782**. Practice per-instance points:
812,500 / 650,000 / 634,349 / 592,000 / 832,099 / 634,349 / 592,000 /
698,615 / 767,313 / 650,000. All 10 answered, passed = 1 on every set.

## The 700,000 stretch goal

- Budget alone plateaus: at the relayed 140M/900M/3M skew with only the two
  slice pruning tables, practice was 661,243.
- Stronger search adopted: the **third pairwise phase-1 pruning table
  (flip, twist)** — Kociemba's original third table; the house baseline uses
  only the two slice tables. It is an exact distance table, so it stays an
  admissible lower bound. It moved practice 661,243 -> 672,583 at the same
  budgets (i002 20->19 moves, i005 19->18).
- Even budget split adopted on evidence: 140M skew -> 90M even moved
  practice 672,583 -> **686,322** (i009 22->19, i010 21->20; only i002
  19->20 the other way) and fresh sets to 713k-728k.
- Phase-2 memoization was evaluated and **rejected**: phase-2 work is only
  ~0.3% of the nodes (e.g. practice i001: 416,928 of 90,000,000), so caching
  phase-2 results cannot move the score; the bottleneck is phase-1
  enumeration. The memo code was removed again.
- A 100M-per-cube even split (1,000M total) was **not** tried: it would push
  the wall to ~45 s on this VM, too close to the 60 s limit for the grading
  container's unknown CPU.
- Result: 700,000 is **reached on fresh sets** (713k-728k) but practice is
  686,322 — the practice cubes happen to be a slightly harder draw. The
  scored set is drawn fresh, so the fresh-set average (~721k) is the better
  guide to the expected score.

## Verification

- **Runtime:** practice set 41.0-41.6 s on this VM (three runs: 41.0, 41.5,
  41.2, 41.6 s), including ~3 s table build; well under the 60 s wall.
  Fresh sets ~43 s each. Memory: tables ~8 MB.
- **Determinism:** two full practice runs byte-identical (outputs and logs
  compared with `diff -r`); a third run with the shipped file
  (`DEBUG = false`) also byte-identical to them.
- **Edge cases** (final file, verified with the kit checker
  `program/scorer/checker/cube.mjs`): solved cube -> 0 moves; all 18
  single-move scrambles -> 1 move each; U -> `U'`, R2 -> `R2`, B' -> `B`.
  All solve the cube.
- **Node profile (practice, per cube):** 90,000,000 nodes each, ~99.6%
  phase-1 nodes, ~0.3% phase-2 nodes, 57k-336k phase-2 calls per cube.
- Safety net: if a cube's budgeted search ever found nothing (never
  observed), an emergency first-solution search (20M nodes, max 24 moves)
  runs so an answer is always written.

## Commands used

Kit dir: `.../rubiks-cube-solver-01-run-20261129-kit/` (referred to as KIT).

```sh
# score a run
MAKEFUN_OUTPUT_DIR=<out> MAKEFUN_REFERENCE_DIR=<set>/reference \
  MAKEFUN_SCORES_DIR=<scores> node KIT/program/scorer/score.ts
# practice: <set> = KIT/practice ; fresh sets: <set> = ../fresh-sets/freshN
# run the solver
MAKEFUN_INPUT_DIR=<set>/input MAKEFUN_OUTPUT_DIR=<out> \
  node repo2/main.ts
# draw a fresh set (seed saved in <set>/seed/seed.json)
MAKEFUN_INPUT_DIR=<set>/seed MAKEFUN_OUTPUT_DIR=<set> \
  node KIT/program/generator/draw.ts
# baseline for comparison
MAKEFUN_INPUT_DIR=<set>/input MAKEFUN_OUTPUT_DIR=<base-out> \
  node KIT/baselines/two-phase/main.ts
```

## Files

- `repo2/` — the entry (main.ts, README.md, LICENSE, .makefun/owner.json,
  this HANDOFF.md). Ready to push as-is; all five files go in the one push.
- `fresh-sets/fresh{1,2,3}/` — the three fresh sets (input + reference +
  seed), their outputs (`freshN-out/`), baseline outputs (`freshN-base/`)
  and scores. Note: `/tmp` gets wiped on this VM, so fresh sets live here,
  not in /tmp.
- `verify/` — determinism runs (run1/run2/run3, identical), scores, and the
  final edge-case set (edge-final).

## For the parent (push/submit)

Push **repo2/** files (all five, including this HANDOFF.md) in one push.
Do not use the old bundle
(bundle.tar.gz, sha256 96bf916a...) — it predates the opening. The bundle
must be built from the new builder session (this one) with `--no-discover`
and `--session` pointing at this session's transcript.

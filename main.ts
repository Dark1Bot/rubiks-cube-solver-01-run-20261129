// Two-phase Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261129.
// Herbert Kociemba's two-phase method, reimplemented here: phase 1 drives a
// cube into the <U, D, R2, L2, F2, B2> subgroup, phase 2 solves it inside the
// subgroup, and a targeted search then shortens the answer one move at a
// time. See search.mjs and coords.mjs for the search and its tables.
//
// The run is budgeted by work, never by the clock, so two runs on the same
// set give byte-identical answers: each cube gets at most 80M search nodes,
// and the whole set at most 500M, with 3M nodes reserved per cube still to
// come (a first solution needs about 1M). On the practice set that is about
// 24 seconds of wall for 10 cubes, inside the 60 second limit.
//
//   mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { solveCube } from './search.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const PER_CUBE = 80000000;
const GLOBAL = 500000000;
const RESERVE = 3000000;

const ids = readdirSync(I).sort();
let left = GLOBAL;
for (let i = 0; i < ids.length; i++) {
  const id = ids[i];
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const cubesLeft = ids.length - i;
  const budget = Math.max(RESERVE, Math.min(PER_CUBE, left - (cubesLeft - 1) * RESERVE));
  const r = solveCube(cube, budget);
  if (r !== null) left -= r.nodes;
  const moves = r === null ? [] : r.moves;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}

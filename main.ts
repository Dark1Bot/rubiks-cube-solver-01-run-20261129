// A two-phase Rubik's Cube solver (Herbert Kociemba's algorithm), written from
// scratch for make.fun's "Build the best Rubik's Cube solver, 29 November 2026"
// bounty. It solves a set of 10 scrambled cubes as short as it can within fixed
// node budgets, so the run is deterministic: the search counts nodes, never the
// clock, and nothing about the run depends on timing, randomness or the machine.
//
// Usage: MAKEFUN_INPUT_DIR=<dir> MAKEFUN_OUTPUT_DIR=<dir> node main.ts
// (defaults /input and /output, as the grader mounts them). Node 22.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Flip to true while developing to get per-cube stats on stderr; false for the
// submitted entry (the stats never change the solutions either way).
const DEBUG = false;

// ------------------------------------------------------------------ cube model
// Faces U R F D L B. A cube is four arrays: cp/co (8 corners), ep/eo (12 edges).
// Corner slots: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB.
// Edge slots:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB, 8 FR, 9 FL, 10 BL, 11 BR.
// A face turn is a permutation of the slots plus an orientation delta per slot:
// after the turn, slot `to` holds the piece that was in slot `cp[to]` (and so on).
// These six turns are the definition of the cube's moves.
const FACE_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const FACE_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const FACE_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const FACE_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

type CubeState = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCube(): CubeState {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

const _tcp = new Array(8);
const _tco = new Array(8);
const _tep = new Array(12);
const _teo = new Array(12);

/** One clockwise quarter turn of `face` on `c`, in place. */
function applyFace(c: CubeState, face: number): void {
  const p = FACE_CP[face];
  const q = FACE_CO[face];
  const r = FACE_EP[face];
  const s = FACE_EO[face];
  const cp = c.cp;
  const co = c.co;
  const ep = c.ep;
  const eo = c.eo;
  for (let i = 0; i < 8; i++) {
    _tcp[i] = cp[p[i]];
    _tco[i] = (co[p[i]] + q[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    _tep[i] = ep[r[i]];
    _teo[i] = (eo[r[i]] + s[i]) % 2;
  }
  for (let i = 0; i < 8; i++) {
    cp[i] = _tcp[i];
    co[i] = _tco[i];
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = _tep[i];
    eo[i] = _teo[i];
  }
}

/** Move number m = face * 3 + power (0 quarter, 1 half, 2 counter-quarter). */
function applyMove(c: CubeState, m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(c, face);
}

/** One clockwise quarter turn of `face` on `c`, corners/edges only (no
 * orientation): enough to read the phase-2 coordinates after a replay. */
function applyFacePerm(c: CubeState, face: number): void {
  const p = FACE_CP[face];
  const r = FACE_EP[face];
  const cp = c.cp;
  const ep = c.ep;
  for (let i = 0; i < 8; i++) _tcp[i] = cp[p[i]];
  for (let i = 0; i < 12; i++) _tep[i] = ep[r[i]];
  for (let i = 0; i < 8; i++) cp[i] = _tcp[i];
  for (let i = 0; i < 12; i++) ep[i] = _tep[i];
}

/** Move number m = face * 3 + power, corners/edges only. */
function applyMovePerm(c: CubeState, m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFacePerm(c, face);
}

const FACES = 'URFDLB';
const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ------------------------------------------------------------------- facelets
// The facelet string is Kociemba's: 54 letters, faces U, R, F, D, L, B, nine
// facelets each, read row by row as the face is seen from outside the cube.
// Corner/edge facelet positions (0-based) for each cubie slot.
const CORNER_FACELET = [
  [8, 9, 20],
  [6, 18, 38],
  [0, 36, 47],
  [2, 45, 11],
  [29, 26, 15],
  [27, 44, 24],
  [33, 53, 42],
  [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10],
  [7, 19],
  [3, 37],
  [1, 46],
  [32, 16],
  [28, 25],
  [30, 43],
  [34, 52],
  [23, 12],
  [21, 41],
  [50, 39],
  [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The cube a facelet string names, or null when it names none a cube can be in. */
function fromFacelets(s: string): CubeState | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    const f = CORNER_FACELET[i];
    let ori = 0;
    while (ori < 3 && s[f[ori]] !== 'U' && s[f[ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const a = s[f[(ori + 1) % 3]];
    const b = s[f[(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) {
      if (CORNER_COLOR[k][0] === s[f[ori]] && CORNER_COLOR[k][1] === a && CORNER_COLOR[k][2] === b) {
        j = k;
        break;
      }
    }
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const f = EDGE_FACELET[i];
    const a = s[f[0]];
    const b = s[f[1]];
    let j = -1;
    let o = 0;
    for (let k = 0; k < 12; k++) {
      if (EDGE_COLOR[k][0] === a && EDGE_COLOR[k][1] === b) {
        j = k;
        break;
      }
    }
    if (j < 0) {
      for (let k = 0; k < 12; k++) {
        if (EDGE_COLOR[k][0] === b && EDGE_COLOR[k][1] === a) {
          j = k;
          o = 1;
          break;
        }
      }
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

/** The facelet string of a cube (debug / round-trip checks only). */
function toFacelets(c: CubeState): string {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  }
  return out.join('');
}

// --------------------------------------------------------------- combinatorics
const CNK: number[][] = [];
for (let n = 0; n <= 12; n++) {
  CNK.push([]);
  for (let k = 0; k <= 12; k++) {
    if (k < 0 || k > n) CNK[n][k] = 0;
    else if (k === 0 || k === n) CNK[n][k] = 1;
    else CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
  }
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];

/**
 * Rank of the k-subset `pos` (ascending) of {0..n-1}. With `fromEnd` the subset
 * {n-k..n-1} ranks 0, otherwise {0..k-1} ranks 0. (Combinadic, colex order.)
 */
function combRank(pos: number[], n: number, fromEnd: boolean): number {
  let r = 0;
  const k = pos.length;
  if (fromEnd) {
    for (let i = 0; i < k; i++) r += CNK[n - 1 - pos[k - 1 - i]][i + 1];
  } else {
    for (let i = 0; i < k; i++) r += CNK[pos[i]][i + 1];
  }
  return r;
}

/** Inverse of combRank: fills `out` (length k, ascending) with the subset of rank `rank`. */
function combUnrank(rank: number, n: number, k: number, fromEnd: boolean, out: number[]): void {
  let r = rank;
  if (fromEnd) {
    const e = new Array(k);
    for (let i = k; i >= 1; i--) {
      let ev = i - 1;
      while (CNK[ev + 1][i] <= r) ev++;
      e[i - 1] = ev;
      r -= CNK[ev][i];
    }
    for (let i = 0; i < k; i++) out[i] = n - 1 - e[k - 1 - i];
  } else {
    for (let i = k - 1; i >= 0; i--) {
      let p = i;
      while (CNK[p + 1][i + 1] <= r) p++;
      out[i] = p;
      r -= CNK[p][i + 1];
    }
  }
}

/** Lehmer code (factorial number system) of a permutation of 0..k-1. */
function permRank(seq: number[]): number {
  const k = seq.length;
  let r = 0;
  for (let i = 0; i < k; i++) {
    let c = 0;
    for (let j = i + 1; j < k; j++) if (seq[j] < seq[i]) c++;
    r += c * FACT[k - 1 - i];
  }
  return r;
}

/** Inverse of permRank: fills `out` with the permutation of 0..k-1 of rank `rank`. */
function permUnrank(rank: number, k: number, out: number[]): void {
  const used = new Array(k).fill(false);
  let r = rank;
  for (let i = 0; i < k; i++) {
    const f = FACT[k - 1 - i];
    let c = (r / f) | 0;
    r -= c * f;
    let cnt = c;
    let v = -1;
    for (let x = 0; x < k; x++) {
      if (!used[x]) {
        if (cnt === 0) {
          v = x;
          break;
        }
        cnt--;
      }
    }
    out[i] = v;
    used[v] = true;
  }
}

// ---------------------------------------------------------------- coordinates
// Phase 1: twist (3^7 = 2187), flip (2^11 = 2048), slice (which 4 of the 12 edge
// slots hold a slice edge, 495, times the order of the 4 slice edges, 24 = 11880).
// Phase 2: URFtoDLF (corners 0..5 among the 8 corner slots, 20160), URtoDF
// (edges 0..5 among the 12 edge slots, 20160 while the cube is in the phase-1
// subgroup), slice permutation (24) and corner parity (2). Every coordinate is 0
// on the solved cube.
const _pos4 = [0, 0, 0, 0];
const _seq4 = [0, 0, 0, 0];
const _pos6 = [0, 0, 0, 0, 0, 0];
const _seq6 = [0, 0, 0, 0, 0, 0];
const _placed = new Array(12).fill(-1);

function twistGet(co: number[]): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}
function twistSet(co: number[], v: number): void {
  let s = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = v % 3;
    s += co[i];
    v = (v / 3) | 0;
  }
  co[7] = (3 - (s % 3)) % 3;
}
function flipGet(eo: number[]): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
}
function flipSet(eo: number[], v: number): void {
  let s = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = v % 2;
    s += eo[i];
    v = (v / 2) | 0;
  }
  eo[11] = (2 - (s % 2)) % 2;
}

/** Slice coordinate: comb of the slots holding edges 8..11, times 24, plus their order. */
function sliceGet(ep: number[]): number {
  let n = 0;
  for (let s = 0; s < 12; s++) {
    if (ep[s] >= 8) {
      _pos4[n] = s;
      _seq4[n] = ep[s] - 8;
      n++;
    }
  }
  return combRank(_pos4, 12, true) * 24 + permRank(_seq4);
}
function sliceSet(ep: number[], v: number): void {
  const comb = (v / 24) | 0;
  const perm = v % 24;
  combUnrank(comb, 12, 4, true, _pos4);
  permUnrank(perm, 4, _seq4);
  for (let s = 0; s < 12; s++) _placed[s] = -1;
  for (let i = 0; i < 4; i++) _placed[_pos4[i]] = _seq4[i] + 8;
  let r = 0;
  for (let s = 0; s < 12; s++) if (_placed[s] < 0) _placed[s] = r++;
  for (let s = 0; s < 12; s++) ep[s] = _placed[s];
}

/** Corners 0..5 among the 8 corner slots: comb times 720 plus their order. */
function urfGet(cp: number[]): number {
  let n = 0;
  for (let s = 0; s < 8; s++) {
    if (cp[s] <= 5) {
      _pos6[n] = s;
      _seq6[n] = cp[s];
      n++;
    }
  }
  return combRank(_pos6, 8, false) * 720 + permRank(_seq6);
}
function urfSet(cp: number[], v: number): void {
  const comb = (v / 720) | 0;
  const perm = v % 720;
  combUnrank(comb, 8, 6, false, _pos6);
  permUnrank(perm, 6, _seq6);
  for (let s = 0; s < 8; s++) _placed[s] = -1;
  for (let i = 0; i < 6; i++) _placed[_pos6[i]] = _seq6[i];
  let r = 6;
  for (let s = 0; s < 8; s++) if (_placed[s] < 0) _placed[s] = r++;
  for (let s = 0; s < 8; s++) cp[s] = _placed[s];
}

/** Edges 0..5 among the 12 edge slots: comb times 720 plus their order. */
function urdfGet(ep: number[]): number {
  let n = 0;
  for (let s = 0; s < 12; s++) {
    if (ep[s] <= 5) {
      _pos6[n] = s;
      _seq6[n] = ep[s];
      n++;
    }
  }
  return combRank(_pos6, 12, false) * 720 + permRank(_seq6);
}
function urdfSet(ep: number[], v: number): void {
  const comb = (v / 720) | 0;
  const perm = v % 720;
  combUnrank(comb, 12, 6, false, _pos6);
  permUnrank(perm, 6, _seq6);
  for (let s = 0; s < 12; s++) _placed[s] = -1;
  for (let i = 0; i < 6; i++) _placed[_pos6[i]] = _seq6[i];
  let r = 6;
  for (let s = 0; s < 12; s++) if (_placed[s] < 0) _placed[s] = r++;
  for (let s = 0; s < 12; s++) ep[s] = _placed[s];
}

function cornerParity(cp: number[]): number {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------------- tables
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 11880;
const N_SLICE_POS = 495;
const N_URF = 20160;
const N_URDF = 20160;

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IS_P2 = new Uint8Array(18);
for (const m of MOVES2) IS_P2[m] = 1;

/** Moves allowed after a move of face `last` (6 = none): never the same face
 * twice running, and two opposite faces only in the order U D, R L, F B. */
const NEXT1: Int8Array[] = [];
const NEXT2: Int8Array[] = [];
for (let last = 0; last < 7; last++) {
  const l1: number[] = [];
  const l2: number[] = [];
  for (let f = 0; f < 6; f++) {
    if (last !== 6 && (f === last || f === last - 3)) continue;
    for (let p = 0; p < 3; p++) l1.push(f * 3 + p);
  }
  for (const m of MOVES2) {
    const f = (m / 3) | 0;
    if (last !== 6 && (f === last || f === last - 3)) continue;
    l2.push(m);
  }
  NEXT1.push(Int8Array.from(l1));
  NEXT2.push(Int8Array.from(l2));
}

let TWIST_MOVE: Int32Array;
let FLIP_MOVE: Int32Array;
let SLICE_MOVE: Int32Array;
let SLICE_POS_MOVE: Int32Array;
let URF_MOVE: Int32Array;
let URDF_MOVE: Int32Array;
/** (slice permutation, corner parity) move table, 48 entries of 18 moves. */
let SLICE_PAR_MOVE: Int32Array;
/** Pruning tables: exact depths to the solved coordinate pair. */
let PRUNE_SLICE_FLIP: Uint8Array;
let PRUNE_SLICE_TWIST: Uint8Array;
let PRUNE_FLIP_TWIST: Uint8Array;
let PRUNE_SLICE_URF: Uint8Array;
let PRUNE_SLICE_URDF: Uint8Array;

/** A coordinate's move table: entry [i * 18 + m] is the coordinate after move m. */
function buildMoveTable(
  size: number,
  setFn: (c: CubeState, i: number) => void,
  getFn: (c: CubeState) => number,
): Int32Array {
  const t = new Int32Array(size * 18);
  const c = solvedCube();
  for (let i = 0; i < size; i++) {
    c.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    c.co = [0, 0, 0, 0, 0, 0, 0, 0];
    c.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    c.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    setFn(c, i);
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) {
        applyFace(c, f);
        t[i * 18 + f * 3 + p] = getFn(c);
      }
      applyFace(c, f); // fourth turn restores the cube
    }
  }
  return t;
}

/**
 * A pruning table over a pair of coordinates: entry [a * bSize + b] is the
 * smallest number of moves (from `moves`) that takes (a, b) to (0, 0), found by
 * breadth-first search from the solved pair.
 */
function buildPrune(
  aSize: number,
  bSize: number,
  moves: number[],
  aMove: Int32Array,
  bMove: Int32Array,
): Uint8Array {
  const size = aSize * bSize;
  const t = new Uint8Array(size).fill(255);
  t[0] = 0;
  const q = new Int32Array(size);
  let qh = 0;
  let qt = 0;
  let done = 1;
  q[qt++] = 0;
  while (qh < qt) {
    const i = q[qh++];
    const d = t[i] + 1;
    const a = (i / bSize) | 0;
    const b = i % bSize;
    const ab = a * 18;
    const bb = b * 18;
    for (let k = 0; k < moves.length; k++) {
      const m = moves[k];
      const j = aMove[ab + m] * bSize + bMove[bb + m];
      if (t[j] === 255) {
        t[j] = d;
        q[qt++] = j;
        if (++done === size) return t;
      }
    }
  }
  if (done !== size) throw new Error('pruning table left ' + (size - done) + ' entries unreached');
  return t;
}

function buildTables(): void {
  TWIST_MOVE = buildMoveTable(N_TWIST, (c, i) => twistSet(c.co, i), (c) => twistGet(c.co));
  FLIP_MOVE = buildMoveTable(N_FLIP, (c, i) => flipSet(c.eo, i), (c) => flipGet(c.eo));
  SLICE_MOVE = buildMoveTable(N_SLICE, (c, i) => sliceSet(c.ep, i), (c) => sliceGet(c.ep));
  URF_MOVE = buildMoveTable(N_URF, (c, i) => urfSet(c.cp, i), (c) => urfGet(c.cp));
  URDF_MOVE = buildMoveTable(N_URDF, (c, i) => urdfSet(c.ep, i), (c) => urdfGet(c.ep));
  // The slice position alone moves without the slice permutation.
  SLICE_POS_MOVE = new Int32Array(N_SLICE_POS * 18);
  for (let s = 0; s < N_SLICE_POS; s++) {
    for (let m = 0; m < 18; m++) SLICE_POS_MOVE[s * 18 + m] = (SLICE_MOVE[s * 24 * 18 + m] / 24) | 0;
  }
  // (slice permutation, corner parity): a quarter turn flips the corner parity,
  // a half turn leaves it.
  SLICE_PAR_MOVE = new Int32Array(48 * 18);
  for (let b = 0; b < 48; b++) {
    const sp = (b / 2) | 0;
    const pa = b % 2;
    for (let m = 0; m < 18; m++) {
      const ns = SLICE_MOVE[sp * 18 + m] % 24;
      const np = pa ^ (m % 3 === 1 ? 0 : 1);
      SLICE_PAR_MOVE[b * 18 + m] = ns * 2 + np;
    }
  }
  const ALL18 = Array.from({ length: 18 }, (_, m) => m);
  PRUNE_SLICE_FLIP = buildPrune(N_FLIP, N_SLICE_POS, ALL18, FLIP_MOVE, SLICE_POS_MOVE);
  PRUNE_SLICE_TWIST = buildPrune(N_TWIST, N_SLICE_POS, ALL18, TWIST_MOVE, SLICE_POS_MOVE);
  // The third pairwise phase-1 table: the exact distance to fix flip and twist
  // together, ignoring the slice. All three together bound phase 1 tightly.
  PRUNE_FLIP_TWIST = buildPrune(N_FLIP, N_TWIST, ALL18, FLIP_MOVE, TWIST_MOVE);
  PRUNE_SLICE_URF = buildPrune(N_URF, 48, MOVES2, URF_MOVE, SLICE_PAR_MOVE);
  PRUNE_SLICE_URDF = buildPrune(N_URDF, 48, MOVES2, URDF_MOVE, SLICE_PAR_MOVE);
}

// ---------------------------------------------------------------------- search
type SolveResult = {
  moves: number[] | null;
  nodes: number;
  p1nodes: number;
  p2nodes: number;
  p2calls: number;
};

/**
 * The shortest solution of `cube` the search finds within `budget` nodes:
 * phase 1 by iterative deepening into the subgroup <U, D, R2, F2, L2, B2>,
 * then for each phase-1 solution phase 2 inside the moves left. It keeps
 * searching after its first solution for shorter ones until the budget is
 * spent. With `firstOnly` it stops at the first solution (an emergency path).
 * Node counts, never the clock, decide when it stops.
 */
function solveCube(cube: CubeState, budget: number, maxLen = 22, firstOnly = false): SolveResult {
  const flip0 = flipGet(cube.eo);
  const twist0 = twistGet(cube.co);
  const slice0 = (sliceGet(cube.ep) / 24) | 0;

  const path = new Int8Array(48);
  let best: number[] | null = null;
  let bestLen = maxLen + 1;
  let spent = 0;
  let stop = false;
  let p1nodes = 0;
  let p2nodes = 0;
  let p2calls = 0;
  const replay = solvedCube();

  const FLIP = FLIP_MOVE;
  const TWIST = TWIST_MOVE;
  const SLICE = SLICE_POS_MOVE;
  const URF = URF_MOVE;
  const URDF = URDF_MOVE;
  const SL = SLICE_MOVE;
  const PF = PRUNE_SLICE_FLIP;
  const PT = PRUNE_SLICE_TWIST;
  const PFT = PRUNE_FLIP_TWIST;
  const PC = PRUNE_SLICE_URF;
  const PE = PRUNE_SLICE_URDF;

  // The third table is consulted only when the first two do not already prune:
  // most nodes are cut by them, so the extra lookup is paid only where it can
  // still change the answer.
  function dist1(flip: number, twist: number, slice: number, togo: number): number {
    const a = PF[flip * 495 + slice];
    if (a > togo) return a;
    const b = PT[twist * 495 + slice];
    if (b > togo) return b;
    const c = PFT[flip * 2187 + twist];
    let m = a > b ? a : b;
    return c > m ? c : m;
  }
  // In phase 2 the slice coordinate is below 24 (its position part is solved),
  // so it doubles as the slice permutation.
  function dist2(urdf: number, urf: number, frtobr: number, parity: number): number {
    const a = PE[(urdf * 24 + frtobr) * 2 + parity];
    const b = PC[(urf * 24 + frtobr) * 2 + parity];
    return a > b ? a : b;
  }

  function phase2(
    depth: number,
    togo: number,
    urdf: number,
    urf: number,
    frtobr: number,
    parity: number,
    last: number,
  ): boolean {
    if (++spent > budget) {
      stop = true;
      return false;
    }
    p2nodes++;
    if (togo === 0) return urdf === 0 && urf === 0 && frtobr === 0 && parity === 0;
    if (dist2(urdf, urf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          URDF[urdf * 18 + m],
          URF[urf * 18 + m],
          SL[frtobr * 18 + m],
          parity ^ (m % 3 === 1 ? 0 : 1),
          (m / 3) | 0,
        )
      ) {
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1: number): void {
    p2calls++;
    // Replay the phase-1 prefix on the scrambled cube to read the phase-2
    // coordinates (the search itself tracks only the phase-1 ones). Only the
    // permutations matter for those coordinates, so the replay skips orientation.
    for (let i = 0; i < 8; i++) replay.cp[i] = cube.cp[i];
    for (let i = 0; i < 12; i++) replay.ep[i] = cube.ep[i];
    for (let i = 0; i < d1; i++) applyMovePerm(replay, path[i]);
    const urf = urfGet(replay.cp);
    const urdf = urdfGet(replay.ep);
    const frtobr = sliceGet(replay.ep);
    const parity = cornerParity(replay.cp);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    if (DEBUG && frtobr >= 24) throw new Error('phase-1 state is not in the subgroup');
    const d2min = dist2(urdf, urf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urdf, urf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (firstOnly) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth: number, togo: number, flip: number, twist: number, slice: number, last: number): void {
    if (++spent > budget) {
      stop = true;
      return;
    }
    p1nodes++;
    if (togo === 0) {
      // A phase-1 solution that ends in a phase-2 move is skipped: the same
      // solution is reachable from the shorter prefix, with that move first
      // in phase 2, so running phase 2 here would only repeat work.
      if (flip === 0 && twist === 0 && slice === 0 && (depth === 0 || !IS_P2[path[depth - 1]])) {
        startPhase2(depth);
      }
      return;
    }
    if (dist1(flip, twist, slice, togo) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(
        depth + 1,
        togo - 1,
        FLIP[flip * 18 + m],
        TWIST[twist * 18 + m],
        SLICE[slice * 18 + m],
        (m / 3) | 0,
      );
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return {
    moves: best,
    nodes: Math.min(spent, budget),
    p1nodes,
    p2nodes,
    p2calls,
  };
}

// ---------------------------------------------------------------------- driver
const PER_CUBE = 90000000;
const GLOBAL_BUDGET = 900000000;
const RESERVE = 3000000;
const MAX_LEN = 22;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildTables();
if (DEBUG) console.error('tables built');

const ids = readdirSync(I).sort().filter((id) => /^i[0-9]{3}$/.test(id));
let globalLeft = GLOBAL_BUDGET;
for (let i = 0; i < ids.length; i++) {
  const id = ids[i];
  const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(id + '/cube.txt names no cube');
  const left = ids.length - i;
  let budget = Math.min(PER_CUBE, globalLeft - RESERVE * (left - 1));
  if (budget < 1) budget = 1;
  let r = solveCube(cube, budget, MAX_LEN);
  globalLeft -= r.nodes;
  if (r.moves === null) {
    // Emergency path: any valid solution beats none. (Not expected to happen:
    // a first solution appears within the first million nodes.)
    if (DEBUG) console.error(id + ': main search found nothing, emergency first-solution search');
    r = solveCube(cube, 20000000, 24, true);
    globalLeft -= r.nodes;
  }
  const moves = r.moves ?? [];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  if (DEBUG) {
    console.error(
      `${id}: ${moves.length} moves, nodes ${r.nodes} (p1 ${r.p1nodes}, p2 ${r.p2nodes}, p2calls ${r.p2calls}), budget ${budget}, global left ${globalLeft}`,
    );
  }
}

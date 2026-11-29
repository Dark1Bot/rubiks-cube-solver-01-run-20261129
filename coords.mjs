// Kociemba coordinates and tables for the two-phase solver, written for this
// entry. The solver never moves a cube directly: it moves small integer
// coordinates through precomputed tables, and prunes its search with distances
// those tables give.
//
// Coordinates of a cube (each 0 at the solved cube):
//   twist    corner orientation, 3^7 = 2187
//   flip     edge orientation, 2^11 = 2048
//   frtobr   where the four slice edges (FR FL BL BR) sit and in what order:
//            495 ways to choose their slots x 24 orders = 11880. The slot
//            choice is counted from the B end, so the subgroup state (slice
//            edges in slice slots) has choice 0 and the order alone varies.
//   urftodlf corner permutation of URF..DLF: 20160
//   urtodf   edge permutation of UR..DF: 20160
//   urtoul   edge permutation of UR UF UL: 1320
//   ubtodf   edge permutation of UB DR DF: 1320
//   parity   corner permutation parity, 0 or 1
// Phase 1 drives twist, flip and the slice choice (frtobr / 24) to 0, which
// lands the cube in the subgroup <U, D, R2, L2, F2, B2>. Phase 2 drives
// urftodlf, urtodf, the slice order (frtobr % 24) and parity to 0 with the
// subgroup's ten moves. Pruning tables hold exact distances for pairs of
// coordinates, built once by breadth-first search from 0.

import { PERM_C, ORI_C, PERM_E, ORI_E } from './cube.mjs';

const Cnk = (n, k) => {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) s = (s * (n - i)) / (i + 1);
  return s;
};
const fact = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};

// ---------------------------------------------------------------------------
// Permutation coordinates.
//
// A coordinate tracks a subset S of pieces (corners or edges) among n slots.
// Its value is a * k! + b, where a ranks the choice of slots holding S (in
// colex order, counted from the far end when `fromEnd`) and b is the Lehmer
// code of the order S appears in. `get` reads it from a permutation array,
// `set` writes it (other slots get -1). Both directions are exact inverses;
// the dev test checks every value round-trips.

function permCodec(n, start, end, fromEnd) {
  const k = end - start + 1;
  const fk = fact(k);
  const size = Cnk(n, k) * fk;
  const get = (perm) => {
    let a = 0;
    let x = 0;
    const ord = new Array(k);
    if (!fromEnd) {
      for (let j = 0; j < n; j++) {
        const p = perm[j];
        if (p >= start && p <= end) {
          a += Cnk(j, x + 1);
          ord[x] = p;
          x++;
        }
      }
    } else {
      // Scan from the B end for the slot choice, but keep the order in
      // ascending slot order, so the solved cube reads 0 (the piece at the
      // smallest slot first). Filling ord from the back does that.
      for (let j = n - 1; j >= 0; j--) {
        const p = perm[j];
        if (p >= start && p <= end) {
          a += Cnk(n - 1 - j, x + 1);
          ord[k - 1 - x] = p;
          x++;
        }
      }
    }
    let b = 0;
    const rem = [];
    for (let v = start; v <= end; v++) rem.push(v);
    for (let i = 0; i < k; i++) {
      const at = rem.indexOf(ord[i]);
      b = b * (k - i) + at;
      rem.splice(at, 1);
    }
    return a * fk + b;
  };
  const set = (perm, index) => {
    let b = index % fk;
    let a = (index / fk) | 0;
    // Unrank the slot choice: the largest p with C(p, i+1) <= a, i from k-1 down.
    const choice = new Array(k);
    for (let i = k - 1; i >= 0; i--) {
      let p = i;
      while (Cnk(p + 1, i + 1) <= a) p++;
      choice[i] = p;
      a -= Cnk(p, i + 1);
    }
    // Decode the Lehmer code into the order the pieces appear in.
    const rem = [];
    for (let v = start; v <= end; v++) rem.push(v);
    const ord = new Array(k);
    for (let i = 0; i < k; i++) {
      const f = fact(k - 1 - i);
      const d = (b / f) | 0;
      ord[i] = rem[d];
      rem.splice(d, 1);
      b %= f;
    }
    for (let j = 0; j < n; j++) perm[j] = -1;
    for (let i = 0; i < k; i++) {
      // ord is in ascending slot order. The slot choice is counted from the
      // far end, so choice[i] (ascending) is the far-end distance of the
      // (k-1-i)-th smallest slot: the i-th piece from the far end sits at the
      // (k-1-i)-th smallest slot.
      const slot = fromEnd ? n - 1 - choice[i] : choice[i];
      perm[slot] = fromEnd ? ord[k - 1 - i] : ord[i];
    }
    return perm;
  };
  return { get, set, size, k };
}

// ---------------------------------------------------------------------------
// Orientation coordinates. twist reads the first seven corners base 3,
// flip the first eleven edges base 2; the last one's orientation follows
// from the sum (corners mod 3, edges mod 2).

const twistOf = (co) => {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
};
const twistTo = (co, v) => {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = v % 3;
    sum += co[i];
    v = (v / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
};
const flipOf = (eo) => {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
};
const flipTo = (eo, v) => {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = v % 2;
    sum += eo[i];
    v = (v / 2) | 0;
  }
  eo[11] = (2 - (sum % 2)) % 2;
  return eo;
};

/** Corner permutation parity of a cube (0 even, 1 odd). */
export const cornerParity = (cp) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
};

/** All coordinates of a cube, as a plain object. */
export function coordsOf(cube) {
  return {
    twist: twistOf(cube.co),
    flip: flipOf(cube.eo),
    frtobr: FRTOBR.get(cube.ep),
    urftodlf: URFtoDLF.get(cube.cp),
    urtodf: URtoDF.get(cube.ep),
    urtoul: URtoUL.get(cube.ep),
    ubtodf: UBtoDF.get(cube.ep),
    parity: cornerParity(cube.cp),
  };
}

const FRTOBR = permCodec(12, 8, 11, true);
const URFtoDLF = permCodec(8, 0, 5, false);
const URtoDF = permCodec(12, 0, 5, false);
const URtoUL = permCodec(12, 0, 2, false);
const UBtoDF = permCodec(12, 3, 5, false);

export const N_TWIST = 2187;
export const N_FLIP = 2048;
export const N_FRTOBR = 11880;
export const N_SLICE = 495; // slot choices for the four slice edges
export const N_SLICE2 = 24; // orders of the four slice edges
export const N_URFTODLF = 20160;
export const N_URTODF = 20160;
export const N_URTOUL = 1320;
export const N_UBTODF = 1320;

// ---------------------------------------------------------------------------
// Move tables: table[i * 18 + m] is a coordinate's value after move m.
// Built by decoding the coordinate, applying the face turn to the decoded
// pieces, and encoding again; a move's effect on one coordinate never
// depends on the others, so the untouched pieces stay at identity.

function applyFaceToOri(ori, perm, delta, mod, face, times) {
  const out = ori.slice();
  for (let t = 0; t < times; t++) {
    const cur = out.slice();
    for (let s = 0; s < out.length; s++) out[s] = (cur[perm[face][s]] + delta[face][s]) % mod;
  }
  return out;
}
function applyFaceToPerm(perm, facePerm, face, times) {
  const out = perm.slice();
  for (let t = 0; t < times; t++) {
    const cur = out.slice();
    for (let s = 0; s < out.length; s++) out[s] = cur[facePerm[face][s]];
  }
  return out;
}

function buildMoveTables() {
  const T = {};
  // twist: decode, turn, encode.
  T.twist = new Int32Array(N_TWIST * 18);
  {
    const co = new Array(8);
    for (let i = 0; i < N_TWIST; i++) {
      twistTo(co, i);
      for (let f = 0; f < 6; f++) {
        let cur = co;
        for (let p = 0; p < 3; p++) {
          cur = applyFaceToOri(cur, PERM_C, ORI_C, 3, f, 1);
          T.twist[i * 18 + f * 3 + p] = twistOf(cur);
        }
      }
    }
  }
  // flip
  T.flip = new Int32Array(N_FLIP * 18);
  {
    const eo = new Array(12);
    for (let i = 0; i < N_FLIP; i++) {
      flipTo(eo, i);
      for (let f = 0; f < 6; f++) {
        let cur = eo;
        for (let p = 0; p < 3; p++) {
          cur = applyFaceToOri(cur, PERM_E, ORI_E, 2, f, 1);
          T.flip[i * 18 + f * 3 + p] = flipOf(cur);
        }
      }
    }
  }
  // NOTE: corner coordinates permute with PERM_C, edge coordinates with PERM_E.
  const buildPermC = (codec, size) => {
    const table = new Int32Array(size * 18);
    const perm = new Array(8);
    for (let i = 0; i < size; i++) {
      codec.set(perm, i);
      for (let f = 0; f < 6; f++) {
        let cur = perm;
        for (let p = 0; p < 3; p++) {
          cur = applyFaceToPerm(cur, PERM_C, f, 1);
          table[i * 18 + f * 3 + p] = codec.get(cur);
        }
      }
    }
    return table;
  };
  const buildPermE = (codec, size) => {
    const table = new Int32Array(size * 18);
    const perm = new Array(12);
    for (let i = 0; i < size; i++) {
      codec.set(perm, i);
      for (let f = 0; f < 6; f++) {
        let cur = perm;
        for (let p = 0; p < 3; p++) {
          cur = applyFaceToPerm(cur, PERM_E, f, 1);
          table[i * 18 + f * 3 + p] = codec.get(cur);
        }
      }
    }
    return table;
  };
  T.urftodlf = buildPermC(URFtoDLF, N_URFTODLF);
  T.frtobr = buildPermE(FRTOBR, N_FRTOBR);
  T.urtodf = buildPermE(URtoDF, N_URTODF);
  T.urtoul = buildPermE(URtoUL, N_URTOUL);
  T.ubtodf = buildPermE(UBtoDF, N_UBTODF);
  return T;
}

// ---------------------------------------------------------------------------
// Pruning tables: exact distances from 0, by breadth-first search with a
// queue (each state is visited once). `next` maps (state, move) to the next
// state; states the search never reaches stay 255 (none here).

function bfsPruning(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  table[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur] + 1;
    for (let k = 0; k < moves.length; k++) {
      const j = next(cur, moves[k]);
      if (table[j] === 255) {
        table[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
export const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
export const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** The moves allowed after a move of face f (no face twice running, opposite
 * faces only in the order U D, R L, F B). Index 6 means "no previous move". */
export const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) out.push(face * 3 + p);
    }
  }
  return Int8Array.from(out);
});
export const NEXT2 = Array.from({ length: 7 }, (_, last) =>
  Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))),
);

/** A quarter turn flips corner parity; a half turn does not. */
export const parityAfter = (parity, m) => (m % 3 === 1 ? parity : parity ^ 1);

let T = null;

/** Build every table once. Returns the tables. */
export function initTables() {
  if (T !== null) return T;
  const t = buildMoveTables();
  const all18 = Array.from({ length: 18 }, (_, m) => m);
  // Phase 1: (flip, slice) and (twist, slice); slice is frtobr / 24.
  t.sliceFlip = bfsPruning(N_SLICE * N_FLIP, all18, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return t.flip[flip * 18 + m] * N_SLICE + ((t.frtobr[slice * 24 * 18 + m] / 24) | 0);
  });
  t.sliceTwist = bfsPruning(N_SLICE * N_TWIST, all18, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return t.twist[twist * 18 + m] * N_SLICE + ((t.frtobr[slice * 24 * 18 + m] / 24) | 0);
  });
  // Phase 2: (coord, slice order, parity) over the subgroup's ten moves.
  // In the subgroup the slice choice is 0, so the frtobr coordinate is its
  // order alone (0..23) and its move table row is that order itself.
  t.sliceUrf = bfsPruning(N_SLICE2 * N_URFTODLF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (t.urftodlf[c * 18 + m] * N_SLICE2 + t.frtobr[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  t.sliceUrd = bfsPruning(N_SLICE2 * N_URTODF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (t.urtodf[c * 18 + m] * N_SLICE2 + t.frtobr[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  // Merge: the URtoDF index from the URtoUL and UBtoDF indices (both only
  // ever range over the 336 subgroup values here). Compose the two partial
  // edge permutations and read the combined coordinate.
  t.merge = new Int32Array(336 * 336);
  {
    const a = new Array(12);
    const b = new Array(12);
    for (let x = 0; x < 336; x++) {
      for (let y = 0; y < 336; y++) {
        URtoUL.set(a, x);
        UBtoDF.set(b, y);
        let bad = false;
        for (let s = 0; s < 12; s++) {
          if (a[s] !== -1) {
            if (b[s] !== -1) {
              bad = true;
              break;
            }
            b[s] = a[s];
          }
        }
        t.merge[x * 336 + y] = bad ? -1 : URtoDF.get(b);
      }
    }
  }
  T = t;
  return T;
}

/** Phase 1 distance: how many moves at least to reach the subgroup. */
export function dist1(t, flip, twist, slice) {
  const a = t.sliceFlip[N_SLICE * flip + slice];
  const b = t.sliceTwist[N_SLICE * twist + slice];
  return a > b ? a : b;
}

/** Phase 2 distance: how many subgroup moves at least to solve from here. */
export function dist2(t, urtodf, urftodlf, sliceOrder, parity) {
  const a = t.sliceUrd[(N_SLICE2 * urtodf + sliceOrder) * 2 + parity];
  const b = t.sliceUrf[(N_SLICE2 * urftodlf + sliceOrder) * 2 + parity];
  return a > b ? a : b;
}

// Two-phase search for the shortest solution, written for this entry.
//
// The search works on the coordinates of coords.mjs, never on a cube. It
// counts search nodes, never the clock, so two runs on the same cube give the
// same answer: the node budget, not the wall, decides when it stops.
//
// Strategy, per cube:
//   1. Find any solution (phase 1 by increasing depth to the subgroup, then
//      phase 2 inside it, first one found, at most 22 moves). This is the
//      fallback every cube is guaranteed to answer with.
//   2. Improve it: for T one below the best length, then two below, and so
//      on, run a targeted search for a solution of at most T moves, each
//      attempt bounded by nodes. The first T that fails within its bound
//      ends the improvement; the best solution so far is the answer.
//
// A targeted search for total T tries phase-1 depths d1 in an order centred
// on the first solution's phase-1 depth (good solutions keep a similar
// split), with phase 2 allowed up to 14 moves. The node cap for the attempt
// is split across the d1 values, so no single depth can starve the rest.

import {
  initTables,
  coordsOf,
  dist1,
  dist2,
  MOVES2,
  IN_MOVES2,
  NEXT1,
  NEXT2,
  parityAfter,
  N_SLICE2,
} from './coords.mjs';

const MAX_LEN = 22;

/** Phase-1 depths to try for a target total T, nearest `centre` first. */
function d1Order(T, centre) {
  const lo = Math.max(0, T - 14);
  const hi = Math.min(T, 13);
  const c = Math.min(hi, Math.max(lo, centre));
  const out = [];
  for (let r = 0; r <= hi - lo; r++) {
    if (c + r <= hi) out.push(c + r);
    if (r > 0 && c - r >= lo) out.push(c - r);
  }
  return out;
}

export function solveCube(cube, budget) {
  const t = initTables();
  const start = coordsOf(cube);
  if (start.twist === 0 && start.flip === 0 && start.frtobr === 0 && start.urftodlf === 0 && start.urtodf === 0) {
    return { moves: [], nodes: 0 };
  }
  const ctx = { t, spent: 0, stop: false, nodes: budget, path: new Int8Array(64), limit: budget };
  const first = firstSolution(ctx, start);
  if (first === null) return null;
  let best = first;
  // Improve one move at a time, while the budget lasts. (A short first
  // solution can still be far from optimal — a single-move cube's first
  // answer takes a detour around the move restrictions — so keep going
  // until the answer is one move, not just until it is under par.)
  let remaining = budget - ctx.spent;
  while (best.length > 1 && remaining > 0) {
    const target = best.length - 1;
    const cap = Math.min(remaining, Math.max(500000, (remaining / 2) | 0));
    const before = ctx.spent;
    const found = targeted(ctx, start, target, cap, ctx.foundD1);
    remaining -= ctx.spent - before;
    if (found === null) break;
    best = found;
  }
  return { moves: best, nodes: ctx.spent };
}

// ---------------------------------------------------------------------------
// First solution: phase 1 by increasing depth, phase 2 from its smallest
// depth upward, stopping at the first solution of at most MAX_LEN moves.

export function firstSolution(ctx, s) {
  const { t } = ctx;
  const flip0 = s.flip;
  const twist0 = s.twist;
  const slice0 = (s.frtobr / N_SLICE2) | 0; // slice choice is frtobr / 24
  const parity0 = s.parity;
  const urftodlf0 = s.urftodlf;
  const urtoul0 = s.urtoul;
  const ubtodf0 = s.ubtodf;
  const frtobr0 = s.frtobr;
  const path = ctx.path;

  const d2of = (urtodf, urftodlf, frtobr, parity) => dist2(t, urtodf, urftodlf, frtobr, parity);

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++ctx.spent > ctx.nodes) {
      ctx.stop = true;
      return false;
    }
    if (togo === 0) return d2of(urtodf, urftodlf, frtobr, parity) === 0;
    if (d2of(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          t.urtodf[urtodf * 18 + m],
          t.urftodlf[urftodlf * 18 + m],
          t.frtobr[frtobr * 18 + m],
          parityAfter(parity, m),
          (m / 3) | 0,
        )
      ) {
        return true;
      }
      if (ctx.stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = t.urftodlf[urftodlf * 18 + m];
      frtobr = t.frtobr[frtobr * 18 + m];
      parity = parityAfter(parity, m);
      urtoul = t.urtoul[urtoul * 18 + m];
      ubtodf = t.ubtodf[ubtodf * 18 + m];
    }
    const urtodf = t.merge[urtoul * 336 + ubtodf];
    if (urtodf < 0) return false;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = d2of(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 <= MAX_LEN; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        ctx.foundLen = d1 + d2;
        ctx.foundD1 = d1;
        return true;
      }
      if (ctx.stop) return false;
    }
    return false;
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++ctx.spent > ctx.nodes) {
      ctx.stop = true;
      return false;
    }
    if (togo === 0) {
      if (dist1(t, flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) {
        return startPhase2(depth);
      }
      return false;
    }
    if (dist1(t, flip, twist, slice) > togo) return false;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (
        phase1(
          depth + 1,
          togo - 1,
          t.flip[flip * 18 + m],
          t.twist[twist * 18 + m],
          (t.frtobr[slice * 24 * 18 + m] / 24) | 0,
          (m / 3) | 0,
        )
      ) {
        return true;
      }
      if (ctx.stop) return false;
    }
    return false;
  }

  for (let d1 = 0; d1 <= MAX_LEN; d1++) {
    ctx.stop = false;
    if (phase1(0, d1, flip0, twist0, slice0, 6)) {
      return Array.from(path.subarray(0, ctx.foundLen));
    }
    if (ctx.spent > ctx.nodes) return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Targeted search: a solution of at most `target` moves, or null when the
// node cap runs out. The cap is split across the phase-1 depths, so each
// depth gets its share and a single deep depth cannot starve the rest.

export function targeted(ctx, s, target, cap, centre) {
  const { t } = ctx;
  const flip0 = s.flip;
  const twist0 = s.twist;
  const slice0 = (s.frtobr / N_SLICE2) | 0; // slice choice is frtobr / 24
  const parity0 = s.parity;
  const urftodlf0 = s.urftodlf;
  const urtoul0 = s.urtoul;
  const ubtodf0 = s.ubtodf;
  const frtobr0 = s.frtobr;
  const path = ctx.path;
  const overall = ctx.spent + cap;
  let foundLen = -1;

  const d2of = (urtodf, urftodlf, frtobr, parity) => dist2(t, urtodf, urftodlf, frtobr, parity);

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++ctx.spent > ctx.limit) {
      ctx.stop = true;
      return false;
    }
    if (d2of(urtodf, urftodlf, frtobr, parity) === 0) {
      foundLen = depth;
      return true;
    }
    if (togo === 0) return false;
    if (d2of(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          t.urtodf[urtodf * 18 + m],
          t.urftodlf[urftodlf * 18 + m],
          t.frtobr[frtobr * 18 + m],
          parityAfter(parity, m),
          (m / 3) | 0,
        )
      ) {
        return true;
      }
      if (ctx.stop) return false;
    }
    return false;
  }

  function phase1(depth, togo, flip, twist, slice, last, d2) {
    if (++ctx.spent > ctx.limit) {
      ctx.stop = true;
      return false;
    }
    if (togo === 0) {
      if (dist1(t, flip, twist, slice) !== 0) return false;
      if (depth > 0 && IN_MOVES2[path[depth - 1]]) return false;
      let urftodlf = urftodlf0;
      let frtobr = frtobr0;
      let parity = parity0;
      let urtoul = urtoul0;
      let ubtodf = ubtodf0;
      for (let i = 0; i < depth; i++) {
        const m = path[i];
        urftodlf = t.urftodlf[urftodlf * 18 + m];
        frtobr = t.frtobr[frtobr * 18 + m];
        parity = parityAfter(parity, m);
        urtoul = t.urtoul[urtoul * 18 + m];
        ubtodf = t.ubtodf[ubtodf * 18 + m];
      }
      const urtodf = t.merge[urtoul * 336 + ubtodf];
      if (urtodf < 0) return false;
      if (d2of(urtodf, urftodlf, frtobr, parity) > d2) return false;
      const lastFace = depth === 0 ? 6 : (path[depth - 1] / 3) | 0;
      return phase2(depth, d2, urtodf, urftodlf, frtobr, parity, lastFace);
    }
    if (dist1(t, flip, twist, slice) > togo) return false;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (
        phase1(
          depth + 1,
          togo - 1,
          t.flip[flip * 18 + m],
          t.twist[twist * 18 + m],
          (t.frtobr[slice * 24 * 18 + m] / 24) | 0,
          (m / 3) | 0,
          d2,
        )
      ) {
        return true;
      }
      if (ctx.stop) return false;
    }
    return false;
  }

  const order = d1Order(target, centre === undefined ? Math.min(12, Math.max(8, target - 9)) : centre);
  for (let oi = 0; oi < order.length; oi++) {
    const d1 = order[oi];
    const d2 = target - d1;
    if (d2 < 0) continue;
    ctx.limit = overall;
    ctx.stop = false;
    foundLen = -1;
    if (phase1(0, d1, flip0, twist0, slice0, 6, d2)) {
      return Array.from(path.subarray(0, foundLen));
    }
    if (ctx.spent >= overall) return null;
  }
  return null;
}

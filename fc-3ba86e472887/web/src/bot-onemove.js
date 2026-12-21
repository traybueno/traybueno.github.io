/**
 * The bots for One Move (src/rules-onemove.js, 10 Dec 2026). A turn there is one move (a cast Chain or a Knight pair is one move with a few choices
 * inside it), so a bot searches whole moves: every way to finish its own move, then the other player's best answer, and so on (`depth`).
 *
 * It plays with what a player can see: before it searches, the cards it can't see (the other hand, both piles) are dealt again at random from the
 * cards that could be there, so it never reads the other hand. The profiles are the same three names as everywhere:
 *   Squire  its own move only (depth 1), noisy, and now and then a lesser move;
 *   Knight  its move and the best answer (depth 2);
 *   Warlock its move, the answer and its next move (depth 3, the answers and next moves cut to the best few), over two deals.
 */
import { legalMoves, apply, isGuarded, isBound, hasPortal } from '../../src/index.js?v=47f5dd9';

/** What a card in play is worth, ready. Spent, it is worth less: it can't be used until a Rest, and one hit defeats it. */
const VAL = { knight: 4, summoned: 4, maniac: 3.5, jailer: 4, guardian: 3, angel: 3.5, lantern: 4, warlock: 5, portal: 4.5, resolve: 4.5 };
/** What a spell in the Chain is worth, when a Warlock can cast it. */
const SPELL = { fireball: 2, shadow: 2, encore: 1.6, behind: 1.4, shift: 1.8, kiss: 1.4, rally: 1.2, summoned: 2.6, finders: 1.6 };
/** Cards in hand count fully up to `HAND_FULL`, then little: a hand bigger than a player can play is not worth Resting for. */
const HAND = 1.2, HAND_FULL = 5, HAND_MORE = 0.3, WARLOCK_IN_HAND = 3, PILE = 0.1, DRY = 1, HEART_SPENT = 8, HEART_OPEN = 3, HEART_GUARD = 1.5, HELD = 1, WIN = 1e6;

function side(s, seat) {
  const P = s.players[seat], h = P.hearts[0];
  let v = 0;
  for (const c of P.field) {
    const base = VAL[c.key] ?? 3;
    v += !c.spent ? base : base * (isGuarded(s, c) ? 0.8 : 0.55);
    if (c.key === 'guardian' && c.guards === h.id) v += HEART_GUARD;
    if (isBound(s, c)) v -= HELD;
  }
  const w = P.field.find((c) => c.key === 'warlock'), casts = w ? (w.spent ? 1 : 1.3) : P.hand.some((c) => c.key === 'warlock') ? 0.7 : 0.4;
  for (const c of P.chain) v += (SPELL[c.key] ?? 1.5) * casts;
  const others = P.hand.filter((c) => c.key !== 'warlock').length;
  v += Math.min(others, HAND_FULL) * HAND + Math.max(0, others - HAND_FULL) * HAND_MORE + (P.hand.length > others ? WARLOCK_IN_HAND : 0);
  v += P.deck.length ? PILE * P.deck.length : -DRY;
  if (h.spent) { v -= HEART_SPENT; if (!isGuarded(s, h)) v -= HEART_OPEN; if (isBound(s, h)) v -= HELD * 2; }
  return v;
}
/**
 * Threats, so the search sees one move past its horizon: how many hits `seat` can put on the enemy Heart in one move, by attacking (a Knight pair is two)
 * or by casting a loaded Chain with a ready Warlock (Fireballs, Shadow Steps with an attacker, and Encores repeating either), against how many it takes
 * (two on a ready Heart, one on a spent one, one more for each Angel). The Heart must be reachable: unguarded, or a Warp Portal for attacks.
 */
const ATTACKERS = new Set(['knight', 'summoned', 'maniac', 'jailer']), KNIGHTS = new Set(['knight', 'summoned']);
function heartHits(s, seat) {
  const P = s.players[seat], F = s.players[1 - seat], h = F.hearts[0], open = !isGuarded(s, h), viaAttack = open || hasPortal(s, seat);
  const ready = P.field.filter((c) => ATTACKERS.has(c.key) && (!c.spent || c.key === 'maniac'));
  const knights = ready.filter((c) => KNIGHTS.has(c.key) && !c.spent).length;
  const attack = !viaAttack || !ready.length ? 0 : knights >= 2 ? 2 : 1;
  let chain = 0;
  if (P.field.some((c) => c.key === 'warlock' && !c.spent)) {
    const anyAttacker = P.field.some((c) => ATTACKERS.has(c.key)) || P.chain.some((c) => c.key === 'summoned');
    let last = 0;
    for (const c of P.chain) {
      const n = c.key === 'fireball' ? (open ? 1 : 0) : c.key === 'shadow' ? (viaAttack && anyAttacker ? 1 : 0) : c.key === 'encore' ? last : 0;
      chain += n; if (c.key !== 'encore') last = n;
    }
  }
  const need = (h.spent ? 1 : 2) + F.field.filter((c) => c.key === 'angel').length;
  return { most: Math.max(attack, chain), need };
}
const MATE_NOW = 60, MATE_LATER = 5;
/** How good the position is for `me` (`left`: plies of search still to come, so a sooner win counts more). */
export function evaluate(s, me, left = 0) {
  if (s.phase === 'over') return s.winner === null ? 0 : s.winner === me ? WIN + left : -WIN - left;
  let v = side(s, me) - side(s, 1 - me);
  if (s.phase === 'play') for (const seat of [me, 1 - me]) {
    const { most, need } = heartHits(s, seat), sign = seat === me ? 1 : -1;
    if (most >= need) v += sign * (s.turn === seat ? MATE_NOW : MATE_LATER);       // a threat: on its own turn the player wins; otherwise the other must answer it
    else if (most) v += sign * most * 0.8;
  }
  return v;
}

/**
 * Every way the player to move can finish this move: `[{ line, end }]`, `line` the moves made, `end` the position after (the other player to move, or
 * the game over). Choices inside a move (a Chain's targets, a pair's second attack) are all tried while `budget` lasts, then taken greedily.
 */
function finishes(s, budget) {
  const seat = s.turn, out = [];
  let left = budget;
  (function go(g, line) {
    if (g.phase === 'over' || g.turn !== seat) { out.push({ line, end: g }); return; }
    const ms = legalMoves(g);
    if (line.length && left < ms.length) {
      let best = null, bv = -Infinity;
      for (const m of ms) { const n = apply(g, m), v = evaluate(n, seat); if (v > bv) { bv = v; best = { m, n }; } }
      go(best.n, [...line, best.m]); return;
    }
    left -= ms.length;
    for (const m of ms) go(apply(g, m), [...line, m]);
  })(s, []);
  return out;
}

/** Alpha-beta over whole moves, valued for `me`. `beam`: below the root only the best few moves of each player are searched. */
function value(s, me, depth, alpha, beta, P) {
  if (s.phase === 'over' || depth === 0) return evaluate(s, me, depth);
  const mine = s.turn === me;
  let opts = finishes(s, P.inner);
  for (const o of opts) o.v = evaluate(o.end, me, depth - 1);
  opts.sort((a, b) => (mine ? b.v - a.v : a.v - b.v));
  if (P.beam) opts = opts.slice(0, P.beam);
  let best = mine ? -Infinity : Infinity;
  for (const o of opts) {
    const v = depth === 1 ? o.v : value(o.end, me, depth - 1, alpha, beta, P);
    if (mine) { best = Math.max(best, v); alpha = Math.max(alpha, v); } else { best = Math.min(best, v); beta = Math.min(beta, v); }
    if (alpha >= beta) break;
  }
  return best;
}

/** The game as `me` might imagine it: the cards it can't see (the other hand, both piles) dealt again from the cards that could be there. */
function deal(game, me, rng) {
  const g = JSON.parse(JSON.stringify(game)), shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const foe = g.players[1 - me], unseen = shuffle([...foe.hand, ...foe.deck]);
  foe.hand = unseen.slice(0, foe.hand.length); foe.deck = unseen.slice(foe.hand.length);
  shuffle(g.players[me].deck);
  return g;
}

/** The One Move settings of each profile. */
export const ONEMOVE_PROFILES = {
  squire: { depth: 1, root: 120, inner: 40, beam: 0, deals: 1, noise: 1.5, slip: 0.3, slipRange: 3 },
  knight: { depth: 2, root: 200, inner: 60, beam: 0, deals: 1, noise: 0.2 },
  warlock: { depth: 3, root: 200, inner: 60, beam: 8, deals: 2, noise: 0 },
};
const settingsFor = (profile) => ({ ...(ONEMOVE_PROFILES[Object.keys(ONEMOVE_PROFILES).find((k) => profile?.name?.toLowerCase() === k)] ?? ONEMOVE_PROFILES.knight), ...(profile?.onemove ?? {}) });

/**
 * The move to make now for `seat` (its turn), as one of the real game's legal moves. Mid-move (a Chain being cast, a pair on offer) it finishes the move
 * the best way it sees. `trace`, if given, gets `kind` and the best four first moves with their scores.
 */
export function chooseOneMove(game, seat, profile, rng = Math.random, trace = null) {
  const real = legalMoves(game);
  if (real.length === 1) { if (trace) trace.kind = 'only'; return real[0]; }
  const P = settingsFor(profile), score = new Map();
  for (let d = 0; d < P.deals; d++) {
    const g = deal(game, seat, rng);
    for (const o of finishes(g, P.root)) {
      const v = (P.depth <= 1 || o.end.phase === 'over' ? evaluate(o.end, seat, P.depth) : value(o.end, seat, P.depth - 1, -Infinity, Infinity, P)) - 0.01 * o.line.length;      // of equal lines, the shorter (a win now, not after a detour)
      const id = o.line[0].id, was = score.get(id);
      if (!was || v > was.best) score.set(id, { id, best: v, sum: (was?.sum ?? 0) });      // the best way to finish this first move, in this deal
    }
    for (const x of score.values()) { if (Number.isFinite(x.best)) x.sum += x.best; x.best = -Infinity; }
  }
  const ranked = [...score.values()].map((x) => ({ id: x.id, v: x.sum / P.deals + (rng() - 0.5) * 2 * P.noise })).sort((a, b) => b.v - a.v);
  let pick = ranked[0], kind = ranked[0].v >= WIN / 2 ? 'win' : 'search';
  if (P.slip && kind !== 'win' && rng() < P.slip) { const near = ranked.slice(1, 4).filter((x) => x.v > ranked[0].v - P.slipRange); if (near.length) { pick = near[Math.floor(rng() * near.length)]; kind = 'slip'; } }
  if (trace) { trace.kind = kind; trace.top = ranked.slice(0, 4).map((x) => [x.id, Math.round(x.v * 100) / 100]); }
  return real.find((m) => m.id === pick.id) ?? real[0];
}

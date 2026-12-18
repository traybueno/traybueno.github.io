/**
 * The "One Move" game mode (10 Dec 2026): a from-scratch design on the same card themes (studies/2026-12-10-one-move/DESIGN.md).
 * A game is in this mode when `state.settings.mode === 'one-move'` (index.js picks this file for it). No other mode's rules change.
 *
 * Setup: each Heart in play, ready; each Chain Warlock in its owner's hand; five cards each, six for the second player.
 * Turn: one move, then the other player's.
 *   - Play a card from your hand. Creatures, devices and the Warlock enter play ready; a Guardian enters standing on one of your cards; a spell goes into
 *     your lowest empty Chain slot.
 *   - Use one of your ready cards: it turns spent and does what its card says. Attackers attack; a Guardian moves; the Warlock casts your Chain.
 *   - Rest (move type `recover`): draw a card, then ready all your cards. Not with an empty pile.
 *   - Only with nothing else to do: pass (`end`). Two passes in a row end the game with no winner.
 * Hits: a hit spends a ready card and defeats a spent one. A defeated Warlock goes back to its owner's hand; a defeated Heart loses the game.
 *   Spent cards still do what their text says; they just can't be used.
 * Guard: enemy attacks and spells can't touch a guarded card. A card that guards (Guardian, Lantern Keeper) is never guarded. A Guardian whose card leaves
 *   play goes back to its owner's hand.
 * Cast: the Warlock casts slots I, II, III in order; each cast spell is discarded. Every spell is cast; one that can do nothing does nothing.
 *
 * Assumed where the design said nothing (docs/RULES.md "Game mode: One Move"): Fireball hits only enemy cards; the second Knight of a pair attacks any
 * target it can reach; a Jailer's hold moves with its next attack; Finders Keepers can't take a Warlock (not a creature).
 */
import { cardsFor, CHAIN_MAX, HAND_SIZE } from './cards.js?v=f54bb1c';
import { drawCards } from './state.js?v=f54bb1c';

export const MODE = 'one-move';
const PRINTED = cardsFor(MODE);
const ATTACKERS = new Set(['knight', 'maniac', 'jailer', 'summoned']);
/** Knights: the plain Knight, and a Summoned Knight once it is in play. */
const KNIGHTS = new Set(['knight', 'summoned']);
/** Cards that guard, and so are never guarded. */
const GUARDS = new Set(['guardian', 'lantern']);

// ---- looking at the game -----------------------------------------------------------------------------------------------------------------
export const kindOf = (c) => (c.key === 'warlock' ? 'warlock' : PRINTED[c.key].kind);
/** A creature: an attacker or a defender. The Warlock is its own kind; a Summoned Knight in play is a Knight. */
export const isCreature = (c) => c.key !== 'warlock' && (PRINTED[c.key].kind === 'creature' || c.key === 'summoned');
export const isAttacker = (c) => ATTACKERS.has(c.key);
export const isKnight = (c) => KNIGHTS.has(c.key);
export function locate(s, id) {
  for (const p of s.players) for (const zone of ['hand', 'field', 'chain', 'discard', 'deck', 'hearts']) {
    const card = p[zone].find((c) => c.id === id);
    if (card) return { card, zone, p };
  }
  return null;
}
export const inPlay = (s, seat) => [...s.players[seat].hearts, ...s.players[seat].field];
const everything = (s) => [...inPlay(s, 0), ...inPlay(s, 1)];
export const guardiansOf = (s, c) => s.players[c.owner].field.filter((g) => g.key === 'guardian' && g.guards === c.id);
const lantern = (s, seat) => s.players[seat].field.some((k) => k.key === 'lantern');
/** Lantern Keeper: its owner's spent creatures are guarded (never a card that guards). */
const lit = (s, c) => !GUARDS.has(c.key) && isCreature(c) && !!c.spent && lantern(s, c.owner);
export const isGuarded = (s, c) => !GUARDS.has(c.key) && (guardiansOf(s, c).length > 0 || lit(s, c));
export const hasPortal = (s, seat) => s.players[seat].field.some((c) => c.key === 'portal');
export const hasResolve = (s, seat) => s.players[seat].field.some((c) => c.key === 'resolve');
export const outOfCards = (s, seat) => s.players[seat].deck.length === 0;
/** The Jailer standing on `c`, if any: then `c` can't ready. */
export const jailerOn = (s, c) => everything(s).find((j) => j.key === 'jailer' && j.holds === c.id);
export const isBound = (s, c) => !!jailerOn(s, c);
/** What `seat`'s attacks can hit: any unguarded enemy card; any enemy card with a Warp Portal. */
export const attackTargets = (s, seat) => inPlay(s, 1 - seat).filter((t) => !isGuarded(s, t) || hasPortal(s, seat));
/** Can this creature attack now, as a Use? A ready attacker; a Maniac even while spent. */
export const canStrike = (s, c) => isAttacker(c) && (!c.spent || c.key === 'maniac');
/** A Knight with another ready Knight beside it (the pair). */
export const isBacked = (s, c) => isKnight(c) && s.players[c.owner].field.some((k) => isKnight(k) && k.id !== c.id && !k.spent);
export const protector = (s, seat) => s.players[seat].field.find((c) => c.key === 'angel');
export const caster = (s, seat) => s.players[seat].field.find((c) => c.key === 'warlock' && !c.spent) ?? null;
export const inForce = (s, c) => ['portal', 'resolve', 'lantern', 'angel'].includes(c.key) || (c.key === 'jailer' && !!c.holds);
/** The cards a standing effect is acting on now, as ids. */
export const affects = (s, c) => {
  const own = s.players[c.owner];
  if (c.key === 'portal') return inPlay(s, 1 - c.owner).filter((t) => isGuarded(s, t)).map((t) => t.id);
  if (c.key === 'resolve') return own.field.filter(isAttacker).map((g) => g.id);
  if (c.key === 'lantern') return inPlay(s, c.owner).filter((g) => lit(s, g)).map((g) => g.id);
  if (c.key === 'angel') return own.hearts[0] ? [own.hearts[0].id] : [];
  if (c.key === 'jailer') return c.holds ? [c.holds] : [];
  return [];
};
/** The cards a Guardian may stand on: any of its owner's cards in play but one that guards. */
const guardable = (s, seat, except) => inPlay(s, seat).filter((c) => !GUARDS.has(c.key) && c.id !== except);
/** The lowest empty Chain slot (0 = slot I), or undefined when the Chain is full. */
const freeSlot = (p) => [0, 1, 2].find((k) => !p.chain.some((c) => c.slot === k));

// ---- the opening and the turn ------------------------------------------------------------------------------------------------------------
/** Deal the opening position onto a blank game: each Warlock to its owner's hand, five cards each, a sixth for the second player. Seat 0 moves first. */
export function initialize(s) {
  for (const p of s.players) {
    p.hand.push({ id: `${p.idx}-warlock-s0`, key: 'warlock', owner: p.idx });
    drawCards(s, p, HAND_SIZE + p.idx);
  }
  s.turn = 0; s.turnNumber = 0; s.phase = 'play'; s.winner = null; s.passes = 0;
  startTurn(s);
  return s;
}
function startTurn(s) {
  s.turnNumber += 1;
  s.used = {};
  s.events.push({ t: 'turn', p: s.turn });
}

// ---- the moves ---------------------------------------------------------------------------------------------------------------------------
const enemyOpen = (s, seat) => inPlay(s, 1 - seat).filter((t) => !isGuarded(s, t));
/** The targets of one spell, as moves named for it. */
function spellMoves(s, p, key) {
  const seat = p.idx, foe = s.players[1 - seat];
  switch (key) {
    case 'fireball': return enemyOpen(s, seat).map((t) => ({ type: 'fireball', id: `fireball:${t.id}`, targetId: t.id }));
    case 'shift': return enemyOpen(s, seat).filter((t) => t.key !== 'heart').map((t) => ({ type: 'shift', id: `shift:${t.id}`, targetId: t.id }));
    case 'behind': return everything(s).some((c) => isCreature(c) && !isGuarded(s, c)) ? [{ type: 'behind', id: 'behind' }] : [];
    case 'shadow': { const out = [], targets = attackTargets(s, seat); for (const c of p.field) if (isAttacker(c)) for (const t of targets) out.push({ type: 'shadow', id: `shadow:${c.id}:${t.id}`, attackerId: c.id, targetId: t.id }); return out; }
    case 'kiss': return foe.chain.map((c) => ({ type: 'kiss', id: `kiss:${c.id}`, targetId: c.id }));
    case 'rally': return inPlay(s, seat).filter((c) => c.spent && !isBound(s, c)).map((t) => ({ type: 'rally', id: `rally:${t.id}`, targetId: t.id }));
    case 'summoned': return [{ type: 'summoned', id: 'summoned', enter: true }];
    case 'finders': {
      const out = [];
      for (const t of foe.field) {
        if (!t.spent || isGuarded(s, t) || !(isCreature(t) || kindOf(t) === 'device')) continue;
        if (t.key === 'guardian') { for (const to of guardable(s, seat)) out.push({ type: 'finders', id: `finders:${t.id}:${to.id}`, targetId: t.id, toId: to.id }); }
        else out.push({ type: 'finders', id: `finders:${t.id}`, targetId: t.id });
      }
      return out;
    }
    case 'encore': return s.lastCast && !['encore', 'summoned'].includes(s.lastCast) ? spellMoves(s, p, s.lastCast) : [];
    default: return [];
  }
}
function playMoves(s, p) {
  const moves = [], slot = freeSlot(p);
  for (const c of p.hand) {
    const kind = kindOf(c);
    if (kind === 'spell') { if (slot !== undefined) moves.push({ type: 'wind', id: `wind:${c.id}`, cardId: c.id, pos: slot, order: p.chain.map((x) => x.id), rearranged: false, keys: [...p.chain, { key: c.key, slot }].sort((a, b) => a.slot - b.slot).map((x) => x.key).join() }); }
    else if (c.key === 'guardian') for (const t of guardable(s, p.idx)) moves.push({ type: 'deploy', id: `deploy:${c.id}:${t.id}`, cardId: c.id, dest: 'guard', targetId: t.id });
    else moves.push({ type: 'deploy', id: `deploy:${c.id}`, cardId: c.id, dest: 'open' });
  }
  return moves;
}
function useMoves(s, p) {
  const moves = [], targets = attackTargets(s, p.idx);
  for (const c of p.field) {
    if (canStrike(s, c)) for (const t of targets) moves.push({ type: 'attack', id: `attack:${c.id}:${t.id}`, cardId: c.id, targetId: t.id });
    if (c.key === 'guardian' && !c.spent) for (const t of guardable(s, p.idx, c.guards)) moves.push({ type: 'reguard', id: `reguard:${c.id}:${t.id}`, cardId: c.id, dest: 'to', targetId: t.id });
  }
  if (caster(s, p.idx) && p.chain.length) moves.push({ type: 'release', id: 'release' });
  return moves;
}
/** The second Knight of a pair: any other ready Knight of the attacker's, at anything it can reach. */
function pairMoves(s, p) {
  const out = [], targets = attackTargets(s, p.idx);
  for (const k of p.field) if (isKnight(k) && !k.spent && k.id !== s.bonus.cardId) for (const t of targets) out.push({ type: 'attack', id: `attack:${k.id}:${t.id}`, cardId: k.id, targetId: t.id, bonus: true });
  return out;
}
/** Every legal move for the player to act. Each is complete: `apply` needs nothing more. */
export function legalMoves(s) {
  if (s.phase === 'over') return [];
  const p = s.players[s.turn];
  if (s.phase === 'bonus') return [...pairMoves(s, p), { type: 'decline', id: 'decline' }];
  if (s.phase === 'chain') return spellMoves(s, p, p.chain[0].key);
  const moves = [...playMoves(s, p), ...useMoves(s, p), ...(p.deck.length ? [{ type: 'recover', id: 'recover' }] : [])];
  return moves.length ? moves : [{ type: 'end', id: 'end' }];
}
export const moveError = (s, move, moves = legalMoves(s)) => (moves.some((m) => m.id === move.id) ? null : 'That is not a legal move now.');

// ---- what a move does --------------------------------------------------------------------------------------------------------------------
const ev = (s, e) => s.events.push(e);
const clean = (c) => { delete c.guards; delete c.spent; delete c.slot; delete c.holds; return c; };
/** `c` leaves play: the Guardians standing on it go back to their owner's hand. (A Jailer's hold on it simply ends: `holds` names a card no longer in play.) */
function lift(s, c) {
  const p = s.players[c.owner];
  p.field.splice(p.field.indexOf(c), 1);
  for (const g of p.field.filter((x) => x.guards === c.id)) { p.field.splice(p.field.indexOf(g), 1); p.hand.push(clean(g)); ev(s, { t: 'return', id: g.id, from: c.id }); }
  for (const j of everything(s)) if (j.holds === c.id) delete j.holds;
}
function defeat(s, c) {
  ev(s, { t: 'defeat', id: c.id });
  lift(s, c);
  if (c.key === 'warlock') { s.players[c.owner].hand.push(clean(c)); ev(s, { t: 'return', id: c.id, to: 'hand' }); }
  else s.players[c.owner].discard.push(clean(c));
}
function win(s, seat) { s.phase = 'over'; s.winner = seat; ev(s, { t: 'win', p: seat }); }
/** A hit: a ready card turns spent; a spent card is defeated. A spent Heart's defeat loses the game, unless an Angel of its owner's is defeated instead. */
function hit(s, t) {
  if (!t.spent) { t.spent = true; ev(s, { t: 'hit', id: t.id }); return; }
  if (t.key !== 'heart') { defeat(s, t); return; }
  const angel = protector(s, t.owner);
  if (angel) { ev(s, { t: 'rescue', id: angel.id, saved: t.id }); defeat(s, angel); return; }
  win(s, 1 - t.owner);
}
/** One attack by `k` on `t`. A Knight's attack offers the pair (`phase: 'bonus'`) unless it is itself the second of a pair. */
function attack(s, p, k, t, { second = false } = {}) {
  if (!hasResolve(s, p.idx)) k.spent = true;                       // Heaven's Resolve: attacking doesn't spend your attackers
  ev(s, { t: 'attack', id: k.id, hit: t.id, portal: isGuarded(s, t) });
  hit(s, t);
  if (s.phase === 'over') return;
  if (k.key === 'jailer' && p.field.includes(k) && inPlay(s, t.owner).includes(t)) { k.holds = t.id; ev(s, { t: 'bind', id: t.id, by: k.id }); }
  if (second || !isKnight(k) || !p.field.includes(k)) return;
  const back = s.phase === 'chain' ? 'chain' : 'play';
  s.bonus = { cardId: k.id, back };
  if (pairMoves(s, p).length) { s.phase = 'bonus'; ev(s, { t: 'bonus', id: k.id }); } else delete s.bonus;
}
function resolve(s, p, legal, by) {
  const card = (id) => locate(s, id).card;
  switch (legal.type) {
    case 'fireball': { const t = card(legal.targetId); ev(s, { t: 'fireball', hit: t.id, by }); hit(s, t); break; }
    case 'behind': {
      const hits = everything(s).filter((c) => isCreature(c) && !isGuarded(s, c));
      ev(s, { t: 'behind', hits: hits.map((c) => c.id), by });
      for (const c of hits) if (locate(s, c.id)?.zone === 'field') hit(s, c);
      break;
    }
    case 'shadow': { const k = card(legal.attackerId); ev(s, { t: 'shadow', id: k.id, by }); attack(s, p, k, card(legal.targetId)); break; }
    case 'shift': {
      const at = locate(s, legal.targetId), c = at.card, was = c.guards ?? null;
      lift(s, c); at.p.hand.push(clean(c));
      ev(s, { t: 'shift', id: c.id, from: was, to: null, by });
      break;
    }
    case 'kiss': {
      const at = locate(s, legal.targetId), c = at.card, q = at.p, slot = c.slot;
      q.chain.splice(q.chain.indexOf(c), 1); clean(c); c.owner = p.idx; p.hand.push(c);
      ev(s, { t: 'kiss', id: c.id, zone: 'chain', from: q.idx, slot, to: 'hand', by });
      break;
    }
    case 'rally': { const c = card(legal.targetId); delete c.spent; ev(s, { t: 'rally', id: c.id, by }); break; }
    case 'finders': {
      const at = locate(s, legal.targetId), c = at.card;
      lift(s, c); delete c.guards; delete c.holds; c.owner = p.idx; c.spent = true;
      if (legal.toId) c.guards = legal.toId;
      p.field.push(c);
      ev(s, { t: 'finders', id: c.id, from: at.p.idx, by, ...(c.guards ? { guards: c.guards } : {}) });
      break;
    }
    case 'summoned': break;                                          // play() puts the card itself into play
    default: throw new Error(`No spell move ${legal.type}.`);
  }
}
/** A released Chain goes on by itself past every spell that has nothing to do; with nothing left, the Chain is done. */
function advanceChain(s, p) {
  while (s.phase === 'chain' && p.chain.length && !spellMoves(s, p, p.chain[0].key).length) {
    const c = p.chain.shift();
    ev(s, { t: 'skip', id: c.id, p: p.idx, to: 'discard', fizzle: true });
    if (c.key !== 'encore') s.lastCast = c.key;
    p.discard.push(clean(c));
  }
  if (s.phase === 'chain' && !p.chain.length) { s.phase = 'play'; delete s.lastCast; }
}
function endTurn(s) { s.turn = 1 - s.turn; s.phase = 'play'; startTurn(s); }

/** Play `move` and return the new game. Throws if the move is not legal. */
export function apply(state, move) {
  if (state.phase === 'over') throw new Error('The game is over.');
  const moves = legalMoves(state), bad = moveError(state, move, moves);
  if (bad) throw new Error(bad);
  return play(state, moves.find((m) => m.id === move.id));
}
function play(state, legal) {
  const s = JSON.parse(JSON.stringify(state)); s.events = [];
  const p = s.players[s.turn];
  const take = (zone, id) => p[zone].splice(p[zone].findIndex((c) => c.id === id), 1)[0];
  const card = (id) => locate(s, id).card;
  s.passes = legal.type === 'end' ? (s.passes ?? 0) + 1 : 0;

  if (legal.type === 'deploy') {
    const c = take('hand', legal.cardId);
    p.field.push(c);
    if (legal.dest === 'guard') c.guards = legal.targetId;
    ev(s, { t: 'deploy', id: c.id });
  } else if (legal.type === 'wind') {
    const c = take('hand', legal.cardId);
    c.slot = legal.pos; p.chain.push(c); p.chain.sort((a, b) => a.slot - b.slot);
    ev(s, { t: 'wind', id: c.id, slot: legal.pos });
  } else if (legal.type === 'attack') {
    if (legal.bonus) { s.phase = s.bonus.back; delete s.bonus; }
    attack(s, p, card(legal.cardId), card(legal.targetId), { second: !!legal.bonus });
  } else if (legal.type === 'decline') {
    s.phase = s.bonus.back; delete s.bonus;
    ev(s, { t: 'decline', p: p.idx });
  } else if (legal.type === 'reguard') {
    const g = card(legal.cardId), was = g.guards ?? null;
    g.spent = true; g.guards = legal.targetId;
    ev(s, { t: 'reguard', id: g.id, from: was, to: g.guards });
  } else if (legal.type === 'release') {
    const w = caster(s, p.idx);
    w.spent = true; s.phase = 'chain'; s.lastCast = null;
    ev(s, { t: 'release', p: p.idx, caster: w.id });
  } else if (legal.type === 'recover') {                           // Rest
    drawCards(s, p, 1);
    for (const c of inPlay(s, p.idx)) if (c.spent && !isBound(s, c)) delete c.spent;
    ev(s, { t: 'recover', p: p.idx, rest: true });
  } else if (legal.type === 'end') {
    ev(s, { t: 'end', p: p.idx });
    if (s.passes >= 2) { s.phase = 'over'; s.winner = null; ev(s, { t: 'stalemate' }); return s; }
  } else {                                                         // the head spell of a released Chain
    const spell = p.chain.shift();
    ev(s, { t: 'cast', id: spell.id, spell: spell.key, p: p.idx, from: 'chain', to: legal.type === 'summoned' ? 'field' : 'discard', ...(spell.key === 'encore' ? { again: s.lastCast } : {}) });
    if (legal.type === 'summoned') { clean(spell); p.field.push(spell); ev(s, { t: 'summon', id: spell.id, by: spell.id }); }
    else { resolve(s, p, legal, spell.id); p.discard.push(clean(spell)); }
    if (spell.key !== 'encore') s.lastCast = spell.key;
  }

  if (s.phase === 'over' || s.phase === 'bonus') return s;          // a Knight pair's second attack is still part of the move
  if (s.phase === 'chain') { advanceChain(s, p); if (s.phase === 'chain') return s; }
  endTurn(s);
  return s;
}

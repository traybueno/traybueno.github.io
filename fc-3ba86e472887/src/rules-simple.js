/**
 * The "simple-tokyo" game mode: the same cards (less Rally) and the same goal as rules.js, with the shortest rulebook yet.
 * A game is in this mode when `state.settings.mode === 'simple-tokyo'` (index.js picks this file for it); rules.js is untouched and stays the default.
 *
 * Your turn: do one thing, and your turn ends.
 *   - Draw a card.
 *   - Play a card from your hand: a creature or device onto your side, a spell into the next free slot of your Chain, or an instant.
 *   - Use a card on the table: attack with a Knight or Maniac, move a Guardian, or release your Chain.
 *   - Or pass (`end`).
 * Release resolves your whole Chain top down, skip any, as that one thing. A Maniac's two attacks are one thing.
 * Hit: ready -> spent -> defeated. Attacking costs the attacker the same step, paid when its attacks are done: a ready attacker turns spent, a spent one is
 *   defeated. The Maniac's text ("Attacking never defeats it") and Shadow Step's ("If it is spent, it stays spent") are the printed exceptions.
 * Guard: a guarded card can't be hit by attacks or spells. A card that guards (a Guardian, a Lantern Keeper) is never guarded.
 * Nothing readies by itself or by choice: a spent card stays spent (29 Nov 2026, to end the attack-and-ready stalls); only a Heaven's Resolve readies creatures.
 * The end of the piles: with your pile empty, none of your cards are guarded (and you can't draw).
 * No card draws for you, the first turn included. There is no Rally in this mode's deck (cards.js `deckFor`).
 *
 * History: 27 Nov 2026 the mode was "play one card, and wind one spell; each card on the table does one thing" (kept in
 * studies/2026-11-29-one-thing/tools/rules-simple-v1-play-and-wind.js). 29 Nov 2026 it became one thing a turn, with drawing one of the
 * choices (kept in rules-simple-v2-ready-allowed.js), and the same day readying a spent creature stopped being one of the choices.
 */
import { CARDS, CHAIN_MAX, HAND_SIZE } from './cards.js?v=d73f4a3';
import { drawCards } from './state.js?v=d73f4a3';

/** The cards a Guardian may guard: never a card that guards. */
const GUARDABLE = ['heart', 'knight', 'maniac', 'angel', 'portal', 'resolve'];

// ---- looking at the game -----------------------------------------------------------------------------------------------------------------
const kindOf = (c) => CARDS[c.key].kind;
const isCreature = (c) => kindOf(c) === 'creature';
function locate(s, id) {
  for (const p of s.players) for (const zone of ['hand', 'field', 'chain', 'discard', 'deck', 'hearts']) {
    const card = p[zone].find((c) => c.id === id);
    if (card) return { card, zone, p };
  }
  return null;
}
const inPlay = (s, seat) => [...s.players[seat].hearts, ...s.players[seat].field];
const everything = (s) => [...inPlay(s, 0), ...inPlay(s, 1)];
export const guardiansOf = (s, c) => s.players[c.owner].field.filter((g) => g.key === 'guardian' && g.guards === c.id);
const guards = (c) => c.key === 'guardian' || c.key === 'lantern';
/** Does a Lantern Keeper of the card's owner light it? Every spent card of that player's that does not itself guard. */
const lit = (s, c) => !guards(c) && !!c.spent && s.players[c.owner].field.some((k) => k.key === 'lantern');
export const outOfCards = (s, seat) => s.players[seat].deck.length === 0;
/** A card is guarded while a Guardian guards it or, if it is spent, while its owner has a Lantern Keeper; never a card that guards, and nothing of a player whose pile is empty. */
export const isGuarded = (s, c) => !guards(c) && !outOfCards(s, c.owner) && (guardiansOf(s, c).length > 0 || lit(s, c));
export const hasPortal = (s, seat) => s.players[seat].field.some((c) => c.key === 'portal');
export const hasResolve = (s, seat) => s.players[seat].field.some((c) => c.key === 'resolve');
const canAttack = (c) => CARDS[c.key].attacks === true;
/** Could this creature attack, as the turn's one thing? Any Knight or Maniac on the table, ready or spent (a spent one makes its last attack). */
export const canStrike = (s, c) => canAttack(c);
/** No Knight pairs in this mode. */
export const isBacked = () => false;
const attacksTwice = (s, c) => c.key === 'maniac';
const guardable = (s, seat, except) => inPlay(s, seat).filter((c) => GUARDABLE.includes(c.key) && c.id !== except);
/** What an attack can hit: any unguarded enemy card; a Shadow Step's attack (`shadow`) also guarded ones while its owner has a Warp Portal. */
export const attackTargets = (s, seat, shadow = false) => inPlay(s, 1 - seat).filter((t) => !isGuarded(s, t) || (shadow && hasPortal(s, seat)));
export const inForce = (s, c) => ['portal', 'resolve', 'lantern', 'angel'].includes(c.key);
/** The Angel that would take an attack on `seat`'s Heart, or undefined. */
export const protector = (s, seat) => s.players[seat].field.find((c) => c.key === 'angel');
/** The cards a standing effect is acting on now, as ids: a Warp Portal the guarded enemy cards its owner's Shadow Steps can reach; a Heaven's Resolve its owner's creatures; a Lantern Keeper the spent cards it lights; the protecting Angel its owner's Heart. */
export const affects = (s, c) => {
  const own = s.players[c.owner];
  if (c.key === 'portal') return inPlay(s, 1 - c.owner).filter((t) => isGuarded(s, t)).map((t) => t.id);
  if (c.key === 'resolve') return own.field.filter(isCreature).map((g) => g.id);
  if (c.key === 'lantern') return inPlay(s, c.owner).filter((g) => g.id !== c.id && lit(s, g) && isGuarded(s, g)).map((g) => g.id);
  if (c.key === 'angel') return protector(s, c.owner)?.id === c.id && own.hearts[0] ? [own.hearts[0].id] : [];
  return [];
};
const fireballTargets = (s) => everything(s).filter((t) => !isGuarded(s, t) && t.key !== 'heart');
/** Behind You: every creature of either player that is not guarded, taken as a snapshot. */
const behindTargets = (s) => everything(s).filter((c) => isCreature(c) && !isGuarded(s, c));
const rallyTargets = (s, seat) => s.players[seat].field.filter((c) => isCreature(c) && c.spent);
const bonusTargets = (s, b) => { const c = locate(s, b.cardId)?.card; return c ? attackTargets(s, c.owner, b.shadow) : []; };

// ---- the opening and the turn ------------------------------------------------------------------------------------------------------------
/** Deal the opening position onto a blank game: a Guardian guarding each Heart, five cards each, then the first turn (with no draw: drawing is a choice). */
export function initialize(s) {
  for (const p of s.players) {
    p.field.push({ id: `${p.idx}-guardian-s0`, key: 'guardian', owner: p.idx, guards: p.hearts[0].id });
    drawCards(s, p, HAND_SIZE);
  }
  s.turn = 0; s.turnNumber = 0; s.phase = 'play'; s.winner = null;
  startTurn(s);
  return s;
}
function startTurn(s) {
  s.turnNumber += 1;
  s.used = {};
  s.events.push({ t: 'turn', p: s.turn });
}

// ---- the moves ---------------------------------------------------------------------------------------------------------------------------
function shiftMoves(s, p) {
  const foe = s.players[1 - p.idx];
  return [...foe.field.filter((g) => g.key === 'guardian' && g.guards), ...foe.chain].map((c) => ({ type: 'shift', id: `shift:${c.id}`, targetId: c.id }));
}
/** Shadow Step: any Knight or Maniac of the player's, ready or spent. */
function shadowMoves(s, p) {
  const targets = attackTargets(s, p.idx, true), out = [];
  for (const c of p.field) if (canAttack(c)) for (const t of targets) out.push({ type: 'shadow', id: `shadow:${c.id}:${t.id}`, attackerId: c.id, targetId: t.id });
  return out;
}
/**
 * Witch's Kiss: take a card (never a Kiss) from a discard pile or the enemy's Chain, and play it. A creature or device goes onto your side (a Guardian onto
 * the card `toId`); a spell goes into your Chain, so it needs a free slot; a Rally (only if one is in the game) happens at once on the creature `toId`.
 */
function kissMoves(s, p) {
  const out = [], room = p.chain.length < CHAIN_MAX;
  for (const q of s.players) for (const c of q.discard) {
    if (c.key === 'kiss') continue;
    if (c.key === 'guardian') for (const t of guardable(s, p.idx)) out.push({ type: 'kiss', id: `kiss:${c.id}:${t.id}`, targetId: c.id, toId: t.id });
    else if (c.key === 'rally') for (const t of rallyTargets(s, p.idx)) out.push({ type: 'kiss', id: `kiss:${c.id}:${t.id}`, targetId: c.id, toId: t.id });
    else if (kindOf(c) === 'spell') { if (room) out.push({ type: 'kiss', id: `kiss:${c.id}`, targetId: c.id }); }
    else out.push({ type: 'kiss', id: `kiss:${c.id}`, targetId: c.id });
  }
  if (room) for (const c of s.players[1 - p.idx].chain) out.push({ type: 'kiss', id: `kiss:${c.id}`, targetId: c.id });
  return out;
}
/** The targets of one spell or instant, as moves named for it; a hand cast and a Chain spell share them. */
function spellMoves(s, p, key) {
  if (key === 'fireball') return fireballTargets(s).map((t) => ({ type: 'fireball', id: `fireball:${t.id}`, targetId: t.id }));
  if (key === 'behind') return behindTargets(s).length ? [{ type: 'behind', id: 'behind' }] : [];
  if (key === 'kiss') return kissMoves(s, p);
  if (key === 'shift') return shiftMoves(s, p);
  if (key === 'shadow') return shadowMoves(s, p);
  if (key === 'rally') return rallyTargets(s, p.idx).map((t) => ({ type: 'rally', id: `rally:${t.id}`, targetId: t.id }));
  return [];
}
/** Playing a card from the hand. */
function playMoves(s, p) {
  const moves = [];
  for (const c of p.hand) {
    const kind = kindOf(c);
    if (kind === 'spell') { if (p.chain.length < CHAIN_MAX) moves.push({ type: 'wind', id: `wind:${c.id}`, cardId: c.id, pos: p.chain.length, order: p.chain.map((x) => x.id), rearranged: false, keys: [...p.chain.map((x) => x.key), c.key].join() }); }
    else if (kind === 'instant') for (const m of spellMoves(s, p, c.key)) moves.push({ ...m, type: 'cast', spell: c.key, cardId: c.id, id: `cast:${c.id}:${m.id}` });
    else if (c.key === 'guardian') for (const t of guardable(s, p.idx)) moves.push({ type: 'deploy', id: `deploy:${c.id}:${t.id}`, cardId: c.id, dest: 'guard', targetId: t.id });
    else moves.push({ type: 'deploy', id: `deploy:${c.id}`, cardId: c.id, dest: 'open' });
  }
  return moves;
}
/** Using a card on the table: attack (a Knight or Maniac, ready or spent) or move (a Guardian). A spent creature can't ready itself. */
function useMoves(s, p) {
  const moves = [], targets = attackTargets(s, p.idx);
  for (const c of p.field) {
    if (canAttack(c)) for (const t of targets) moves.push({ type: 'attack', id: `attack:${c.id}:${t.id}`, cardId: c.id, targetId: t.id });
    if (c.key === 'guardian') for (const t of guardable(s, p.idx, c.guards)) moves.push({ type: 'reguard', id: `reguard:${c.id}:${t.id}`, cardId: c.id, dest: 'to', targetId: t.id });
  }
  return moves;
}
/** Every legal move for the player to act. Each is complete: `apply` needs nothing more. */
export function legalMoves(s) {
  if (s.phase === 'over') return [];
  const p = s.players[s.turn];
  if (s.phase === 'chain') return [...spellMoves(s, p, p.chain[0].key), { type: 'skip', id: 'skip' }];
  if (s.phase === 'bonus') {
    const c = locate(s, s.bonus.cardId).card;
    return [...bonusTargets(s, s.bonus).map((t) => ({ type: 'attack', id: `attack:${c.id}:${t.id}`, cardId: c.id, targetId: t.id, bonus: true })), { type: 'decline', id: 'decline' }];
  }
  const draw = p.deck.length ? [{ type: 'draw', id: 'draw' }] : [], release = p.chain.length ? [{ type: 'release', id: 'release' }] : [];
  return [...draw, ...playMoves(s, p), ...useMoves(s, p), ...release, { type: 'end', id: 'end' }];
}
export const moveError = (s, move, moves = legalMoves(s)) => (moves.some((m) => m.id === move.id) ? null : 'That is not a legal action now.');

// ---- what a move does --------------------------------------------------------------------------------------------------------------------
const ev = (s, e) => s.events.push(e);
const clean = (c) => { delete c.guards; delete c.spent; delete c.t; return c; };
const discard = (s, c) => s.players[c.owner].discard.push(clean(c));
/** A card leaves play; any Guardian guarding it goes back to its owner's hand. */
function remove(s, c) {
  const p = s.players[c.owner];
  p.field.splice(p.field.indexOf(c), 1);
  for (const g of p.field.filter((x) => x.guards === c.id)) { p.field.splice(p.field.indexOf(g), 1); p.hand.push(clean(g)); ev(s, { t: 'return', id: g.id, from: c.id }); }
}
function win(s, seat) { s.phase = 'over'; s.winner = seat; ev(s, { t: 'win', p: seat }); }
function hit(s, t) {
  if (isCreature(t) && !t.spent) { t.spent = true; ev(s, { t: 'hit', id: t.id }); return; }
  ev(s, { t: 'defeat', id: t.id });
  remove(s, t); discard(s, t);
}
/** An attack reaches a Heart: an Angel is defeated instead; otherwise a ready Heart turns spent and the attacker is defeated, and a spent Heart is defeated. */
function strikeHeart(s, t, k) {
  const angel = protector(s, t.owner);
  if (angel) { ev(s, { t: 'rescue', id: angel.id, saved: t.id }); remove(s, angel); discard(s, angel); return; }
  if (t.spent) { win(s, 1 - t.owner); return; }
  t.spent = true; ev(s, { t: 'hit', id: t.id });
  remove(s, k); discard(s, k); ev(s, { t: 'defeat', id: k.id });
}
/** The attacker pays its step when its attacks are done: one that was spent is defeated (`charge`), unless it is a Maniac or a Shadow Step sent it. */
function pay(s, p, k, b) {
  if (s.phase === 'over' || !p.field.includes(k)) return;
  if (b.wasSpent && !b.shadow && k.key !== 'maniac') { ev(s, { t: 'defeat', id: k.id, charge: true }); remove(s, k); discard(s, k); }
}
/** One attack. `shadow`: made by a Shadow Step (it may reach guarded cards with a Warp Portal). A Maniac is offered its second attack at once (`phase: 'bonus'`). */
function attack(s, p, k, t, { second = false, shadow = false } = {}) {
  const b = second ? s.bonus : { cardId: k.id, back: s.phase === 'chain' ? 'chain' : 'play', shadow, wasSpent: !!k.spent };
  k.spent = true;
  ev(s, { t: 'attack', id: k.id, hit: t.id, portal: b.shadow && t.owner !== p.idx && isGuarded(s, t), charge: b.wasSpent && !b.shadow && k.key !== 'maniac' });
  if (t.key === 'heart') strikeHeart(s, t, k); else hit(s, t);
  if (second) { if (s.phase !== 'over') s.phase = b.back; delete s.bonus; pay(s, p, k, b); return; }
  if (s.phase === 'over') return;
  if (p.field.includes(k) && attacksTwice(s, k) && bonusTargets(s, b).length) { s.phase = 'bonus'; s.bonus = b; ev(s, { t: 'bonus', id: k.id }); return; }
  pay(s, p, k, b);
}
function endTurn(s) {
  const p = s.players[s.turn];
  if (hasResolve(s, p.idx) && p.field.some((c) => isCreature(c) && c.spent)) {      // Heaven's Resolve: at the end of your turn, ready all your creatures
    for (const c of p.field) if (isCreature(c)) delete c.spent;
    ev(s, { t: 'recover', p: p.idx, free: true });
  }
  s.turn = 1 - s.turn; s.phase = 'play';
  startTurn(s);
}
/** Play `move` and return the new game. Throws if the move is not legal. */
export function apply(state, move) {
  if (state.phase === 'over') throw new Error('The game is over.');
  const moves = legalMoves(state), bad = moveError(state, move, moves);
  if (bad) throw new Error(bad);
  return play(state, moves.find((m) => m.id === move.id));
}
function resolve(s, p, kind, legal, by) {
  const card = (id) => locate(s, id).card;
  if (kind === 'fireball') {
    const t = card(legal.targetId);
    ev(s, { t: 'fireball', hit: t.id, by });
    hit(s, t);
  } else if (kind === 'behind') {
    const hits = behindTargets(s);
    ev(s, { t: 'behind', hits: hits.map((c) => c.id), by });
    for (const c of hits) hit(s, c);
  } else if (kind === 'kiss') {
    const at = locate(s, legal.targetId), c = at.card, q = at.p, slot = at.zone === 'chain' ? q.chain.indexOf(c) : undefined;
    q[at.zone].splice(q[at.zone].indexOf(c), 1);
    clean(c); c.owner = p.idx;                                     // it changes sides, and is played
    const kind2 = kindOf(c), to = kind2 === 'creature' || kind2 === 'device' ? 'field' : kind2 === 'spell' ? 'chain' : 'discard';
    if (to === 'field') {
      if (kind2 === 'device') c.spent = true;
      p.field.push(c);
      if (c.key === 'guardian') c.guards = legal.toId;
    } else if (to === 'chain') p.chain.push(c);
    ev(s, { t: 'kiss', id: c.id, zone: at.zone, from: q.idx, slot, to, guards: c.guards, by });
    if (to === 'discard') { delete card(legal.toId).spent; ev(s, { t: 'rally', id: legal.toId, by: c.id }); p.discard.push(c); }      // a Rally: it happens at once
  } else if (kind === 'rally') {
    const c = card(legal.targetId);
    delete c.spent;
    ev(s, { t: 'rally', id: c.id, by });
  } else if (kind === 'shadow') {
    const k = card(legal.attackerId);
    ev(s, { t: 'shadow', id: k.id, by });
    attack(s, p, k, card(legal.targetId), { shadow: true });
  } else if (kind === 'shift') {
    const at = locate(s, legal.targetId), c = at.card, q = at.p;
    if (at.zone === 'chain') { const slot = q.chain.indexOf(c); q.chain.splice(slot, 1); q.hand.push(clean(c)); ev(s, { t: 'recall', id: c.id, from: q.idx, slot, by }); }
    else { const was = c.guards; q.field.splice(q.field.indexOf(c), 1); q.hand.push(clean(c)); ev(s, { t: 'shift', id: c.id, from: was, to: null, by }); }
  }
}
/** A Lantern Keeper's light comes on or goes out over cards that were already spent: one `light` event per player whose light changed (for the front end only). */
function light(before, s) {
  const litIn = (g) => new Set(everything(g).filter((c) => lit(g, c) && isGuarded(g, c)).map((c) => c.id));
  const onTable = (at) => at?.zone === 'field' || at?.zone === 'hearts';
  const was = litIn(before), now = litIn(s), spentThen = (id) => { const at = locate(before, id); return onTable(at) && !!at.card.spent; };
  const spentNow = (id) => { const at = locate(s, id); return onTable(at) && !!at.card.spent; };
  const keeper = (g, seat) => g.players[seat].field.find((k) => k.key === 'lantern')?.id;
  for (const seat of [0, 1]) {
    const mine = (id) => locate(s, id)?.card.owner === seat;
    const on = [...now].filter((id) => !was.has(id) && spentThen(id) && mine(id)), off = [...was].filter((id) => !now.has(id) && spentNow(id) && mine(id));
    if (on.length && keeper(s, seat)) ev(s, { t: 'light', p: seat, on: true, ids: on, by: keeper(s, seat) });
    if (off.length && keeper(before, seat)) ev(s, { t: 'light', p: seat, on: false, ids: off, by: keeper(before, seat) });
  }
}
function play(state, legal) {
  const s = JSON.parse(JSON.stringify(state)); s.events = [];
  const p = s.players[s.turn];
  const take = (zone, id) => p[zone].splice(p[zone].findIndex((c) => c.id === id), 1)[0];
  const card = (id) => locate(s, id).card;

  if (legal.type === 'draw') {
    drawCards(s, p, 1);
  } else if (legal.type === 'deploy') {
    const c = take('hand', legal.cardId);
    p.field.push(c);
    if (kindOf(c) === 'device') c.spent = true;
    if (legal.dest === 'guard') c.guards = legal.targetId;
    const touches = c.key === 'resolve' ? p.field.filter(isCreature) : null;
    ev(s, touches ? { t: 'deploy', id: c.id, touches: touches.map((g) => g.id) } : { t: 'deploy', id: c.id });
  } else if (legal.type === 'decline') {
    const b = s.bonus, k = card(b.cardId);
    s.phase = b.back || 'play'; delete s.bonus; pay(s, p, k, b);
  } else if (legal.type === 'attack') {
    attack(s, p, card(legal.cardId), card(legal.targetId), { second: !!legal.bonus });
  } else if (legal.type === 'reguard') {
    const g = card(legal.cardId), was = g.guards ?? null;
    g.guards = legal.targetId;
    ev(s, { t: 'reguard', id: g.id, from: was, to: g.guards });
  } else if (legal.type === 'wind') {
    p.chain.push(take('hand', legal.cardId));
    ev(s, { t: 'wind', id: legal.cardId });
  } else if (legal.type === 'release') {
    s.phase = 'chain';
    ev(s, { t: 'release', p: p.idx });
  } else if (legal.type === 'end') {
    ev(s, { t: 'end', p: p.idx });
  } else if (legal.type === 'cast') {                              // an instant from the hand
    const c = take('hand', legal.cardId);
    ev(s, { t: 'cast', id: c.id, spell: c.key, p: p.idx, from: 'hand', to: 'discard' });
    resolve(s, p, legal.spell, legal, c.id);
    p.discard.push(clean(c));
  } else {                                                         // the head spell of a releasing Chain
    const spell = p.chain[0];
    if (legal.type === 'skip') ev(s, { t: 'skip', id: spell.id, p: p.idx, to: 'discard' });
    else { ev(s, { t: 'cast', id: spell.id, spell: spell.key, p: p.idx, from: 'chain', to: 'discard' }); resolve(s, p, legal.type, legal, spell.id); }
    p.discard.push(clean(p.chain.splice(p.chain.indexOf(spell), 1)[0]));
  }
  light(state, s);

  if (s.phase === 'over') return s;
  if (s.phase === 'bonus') return s;                               // a Maniac's second attack is on offer: it is part of the same one thing
  if (s.phase === 'chain') {
    if (p.chain.length) return s;                                  // the released Chain goes on to its next spell
    s.phase = 'play';
  }
  endTurn(s);                                                      // the one thing is done: the turn ends
  return s;
}

/**
 * Play the game as text, one move at a time, for an agent (a language model, a script) that cannot or should not look at the screen. Pure: no files, no DOM.
 * `web/play.mjs` is the command line around it; docs/SIM.md says how to use both.
 *
 *   const { game, records } = startGame({ seed: 7, player: 'opus' });   // records: the game's log (fcr-game-log/1), one object per line
 *   describeState(game)            // the whole position as plain text, the legal moves numbered at the end
 *   const r = step(game, move, { i: 0, note: 'why' });  // r.game, r.records, r.text (what happened, in words)
 *
 * Nothing here knows a rule: every move comes from the engine's `legalMoves`, is sent whole to `apply`, and every sentence is read from the state.
 * The log is the same format as a bot batch's observer log, so `replay` rebuilds a game from it and `analyze` (web/sim/analyze.js) reports on it.
 */
import { legalMoves, apply, viewFor, locate, isGuarded, isBacked, protector, hasPortal, hasResolve, caster, modeOf, cardsFor, deckFor, isWarlockMode, isV2Mode, isSlimMode, isPrepareAct, isExposureMode, isFirstLight, isSpentKissMode, deliberateChain, recoverAction, CARDS, CHAIN_MAX, cardName } from '../../src/index.js?v=47f5dd9';
import { LOG_SCHEMA, DEFAULT_LIMITS, POLICIES, gameFor, snapshot, keyOf } from './match.js?v=47f5dd9';
import { PROFILES } from './bot.js?v=47f5dd9';

export const AGENT_VERSION = 'agent/1';
const bare = (s) => { const { events, ...rest } = s; return rest; };
const SLOT = ['I', 'II', 'III'];

/** "Knight [0-knight-2]"; a hidden card (in a view) is just "a hidden card". */
const named = (s, c) => (c.hidden ? 'a hidden card' : `${cardName(s, c.key)} [${c.id}]`);
const nameOf = (s, id) => `${cardName(s, keyOf(id)) ?? id} [${id}]`;

/** A card anywhere in the game, said with whose it is and where it is: "p1's Knight [1-knight-3]", "Fireball [0-fireball-1] in p1's Chain". */
function whose(s, id) {
  const at = locate(s, id);
  if (!at) return nameOf(s, id);
  const { card, zone, p } = at;
  if (zone === 'hearts') return `p${p.idx}'s Heart`;
  if (zone === 'field' || zone === 'hand') return `p${p.idx}'s ${named(s, card)}`;
  return `${named(s, card)} in p${p.idx}'s ${zone === 'chain' ? `Chain (slot ${SLOT[card.slot ?? p.chain.indexOf(card)]})` : zone === 'discard' ? 'discard pile' : zone}`;
}

/** One legal move in words. `s` is the game it is legal in. */
export function describeMove(s, m) {
  const text = describeAny(s, m);
  // Warlock-Slim: no Field or Chain allowance; deploying, Recover and a Guardian move are the preparation, and attacking and casting are acts
  if (!isSlimMode(modeOf(s))) return text;
  if (m.type === 'wind') return `Deploy ${nameOf(s, m.cardId)} into slot ${SLOT[m.pos]} of your Chain; the Chain then reads ${m.keys.split(',').map((k) => cardName(s, k)).join(', ')} (preparation)`;
  if (m.type === 'release') { const w = caster(s, s.turn); return `Act: your ${nameOf(s, w.id)} casts your prepared spells and turns spent; they resolve top to bottom (slot I, II, III)`; }
  if (m.type === 'reguard') return `Move ${nameOf(s, m.cardId)} to guard ${whose(s, m.targetId)} (preparation; it stays ready)`;
  if (m.type === 'deploy') return `${text.replace(/ \((Field action|free: instant creature)\)$/, '')} (preparation)`;
  if (m.type === 'recover') return `${text.replace(/ \([^()]*Field action[^()]*\)$/, '')} (preparation)`;
  if (m.type === 'attack') return `${text.replace(/ \(Field action\)$/, '')} (act)`;
  return text.replace(/Field action/g, 'ordinary attack');
}
function describeAny(s, m) {
  const w = (id) => whose(s, id), me = `p${s.turn}`;
  switch (m.type) {
    case 'deploy': return m.dest === 'guard' ? `Deploy ${nameOf(s, m.cardId)} to guard ${w(m.targetId)} (Field action)` : `Deploy ${nameOf(s, m.cardId)} to your field${keyOf(m.cardId) === 'maniac' && !cardsFor(modeOf(s)).maniac.frenzy ? ' (enters spent, attacks anyway)' : ''}${cardsFor(modeOf(s))[keyOf(m.cardId)]?.instant ? ' (free: instant creature)' : ' (Field action)'}`;
    case 'attack': return `${m.bonus ? 'Second attack: ' : ''}${nameOf(s, m.cardId)} attacks ${w(m.targetId)}${m.bonus ? '' : ' (Field action)'}`;
    case 'reguard': return `Move ${nameOf(s, m.cardId)} to guard ${w(m.targetId)} (free, once a turn; it stays ready)`;
    case 'recover': return hasResolve(s, s.turn) ? `Recover: stand all ${me}'s spent creatures (${isWarlockMode(modeOf(s)) ? `Heaven’s Resolve; ${recoverAction(s) === 'chain' ? 'Magic' : 'Field'} action` : 'free: Heaven’s Resolve'})` : `Recover: stand ${me}'s spent Knights and Maniacs${isWarlockMode(modeOf(s)) ? ' and Warlocks' : ''} (${recoverAction(s) === 'chain' ? 'Magic' : 'Field'} action)`;
    case 'wind': return `Wind ${nameOf(s, m.cardId)} into slot ${SLOT[m.pos]} of the Chain (${m.pushes?.length ? `inserted: ${m.pushes.map((id) => nameOf(s, id)).join(' and ')} slide${m.pushes.length > 1 ? '' : 's'} one slot down` : deliberateChain(s) || m.pushes ? 'your chosen slot' : 'its next free slot'}); the Chain then reads ${m.keys.split(',').map((k) => cardName(s, k)).join(', ')} (Chain action)`;
    case 'release': { const w = caster(s, s.turn); return `Release the Chain: ${w ? `your ${nameOf(s, w.id)} casts it and turns spent; ` : ''}its spells resolve top to bottom (slot I, II, III) (Chain action)`; }
    case 'cast': return `Play the instant ${nameOf(s, m.cardId)}: ${m.spell === 'rally' ? `ready ${w(m.targetId)}` : `take ${w(m.targetId)}${m.toId ? `, it will guard ${w(m.toId)}` : ''}`} (free)`;
    case 'fireball': return `Fireball hits ${w(m.targetId)}`;
    case 'shift': return locate(s, m.targetId)?.zone === 'chain' ? `Shift returns ${w(m.targetId)} to its owner's hand` : `Shift returns ${w(m.targetId)} to its owner's hand`;
    case 'behind': return 'Behind You hits every unguarded creature, both players\' (yours too)';
    case 'shadow': return `Shadow Step: ${nameOf(s, m.attackerId)} attacks ${w(m.targetId)} (no Field action)`;
    case 'rally': return `Rally readies ${w(m.targetId)}`;
    case 'kiss': return `Witch’s Kiss takes ${w(m.targetId)}${m.toId ? `, it will guard ${w(m.toId)}` : ''}`;
    case 'finders': return `Finders Keepers takes ${w(m.targetId)}: it moves to your field (a creature is readied; a device stays spent)${m.toId ? `, and will guard ${w(m.toId)}` : ''}`;
    case 'skip': return `Skip ${nameOf(s, s.players[s.turn].chain[0].id)}: discard it with no effect`;
    case 'decline': return 'Decline the second attack';
    case 'summoned': return m.enter ? `Summoned Knight enters play${m.targetId ? ` and attacks ${w(m.targetId)} (no Field action)` : ' ready, without attacking'}` : `Encore: your Summoned Knight attacks ${w(m.targetId)} again`;
    case 'end': return 'End the turn';
    default: return m.id;
  }
}

/** A card in play with what it is doing: "Knight [0-knight-2] ready, backed". */
function inField(s, c) {
  if (c.hidden) return named(s, c);
  const tags = [];
  if (CARDS[c.key].kind === 'creature') tags.push(c.spent ? 'SPENT' : 'ready');
  if (c.key === 'guardian') tags.push(c.guards ? `guards ${c.guards === s.players[c.owner].hearts[0].id ? 'the Heart' : nameOf(s, c.guards)}` : 'guards nothing');
  if (c.key === 'knight' && isBacked(s, c)) tags.push('paired');
  if (c.key === 'warlock') tags.push(c.spent ? 'cannot cast until readied' : 'can cast your Chain');
  if (c.key !== 'guardian' && isGuarded(s, c)) tags.push('guarded');
  return `${named(s, c)}${tags.length ? ` (${tags.join(', ')})` : ''}`;
}
const list = (s, cs, f = (c) => named(s, c)) => (cs.length ? cs.map(f).join('; ') : '-');

/** The whole position as text. `s` may be a `viewFor` view (the other hand and the piles are then hidden). `moves: false` leaves out the legal-moves list. */
export function describeState(s, { gameId = null, moves = true } = {}) {
  const out = [];
  const used = !s.used ? '' : isSlimMode(modeOf(s)) ? `preparation ${s.used.prep ? 'used' : 'unused'}` : isPrepareAct(modeOf(s)) ? `Prepare ${s.used.prep ? 'used' : 'free'}, Act ${s.used.act ? 'used' : 'free'} (attack, release or Rest), Guardian move ${s.used.guard ? 'used' : 'free'}` : `Field action ${s.used.field ? 'used' : 'free'}, Chain action ${s.used.chain ? 'used' : 'free'}, Guardian move ${s.used.guard ? 'used' : 'free'}`;
  out.push(`${gameId ? `${gameId} | ` : ''}turn ${s.turnNumber} | ${s.phase === 'over' ? `GAME OVER, p${s.winner} wins` : `p${s.turn} to play | phase ${s.phase} | ${used}`}`);
  for (const p of s.players) {
    const h = p.hearts[0], prot = protector(s, p.idx), tags = [h.spent ? 'SPENT (one more blow ends the game)' : 'ready', ...(isGuarded(s, h) ? ['guarded'] : []), ...(prot ? [`an Angel would take the blow`] : [])];
    out.push('', `p${p.idx}${s.phase !== 'over' && p.idx === s.turn ? ' (to play)' : ''}: Heart ${tags.join(', ')} | pile ${p.deck.length}, hand ${p.hand.length}${p.dry ? ' | pile is empty' : ''}${hasPortal(s, p.idx) ? ' | has a Warp Portal' : ''}`);
    out.push(`  field:   ${list(s, p.field, (c) => inField(s, c))}`);
    out.push(`  chain:   ${Array.from({ length: CHAIN_MAX }, (_, i) => `${SLOT[i]} ${(c => c ? named(s, c) : '-')(p.chain.find((x, j) => (x.slot ?? j) === i))}`).join(' | ')}`);
    out.push(`  discard: ${list(s, p.discard)}`);
    out.push(`  hand:    ${p.hand.length && p.hand.every((c) => c.hidden) ? `${p.hand.length} hidden cards` : list(s, p.hand)}`);
  }
  if (s.phase === 'chain') {
    const head = s.players[s.turn].chain[0], next = s.castList?.[s.echo ?? 0], extra = head.key === 'encore' ? (next ? ` Encore casts ${cardName(s, next)} again (${(s.echo ?? 0) + 1} of ${s.castList.length} spells before it).` : isV2Mode(modeOf(s)) ? ' Encore has no spell before it, so it repeats this turn\u2019s last Field attack: that creature attacks again, free, even if spent (if there was none, or it is gone, skip it).' : ' Encore has no spell before it to cast: skip it.') : head.key === 'finders' ? (head.slot === 2 ? ' Finders Keepers is in slot III, so it can take.' : ' Finders Keepers is not in slot III, so it can only be skipped.') : '';
    out.push('', `The Chain of p${s.turn} is releasing: choose a target for ${named(s, head)}, or skip it.${extra} ${isSlimMode(modeOf(s)) ? 'Ready creatures may attack, and an unused preparation (not a spell) may be made, between spells.' : 'Instants, and the allowances not yet used, may still be played between spells.'}`);
  }
  if (s.phase === 'bonus') out.push('', `A second attack is on offer for ${nameOf(s, s.bonus.cardId)}: attack again or decline. Nothing else is legal.`);
  if (moves && s.phase !== 'over') {
    const all = legalMoves(s);
    out.push('', `Legal moves for p${s.turn} (${all.length}): number, id, what it does`);
    all.forEach((m, i) => out.push(`  ${String(i + 1).padStart(2)}. ${m.id}   ${describeMove(s, m)}`));
  }
  return out.join('\n');
}

/** What the engine's events say happened, in words, one sentence each. */
export function describeEvents(after) {
  const w = (id) => whose(after, id), out = [];
  for (const e of after.events) {
    switch (e.t) {
      case 'turn': out.push(`-- turn ${after.turnNumber}: p${e.p} begins`); break;
      case 'draw': out.push(`p${e.p} draws ${e.hidden ? 'a card' : nameOf(after, e.id)}`); break;
      case 'dry': out.push(`p${e.p}'s pile is empty`); break;
      case 'deploy': out.push(`${w(e.id)} is deployed`); break;
      case 'attack': out.push(`${w(e.id)} attacks ${w(e.hit)}${e.portal ? ' through the Warp Portal' : ''}`); break;
      case 'hit': out.push(keyOf(e.id) === 'heart' ? `${w(e.id)} takes its first blow and turns spent` : `${w(e.id)} is hit and turns spent`); break;
      case 'defeat': out.push(e.exchange ? `${nameOf(after, e.id)} spent ${w(e.exchange)} and is defeated for it by ${nameOf(after, e.by)}` : `${nameOf(after, e.id)} is defeated`); break;
      case 'rescue': out.push(`${nameOf(after, e.id)} takes the blow meant for ${nameOf(after, e.saved)} and is defeated`); break;
      case 'bonus': out.push('a second attack is on offer'); break;
      case 'reguard': out.push(`${w(e.id)} now guards ${e.to ? w(e.to) : 'nothing'}`); break;
      case 'recover': out.push(`p${e.p} recovers: ${e.free || e.all ? `all of p${e.p}’s spent creatures stand` : `p${e.p}’s spent Knights and Maniacs${isWarlockMode(modeOf(after)) ? ' and Warlocks' : ''} stand`}`); break;
      case 'wind': out.push(`${nameOf(after, e.id)} is ${isSlimMode(modeOf(after)) ? 'deployed' : 'wound'} into the Chain`); break;
      case 'release': out.push(`p${e.p} ${isSlimMode(modeOf(after)) ? 'casts the prepared spells' : 'releases the Chain'}${e.caster ? `: ${nameOf(after, e.caster)} casts it and turns spent` : ''}`); break;
      case 'finders': out.push(`Finders Keepers takes ${nameOf(after, e.id)} from p${e.from}: it now plays for p${e.by}`); break;
      case 'bind': out.push(`${w(e.id)} is held by ${nameOf(after, e.by)}: it can't be readied while that Jailer is in play`); break;
      case 'summon': out.push(`${nameOf(after, e.id)} enters play from the Chain`); break;
      case 'cast': out.push(`${nameOf(after, e.id)} is played (${e.from})`); break;
      case 'fireball': out.push(`Fireball hits ${w(e.hit)}`); break;
      case 'shift': out.push(`Shift returns ${nameOf(after, e.id)} to its owner's hand`); break;
      case 'return': out.push(`${nameOf(after, e.id)} goes back to its owner's hand (the card it guarded left play)`); break;
      case 'recall': out.push(`Shift returns ${nameOf(after, e.id)} to p${after.players.findIndex((p) => p.hand.some((c) => c.id === e.id))}'s hand`); break;
      case 'rally': out.push(`Rally readies ${w(e.id)}`); break;
      case 'behind': out.push(`Behind You hits ${e.hits.length} creature${e.hits.length === 1 ? '' : 's'}: ${e.hits.map((id) => nameOf(after, id)).join(', ') || 'none'}`); break;
      case 'shadow': out.push(`Shadow Step lets ${w(e.id)} attack`); break;
      case 'kiss': out.push(`Witch’s Kiss takes ${nameOf(after, e.id)} from p${e.from}'s ${e.zone}${e.to === 'field' ? `; it enters play ${isSpentKissMode(modeOf(after)) && locate(after, e.id)?.card.spent ? 'spent' : 'ready'}` : '; it goes to hand'}`); break;
      case 'finders': return `Finders Keepers takes ${w(m.targetId)}: it moves to your field, a creature readied`;
    case 'skip': out.push(`${nameOf(after, e.id)} is skipped`); break;
      case 'expose': out.push(`p${e.by}'s full release has finished: ${w(e.id)} is EXPOSED (spent for good); the next hit that reaches it defeats it`); break;
      case 'end': out.push(e.exposure ? `p${e.p}'s turn ends at once (first exposure)` : `p${e.p} ends the turn`); break;
      case 'full': out.push(`p${e.p}'s hand is full: no draw`); break;
      case 'win': out.push(`p${e.p} WINS`); break;
      default: out.push(e.t);
    }
  }
  return out;
}

/** The rules, short, with the cards read from the engine's own data. */
export function rulesText(mode) {
  const DECK = deckFor(mode), C = cardsFor(mode);
  const cards = Object.entries(C).filter(([k]) => k !== 'heart' && DECK[k]).map(([k, c]) => `  ${c.name} x${DECK[k]} (${c.instant ? 'instant ' : ''}${c.kind}): ${c.text}`);
  const W = isWarlockMode(mode);
  if (W) cards.unshift(`  Warlock x1, starts in your hand, outside the deck (creature): ${C.warlock.text}`);
  return [
    'FIELD + CHAIN, RESTRICTED. Two players, p0 goes first. Defeat the other player\'s Heart: the first successful attack on it turns it spent AND DEFEATS THE ATTACKER (so it has no second attack); a second successful attack, by another creature, defeats the Heart. It takes two creatures to defeat a Heart.',
    `Each player has a Heart and a starting Guardian guarding it, and shuffles a ${Object.values(DECK).reduce((a, b) => a + b, 0)}-card deck; hand 5; draw one at the start of your turn (no reshuffle). No HP, mana or counters.`,
    'Three rules: HIT a ready card turns it spent; a hit on a spent card defeats it (devices enter spent, so any hit defeats them). SPENT: one more hit defeats it; a spent creature cannot attack or be moved, but its effects still work (a spent Guardian still guards, a spent Angel still saves, a spent Lantern Keeper still lights). Exceptions printed on cards: a Maniac attacks even while spent, a Lantern Keeper lets your spent creatures attack as if ready, Shadow Step uses a spent attacker; Recover stands spent Knights and Maniacs (with a Heaven\'s Resolve, all your creatures), Rally any one creature. GUARD: a guarded card cannot be hit by attacks or spells (a Guardian guards one card; a Lantern Keeper, ready or spent, guards your other spent cards: creatures, devices, and a Heart after its first blow, never a Guardian or a Lantern Keeper; a Warp Portal lets your attacks ignore Guard). A Guardian whose card leaves play goes back to its owner\'s hand.',
    `A turn has two allowances, each once, any order: FIELD action (deploy, attack, or Recover${W ? '' : '; an instant creature, the Lantern Keeper or the Maniac, is deployed without it'}) and CHAIN action (wind a Fireball/Shift/Behind You/Shadow Step into the next free slot of your Chain, or Release the Chain). Instants (Rally, Witch\'s Kiss) and card effects never use an allowance; instants are played any time on your turn. MOVING A GUARDIAN is free once a turn: one ready Guardian may move onto another of your cards any time on your turn (never between a creature\'s two attacks). The Chain has three slots and resolves top to bottom (slot I, II, III); each spell may be skipped.`,
    W ? 'THE END OF THE PILES: while your own draw pile is empty, nothing of yours is guarded (your Guardians stay in play but guard nothing).' : 'THE END OF THE PILES: when your own draw pile is empty, you have no Guardians: the draw that empties it discards yours, and you cannot bring one into play after.',
    'Only Knights and Maniacs attack. An attack turns the attacker spent. An attack on a Heart with an Angel (ready or spent) defeats the Angel instead (the attacker survives, spent). "Attacks twice": the second attack comes straight after the first, nothing between. A Maniac attacks twice; a Knight attacks twice if you have another Knight ("paired").',
    ...(W ? ['DOERS AND PROTECTORS (this mode, overriding the lines above): Guardians, Angels and Lantern Keepers protect, and a card that protects is never guarded (no Guardian goes onto an Angel or a Keeper, and a Keeper never guards one). A Lantern Keeper guards your spent creatures and your spent Heart, never a device, and it does NOT let spent creatures attack: only a Maniac (its text) or a Shadow Step makes a spent attacker attack. A spent creature cannot attack, cast or move. Heaven\'s Resolve: your Recover readies all your creatures, and Recover always uses the Field action. A creature or device taken by Witch\'s Kiss enters as if just played. A card you take is yours.', 'WARLOCK MODE: the Maniac and the Lantern Keeper are NOT instant creatures here (deploying either uses the Field action). A Warp Portal opens ONCE: one Shadow Step attack of yours may hit a guarded card, then the Portal is defeated (so the second attack after it, or an Encore\'s recast, meets the guards again). Attacks CAN hit a Warp Portal here. You can Release only while you have a READY Warlock in play; it casts the Chain and turns spent as the release begins. Recover also readies Warlocks. A Warlock never attacks; it can be guarded, lit and hit like any creature. Encore casts EVERY spell this release cast before it again, one at a time in the same order, each a new cast with a new target (so Encore third repeats the first two spells); first in a release, or after only skipped spells, it has nothing to cast; you may skip any one of its casts (that skips only that cast). A defeated Warlock goes back to its owner’s hand (never to a discard pile), so you can deploy it again. Fireball can hit a SPENT Heart (that defeats it and wins the game); it can never hit a ready Heart or a guarded one, and an Angel does not stop a Fireball (it is not an attack). CHAIN SLOTS ARE PLACES here: a spell stays in its slot until it is cast or taken; a spell taken by a Kiss or a Shift leaves its slot empty (nothing slides up), Wind fills the lowest empty slot, and a release passes an empty slot. Finders Keepers works only from slot III (whatever happened to the slots above it): it takes ANY enemy creature or device except a Chain Warlock onto your field, guarded or not (a Guardian on it goes back to its owner’s hand); a creature is readied, a device stays spent, a Guardian taken guards the card of yours you choose. RALLY is a SPELL here: wound into your Chain, never played from hand. THE MANIAC (overriding every line above about it): it enters ready and attacks once at a time; it may also attack while spent (by any means), and is then defeated after that attack.'] : []),
    ...(isV2Mode(mode) ? ['WARLOCK V2 (this version, overriding the lines above): there are NO instants: Witch\u2019s Kiss and Rally are spells, wound into your Chain and cast by your Warlock in a release. There is NO second attack: Knights do not pair, and the card named Maniac enters ready and attacks once at a time; unlike other creatures it may also attack while spent, and is then defeated after that attack. Maniacs, Jailers and Summoned Knights are the attackers (Shadow Step can send them; Recover readies them). A creature a Jailer hits (and does not defeat) cannot be readied, by Recover or Rally, while that Jailer is in play on either side. There is NO Heaven\u2019s Resolve in this deck. The Summoned Knight is a SPELL: it can never be deployed from your hand, only wound into your Chain (a Kiss puts it in your hand); when the release casts it, it enters play ready as a Knight and may attack immediately an enemy card it could attack with the Field action, without using the Field action (then it is spent). An Encore that casts it again makes your ready Summoned Knight in play attack again. ANGELS AND PORTAL (V2): both Angels in the deck are the same card: each takes an attack on your Heart, as described above. Angels are protectors: never guarded. ENCORE AT THE TOP: an Encore with no spell cast before it in its release makes the creature of yours that made this turn\u2019s last Field attack attack again, free and even if spent (a Field attack before releasing sets this up); with no Field attack this turn, or that creature gone, it can only be skipped. The Warp Portal: while either player has one in play, every attack, both players\u2019, can hit guarded cards, but never a Heart; it stays until defeated. WARLOCK: it enters READY when deployed, so it can cast the turn it is deployed. RALLY: it can ready your own spent HEART (then the next attack that lands on it spends it again and defeats the attacker), or one of your spent creatures. HAND LIMIT: draw a card at the start of your turn unless you already hold seven or more. The first player skips their opening draw; the second player draws on theirs. FINDERS KEEPERS (this version): from slot III it takes ANY enemy creature or device except a Chain Warlock, guarded or not (a Guardian on the taken card goes back to its owner\u2019s hand). A creature taken is readied, even one a Jailer holds (the hold ends); a device stays spent; a Guardian taken guards the card of yours you choose. It gives no extra attack. The Warlock card is named the Chain Warlock. Nothing is ever discarded for it; a Kiss or a Shift can still put you over, and you simply stop drawing until you are under.'] : []),
    ...(isFirstLight(mode) ? ['FIRST LIGHT (this version, overriding the lines above about winding and the opening): each player starts with one of their two Angels already in play, ready, beside the Guardian on their Heart (the other Angel is still in the deck). WIND INSERTS: a spell may be wound into the lowest empty slot of your Chain or into any slot above it. If that slot is occupied, its spell and the spells right after it slide one slot down, up to the first empty slot; spells beyond that gap stay where they are, and wound spells keep their order. A full Chain takes no spell. The Chain still resolves slot I, II, III; Encore repeats the spells cast before it in this release; Finders Keepers takes only if it is in slot III when it resolves (an insertion can push it there).'] : []),
    ...(isSpentKissMode(mode) ? ['SPENT KISS TEST: every creature taken by Witch’s Kiss enters spent, including Guardians, Angels and Maniacs. Devices still enter spent; spells go to hand. Standing effects still work. This does not prevent Shadow Step or a spent Knight supporting a pair.'] : []),
    ...(isExposureMode(mode) ? ['CHAIN EXPOSURE (new games, revision two): choose any empty Chain slot when preparing a spell; resolve in slot order. Recover uses Magic instead of Battle, so it can accompany an attack or deployment but never a cast or preparation that turn. Behind You is your choice: cast it or skip. CHAIN EXPOSURE ( overriding every line above about the Heart and its first blow): a READY Heart can NOT be hit at all, by any attack (a paired Knight\u2019s second attack too), Shadow Step, Encore or Fireball. A release that BEGINS with all three Chain slots (I, II and III) filled exposes the enemy Heart: when the whole release has finished (every spell cast or skipped; skipped spells count), the enemy Heart turns spent for good, and YOUR TURN ENDS AT ONCE (an unused Field action, Guardian move or Witch\u2019s Kiss is lost). Exposure is not a hit: Guardians, Angels and Lantern Keepers do not stop it and no attacker is lost; they still protect the exposed Heart afterwards (a Lantern Keeper guards it at once). A spent (exposed) Heart is defeated by the next hit that reaches it: an attack (an Angel still takes it instead), a Fireball, a Shadow Step (one through your Warp Portal can pass its Guardian, as usual). Nothing readies a Heart: exposure is permanent. Once the enemy Heart is exposed, a later full release does not end your turn, and short releases work as usual. A Chain that was full but lost a spell (Shift, Kiss) before the release does not count.'] : []),
    ...(isSlimMode(mode) ? ['WARLOCK-SLIM TURN (this version, overriding every line above about the Field action, the Chain action, winding, releasing, the free Guardian move and the Warlock entering spent): PREPARE ONCE a turn: deploy one creature or device, OR deploy one spell into the next free slot of your Chain, OR Recover, OR move one ready Guardian onto another of your cards (it stays ready). ACT with your ready creatures in any order, each turning spent as it acts: an attacker attacks; the Warlock casts your prepared spells. Nothing else limits acting: a creature readied again may act again, and you may end the turn without using every creature. The Warlock enters READY when deployed. A spell just deployed may be cast at once. While spells are being cast, ready creatures may attack and an unused preparation may be made between spells (never a new spell, never a second casting); every spell must be cast or skipped before the turn ends. Shadow Step and the Summoned Knight attack as their own spell effect. Card effects never use or restore the preparation.'] : []),
    'Cards:', ...cards,
    'Full rules: docs/RULES.md. The engine decides what is legal: you only ever choose from the numbered list.',
  ].join('\n');
}

/**
 * Begin a game. Returns the game and its first records (the header and the first turn), in the format of a bot game's observer log.
 * `player` is the name both seats go under in the log and the reports (an agent plays both seats): "opus", "haiku", "agent"...
 */
export function startGame({ seed = 1, setup = null, gameId = null, player = 'agent', vs = null, agentSeat = 0 } = {}) {
  const game = gameFor(seed, setup);
  if (vs && !PROFILES[vs] && !POLICIES.includes(vs)) throw new Error(`Unknown bot "${vs}". Use ${[...Object.keys(PROFILES), ...POLICIES].join(', ')}.`);
  if (![0, 1].includes(agentSeat)) throw new Error('--agent-seat must be 0 or 1.');
  // With `vs`, the agent plays one seat and that bot plays the other: the game is named for both, so reports split by who played.
  const bots = vs ? (agentSeat === 0 ? [player, vs] : [vs, player]) : [player, player], id = gameId ?? (vs ? `${bots[0]}-${bots[1]}-s${seed}` : `${player}-s${seed}`);
  const records = [
    { k: 'game', schema: LOG_SCHEMA, gameId: id, seed, bots, setup, limits: DEFAULT_LIMITS, versions: { agent: AGENT_VERSION, deck: setup?.deck ?? deckFor(setup?.mode) }, initial: bare(game) },
    { k: 'turn', n: game.turnNumber, seat: game.turn, state: bare(game) },
  ];
  return { game, gameId: id, bots, records, vs: vs ? { bot: vs, agentSeat } : null };
}

/** Which of the legal moves a player meant: an id (`attack:0-knight-2:1-heart-1`), or its number in the printed list (`3`). Throws, saying what was wrong, if it matches none. */
export function pick(game, what) {
  const all = legalMoves(game), text = String(what).trim();
  const byId = all.find((m) => m.id === text);
  if (byId) return byId;
  if (/^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= all.length) return all[Number(text) - 1];
  throw new Error(`"${text}" is not a legal move now. Legal ids: ${all.map((m) => m.id).join(', ')}`);
}

/** Play one move. `i` is its number in the game, `note` the player's reason (kept in the log). Returns the new game, the records to append and the events in words. */
export function step(game, move, { i, note = null, decision = null } = {}) {
  const legal = legalMoves(game), after = apply(game, move), seat = game.turn;
  const foeHeart = game.players[1 - seat].hearts[0].id;
  const wins = legal.filter((m) => m.targetId === foeHeart && (m.type === 'attack' || m.type === 'shadow') && apply(game, m).winner === seat).map((m) => m.id);
  const head = game.phase === 'chain' ? game.players[seat].chain[0].id : undefined;
  const records = [{ k: 'act', i, n: game.turnNumber, seat, phase: game.phase, head, legal: legal.map((m) => m.id), wins: wins.length ? wins : undefined, move, decision: decision ?? { kind: 'agent', ...(note ? { note } : {}) }, events: after.events }];
  if (after.phase !== 'over' && after.turnNumber !== game.turnNumber) records.push({ k: 'turn', n: after.turnNumber, seat: after.turn, state: bare(after) });
  const said = describeEvents(after);
  // a declined second attack has no event of its own; until 19 Nov 2026 the turn usually ended with it (and said so), but a Guardian move left keeps it going
  if (!said.length) said.push(move.type === 'decline' ? `p${seat} declines the second attack` : `p${seat}: ${move.id}`);
  return { game: after, records, text: said, over: after.phase === 'over' };
}

/** The closing record of a game: a win (`completed`), or `abandon` with a reason (`aborted`, never counted as a result). */
export function finish(game, { actions, abandon = null, recent = [], ms = null } = {}) {
  const over = game.phase === 'over', status = over ? 'completed' : 'aborted', reason = over ? 'win' : 'abandoned';
  const diagnostic = over ? undefined : { reason, detail: abandon ?? 'stopped by the player', turn: game.turnNumber, action: actions, lastMoves: recent, position: snapshot(game) };
  return { k: 'end', status, reason, winner: over ? game.winner : null, turns: game.turnNumber, actions, ms, diagnostic, final: bare(game) };
}

/** The one-line summary of a finished game, as a `games.jsonl` line of a run. */
export const summary = (head, end, log) => ({ gameId: head.gameId, seed: head.seed, bots: head.bots, status: end.status, reason: end.reason, winner: end.winner, turns: end.turns, actions: end.actions, ms: end.ms, diagnostic: end.diagnostic, log });

/** A view for one seat, as text: the other hand stays hidden. */
export const describeSeat = (game, seat, opts) => describeState(viewFor(game, seat), opts);

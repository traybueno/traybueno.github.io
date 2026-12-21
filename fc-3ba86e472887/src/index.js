/** Field + Chain, Restricted: the whole public surface of the engine. */
import { DEFAULT_MODE, MODES, cardsFor, deckFor, isWarlockMode, isExposureMode, isFirstLight } from './cards.js?v=47f5dd9';
import { blankGame, viewFor } from './state.js?v=47f5dd9';
import * as original from './rules.js?v=47f5dd9';
import * as simple from './rules-simple.js?v=47f5dd9';
import * as onemove from './rules-onemove.js?v=47f5dd9';

export { CARDS, DECK, CHAIN_MAX, HAND_SIZE, REFERENCE, MODES, DEFAULT_MODE, cardsFor, referenceFor, deckFor, isWarlockMode, isV2Mode, isSlimMode, isPrepareAct, isExposureMode, isWarlockBase, isFirstLight, isSpentKissMode, handLimitFor } from './cards.js?v=47f5dd9';
export { viewFor };
/** These read only the card itself or where it lies, so they are the same in every mode. */
export const { locate, canAttack, inPlay, isCreature, kindOf, INSTANTS, offenceLeft } = original;

/** The mode a game is played in: `state.settings.mode` (a game made before modes existed is the original game). */
export const modeOf = (state) => (MODES[state?.settings?.mode] ? state.settings.mode : DEFAULT_MODE);
/** What a card is called in this game's mode (Warlock V2 prints its plain `knight` as the Maniac). A pure query: use it wherever a card is named to a player. */
export const cardName = (state, key) => cardsFor(modeOf(state))[key]?.name;
/** The rules of a game's mode. Everything below asks them, so a front end never needs to know which mode it is drawing. */
const rules = (state) => (modeOf(state) === 'simple-tokyo' ? simple : modeOf(state) === 'one-move' ? onemove : original);
/** Is this game played in One Move (src/rules-onemove.js)? */
export const isOneMove = (state) => modeOf(state) === 'one-move';

export const legalMoves = (s) => rules(s).legalMoves(s);
export const apply = (s, move) => rules(s).apply(s, move);
export const moveError = (s, move, moves) => rules(s).moveError(s, move, moves);
/** The ids of the mover's creatures that can act right now (attack, or cast the Chain), read off the legal moves. A pure query for a front end to mark them. */
export const actors = (s) => [...new Set(legalMoves(s).flatMap((m) => (m.type === 'attack' ? [m.cardId] : m.type === 'release' && caster(s, s.turn) ? [caster(s, s.turn).id] : [])))];
export const isGuarded = (s, c) => rules(s).isGuarded(s, c);
export const guardiansOf = (s, c) => rules(s).guardiansOf(s, c);
export const attackTargets = (s, seat, viaShadow = false, attacker = null) => rules(s).attackTargets(s, seat, viaShadow, attacker);      // `viaShadow`: an attack a Shadow Step makes (simple-tokyo and the Warlock mode open guarded cards to it with a Warp Portal)
export const hasPortal = (s, seat) => rules(s).hasPortal(s, seat);
export const hasResolve = (s, seat) => rules(s).hasResolve(s, seat);
export const isBacked = (s, c) => rules(s).isBacked(s, c);
export const canStrike = (s, c) => rules(s).canStrike(s, c);
/** Is `c` a Maniac that is defeated if it attacks while spent (the Warlock modes)? */
export const frenzied = (s, c) => original.frenzied(s, c);
export const protector = (s, seat) => rules(s).protector(s, seat);
export const inForce = (s, c) => rules(s).inForce(s, c);
export const affects = (s, c) => rules(s).affects(s, c);
export const outOfCards = (s, seat) => rules(s).outOfCards(s, seat);
/** The Warlock modes: the Warlock of `seat` that would cast a release now (its first ready one), or null; always null in the other modes, where no creature casts. */
export const caster = (s, seat) => (isOneMove(s) ? onemove.caster(s, seat) : isWarlockMode(modeOf(s)) ? original.caster(s, seat) ?? null : null);
/** Warlock V2: is this creature held by a Jailer (it can't be readied while that Jailer is in play)? Always false in the other modes. */
export const isBound = (s, c) => (isOneMove(s) ? onemove.isBound(s, c) : original.isBound(s, c));
/** Warlock V2: a player already holding this many cards or more skips their draw, with a 'full' event; null in the other modes, which have no limit. */
export const handLimit = (s) => original.handLimit(s);
/** The release preview and check (pure queries; docs/API.md): what releasing now surely costs your own side, and what could finish your Heart on the enemy's next turn. */
export const { releaseCost, heartThreats, deliberateChain, recoverAction, firstLight } = original;
/** Chain Exposure (docs/API.md): are all three of a seat's Chain slots filled (`fullChain`), and would releasing now expose the enemy Heart (`releaseExposes`)? Pure queries on public cards; `releaseExposes` is false in every other mode. */
export const fullChain = (s, seat) => original.fullChain(s, seat);
export const releaseExposes = (s, seat) => original.releaseExposes(s, seat);
/** Warlock V2 step 2: the `avengingangel` of `seat`'s that makes an attack on their creatures an exchange (`avenger`), and whether a Magic Angel wards their Heart from enemy spells. Undefined / false in the other modes. */
export const avenger = (s, seat) => original.avenger(s, seat);
export const hasMagicAngel = (s, seat) => original.hasMagicAngel(s, seat);

/** Public turn permissions and resolution context in First Light and its Kiss test. No hidden cards are read. */
export function turnActions(s) {
  if (!isFirstLight(modeOf(s)) || s.phase === 'over') return null;
  const followUp = s.phase === 'bonus' ? { cardId: s.bonus.cardId, free: !!s.bonus.free } : null;
  const head = s.phase === 'chain' ? s.players[s.turn].chain[0] : null;
  const repeat = head?.key === 'encore' ? s.castList?.[s.echo ?? 0] : null;
  return {
    seat: s.turn, turn: s.turnNumber,
    battle: s.used.field ? 'used' : followUp ? 'paused' : 'unused',
    magic: s.used.chain ? 'used' : followUp ? 'paused' : 'unused',
    casting: head ? { cardId: head.id, key: repeat ?? head.key, slot: head.slot ?? 0,
      encore: head.key === 'encore', repeat: repeat ? (s.echo ?? 0) + 1 : 0,
      total: head.key === 'encore' ? (s.castList?.length ?? 0) : 0 } : null,
    followUp,
  };
}

/**
 * A new game from a seed. `options.mode` picks the game mode (a key of `MODES`; the original game if left out). `options.deck` overrides the deck list,
 * `{ key: count }`; by default it is the mode's own (`deckFor(mode)`). The same seed and deck always deal the same game. Seat 0 plays first.
 */
export function newGame(seed = 1, { mode = DEFAULT_MODE, deck = deckFor(mode) } = {}) {
  if (!MODES[mode]) throw new Error(`No game mode "${mode}".`);
  const s = blankGame(seed, deck);
  s.settings.mode = mode;
  if (isExposureMode(mode)) s.settings.exposureRevision = 2;
  return rules(s).initialize(s);
}

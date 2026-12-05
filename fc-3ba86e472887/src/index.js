/** Field + Chain, Restricted: the whole public surface of the engine. */
import { DEFAULT_MODE, MODES, deckFor } from './cards.js?v=dbb0a43';
import { blankGame, viewFor } from './state.js?v=dbb0a43';
import * as original from './rules.js?v=dbb0a43';
import * as simple from './rules-simple.js?v=dbb0a43';

export { CARDS, DECK, CHAIN_MAX, HAND_SIZE, REFERENCE, MODES, DEFAULT_MODE, cardsFor, referenceFor, deckFor } from './cards.js?v=dbb0a43';
export { viewFor };
/** These read only the card itself or where it lies, so they are the same in every mode. */
export const { locate, canAttack, inPlay, isCreature, kindOf, INSTANTS, offenceLeft } = original;

/** The mode a game is played in: `state.settings.mode` (a game made before modes existed is the original game). */
export const modeOf = (state) => (MODES[state?.settings?.mode] ? state.settings.mode : DEFAULT_MODE);
/** The rules of a game's mode. Everything below asks them, so a front end never needs to know which mode it is drawing. */
const rules = (state) => (modeOf(state) === 'simple-tokyo' ? simple : original);

export const legalMoves = (s) => rules(s).legalMoves(s);
export const apply = (s, move) => rules(s).apply(s, move);
export const moveError = (s, move, moves) => rules(s).moveError(s, move, moves);
export const isGuarded = (s, c) => rules(s).isGuarded(s, c);
export const guardiansOf = (s, c) => rules(s).guardiansOf(s, c);
export const attackTargets = (s, seat, viaShadow = false) => rules(s).attackTargets(s, seat, viaShadow);      // `viaShadow`: an attack a Shadow Step makes (simple-tokyo and the Warlock mode open guarded cards to it with a Warp Portal)
export const hasPortal = (s, seat) => rules(s).hasPortal(s, seat);
export const hasResolve = (s, seat) => rules(s).hasResolve(s, seat);
export const isBacked = (s, c) => rules(s).isBacked(s, c);
export const canStrike = (s, c) => rules(s).canStrike(s, c);
export const protector = (s, seat) => rules(s).protector(s, seat);
export const inForce = (s, c) => rules(s).inForce(s, c);
export const affects = (s, c) => rules(s).affects(s, c);
export const outOfCards = (s, seat) => rules(s).outOfCards(s, seat);
/** Warlock mode: the Warlock of `seat` that would cast a release now (its first ready one), or null; always null in the other modes, where no creature casts. */
export const caster = (s, seat) => (modeOf(s) === 'warlock' ? original.caster(s, seat) ?? null : null);

/**
 * A new game from a seed. `options.mode` picks the game mode (a key of `MODES`; the original game if left out). `options.deck` overrides the deck list,
 * `{ key: count }`; by default it is the mode's own (`deckFor(mode)`). The same seed and deck always deal the same game. Seat 0 plays first.
 */
export function newGame(seed = 1, { mode = DEFAULT_MODE, deck = deckFor(mode) } = {}) {
  if (!MODES[mode]) throw new Error(`No game mode "${mode}".`);
  const s = blankGame(seed, deck);
  s.settings.mode = mode;
  return rules(s).initialize(s);
}

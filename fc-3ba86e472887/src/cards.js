/**
 * Every card in the game and its rules text. `kind` is the card's type:
 *   creature  stays on your side, is ready or spent
 *   device    stays on your side, enters spent and never readies (so any hit defeats it)
 *   spell     wound into your Chain with the Chain action (Fireball, Shift, Behind You, Shadow Step)
 *   instant   played from your hand for free, any time on your turn (Rally, Witch's Kiss)
 *   heart     one per player, never in a deck
 * `instant: true` marks an instant creature (the Lantern Keeper, and the Maniac since 19 Nov 2026): it is deployed like an instant, any time on your turn, without the Field action; it is a creature in every other way.
 * Spent means one more hit defeats a card, and a spent creature can't attack or move; its standing effect works ready or spent (19 Nov 2026, studies/2026-11-19-spent-audit). The Maniac's text and the Lantern Keeper's are the printed exceptions.
 * `attacks: true` marks the creatures that can attack. Everything else about a card is in rules.js.
 */
export const CARDS = {
  heart: { name: 'Heart', kind: 'heart', text: 'The first attack that lands spends it and defeats the attacker. The next defeats it, and you lose.' },
  knight: { name: 'Knight', kind: 'creature', attacks: true, text: 'Attacks. While you have another Knight in play, this one may attack twice in a row before turning spent.' },
  maniac: { name: 'Maniac', kind: 'creature', instant: true, attacks: true, text: 'Enters spent. Attacks twice, even while spent.' },
  guardian: { name: 'Guardian', kind: 'creature', text: 'Guards the card it’s on. Once a turn, you may move one ready Guardian to another of your cards. This uses no action.' },
  angel: { name: 'Angel', kind: 'creature', text: 'An attack on your Heart defeats this instead.' },
  lantern: { name: 'Lantern Keeper', kind: 'creature', instant: true, text: 'Your spent cards, other than Lantern Keepers, are guarded. Your spent Knights can still attack.' },
  portal: { name: 'Warp Portal', kind: 'device', text: 'Your attacks can hit guarded cards. Only spells can hit this.' },
  resolve: { name: 'Heaven’s Resolve', kind: 'device', text: 'Recover doesn’t use your Field action, and readies all your creatures.' },
  fireball: { name: 'Fireball', kind: 'spell', text: 'Hit any card except a Heart.' },
  shift: { name: 'Shift', kind: 'spell', text: 'Return an enemy Guardian, or a spell in the enemy’s Chain, to its owner’s hand.' },
  behind: { name: 'Behind You', kind: 'spell', text: 'Hit every creature, yours too.' },
  shadow: { name: 'Shadow Step', kind: 'spell', text: 'A Knight or Maniac of yours attacks, even if spent.' },
  rally: { name: 'Rally', kind: 'instant', text: 'Ready one of your spent creatures.' },
  // The Warlock mode's cards (3 Dec 2026, studies/2026-12-03-the-chain-has-a-body): in no other mode's deck.
  warlock: { name: 'Warlock', kind: 'creature', text: 'Casts your Chain.' },
  encore: { name: 'Encore', kind: 'spell', text: 'Cast the spell before this again.' },
  finders: { name: 'Finders Keepers', kind: 'spell', text: 'If this is third in your Chain, take an enemy creature that isn’t guarded, other than a Guardian or a Warlock.' },
  kiss: { name: 'Witch’s Kiss', kind: 'instant', text: 'Take any card but a Witch’s Kiss from a discard pile or the enemy’s Chain. Creatures (ready) and devices enter play for you; the rest go to your hand.' },
};

/** The deck each player shuffles: 26 cards (a second Lantern Keeper since 19 Nov 2026). Each player also starts with a Heart and a Guardian guarding it, both outside the deck. */
export const DECK = { knight: 4, maniac: 1, guardian: 2, angel: 2, lantern: 2, portal: 1, resolve: 1, fireball: 3, shift: 2, behind: 2, shadow: 2, rally: 2, kiss: 2 };

/** Cards each player draws at the start of the game. */
export const HAND_SIZE = 5;
/** Slots in each player's Chain. */
export const CHAIN_MAX = 3;

/**
 * The reference card: the rules every card shares, printed once so the card texts stay short (docs/REFERENCE.md says the same). Words only, no numbers.
 * It is structured so a front end can lay it out as a picture rather than a block of text; each part has a `topic` the front end may draw an icon for.
 *   turn   the turn in order: `steps` (Draw, then the two actions side by side, then End), `instants` (a band beside the whole turn), `note`
 *   cards  `states` (the life of a card: ready, spent, defeated, and what moves it on), then `rows` of one rule each, and the `goal`
 */
export const REFERENCE = {
  turn: {
    title: 'Your Turn',
    steps: [
      { topic: 'draw', name: 'Draw', text: 'Draw a card.' },
      { topic: 'actions', text: 'One of each, in either order, or skip either.', actions: [
        { topic: 'field', name: 'Field', options: ['Deploy', 'Attack', 'Recover (ready your spent Knights and Maniacs)'] },
        { topic: 'chain', name: 'Chain', options: ['Wind (a spell into the next free slot)', 'Release: top to bottom, I then II then III, skip any you like'] },
      ] },
      { topic: 'end', name: 'End', text: 'End your turn.' },
    ],
    instants: { topic: 'instant', name: 'Instants', text: 'Any time on your turn, instant creatures too.' },
    note: 'Instants, instant creatures and card effects never use your actions.',
  },
  cards: {
    title: 'The Cards',
    states: { topic: 'states', steps: ['Ready', 'Spent', 'Defeated'], by: 'hit', caption: 'Upright is ready; sideways is spent. Attacking spends the attacker.' },
    rows: [
      { topic: 'attack', text: 'Only Knights and Maniacs attack. “Attacks twice”: the second comes straight after, nothing between.' },
      { topic: 'spent', text: 'A spent creature can’t attack or move, but its effect still works: a spent Guardian still guards. Rally and Heaven’s Resolve ready any creature.' },
      { topic: 'device', text: 'Devices enter spent and never ready. Their effects always work.' },
      { topic: 'guard', text: 'A guarded card can’t be hit by attacks or spells. Guardians are never guarded. Once a turn, a ready Guardian may move to another of your cards, without using an action. If its card leaves play, it returns to your hand.' },
      { topic: 'pile', text: 'With your pile empty, you have no Guardians.' },
    ],
    goal: { topic: 'heart', text: 'Defeat the enemy Heart.' },
  },
};

/**
 * The game modes. `original` is the game as rules.js plays it and is the default; `simple-tokyo` is the shorter rulebook of rules-simple.js (27 Nov 2026).
 * A mode is chosen when the game is made (`newGame(seed, { mode })`) and kept in `state.settings.mode`; the deck is the same in both.
 */
export const DEFAULT_MODE = 'original';
export const MODES = {
  original: { name: 'Original', blurb: 'Two actions a turn: one for the table, one for the Chain.' },
  'simple-tokyo': { name: 'simple-tokyo', blurb: 'One thing a turn: draw, play a card, or use one.' },
  warlock: { name: 'Warlock', blurb: 'Your Warlock casts your Chain, and turns spent doing it.' },
};
/** The Warlock mode's deck (3 Dec 2026): the original less one Fireball, plus two Encores and one Finders Keepers, 28 cards. Each player's Warlock starts in hand, outside the deck. */
const WARLOCK_DECK = { ...DECK, fireball: 2, encore: 2, finders: 1 };
/** The deck a mode shuffles: simple-tokyo has no Rally (29 Nov 2026: readying is a turn's one thing, so a Rally did nothing a creature can't do itself). */
export const deckFor = (mode = DEFAULT_MODE) => (mode === 'simple-tokyo' ? Object.fromEntries(Object.entries(DECK).filter(([k]) => k !== 'rally')) : mode === 'warlock' ? WARLOCK_DECK : DECK);
/** What simple-tokyo prints differently: the eight texts that change, and no instant creatures. A card not listed is the same in both modes. */
const SIMPLE_CARDS = {
  knight: { text: 'Attacks.' },
  maniac: { instant: false, text: 'Attacks twice. Attacking never defeats it.' },
  guardian: { text: 'Guards the card it is on. It may move to another of your cards.' },
  lantern: { instant: false, text: 'Your spent cards are guarded.' },
  portal: { text: 'Your Shadow Steps can hit guarded cards.' },
  resolve: { text: 'At the end of your turn, ready all your creatures.' },
  shadow: { text: 'A Knight or Maniac of yours attacks. If it is spent, it stays spent.' },
  kiss: { text: 'Take any card but a Witch’s Kiss from a discard pile or the enemy’s Chain, and play it.' },
};
const SIMPLE_ALL = Object.fromEntries(Object.entries(CARDS).map(([key, c]) => [key, { ...c, ...SIMPLE_CARDS[key] }]));
/** Every card as a mode prints it (`{ key: { name, kind, text, ... } }`): `CARDS` itself for the original game. A front end draws card faces from this. */
/** What the Warlock mode prints differently (studies/2026-12-04-warlock-proving): round 1, the Warp Portal opens guarded cards only to Shadow Steps, so it goes through the Chain and the Warlock; round 2, the Maniac is not an instant creature; round 4, a defeated Warlock goes back to its owner's hand, Encore casts every spell before it again, and a Fireball can hit a spent Heart. */
const WARLOCK_CARDS = {
  portal: { text: 'One Shadow Step of yours can hit a guarded card. Then this is defeated.' },      // 4 Dec 2026 (studies/2026-12-04-portal): it opens once, and attacks can hit it; round 1 read "Your Shadow Steps can hit guarded cards. Only spells can hit this."
  maniac: { instant: false },          // round 2 (4 Dec 2026): deploying a Maniac uses the Field action; its text is unchanged
  // round 4 (4 Dec 2026, ROUND-4.md): the Chain decides. The caster comes back, a full Chain pays more, and a Fireball can finish a spent Heart
  warlock: { text: 'Casts your Chain. When defeated, it goes back to your hand.' },
  encore: { text: 'Cast the spells before this again.' },
  fireball: { text: 'Hit any card. A Heart only once it is spent.' },
  // Doers and Protectors (4 Dec 2026, studies/2026-12-04-elegance/REDESIGN.md): the Keeper guards spent creatures and a spent Heart only, the Resolve no longer makes Recover free, and a Kissed card enters as if just played
  lantern: { text: 'Your spent creatures and your spent Heart are guarded.', instant: false },      // 4 Dec 2026, designer: not an instant creature either, so deploying a Keeper uses the Field action and the mode has no instant creatures
  resolve: { text: 'Your Recover readies all your creatures.' },
  kiss: { text: 'Take any card but a Witch’s Kiss from a discard pile or the enemy’s Chain. Creatures and devices enter play for you; the rest go to your hand.' },
};
const WARLOCK_ALL = Object.fromEntries(Object.entries(CARDS).map(([key, c]) => [key, { ...c, ...WARLOCK_CARDS[key] }]));
export const cardsFor = (mode = DEFAULT_MODE) => (mode === 'simple-tokyo' ? SIMPLE_ALL : mode === 'warlock' ? WARLOCK_ALL : CARDS);

/** The reference card of simple-tokyo, in the same shape as `REFERENCE`. */
const REFERENCE_SIMPLE = {
  turn: {
    title: 'Your Turn',
    steps: [
      { topic: 'actions', text: 'Do one thing. Then your turn ends.', actions: [
        { topic: 'field', name: 'Play', options: ['A creature or device onto your side', 'A spell into your Chain', 'An instant'] },
        { topic: 'chain', name: 'Use', options: ['Attack with a Knight or Maniac', 'Move a Guardian', 'Release your Chain'] },
      ] },
      { topic: 'draw', name: 'Or draw', text: 'Draw a card instead.' },
    ],
    instants: { topic: 'chain', name: 'Release', text: 'Top to bottom; skip any.' },      // (printed down the side of the card: it has to stay short)
    note: 'Nothing draws for you. A Maniac’s two attacks, and a whole Chain, are one thing.',
  },
  cards: {
    title: 'The Cards',
    states: { topic: 'states', steps: ['Ready', 'Spent', 'Defeated'], by: 'hit', caption: 'Upright is ready; sideways is spent. Attacking costs the attacker the same step.' },
    rows: [
      { topic: 'attack', text: 'A spent attacker may attack once more, and is defeated by it.' },
      { topic: 'spent', text: 'Nothing readies by itself. A spent card stays spent; devices enter spent.' },
      { topic: 'guard', text: 'A guarded card can’t be hit by attacks or spells. A card that guards is never guarded. If a Guardian’s card leaves play, it returns to your hand.' },
      { topic: 'pile', text: 'With your pile empty, none of your cards are guarded.' },
    ],
    goal: { topic: 'heart', text: 'Defeat the enemy Heart.' },
  },
};
/** The reference card of the Warlock mode: the original's, with the lines the Warlock changes. */
const REFERENCE_WARLOCK = {
  turn: {
    ...REFERENCE.turn,
    instants: { ...REFERENCE.turn.instants, text: 'Any time on your turn.' },      // no instant creatures in this mode (the Maniac since round 2, the Lantern Keeper since 4 Dec 2026)
    note: 'Instants and card effects never use your actions.',
    steps: [
      { topic: 'draw', name: 'Draw', text: 'Draw a card. You start with a Warlock in hand.' },
      { topic: 'actions', text: 'One of each, in either order, or skip either.', actions: [
        { topic: 'field', name: 'Field', options: ['Deploy', 'Attack', 'Recover (ready your spent Knights, Maniacs and Warlocks)'] },
        { topic: 'chain', name: 'Chain', options: ['Wind (a spell into the next free slot)', 'Release: your ready Warlock casts it, top to bottom, skip any'] },
      ] },
      REFERENCE.turn.steps[2],
    ],
  },
  cards: {
    ...REFERENCE.cards,
    states: { ...REFERENCE.cards.states, caption: 'Upright is ready; sideways is spent. Attacking or casting spends a creature.' },
    // Doers and Protectors (4 Dec 2026): the rows the new rules change; attack and device rows are the original's
    rows: REFERENCE.cards.rows.map((r) => ({
      spent: { topic: 'spent', text: 'A spent creature can’t attack, cast or move, but what it guards or protects still holds. Rally and Heaven’s Resolve ready any creature.' },
      guard: { topic: 'guard', text: 'Guardians, Angels and Lantern Keepers protect: a card that protects is never guarded. A guarded card can’t be hit by attacks or spells. Once a turn, a ready Guardian may move to another of your cards, without using an action. If its card leaves play, it returns to your hand.' },
      pile: { topic: 'pile', text: 'With your pile empty, nothing of yours is guarded.' },
    }[r.topic] ?? r)),
  },
};
/** The reference card of a mode: `REFERENCE` for the original game. */
export const referenceFor = (mode = DEFAULT_MODE) => (mode === 'simple-tokyo' ? REFERENCE_SIMPLE : mode === 'warlock' ? REFERENCE_WARLOCK : REFERENCE);

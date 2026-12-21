/**
 * Every card in the game and its rules text. `kind` is the card's type:
 *   creature  stays on your side, is ready or spent
 *   device    stays on your side, enters spent and never readies (so any hit defeats it)
 *   spell     wound into your Chain with the Chain action (Fireball, Shift, Behind You, Shadow Step)
 *   instant   played from your hand for free, any time on your turn (Rally, Witch's Kiss)
 *   heart     one per player, never in a deck
 * `instant: true` marks an instant creature (the Lantern Keeper, and the Maniac since 19 Nov 2026): it is deployed like an instant, any time on your turn, without the Field action; it is a creature in every other way.
 * Spent means one more hit defeats a card, and a spent creature can't attack or move; its standing effect works ready or spent (19 Nov 2026, studies/2026-11-19-spent-audit). The Maniac's text and the Lantern Keeper's are the printed exceptions.
 * `attacks: true` marks the creatures that can attack. `winds: true` marks a creature that can also be wound into a Chain like a spell (Warlock V2's Summoned Knight). Everything else about a card is in rules.js.
 */
export const CARDS = {
  heart: { name: 'Heart', kind: 'heart', text: 'The first attack that lands spends it and defeats the attacker. The next defeats it, and you lose.' },
  knight: { name: 'Knight', kind: 'creature', attacks: true, text: 'Attacks. While you have another Knight in play, this one may attack twice in a row before turning spent.' },
  maniac: { name: 'Maniac', kind: 'creature', instant: true, attacks: true, text: 'Enters spent. Attacks twice, even while spent.' },
  guardian: { name: 'Guardian', kind: 'creature', text: 'Guards the card it’s on. Once a turn, you may move one ready Guardian to another of your cards. This uses no action.' },
  angel: { name: 'Angel', kind: 'creature', text: 'An attack on your Heart defeats this instead.' },
  lantern: { name: 'Lantern Keeper', kind: 'creature', instant: true, text: 'Your spent cards, other than Guardians and Lantern Keepers, are guarded. Your spent Knights can still attack.' },
  portal: { name: 'Warp Portal', kind: 'device', text: 'Your attacks can hit guarded cards. Only spells can hit this.' },
  resolve: { name: 'Heaven’s Resolve', kind: 'device', text: 'Recover doesn’t use your Field action, and readies all your creatures.' },
  fireball: { name: 'Fireball', kind: 'spell', text: 'Hit any card except a Heart.' },
  shift: { name: 'Shift', kind: 'spell', text: 'Return an enemy Guardian, or a spell in the enemy’s Chain, to its owner’s hand.' },
  behind: { name: 'Behind You', kind: 'spell', text: 'Hit every creature, yours too.' },
  shadow: { name: 'Shadow Step', kind: 'spell', text: 'A Knight or Maniac of yours attacks, even if spent.' },
  rally: { name: 'Rally', kind: 'instant', text: 'Ready one of your spent creatures.' },
  // The Warlock mode's cards (3 Dec 2026, studies/2026-12-03-the-chain-has-a-body): in no other mode's deck.
  warlock: { name: 'Chain Warlock', kind: 'creature', text: 'Casts your Chain.' },      // named Chain Warlock 7 Dec 2026 (designer); the modes keep their names
  encore: { name: 'Encore', kind: 'spell', text: 'Cast the spell before this again.' },
  finders: { name: 'Finders Keepers', kind: 'spell', text: 'If third in your Chain, take an enemy creature or device except a Chain Warlock; ready it if it’s a creature.' },      // every Warlock mode since 8 Dec 2026 (V2 had it from 7 Dec)
  kiss: { name: 'Witch’s Kiss', kind: 'instant', text: 'Take any card but a Witch’s Kiss from a discard pile or the enemy’s Chain. Creatures (ready) and devices enter play for you; the rest go to your hand.' },
  // Warlock V2's Knights (5 Dec 2026, studies/2026-12-05-playtest-notes/HOOKS.md, step 1): in no other mode's deck.
  jailer: { name: 'Jailer', kind: 'creature', attacks: true, text: 'Attacks. A creature it hits can’t be readied while this is in play.' },
  summoned: { name: 'Summoned Knight', kind: 'creature', attacks: true, winds: true, text: 'Attacks. It can be wound into your Chain. When cast, it enters play and may attack.' },
  // Warlock V2's second Angel (6 Dec 2026, studies/2026-12-06-heaven/ANGELS-AND-PORTAL.md): in no other mode's deck.
  magicangel: { name: 'Magic Angel', kind: 'creature', text: 'Enemy spells can’t hit your Heart.' },      // out of every deck since 7 Dec 2026
  // Warlock V2's other Angel (the 6 Dec 2026 ability; its own key since 7 Dec 2026, when `angel` went back to its original ability): in no other mode's deck.
  avengingangel: { name: 'Angel', kind: 'creature', text: 'An enemy creature that spends one of your creatures is defeated.' },
};

/** The deck each player shuffles: 26 cards (a second Lantern Keeper since 19 Nov 2026). Each player also starts with a Heart and a Guardian guarding it, both outside the deck. */
export const DECK = { knight: 4, maniac: 1, guardian: 2, angel: 2, lantern: 2, portal: 1, resolve: 1, fireball: 3, shift: 2, behind: 2, shadow: 2, rally: 2, kiss: 2 };

/** Cards each player draws at the start of the game. */
export const HAND_SIZE = 5;
/** Warlock V2 (7 Dec 2026, designer): a player draws unless they already hold this many cards or more (one more than the opening six). Nothing is discarded. Other modes have no limit (null). */
export const handLimitFor = (mode) => (isV2Mode(mode) ? 7 : null);
/** Slots in each player's Chain. */
export const CHAIN_MAX = 3;

/**
 * The reference card: the rules every card shares, printed once so the card texts stay short (docs/REFERENCE.md says the same). Words only, no numbers.
 * It is structured so a front end can lay it out as a picture rather than a block of text; each part has a `topic` the front end may draw an icon for.
 *   turn   the turn in order: `steps` (Draw, then the two actions side by side, then End), `instants` (a band beside the whole turn), `note`
 *          (the actions step may carry a `lead`, a line printed above its two boxes)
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
 * `archived: true` (10 Dec 2026, designer): the mode is retired from the interface (only Original and Warlock are offered); its rules stay in the engine for scripts and old logs.
 */
export const DEFAULT_MODE = 'original';
export const MODES = {
  original: { name: 'Original', blurb: 'Two actions a turn: one for the table, one for the Chain.' },
  'simple-tokyo': { name: 'simple-tokyo', blurb: 'One thing a turn: draw, play a card, or use one.', archived: true },
  warlock: { name: 'Warlock', blurb: 'Your Warlock casts your Chain, and turns spent doing it.' },
  'prepare-act': { name: 'Prepare & Act', blurb: 'Warlock, with a turn of Prepare and Act: deploy, then attack, release or rest.', archived: true },
  warlock2: { name: 'Warlock V2', blurb: 'Warlock, with Kiss and Rally as spells and two new Knights.', archived: true },
  'warlock-slim': { name: 'Warlock-Slim', blurb: 'Prepare once, then act with every ready creature.', archived: true },
  'one-move': { name: 'One Move', blurb: 'One move a turn: play a card, use a ready one, or Rest.', archived: true },
  // 15 Dec 2026 (studies/2026-12-15-payoff-arc): the Warlock mode with a new way to win, offered for a playtest beside the other modes (`experimental`). Built on V2 first; moved onto the Warlock mode the same day (designer: V2 was the wrong base)
  'chain-exposure': { name: 'Chain Exposure (test)', blurb: 'Experimental Warlock: choose your spell slots. Recover uses Magic. A ready Heart can’t be hit. Cast a full Chain to the end to expose the enemy Heart for good; your turn ends, then one hit wins.', experimental: true, archived: true },
  // 18 Dec 2026 (designer brief README-First-Light.md): the Warlock mode with two changes, offered as the newest experimental mode
  'first-light': { name: 'First Light (test)', blurb: 'Experimental Warlock: each player starts with an Angel in play. A new spell can go into any Chain slot up to the first empty one, pushing the spells there down.', experimental: true },
  'first-light-kiss-test': { name: 'First Light — Spent Kiss (test)', blurb: 'First Light with the same starting Angel and spell insertion. Only Witch’s Kiss changes: creatures return spent; spells still go to hand.', experimental: true },
};
/** Does `mode` play Warlock V2's cards (V2 itself, or Warlock-Slim, which is V2 with a different turn)? */
export const isV2Mode = (mode) => mode === 'warlock2' || mode === 'warlock-slim';
/** Chain Exposure (15 Dec 2026, studies/2026-12-15-payoff-arc): the Warlock deck, with a new Heart objective and revision-two preparation/recovery (rules.js `exposure`). */
export const isExposureMode = (mode) => mode === 'chain-exposure';
/** First Light (18 Dec 2026, experimental): the Warlock mode, except each player starts with their second Angel in play, and a spell may be inserted into the Chain (rules.js `firstLight`). */
export const isFirstLight = (mode) => mode === 'first-light' || isSpentKissMode(mode);
/** Isolated First Light comparison: Kiss returns every creature spent. */
export const isSpentKissMode = (mode) => mode === 'first-light-kiss-test';
/** Warlock-Slim (7 Dec 2026, designer): V2 with one preparation a turn and no limit on acting but readiness. */
export const isSlimMode = (mode) => mode === 'warlock-slim';
/** Is `mode` one of the Warlock modes (`warlock`; `warlock2`, which is the Warlock mode plus the changes behind `v2` in rules.js; or `warlock-slim`)? */
export const isWarlockMode = (mode) => isWarlockBase(mode) || isPrepareAct(mode) || isV2Mode(mode);
/** Does `mode` play the Warlock mode's own deck, cards and turn (the Warlock mode itself, or Chain Exposure, which revises the Heart objective and Magic choices)? A front end asks this for the Warlock card's words (Cast, Deploy). */
export const isWarlockBase = (mode) => mode === 'warlock' || isExposureMode(mode) || isFirstLight(mode);      // (First Light: the Warlock mode's deck, cards and turn too)
/** Prepare & Act (10 Dec 2026, designer): the Warlock mode's cards and deck with a turn of one Prepare (deploy any card) and one Act (attack, release or rest), and a Guardian that stays when its card leaves play. */
export const isPrepareAct = (mode) => mode === 'prepare-act';
/** The Warlock mode's deck (3 Dec 2026): the original less one Fireball, plus two Encores and one Finders Keepers, 28 cards. Each player's Warlock starts in hand, outside the deck. */
const WARLOCK_DECK = { ...DECK, fireball: 2, encore: 2, finders: 1 };
/** Warlock V2's deck (5 Dec 2026, step 1 of the hooks set): the Warlock mode's, with two of the four Knights made a Jailer and a Summoned Knight, 28 cards. Step 2 (6 Dec 2026): one of the two Angels is a Magic Angel. Step 4 (6 Dec 2026, designer): Heaven's Resolve is retired for now. 7 Dec 2026 (designer): the original Maniac is retired and one plain Knight remains, printed as the Maniac (key `knight`, `WARLOCK2_CARDS`), 25 cards. Later on 7 Dec 2026 (designer): the two Angels are one original Angel and one `avengingangel`; the Magic Angel is out. Later still (designer, while the deck is being reworked): both Angels are the original Angel (`avengingangel` stays printable but is in no deck). Then (designer): three plain Knights, still printed as the Maniac, 27 cards. 9 Dec 2026 (designer, from studies/2026-12-08-v2-tuning/REPORT-STAGE2.md): one Guardian and one Shift fewer, 25 cards (the Guardian that starts on each Heart is outside the deck and stays). */
const WARLOCK2_DECK = (({ resolve, maniac, ...rest }) => ({ ...rest, knight: 3, jailer: 1, summoned: 1, angel: 2, guardian: 1, shift: 1 }))(WARLOCK_DECK);
/** The deck a mode shuffles: simple-tokyo has no Rally (29 Nov 2026: readying is a turn's one thing, so a Rally did nothing a creature can't do itself). */
/** One Move's deck (10 Dec 2026, studies/2026-12-10-one-move/DESIGN.md): 24 cards. Each player's Heart and Chain Warlock are outside it. */
const ONEMOVE_DECK = { knight: 4, maniac: 1, jailer: 1, guardian: 3, angel: 1, lantern: 1, portal: 1, resolve: 1, fireball: 2, shadow: 2, encore: 1, behind: 1, shift: 1, kiss: 1, rally: 1, summoned: 1, finders: 1 };
export const deckFor = (mode = DEFAULT_MODE) => (mode === 'one-move' ? ONEMOVE_DECK : mode === 'simple-tokyo' ? Object.fromEntries(Object.entries(DECK).filter(([k]) => k !== 'rally')) : isWarlockBase(mode) || isPrepareAct(mode) ? WARLOCK_DECK : isV2Mode(mode) ? WARLOCK2_DECK : DECK);
/** What simple-tokyo prints differently: the eight texts that change, and no instant creatures. A card not listed is the same in both modes. */
const SIMPLE_CARDS = {
  knight: { text: 'Attacks.' },
  maniac: { instant: false, text: 'Attacks twice. Attacking never defeats it.' },
  guardian: { text: 'Guards the card it is on. It may move to another of your cards.' },
  lantern: { instant: false, text: 'Your spent cards, other than Guardians and Lantern Keepers, are guarded.' },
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
  // round 2 (4 Dec 2026): deploying a Maniac uses the Field action. 8 Dec 2026 (designer): it enters ready, attacks once at a time, and may attack while spent, which defeats it (`frenzy`)
  maniac: { instant: false, frenzy: true, text: 'Attacks. It can also attack while spent, but is then defeated.' },
  rally: { kind: 'spell' },      // 8 Dec 2026 (designer): Rally is wound and cast, in every Warlock mode
  // round 4 (4 Dec 2026, ROUND-4.md): the Chain decides. The caster comes back, a full Chain pays more, and a Fireball can finish a spent Heart
  warlock: { text: 'Casts your Chain. When defeated, it goes back to your hand.' },
  encore: { text: 'Cast the spells before this again.' },
  fireball: { text: 'Hit any card. A Heart only once it is spent.' },
  // Doers and Protectors (4 Dec 2026, studies/2026-12-04-elegance/REDESIGN.md): the Keeper guards spent creatures and a spent Heart only, the Resolve no longer makes Recover free, and a Kissed card enters as if just played
  lantern: { text: 'Your spent Heart and spent creatures are guarded, except Guardians, Angels and Lantern Keepers.', instant: false },      // 4 Dec 2026, designer: not an instant creature either, so deploying a Keeper uses the Field action and the mode has no instant creatures
  resolve: { text: 'Your Recover readies all your creatures.' },
  kiss: { text: 'Take any card but a Witch’s Kiss from a discard pile or the enemy’s Chain. Creatures and devices enter play for you; the rest go to your hand.' },
};
const WARLOCK_ALL = Object.fromEntries(Object.entries(CARDS).map(([key, c]) => [key, { ...c, ...WARLOCK_CARDS[key] }]));
/**
 * What Warlock V2 prints differently from the Warlock mode (5 Dec 2026, step 1 of studies/2026-12-05-playtest-notes/HOOKS.md): no instants (Witch's Kiss and Rally are spells,
 * wound and cast by the Warlock), and no Knight pairs. Step 2 (6 Dec 2026, studies/2026-12-06-heaven/ANGELS-AND-PORTAL.md): the Warp Portal opens guarded cards (never a Heart) to every attack, both players', and stays.
 */
const WARLOCK2_CARDS = {
  kiss: { kind: 'spell' },
  rally: { kind: 'spell', text: 'Ready your Heart, or one of your spent creatures.' },      // 6 Dec 2026 playtest: a spent Heart can come back
  knight: { name: 'Maniac', frenzy: true, text: 'Attacks. It can also attack while spent, but is then defeated.' },      // 7 Dec 2026: the plain Knight takes the retired Maniac's name and art. 8 Dec 2026: and the Maniac's new rule (`frenzy`)
  summoned: { kind: 'spell', text: 'When cast, it enters play as a Knight and may attack immediately.' },      // 6 Dec 2026, designer: a spell, so it is only ever wound, never deployed from the hand; once in play it is a creature that attacks
  portal: { text: 'Attacks can hit guarded cards, but not a Heart.' },
};
const WARLOCK2_ALL = Object.fromEntries(Object.entries(WARLOCK_ALL).map(([key, c]) => [key, { ...c, ...WARLOCK2_CARDS[key] }]));
/** What Chain Exposure prints differently from the Warlock mode: the Heart objective and the Magic cost of Recover on Heaven’s Resolve. Rally already readies creatures only. */
const EXPOSURE_CARDS = {
  resolve: { text: 'Your Recover readies all your creatures. Recover uses your Magic action.' },
  heart: { text: 'Can’t be hit while ready. When the enemy finishes casting a Chain that began with all three slots filled, this turns spent for good and their turn ends. A hit while it is spent defeats it.' },
};
const EXPOSURE_ALL = Object.fromEntries(Object.entries(WARLOCK_ALL).map(([key, c]) => [key, { ...c, ...EXPOSURE_CARDS[key] }]));
/** What Warlock-Slim prints differently from V2: the Guardian's move is a preparation, and the Warlock casts prepared spells and no longer enters spent. */
const SLIM_CARDS = {
  guardian: { text: 'Guards the card it’s on. While ready, you may prepare by moving it to another of your cards.' },
  warlock: { text: 'Casts your prepared spells. It goes back to your hand when defeated.' },
};
const SLIM_ALL = Object.fromEntries(Object.entries(WARLOCK2_ALL).map(([key, c]) => [key, { ...c, ...SLIM_CARDS[key] }]));
/** What One Move prints: every card it plays, rewritten from first principles (10 Dec 2026). Kiss, Rally and the Summoned Knight are spells; no instants. */
const ONEMOVE_CARDS = {
  heart: { text: 'A hit spends it. A hit while it is spent defeats it, and you lose.' },
  warlock: { text: 'Use: cast your Chain. When defeated, it goes back to your hand.' },
  knight: { text: 'Attacks. Another ready Knight of yours may attack alongside it.' },
  maniac: { instant: false, text: 'Attacks, even while spent.' },
  jailer: { text: 'Attacks, then stands on the card it hit. That card can’t ready while the Jailer stands on it.' },
  guardian: { text: 'Guards the card it stands on. Use: move it to another of your cards.' },
  angel: { text: 'If your Heart would be defeated, this is defeated instead.' },
  lantern: { instant: false, text: 'Your spent creatures are guarded.' },
  portal: { text: 'Your attacks can hit guarded cards.' },
  resolve: { text: 'Attacking doesn’t spend your attackers.' },
  fireball: { text: 'Hit an enemy card.' },
  shadow: { text: 'One of your attackers attacks, even if spent.' },
  encore: { text: 'Cast the spell above this again.' },
  behind: { text: 'Hit every creature, yours too.' },
  shift: { text: 'Return an enemy card in play, other than a Heart, to its owner’s hand.' },
  kiss: { kind: 'spell', text: 'Take a spell from the enemy’s Chain into your hand.' },
  rally: { kind: 'spell', text: 'Ready one of your cards.' },
  summoned: { kind: 'spell', text: 'Enters play as a ready Knight.' },
  finders: { text: 'Take a spent enemy creature or device.' },
};
const ONEMOVE_ALL = Object.fromEntries(Object.entries(CARDS).map(([key, c]) => [key, { ...c, ...ONEMOVE_CARDS[key] }]));
/** What Prepare & Act prints differently from the Warlock mode: Recover is called Rest. */
const PA_ALL = { ...WARLOCK_ALL, resolve: { ...WARLOCK_ALL.resolve, text: 'Your Rest readies all your creatures.' } };
/** 20 Dec 2026 (designer): in the Warlock mode and both First Light choices the Angel answers a spell aimed at your Heart too (a Fireball on a spent Heart), not only an attack. Every other Warlock-family mode prints the old text. */
const ANGEL_ALL = { ...WARLOCK_ALL, angel: { ...WARLOCK_ALL.angel, text: 'A hit on your Heart defeats this instead.' } };
const SPENT_KISS_ALL = { ...ANGEL_ALL, kiss: { ...ANGEL_ALL.kiss, text: 'Take any card but a Witch’s Kiss from a discard pile or the enemy’s Chain. Creatures and devices enter play spent for you; the rest go to your hand.' } };
export const cardsFor = (mode = DEFAULT_MODE) => (isSpentKissMode(mode) ? SPENT_KISS_ALL : mode === 'one-move' ? ONEMOVE_ALL : isPrepareAct(mode) ? PA_ALL : mode === 'simple-tokyo' ? SIMPLE_ALL : mode === 'warlock' || isFirstLight(mode) ? ANGEL_ALL : mode === 'warlock2' ? WARLOCK2_ALL : mode === 'warlock-slim' ? SLIM_ALL : isExposureMode(mode) ? EXPOSURE_ALL : CARDS);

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
/**
 * The reference card of the Warlock mode, cut to the fewest words (10 Dec 2026, designer: "as simple as possible", both sides). Nothing a card already says
 * is repeated here: the Maniac's spent attack, Rally and Heaven's Resolve readying, the Guardian's free move and the Warlock going back to hand are on those cards.
 * One rule a row. No rule changed. (The old wording is `REFERENCE_WARLOCK_V2BASE` below, which the archived V2 and Slim cards still build on.)
 */
const REFERENCE_WARLOCK = {
  turn: {
    title: 'Your Turn',
    steps: [
      { topic: 'draw', name: 'Draw', text: '' },
      { topic: 'actions', lead: 'Each turn, one Battle action and one Magic action.', text: 'Either order, even between spells. Skip either.', actions: [
        { topic: 'field', name: 'Battle', options: ['Deploy (a creature or device)', 'Attack (one Knight or Maniac)', 'Recover (ready your spent Knights, Maniacs and Warlock)'] },
        { topic: 'chain', name: 'Magic', options: ['Deploy (a spell, into the top free slot)', 'Cast (your ready Warlock casts your spells, top down; skip any)'] },
      ] },
      { topic: 'end', name: 'End', text: '' },
    ],
    instants: { topic: 'instant', name: 'Free', text: 'Witch’s Kiss, any time. It uses neither.', under: 'actions' },      // a slim box under Battle and Magic, so the two boxes get the card's width (10 Dec 2026)
    note: 'Your Chain Warlock starts in your hand. Deploy it with Battle. Card effects never use Battle or Magic.',
  },      // Battle and Magic (10 Dec 2026, designer, studies/2026-12-10-turn-card): the Field and Chain actions renamed, Wind and Release printed as Deploy and Cast; no rule changed
  cards: {
    title: 'The Cards',
    states: { topic: 'states', steps: ['Ready', 'Spent', 'Defeated'], by: 'hit', caption: 'Upright is ready. Sideways is spent. Attacking or casting spends a creature.' },
    rows: [
      { topic: 'spent', text: 'Spent creatures can’t attack, cast or move. Their effects still work.' },
      { topic: 'device', text: 'Devices enter spent and stay spent.' },
      { topic: 'guard', text: 'Guarded cards can’t be hit. Guardians, Angels and Lantern Keepers are never guarded.' },
      { topic: 'guard', text: 'A Guardian whose card leaves play goes back to your hand.' },
      { topic: 'pile', text: 'With your pile empty, nothing of yours is guarded.' },
    ],
  },      // no `goal` and no "only Knights and Maniacs attack" (10 Dec 2026, designer: the cards speak for themselves)
};
/**
 * First Light (18 Dec 2026, experimental): the Warlock mode's card with the two changes. Magic's Deploy names where a spell may go, and the note says each
 * player starts with an Angel in play. Every other line is the Warlock mode's.
 */
const REFERENCE_FIRST_LIGHT = {
  turn: {
    ...REFERENCE_WARLOCK.turn,
    steps: REFERENCE_WARLOCK.turn.steps.map((st) => (st.topic !== 'actions' ? st : { ...st, actions: st.actions.map((a) => (a.topic !== 'chain' ? a : { ...a, options: ['Deploy (a spell, into the first free slot or any slot above it; the spells there slide down)', a.options[1]] })) })),
    note: 'You start with an Angel in play and your Chain Warlock in hand. Deploy it with Battle. Card effects never use Battle or Magic. Your starting Guardian is the only Guardian that ever guards your Heart: no Guardian can be placed or moved onto a Heart afterwards. A creature can’t attack a Heart the turn it arrives, and a Heart can’t be targeted again the turn it is first wounded.',
  },
  cards: REFERENCE_WARLOCK.cards,
};
/** First Light comparison: the isolated Kiss rule is visible on the reference too. */
const REFERENCE_SPENT_KISS = {
  ...REFERENCE_FIRST_LIGHT,
  turn: { ...REFERENCE_FIRST_LIGHT.turn, instants: { ...REFERENCE_FIRST_LIGHT.turn.instants, text: 'Witch’s Kiss uses neither. Creatures return spent.' } },
};
/**
 * The reference card of Prepare & Act (10 Dec 2026, designer): one Prepare box (deploy any card: onto the table, or a spell into the Chain) and one Act box
 * (attack, release, or rest), with the instants box under them. A Guardian stays when its card leaves play, so the cards side has no Guardian row.
 */
const REFERENCE_PA = {
  turn: {
    title: 'Your Turn',
    steps: [
      { topic: 'draw', name: 'Draw', text: '' },
      { topic: 'actions', text: 'One of each, in either order. Skip either.', actions: [
        { topic: 'prepare', name: 'Prepare', options: ['Deploy (any card: onto the table, or a spell into the next Chain slot)'] },
        { topic: 'acting', name: 'Act', options: ['Attack', 'Release (your ready Warlock casts top down; skip any)', 'Rest (ready your spent Knights, Maniacs and Warlock)'] },
      ] },
      { topic: 'end', name: 'End', text: '' },
    ],
    instants: { topic: 'instant', name: 'Instants', text: 'any time on your turn.', under: 'actions' },
    note: 'Your Chain Warlock starts in your hand. Card effects never use your Prepare or Act.',
  },
  cards: {
    title: 'The Cards',
    states: { topic: 'states', steps: ['Ready', 'Spent', 'Defeated'], by: 'hit', caption: 'Upright is ready. Sideways is spent. Attacking or casting spends a creature.' },
    rows: [
      { topic: 'spent', text: 'Spent creatures can’t attack, cast or move. Their effects still work.' },
      { topic: 'device', text: 'Devices enter spent and stay spent.' },
      { topic: 'guard', text: 'Guarded cards can’t be hit. Guardians, Angels and Lantern Keepers are never guarded.' },
      { topic: 'pile', text: 'With your pile empty, nothing of yours is guarded.' },
    ],
  },
};
/** The Warlock mode's reference card as printed until 10 Dec 2026: the original's, with the lines the Warlock changes. Warlock V2 and Warlock-Slim (archived 9 Dec 2026) still build on it, so their cards did not change. */
const REFERENCE_WARLOCK_V2BASE = {
  turn: {
    ...REFERENCE.turn,
    instants: { ...REFERENCE.turn.instants, text: 'Witch’s Kiss, any time on your turn. Rally is a spell: wind it.' },      // no instant creatures in this mode (the Maniac since round 2, the Lantern Keeper since 4 Dec 2026)
    note: 'Instants and card effects never use your actions.',
    steps: [
      { topic: 'draw', name: 'Draw', text: 'Draw a card. You start with a Chain Warlock in hand.' },
      { topic: 'actions', text: 'One of each, in either order, or skip either. Wind or release, never both.', actions: [
        { topic: 'field', name: 'Field', options: ['Deploy', 'Attack', 'Recover (ready your spent Knights, Maniacs and Chain Warlocks)'] },
        { topic: 'chain', name: 'Chain', options: ['Wind (a spell into the next free slot)', 'Release: your ready Chain Warlock casts it, top to bottom, skip any'] },
      ] },
      REFERENCE.turn.steps[2],
    ],
  },
  cards: {
    ...REFERENCE.cards,
    states: { ...REFERENCE.cards.states, caption: 'Upright is ready; sideways is spent. Attacking or casting spends a creature.' },
    // Doers and Protectors (4 Dec 2026): the rows the new rules change; attack and device rows are the original's
    rows: REFERENCE.cards.rows.map((r) => ({
      spent: { topic: 'spent', text: 'A spent creature can’t attack, cast or move (except a Maniac, which dies attacking spent), but what it guards or protects still holds. Rally and Heaven’s Resolve ready any creature.' },
      guard: { topic: 'guard', text: 'Guardians, Angels and Lantern Keepers protect: a card that protects is never guarded. A guarded card can’t be hit by attacks or spells. Once a turn, a ready Guardian may move to another of your cards, without using an action. If the card it’s on leaves play, a Guardian returns to your hand; a defeated Guardian is discarded.' },
      pile: { topic: 'pile', text: 'With your pile empty, nothing of yours is guarded.' },
    }[r.topic] ?? r)),
  },
};
/** The reference card of Warlock V2: the Warlock mode's, with no instants. The band beside the turn says so, and where Kiss and Rally went. */
const REFERENCE_WARLOCK2 = {
  turn: {
    ...REFERENCE_WARLOCK_V2BASE.turn,
    instants: { topic: 'instant', name: 'No instants', text: 'Witch’s Kiss, Rally and the Summoned Knight are spells: wind them.' },
    note: 'Card effects never use your actions.',
    steps: REFERENCE_WARLOCK_V2BASE.turn.steps.map((st) => (st.actions ? { ...st, actions: st.actions.map((a) => (a.topic === 'field' ? { ...a, options: ['Deploy', 'Attack', 'Recover (ready your spent attackers and Chain Warlocks)'] } : a)) }
      : st.topic === 'draw' ? { ...st, text: 'You start with a Chain Warlock in hand. Draw a card unless you already hold seven or more. The first player skips their opening draw.' } : st)),      // 7 Dec 2026, designer: the hand limit (`handLimitFor`) stops the draw; nothing is discarded
  },
  cards: {
    ...REFERENCE_WARLOCK_V2BASE.cards,
    rows: REFERENCE_WARLOCK_V2BASE.cards.rows.map((r) => (r.topic === 'attack' ? { topic: 'attack', text: 'Maniacs, Jailers and Summoned Knights attack.' }
      : r.topic === 'spent' ? { ...r, text: 'A spent creature can’t attack, cast or move (except a Maniac, which dies attacking spent), but what it guards or protects still holds. Rally readies any creature a Jailer isn’t holding, or your spent Heart.' } : r)),
  },
};
/**
 * The reference card of Chain Exposure: the Warlock mode's, with a goal saying how a Heart now falls (15 Dec 2026, studies/2026-12-15-payoff-arc/PLAYTEST-RULES.md;
 * the Warlock card has no goal since 10 Dec 2026, but here the way to win is new). Words only, no numbers: a full Chain is one with all three slots filled.
 */
const REFERENCE_EXPOSURE = {
  turn: {
    ...REFERENCE_WARLOCK.turn,
    steps: REFERENCE_WARLOCK.turn.steps.map(step => !step.actions ? step : ({ ...step, actions: [
      { topic: 'field', name: 'Battle', options: ['Deploy (a creature or device)', 'Attack (one Knight or Maniac)'] },
      { topic: 'chain', name: 'Magic', options: ['Deploy (a spell into any empty Chain slot)', 'Cast (your ready Warlock casts top down; skip any)', 'Recover (ready your spent Knights, Maniacs and Warlock)'] },
    ] })),
  },
  cards: {
    ...REFERENCE_WARLOCK.cards,
    goal: { topic: 'heart', text: 'A ready Heart can’t be hit. Cast a full Chain to the end (all three slots filled when you began) to turn the enemy Heart spent for good; your turn then ends. A hit on a spent Heart wins.' },
  },
};
/** The reference card of Warlock-Slim: V2's, with the turn made of Prepare and Act. */
const REFERENCE_SLIM = {
  turn: {
    title: 'Your Turn',
    steps: [
      REFERENCE_WARLOCK2.turn.steps[0],
      { topic: 'actions', text: 'Prepare before, between or after your acts.', actions: [
        { topic: 'prepare', name: 'Prepare', options: ['Deploy (a creature or device)', 'Deploy a spell (into the next free slot)', 'Recover (ready your spent attackers and Chain Warlock)', 'Move a ready Guardian'] },
        { topic: 'acting', name: 'Act', options: ['Attack (with a ready attacker)', 'Cast: your ready Chain Warlock casts your prepared spells, top to bottom, skip any'] },
      ] },
      REFERENCE_WARLOCK2.turn.steps[2],
    ],
    instants: { topic: 'acting', name: 'Readiness', text: 'Any ready creature may act. Ready again, act again.' },
    note: 'One preparation a turn. Card effects never use it.',
  },
  cards: {
    ...REFERENCE_WARLOCK2.cards,
    states: { ...REFERENCE_WARLOCK2.cards.states, caption: 'Upright is ready; sideways is spent. Acting spends a creature.' },
    rows: REFERENCE_WARLOCK2.cards.rows.map((r) => (r.topic === 'spent' ? { ...r, text: 'A spent creature can’t act or move (except a Maniac, which dies attacking spent), but what it guards or protects still holds. Rally readies any creature a Jailer isn’t holding, or your spent Heart.' }
      : r.topic === 'guard' ? { ...r, text: r.text.replace('Once a turn, a ready Guardian may move to another of your cards, without using an action.', 'As your preparation, a ready Guardian may move to another of your cards.') } : r)),
  },
};
/** The reference card of One Move: the whole rulebook, which is short. */
const REFERENCE_ONEMOVE = {
  turn: {
    title: 'Your Turn',
    steps: [
      { topic: 'actions', text: 'Make one move. Then it is their turn.', actions: [
        { topic: 'field', name: 'Play', options: ['A creature, device or your Warlock: it enters ready', 'A Guardian onto one of your cards', 'A spell into your lowest empty Chain slot'] },
        { topic: 'chain', name: 'Use', options: ['A ready card: it turns spent', 'Attack with an attacker', 'Move a Guardian', 'Your Warlock casts your Chain'] },
      ] },
      { topic: 'draw', name: 'Or Rest', text: 'Draw a card, then ready all your cards. Not with an empty pile.' },
    ],
    instants: { topic: 'chain', name: 'Cast', text: 'I, II, III in order. Every spell.' },      // (printed down the side of the card: it has to stay short)
    note: 'You start with your Chain Warlock in hand. The second player starts with one card more.',
  },
  cards: {
    title: 'The Cards',
    states: { topic: 'states', steps: ['Ready', 'Spent', 'Defeated'], by: 'hit', caption: 'Upright is ready; sideways is spent. Using a card spends it.' },
    rows: [
      { topic: 'attack', text: 'Knights, the Maniac, the Jailer and Summoned Knights attack: each hits one enemy card.' },
      { topic: 'spent', text: 'A spent card still does what its text says. It just can’t be used.' },
      { topic: 'guard', text: 'Enemy attacks and spells can’t touch a guarded card. A card that guards is never guarded. If a Guardian’s card leaves play, it returns to your hand.' },
      { topic: 'pile', text: 'A defeated Warlock goes back to your hand. With nothing to do, you pass; two passes in a row end the game with no winner.' },
    ],
    goal: { topic: 'heart', text: 'Defeat the enemy Heart: hit it while it is spent.' },
  },
};
/** The reference card of a mode: `REFERENCE` for the original game. */
export const referenceFor = (mode = DEFAULT_MODE) => (isSpentKissMode(mode) ? REFERENCE_SPENT_KISS : mode === 'one-move' ? REFERENCE_ONEMOVE : isPrepareAct(mode) ? REFERENCE_PA : mode === 'simple-tokyo' ? REFERENCE_SIMPLE : mode === 'warlock' ? REFERENCE_WARLOCK : isFirstLight(mode) ? REFERENCE_FIRST_LIGHT : mode === 'warlock2' ? REFERENCE_WARLOCK2 : mode === 'warlock-slim' ? REFERENCE_SLIM : isExposureMode(mode) ? REFERENCE_EXPOSURE : REFERENCE);

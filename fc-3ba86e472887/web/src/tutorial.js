/**
 * Learn to play: one pretend game against a rival, told in short chapters, that teaches the whole game as it goes. Pure: no DOM, no timers, so the page
 * and the tests share it. Design and reasons: studies/2026-11-18-new-player-clarity/STUDY.md (section 4).
 *
 * Nothing here decides a rule. The story only builds the opening position and, at each step, keeps the engine's legal moves that the step teaches; the
 * engine still says what is legal and what a move does. The board carries on from turn to turn like a real game. The rival (seat 1) plays a short
 * script, one thing on some of its turns (FOE), and otherwise ends its turn. Both draw piles are stacked, so each draw is the card the story needs next.
 *
 *   STORY                   { board, steps, foe, done, outro }   (steps: chapter, tell, step, end, wait)
 *   buildLesson(story)      the opening game (seat 0 to move, turn 1, both allowances unused)
 *   new Tutor(story)        .allowed(game, moves) the moves to offer now · .played(before, move, after) after any move · .text(game) the line to show
 *                           .telling(game) a line waits for Continue · .next(game) Continue · .banner(game) { label, at } for the top of the table
 *                           .done(game) · .foe() a player object for seat 1 ({ move(game) })
 *
 * A board names cards per seat: `field`, `hand`, `chain`, `discard`, `draws` (in the order they will be drawn), `spentHeart`. A field entry is `key`,
 * `key:spent`, `key>heart` (a Guardian on its Heart) or `key>N` (a Guardian on the Nth card of that field, from 1), and `:spent` may follow either.
 */
import { newGame, legalMoves, locate } from '../../src/index.js?v=f54bb1c';

/** Card ids keep the engine's form `<seat>-<key>-<n>` (match.js `keyOf` reads the key from it). */
let made = 0;
const card = (seat, key) => ({ id: `${seat}-${key}-l${++made}`, key, owner: seat });

/** The opening game. */
export function buildLesson(story) {
  made = 0;
  const g = newGame(1, { mode: story.mode }), b = story.board;
  for (const p of g.players) {
    const seat = p.idx;
    p.hand = []; p.field = []; p.chain = []; p.discard = []; p.deck = []; delete p.dry;
    for (const entry of b.field?.[seat] ?? []) {
      const [, key, target, flag] = entry.match(/^(\w+)(?:>(\w+))?(?::(spent))?$/);
      const c = card(seat, key);
      if (target) c.guards = target === 'heart' ? p.hearts[0].id : p.field[Number(target) - 1].id;
      if (flag === 'spent') c.spent = true;
      p.field.push(c);
    }
    for (const zone of ['hand', 'chain', 'discard']) for (const key of b[zone]?.[seat] ?? []) p[zone].push(card(seat, key));
    for (const key of [...(b.draws?.[seat] ?? [])].reverse()) p.deck.push(card(seat, key));       // the top of the pile is the end of the array
    if ((b.spentHeart ?? []).includes(seat)) p.hearts[0].spent = true;
  }
  g.turn = 0; g.turnNumber = 1; g.phase = 'play'; g.winner = null; g.used = { field: false, chain: false, guard: false }; delete g.bonus;
  g.events = g.players.flatMap((p) => p.hand.map((c) => ({ t: 'draw', id: c.id, p: p.idx })));     // the hands are dealt as a game's are (for the front end's motion)
  legalMoves(g);
  return g;
}

// ---- reading a move -------------------------------------------------------------------------------------------------------------------------
const keyAt = (g, id) => locate(g, id)?.card.key;
const theirs = (g, id) => locate(g, id)?.card.owner === 1;
/** An attack (first, or `second` for the second attack) on the rival's card of kind `key`. */
const attackOn = (key, { second = false } = {}) => (m, g) => m.type === 'attack' && !!m.bonus === second && keyAt(g, m.targetId) === key && theirs(g, m.targetId);
const is = (type, test = () => true) => (m, g) => m.type === type && test(m, g);

/** The script's pieces. `chapter` starts a chapter (its name goes at the top of the table). `tell` is a line to read: the game waits, the rival too,
 * until Continue. `step` waits for a move `pick` accepts, showing `say`. `end` is an End Turn the engine may already have taken by itself (then it is
 * passed over); `wait` is the rival's turn. */
const chapter = (name) => ({ chapter: name });
const tell = (say) => ({ say, tell: true });
const step = (say, pick) => ({ say, pick });
const end = (say = 'Press End Turn.') => ({ say, pick: is('end'), end: true });
const wait = (say = 'The opponent’s turn.') => ({ say, wait: true });

/** What the rival does, by turn number (its turns are the even ones): one thing every turn, then it ends its turn. */
const FOE = {
  2: (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'guardian' && m.targetId === g.players[1].hearts[0].id,
  4: (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'knight',
  6: (m, g) => m.type === 'attack' && keyAt(g, m.targetId) === 'guardian',
  8: (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'resolve',
  10: (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'angel',
  12: (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'angel',
};

/** The story, chapter by chapter, follows the reference card: the turn (Draw, a Field action and a Chain action, instants beside them), then the life
 * of a card (ready, spent, defeated), Guardians, devices, Recover, and last one turn that puts both actions to full use. */
export const STORY = {
  board: {
    field: { 0: ['knight', 'knight'] }, hand: { 0: ['knight'], 1: ['guardian', 'knight', 'resolve', 'angel', 'angel'] },
    draws: { 0: ['fireball', 'guardian', 'rally', 'shift', 'shadow', 'rally', 'rally', 'rally'], 1: ['shift', 'shift', 'shift', 'shift', 'shift', 'shift', 'shift', 'shift'] },
  },
  steps: [
    chapter('Your turn'),
    tell('This is a pretend game against an opponent. You each have a Heart. Defeat the opponent’s Heart to win.'),
    tell('Every turn has the same shape: draw a card, then take one Field action and one Chain action, in either order. You may skip either. Then end your turn.'),
    tell('The Field action is for the table: deploy a card, attack, or recover. The Chain action is for spells: wind one into your Chain, or release it. The Rules card at the left shows this any time.'),

    chapter('Creatures'),
    tell('Knights are creatures. Upright means ready. A creature takes two hits: the first turns it sideways (spent), the second defeats it.'),
    step('Only Knights and Maniacs attack, and attacking is a Field action. Drag one of your Knights onto the opponent’s Heart.', attackOn('heart')),
    end(),
    tell('A Heart takes two blows too. The first spends it, but costs the attacker: your Knight was defeated. One more blow wins.'),
    tell('That attack was your Field action, and you had no spell for your Chain, so your turn ended by itself.'),
    wait(),

    chapter('Two actions'),
    tell('The opponent put a Guardian on their Heart. A guarded card can’t be hit, by attacks or by spells.'),
    tell('Your turn began with a draw: a Fireball, a spell. Now use both actions.'),
    step('Field action: deploy the Knight in your hand. Drag it onto your side of the table.', is('deploy')),
    step('Chain action: drag the Fireball into your Chain. A spell waits there until you release it on a later turn.', is('wind')),
    end('Both actions are used. Press End Turn.'),
    wait(),

    chapter('Guardians'),
    tell('The opponent deployed a Knight. Your Heart has no Guardian, so their Knight could attack it.'),
    step('You drew a Guardian. Deploying it is your Field action, and it must go onto one of your cards. Drag it onto one of your Knights.', (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'guardian' && keyAt(g, m.targetId) === 'knight'),
    step('Once each turn, a ready Guardian may move to another of your cards, using no action. Drag it from the Knight onto your Heart.', is('reguard', (m, g) => m.targetId === g.players[0].hearts[0].id)),
    tell('A Guardian is never guarded: it can always be hit, and it can’t go onto another Guardian. If the card it guards leaves play, it returns to your hand.'),
    end('Keep the Fireball for now. Where your Guardians stand when you end your turn is what the opponent faces. Press End Turn.'),
    wait('The opponent’s turn. Watch their Knight.'),

    chapter('Spent'),
    tell('Their Knight couldn’t reach your Heart, so it hit your Guardian. Now your Guardian is spent: it can’t move, and one more hit defeats it.'),
    tell('A spent card’s effect still works, so your Guardian still guards your Heart. Their Knight is spent too: attacking spends the attacker.'),
    step('You drew a Rally, an instant. Instants use no action: play them any time on your turn. Drag it onto your Guardian to ready it.', is('cast', (m) => m.spell === 'rally')),
    step('Press Release to play your Chain. That is your Chain action.', is('release')),
    step('Drag the Fireball onto the opponent’s spent Knight. A hit on a spent card defeats it.', is('fireball', (m, g) => keyAt(g, m.targetId) === 'knight' && theirs(g, m.targetId))),
    tell('The Maniac and the Lantern Keeper are instant creatures: you deploy them like instants, with no action.'),
    end('Your Field action went unused this turn, and that’s fine. Press End Turn.'),
    wait(),

    chapter('Devices'),
    tell('The opponent deployed a device, Heaven’s Resolve. Devices aren’t creatures: they enter spent and never ready, so one hit defeats them. Their effect always works.'),
    step('Field action: drag a Knight onto the Heaven’s Resolve to attack it.', attackOn('resolve')),
    step('Your Knight has a partner Knight in play, so it attacks twice, the second straight after. Hit the opponent’s Guardian.', attackOn('guardian', { second: true })),
    tell('Two attacks, one Field action. Their Guardian is spent now: it still guards their Heart, but it can’t move.'),
    step('Chain action: drag Shift into your Chain.', is('wind')),
    end(),
    wait(),

    chapter('Ready again'),
    tell('The opponent deployed an Angel. While an Angel is in play, ready or spent, an attack on its Heart defeats the Angel instead.'),
    step('One of your Knights is still spent from attacking. Field action: press Recover to ready your spent Knights and Maniacs.', is('recover')),
    step('Chain action: drag Shadow Step into your Chain, after Shift. A Chain plays from slot I down to slot III, so the order is your plan.', is('wind')),
    end(),
    wait(),

    chapter('One full turn'),
    tell('A second Angel. Their Heart has one blow left, behind a Guardian and two Angels. Win this turn.'),
    tell('Releasing is one Chain action, but it plays every spell in your Chain, in order. You may skip any, and take your Field action between them.'),
    step('Press Release.', is('release')),
    step('Shift comes first: drag it onto the opponent’s Guardian to send it back to their hand.', is('shift', (m, g) => keyAt(g, m.targetId) === 'guardian')),
    step('Before Shadow Step, take your Field action: drag a Knight onto the opponent’s Heart.', attackOn('heart')),
    step('An Angel took the blow, so your Knight survived. It has a partner, so it attacks again: hit the Heart.', attackOn('heart', { second: true })),
    step('The second Angel is gone too. Now Shadow Step: it makes a Knight attack, even a spent one, using no action. Drag a Knight onto the Heart.', is('shadow', (m, g) => keyAt(g, m.targetId) === 'heart')),
  ],
  foe: (moves, g) => moves.find((m) => FOE[g.turnNumber]?.(m, g)),
  done: (g) => g.winner === 0,
  outro: 'One Field action, one Chain action, and three attacks. One last rule: when your draw pile runs out, your Guardians are discarded and no more can enter. The Rules card at the left edge holds every shared rule. Try a real game against the Squire next.',
};

/** What the rival does in the Warlock lesson, by turn number: one thing on each of its turns, then it ends its turn. */
const WARLOCK_FOE = {
  2: (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'guardian' && m.targetId === g.players[1].hearts[0].id,
  4: (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'knight',
  6: (m) => m.type === 'recover',
  8: (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'resolve',
  10: (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'angel',
  12: (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'lantern',
};
/** The player's own card of kind `key`, by id. */
const mine = (g, id, key) => locate(g, id)?.card.owner === 0 && keyAt(g, id) === key;

/**
 * Learn to play for the Warlock mode (18 Dec 2026, designer: "make a new version mapping to the new game mode"). The same shape as STORY, one pretend game
 * in short chapters, in the Warlock card's words (Battle and Magic, Deploy and Cast, Free). It follows the Warlock reference card: the turn, creatures, the
 * Chain Warlock and the Chain, Guardians (on the Warlock), casting, spent and Recover, the free Witch's Kiss, devices and the Knight pair, Encore, and last one
 * turn that puts it together: a Battle action between spells, an Angel taking a blow, and an Encore's Fireball finishing a spent Heart, which no Angel takes.
 * Not taught (on the Rules card and the cards): the Maniac, Behind You, Shadow Step, Rally, Warp Portal, Finders Keepers, and the end of the piles (in the outro).
 */
export const WARLOCK_STORY = {
  mode: 'warlock',
  board: {
    field: { 0: ['knight', 'knight', 'knight'] }, hand: { 0: ['warlock'], 1: ['guardian', 'knight', 'resolve', 'angel', 'lantern'] },
    draws: { 0: ['fireball', 'guardian', 'kiss', 'shift', 'encore', 'knight', 'knight', 'knight'], 1: ['shift', 'shift', 'shift', 'shift', 'shift', 'shift', 'shift', 'shift'] },
  },
  steps: [
    chapter('Your turn'),
    tell('This is a pretend game of Warlock against an opponent. You each have a Heart. Defeat the opponent’s Heart to win.'),
    tell('Every turn has the same shape: draw a card, then take one Battle action and one Magic action, in either order. You may skip either. Then end your turn.'),
    tell('Battle is for the table: deploy a creature or device, attack, or recover. Magic is for spells: deploy one into your Chain, or cast your Chain. The Rules card at the left shows this any time.'),

    chapter('Creatures'),
    tell('Knights are creatures. Upright means ready. A creature takes two hits: the first turns it sideways (spent), the second defeats it.'),
    step('Attacking is a Battle action. Drag one of your Knights onto the opponent’s Heart.', attackOn('heart')),
    end(),
    tell('A Heart takes two blows. The first spends it, but costs the attacker: your Knight was defeated. One more blow wins.'),
    tell('That attack was your Battle action, and you had no spell for Magic, so your turn ended by itself.'),
    wait(),

    chapter('Your Warlock'),
    tell('The opponent put a Guardian on their Heart. A guarded card can’t be hit, by attacks or by spells.'),
    tell('You drew a Fireball, a spell. Spells aren’t played from your hand: they wait in your Chain until your Chain Warlock casts them. Your Warlock starts every game in your hand.'),
    step('Battle: deploy your Chain Warlock. Drag it onto your side of the table.', is('deploy', (m, g) => keyAt(g, m.cardId) === 'warlock')),
    step('Magic: drag the Fireball into your Chain. A spell goes into the top free slot, here slot I.', is('wind', (m, g) => keyAt(g, m.cardId) === 'fireball')),
    tell('Both actions are used, so your turn ends. Your Warlock is ready: next turn it can cast.'),
    end(),
    wait(),

    chapter('Guardians'),
    tell('The opponent deployed a Knight. Casting will turn your Warlock spent, and one hit on a spent card defeats it. A defeated Warlock goes back to your hand, and bringing it back costs a Battle action.'),
    step('You drew a Guardian. Deploying it is your Battle action, and it must go onto one of your cards. Drag it onto one of your Knights.', (m, g) => m.type === 'deploy' && keyAt(g, m.cardId) === 'guardian' && mine(g, m.targetId, 'knight')),
    step('Once each turn, a ready Guardian may move to another of your cards, using no action. Drag it from the Knight onto your Warlock.', is('reguard', (m, g) => mine(g, m.targetId, 'warlock'))),
    tell('Guardians, Angels and Lantern Keepers protect, and they are never guarded themselves: they can always be hit. If the card a Guardian guards leaves play, the Guardian goes back to your hand.'),

    chapter('Casting'),
    tell('Your Battle action is used, but Magic is still yours. Casting is a Magic action: your ready Warlock casts the spells in your Chain, slot I first, and turns spent as it begins.'),
    step('Press Cast.', is('release')),
    step('In this game a Fireball hits any card, and a Heart once it is spent. Their spent Heart is guarded, so drag the Fireball onto their Knight.', is('fireball', (m, g) => keyAt(g, m.targetId) === 'knight' && theirs(g, m.targetId))),
    tell('Their Knight is spent now. Your Chain is empty, both actions are used, and the Guardian has moved, so your turn ends.'),
    end(),
    wait(),

    chapter('Ready again'),
    tell('The opponent pressed Recover. That was their Battle action, and it readied their spent Knight.'),
    tell('Your Warlock is sideways: casting spent it. Spent creatures can’t attack, cast or move, but their effects still work. Your Guardian keeps it from being hit.'),
    step('Battle: press Recover. It readies your spent Knights, Maniacs and Warlock (not Guardians or Angels).', is('recover')),

    chapter('Witch’s Kiss'),
    tell('You drew a Witch’s Kiss. It is free: it uses neither Battle nor Magic. Play it any time on your turn.'),
    step('A Kiss takes any card but a Kiss from a discard pile, or from the enemy’s Chain. Pick it up, then click the Fireball you cast to take it back.',is('cast', (m, g) => m.spell === 'kiss' && mine(g, m.targetId, 'fireball'))),
    step('A creature or device it takes enters play for you; anything else goes to your hand. Magic: drag the Fireball into your Chain, slot I again.', is('wind', (m, g) => keyAt(g, m.cardId) === 'fireball')),
    end('Keep your Guardian where it is: on your Warlock. Press End Turn.'),
    wait(),

    chapter('Devices'),
    tell('The opponent deployed Heaven’s Resolve, a device. Devices aren’t creatures: they enter spent and stay spent, so one hit defeats them. Their effect always works.'),
    step('Battle: drag a Knight onto the Heaven’s Resolve to attack it.', attackOn('resolve')),
    step('Your Knight has a partner Knight in play, so it attacks twice in a row. Hit the opponent’s Knight.', attackOn('knight', { second: true })),
    tell('Two attacks, one Battle action. Your Warlock is ready, but your plan needs more spells first.'),
    step('Magic: drag Shift into your Chain. It goes into slot II, after the Fireball.', is('wind', (m, g) => keyAt(g, m.cardId) === 'shift')),
    end(),
    wait(),

    chapter('Encore'),
    tell('The opponent deployed an Angel. While an Angel is in play, ready or spent, an attack on its Heart defeats the Angel instead.'),
    tell('A Fireball is not an attack, so no Angel takes it. Their Heart is spent: once nothing guards it, a Fireball defeats it.'),
    step('You drew Encore: it casts every spell before it again, in order. Magic: drag it into your Chain, slot III.', is('wind', (m, g) => keyAt(g, m.cardId) === 'encore')),
    tell('Your Chain is full: Fireball, Shift, Encore. The opponent sees it too, because a Chain is open. Your spells cast in slot order, so the order is your plan.'),
    end('Your Battle action goes unused this turn, and that’s fine. Press End Turn.'),
    wait(),

    chapter('One full turn'),
    tell('The opponent deployed a Lantern Keeper. It guards their spent Heart and their spent creatures. Their Heart has one blow left, behind a Guardian, the Keeper and an Angel. Win this turn.'),
    tell('Casting is one Magic action, but it casts every spell in your Chain. You may skip any, and take your Battle action between them.'),
    step('Press Cast.', is('release')),
    step('Fireball first: drag it onto their Lantern Keeper. It turns spent, but a spent Keeper still guards.', is('fireball', (m, g) => keyAt(g, m.targetId) === 'lantern')),
    step('Shift: drag it onto their Guardian to send it back to their hand.', is('shift', (m, g) => keyAt(g, m.targetId) === 'guardian')),
    step('Before Encore, take your Battle action: drag your ready Knight onto the spent Lantern Keeper. A hit on a spent card defeats it.', attackOn('lantern')),
    step('Nothing guards their Heart now. Your Knight has a partner, so it attacks again: hit the Heart.', attackOn('heart', { second: true })),
    step('The Angel took the blow, and your Knight survived. Now Encore casts your Fireball again: drag it onto their spent Heart.', is('fireball', (m, g) => keyAt(g, m.targetId) === 'heart' && theirs(g, m.targetId))),
  ],
  foe: (moves, g) => moves.find((m) => WARLOCK_FOE[g.turnNumber]?.(m, g)),
  done: (g) => g.winner === 0,
  outro: 'One Magic action cast your whole Chain, one Battle action fit between its spells, and the Encore’s Fireball went past the Angel. Two last rules: Finders Keepers works only from slot III, and when your draw pile runs out, nothing of yours is guarded. The Rules card at the left edge holds the rest. Try a real game of Warlock against the Squire next.',
};

/** The lessons Learn to play offers, by game mode: the Original and the Warlock (the two offered modes, 10 Dec 2026). */
export const LESSONS = { original: STORY, warlock: WARLOCK_STORY };

/** A separate, scripted lesson for the experimental Warlock rules; every step uses legalMoves. */
export const EXPOSURE_STORY = {
  mode: 'chain-exposure',
  board: {
    field: { 0: ['knight:spent', 'guardian>heart'], 1: ['knight', 'guardian>heart'] },
    hand: { 0: ['warlock', 'knight', 'encore', 'fireball', 'shift'], 1: ['knight', 'angel'] },
    draws: { 0: ['rally', 'shadow', 'fireball', 'shift', 'rally', 'shadow', 'shift'], 1: ['shift', 'rally', 'fireball', 'shadow', 'rally', 'shift', 'shadow'] },
  },
  steps: [
    chapter('Build a threat'),
    tell('This is a staged Chain Exposure game. A ready Heart cannot be hit. First complete a full Chain, then land a later hit to win.'),
    tell('Each turn gives one Battle and one Magic action. Battle deploys a creature or device, or attacks. Magic prepares a spell, casts your Chain, or recovers.'),
    step('Your Knight is sideways: spent. Press Recover to ready it with Magic.', is('recover')),
    step('Battle is still available. Deploy your Chain Warlock from your hand onto your side.', is('deploy', (m, g) => keyAt(g, m.cardId) === 'warlock')),
    tell('Recover left Battle available, but used Magic: preparing or casting must wait. A ready Warlock is needed to cast.'),
    end(), wait(),
    chapter('Choose the order'),
    tell('Prepare one spell per turn in any empty slot. They cast from I to III. Putting Encore last leaves space to build the spells it will repeat.'),
    step('Drag Encore into slot III.', is('wind', (m, g) => keyAt(g, m.cardId) === 'encore' && m.pos === 2)),
    step('Use Battle too: deploy the Knight from your hand.', is('deploy', (m, g) => keyAt(g, m.cardId) === 'knight')),
    end(), wait(),
    step('Prepare Fireball in slot II, before Encore.', is('wind', (m, g) => keyAt(g, m.cardId) === 'fireball' && m.pos === 1)),
    step('The ready Heart is not a target, but the Field is. Attack an enemy Knight.', attackOn('knight')),
    step('A second Knight gives this one a second attack. For this lesson, press Skip to keep the enemy Knight in play.', is('decline')),
    end(), wait('The opponent recovers its Knight.'),
    chapter('Protect the commitment'),
    step('Prepare Shift in slot I. All three slots are now filled.', is('wind', (m, g) => keyAt(g, m.cardId) === 'shift' && m.pos === 0)),
    step('Your ready Heart is safe already. Move your Guardian onto your Warlock to protect the caster.', is('reguard', (m, g) => keyAt(g, m.targetId) === 'warlock')),
    tell('Your full Chain is public. Shift or Witch’s Kiss can remove a spell before you cast. Short casts are also allowed when you need an effect now.'),
    end(), wait(),
    chapter('Complete the Chain'),
    step('Press Cast. The Warlock turns spent and the Chain begins.', is('release')),
    step('Shift: send the enemy Guardian back to its hand.', is('shift', (m, g) => keyAt(g, m.targetId) === 'guardian')),
    step('Fireball: hit a ready enemy Knight. The ready Heart is still unavailable.', is('fireball', (m, g) => theirs(g, m.targetId) && keyAt(g, m.targetId) === 'knight' && !locate(g, m.targetId).card.spent)),
    step('Encore repeats Shift first. There is no enemy Guardian left. Press Skip; a skipped effect still completes its part of the Chain.', is('skip')),
    step('Encore now repeats Fireball. Hit the spent enemy Knight to defeat it.', is('fireball', (m, g) => theirs(g, m.targetId) && keyAt(g, m.targetId) === 'knight' && !!locate(g, m.targetId).card.spent)),
    tell('The whole Chain is finished. Their Heart is exposed permanently, and your turn has ended. You cannot attack it in the same turn.'),
    wait('The opponent gets a normal response turn and deploys an Angel.'),
    chapter('Convert the threat'),
    tell('Exposure did not remove protection. An Angel takes an attack on the Heart instead. Rally cannot repair a Heart.'),
    step('Recover with Magic to ready your spent Knight and Warlock. Battle remains yours.', is('recover')),
    step('Attack the exposed Heart. The Angel takes this hit.', attackOn('heart')),
    step('Your other Knight gives a second attack. The Angel is gone: hit the exposed Heart to win.', attackOn('heart', { second: true })),
  ],
  foe: (moves, g) => moves.find(m => g.turnNumber === 2 ? m.type === 'deploy' && keyAt(g, m.cardId) === 'knight'
    : g.turnNumber === 6 ? m.type === 'recover'
    : g.turnNumber === 10 ? m.type === 'deploy' && keyAt(g, m.cardId) === 'angel' : false),
  done: g => g.winner === 0,
  outro: 'You chose a spell order, protected the caster, completed the Chain, and answered the defender’s Angel. In a real game, a short cast may matter more than filling three slots. Exposure stays earned; later full casts do not force another handover. Try the Squire next.',
};

export class Tutor {
  constructor(story) { this.story = story; this.i = 0; this.n = 0; this.chapter = null; this.settle(null); }
  get current() { return this.story.steps[this.i]; }
  /** Step over chapter marks, an End Turn the engine already took, and the rival's turn once it is over. */
  settle(game) {
    for (let st = this.current; st; st = this.current) {
      if (st.chapter) { this.chapter = st; this.n = (this.n ?? 0) + 1; this.i++; continue; }
      if (game && ((st.end && game.turn !== 0) || (st.wait && game.turn === 0))) { this.i++; continue; }
      break;
    }
  }
  /** The moves to offer the player now: the ones the current step accepts. */
  allowed(game, moves = legalMoves(game)) {
    this.settle(game);
    const st = this.current;
    if (!st || st.wait || st.tell || this.done(game)) return [];
    return moves.filter((m) => st.pick(m, game));
  }
  /** Call after every move, either seat's. */
  played(before, move, after) {
    const st = this.current;
    if (before.turn === 0 && st && !st.wait && st.pick(move, before)) this.i++;
    this.settle(after);
  }
  done(game) { return this.story.done(game); }
  /** Is a line waiting to be read (the game, the rival too, waits for Continue)? */
  telling(game) { this.settle(game); return !this.done(game) && !!this.current?.tell; }
  /** Continue: the line has been read. */
  next(game) { if (this.telling(game)) { this.i++; this.settle(game); } }
  /** The line for the current step. */
  text(game) { this.settle(game); return this.done(game) ? '' : this.current?.say ?? ''; }
  /** The chapter, for the top of the table: its name and where it is in the story. */
  banner(game) { this.settle(game); return { label: this.chapter?.chapter ?? '', at: `Learn to play · ${this.n ?? 0} of ${this.story.steps.filter((x) => x.chapter).length}` }; }
  /** The rival: the story's move for this turn if it has one, otherwise it lets the turn go (a second attack declined, a spell skipped, the turn ended). */
  foe() {
    const pick = this.story.foe ?? (() => null);
    return {
      move(game) {
        const moves = legalMoves(game);
        return pick(moves, game) ?? moves.find((m) => m.type === 'decline') ?? moves.find((m) => m.type === 'skip') ?? moves.find((m) => m.type === 'end') ?? moves[0];
      },
    };
  }
}

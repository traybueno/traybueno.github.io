/**
 * Field + Chain, Restricted: setup, legal moves and what a move does. The code is the rules; docs/RULES.md says the same in words.
 *
 * A turn has two allowances, `state.used = { field, chain }`, taken in either order (or not at all), and one free Guardian move, `state.used.guard` (19 Nov 2026):
 *   Field: Deploy (an instant creature is deployed without it), Attack (a second attack is part of it when the attacker has one), or Recover (stand your spent Knights and Maniacs; while you have a Heaven's Resolve it is free and stands all your spent creatures).
 * Guardian move: once a turn, a ready Guardian may move onto another of your cards without the Field action (19 Nov 2026): any time on your turn, but never between a creature's two attacks.
 *   Chain: Wind one spell (Fireball, Shift, Behind You or Shadow Step) into the next free slot of the Chain, or Release the Chain.
 * Instants (Rally, Witch's Kiss) are played from the hand: free, unlimited, any time on your own turn, never wound.
 * Phases: 'play' (the turn), 'chain' (a released Chain is resolving: the head spell needs a target or a skip), 'bonus' (a second attack, optional), 'over'.
 * Every move is complete: `{ type, id, ... }` with its own target. `legalMoves(state)` lists them, `apply(state, move)` returns a new state and never mutates.
 * Warlock-Slim (`slim`) replaces all of the above allowances with one preparation a turn, `state.used = { prep }`: deploy a creature, device or spell, Recover, or
 * move a ready Guardian. Acting (attack, or cast the Chain) is limited only by readiness. See `slimMoves`.
 * Links between cards: a Guardian holds `guards`, the id of the card it guards; a Guardian in play always guards a card (one whose card leaves play goes back to its
 * owner's hand; in Prepare & Act it stays, guarding nothing). A creature that is spent holds `spent: true`, and so does a Heart that has taken its first blow (a Heart never readies again, except by a Rally in Warlock V2) and every device (devices
 * enter spent and never ready, so any hit defeats them). Nothing else is stored on a card.
 * The end of the piles, per player: the draw that empties a player's own pile discards that player's Guardians, and while their pile is empty they can bring no Guardian into play.
 */
import { CARDS, CHAIN_MAX, HAND_SIZE, cardsFor, handLimitFor, isExposureMode, isFirstLight, isSpentKissMode, isPrepareAct, isSlimMode, isV2Mode, isWarlockMode } from './cards.js?v=47f5dd9';
import { drawCards } from './state.js?v=47f5dd9';

/** The cards a Guardian may guard. */
const GUARDABLE = ['heart', 'knight', 'maniac', 'angel', 'avengingangel', 'lantern', 'portal', 'resolve', 'warlock', 'jailer', 'summoned'];
/**
 * Warlock mode, "Doers and Protectors" (4 Dec 2026, studies/2026-12-04-elegance/REDESIGN.md): Guardians, Angels and Lantern Keepers protect,
 * and a card that protects is never guarded. (The original game keeps its two narrower rules: a Guardian is never guarded, a Keeper never lights a Keeper.)
 */
export const PROTECTORS = ['guardian', 'angel', 'lantern', 'magicangel', 'avengingangel'];      // the last two: Warlock V2 only
const protects = (s, c) => warlockMode(s) && PROTECTORS.includes(c.key);
/**
 * The Warlock mode (3 Dec 2026, studies/2026-12-03-the-chain-has-a-body): the original game with one more creature. Each player starts with a Warlock in hand;
 * only a ready Warlock of yours releases your Chain, and it turns spent as the release begins; Recover readies Warlocks too. Its deck adds Encore and
 * Finders Keepers (src/cards.js `deckFor`). Everything else is the original game, so every difference below is behind `warlockMode`.
 */
export const warlockMode = (s) => isWarlockMode(s.settings?.mode);
/**
 * Warlock V2 (5 Dec 2026, step 1 of studies/2026-12-05-playtest-notes/HOOKS.md): the Warlock mode with no instants (Witch's Kiss and Rally are spells, wound and cast
 * by the Warlock), no Knight pairs (and, since the Maniac was retired on 7 Dec 2026, no second attacks), and two new Knights: the Jailer (a creature it hits can't be readied while the Jailer is in play) and
 * the Summoned Knight (it can be wound like a spell; cast, it enters play and may attack). Every difference from the Warlock mode is behind `v2`.
 */
export const v2 = (s) => isV2Mode(s.settings?.mode);      // Warlock-Slim plays V2's cards too
/**
 * Warlock-Slim (7 Dec 2026, designer): Warlock V2 with a different turn. "Prepare once per turn. Act with your ready creatures in any order, turning them spent
 * when they act." No Field or Chain allowance and no free Guardian move: `used.prep` is the only allowance, and a Warlock no longer enters spent.
 */
const slim = (s) => isSlimMode(s.settings?.mode);
/**
 * Prepare & Act (10 Dec 2026, designer): the Warlock mode with a different turn. `state.used = { prep, act, guard }`: one Prepare (deploy a creature or device,
 * or deploy a spell into the next free Chain slot) and one Act (attack, release, or Rest, which is the Recover of the other modes), in either order; the free
 * Guardian move and instants as in the Warlock mode. A Guardian whose card leaves play stays in play, guarding nothing (`remove`). See `paMoves`.
 */
const pa = (s) => isPrepareAct(s.settings?.mode);
/**
 * Chain Exposure (15 Dec 2026, studies/2026-12-15-payoff-arc, an experimental mode): the Warlock mode with a new way for a Heart to fall (first built on Warlock V2, moved onto the Warlock mode the same day). A ready Heart can't be hit
 * (`attackTargets`; a Fireball already needs a spent Heart). A release that begins with all three Chain slots filled (`fullChain`, remembered while it resolves
 * as `state.fullRelease`) turns the enemy's ready Heart spent when it has finished, for good: that is exposure, not a hit, so nothing guards against it and
 * no attacker is lost. The first exposure ends the turn at once (`play`). Rally never readies a Heart (as in the Warlock mode). A hit that reaches a spent Heart wins, as in the Warlock mode.
 */
export const exposure = (s) => isExposureMode(s.settings?.mode);
/**
 * First Light (18 Dec 2026, experimental; the designer's brief README-First-Light.md): the Warlock mode with exactly two changes. (1) Setup: after the shuffle and
 * before the deal, each player's second Angel (`<seat>-angel-2`) leaves their pile and stands ready on their side beside the starting Guardian (`initialize`).
 * (2) Wind inserts: a spell may go into the lowest empty slot or any slot above it; an occupied slot slides that spell and the ones right after it, up to the
 * first gap, one slot down (`windMoves`, the wind branch of `play`). Everything else is the Warlock mode.
 */
export const firstLight = (s) => isFirstLight(s.settings?.mode);
/** Revision two: deliberate slot choice and Recover paid with Magic. Missing revision replays the original exposure rules. */
export const deliberateChain = (s) => exposure(s) && s.settings.exposureRevision >= 2;
export const recoverAction = (s) => deliberateChain(s) ? 'chain' : 'field';
/** Are all three of `seat`'s Chain slots filled, one card in each (slot I, II and III, not merely three cards)? A pure query on public cards. */
export const fullChain = (s, seat) => { const p = s.players[seat]; return p.chain.length === CHAIN_MAX && [0, 1, 2].every((k) => p.chain.filter((c) => slotOf(p, c) === k).length === 1); };
/**
 * Chain Exposure: will `seat`'s release expose the enemy Heart when it finishes? While that seat's release is resolving, whether it began full (`fullRelease`);
 * otherwise, whether one begun now would (a full Chain). Either way only while the enemy Heart is still ready. False in every other mode. A pure query on public
 * state for a front end to say so; `legalMoves` alone says whether a release is legal now.
 */
export const releaseExposes = (s, seat) => exposure(s) && !s.players[1 - seat].hearts[0]?.spent && ((s.phase === 'chain' || (s.phase === 'bonus' && s.bonus?.back === 'chain')) && s.turn === seat ? !!s.fullRelease : fullChain(s, seat));
/** A card's type as the game's mode prints it (Warlock V2 prints Kiss and Rally as spells). */
const kindIn = (s, c) => cardsFor(s.settings?.mode)[c.key].kind;
/** Warlock V2 (7 Dec 2026, designer): a player already holding this many cards or more skips their draw (`handLimitFor`), or null for no limit. The first player's opening draw is skipped too, so the first opens with six and the second draws to seven. */
export const handLimit = (s) => handLimitFor(s.settings?.mode);
/** Can `c` be wound into a Chain? A spell (Warlock V2 prints the Summoned Knight as one: 6 Dec 2026, it is only ever wound); and in Warlock V2 a creature that says so. */
const windable = (s, c) => kindIn(s, c) === 'spell' || (v2(s) && !!CARDS[c.key].winds);
/** Warlock V2: is `c` held by a Jailer? It is while a Jailer that hit it is in play, on either side (`boundBy`, the ids of the Jailers that hit it). */
export const isBound = (s, c) => v2(s) && (c.boundBy ?? []).some((id) => s.players.some((q) => q.field.some((x) => x.id === id)));
/** Warlock V2 step 2 (6 Dec 2026): the Angel that makes an attack on `seat`'s creatures an exchange ("An enemy creature that spends one of your creatures is defeated"), or undefined. */
export const avenger = (s, seat) => (v2(s) ? s.players[seat].field.find((c) => c.key === 'avengingangel') : undefined);
/** Warlock V2 step 2: does `seat` have a Magic Angel in play ("Enemy spells can’t hit your Heart"), ready or spent? */
export const hasMagicAngel = (s, seat) => v2(s) && s.players[seat].field.some((c) => c.key === 'magicangel');
/** Is `c` an instant creature in this game's mode (deployed without the Field action)? The Lantern Keeper; the Maniac too, except in the Warlock mode (round 2, 4 Dec 2026, studies/2026-12-04-warlock-proving/ROUND-2.md). */
const instantCreature = (s, c) => !!cardsFor(s.settings?.mode)[c.key]?.instant;
/** The Warlock that would cast a release now: the player's first ready Warlock, or undefined. */
export const caster = (s, seat) => s.players[seat].field.find((c) => c.key === 'warlock' && !c.spent);
/** The instants. */
export const INSTANTS = ['kiss', 'rally'];

// ---- looking at the game -----------------------------------------------------------------------------------------------------------------
export const kindOf = (c) => CARDS[c.key].kind;
export const isCreature = (c) => kindOf(c) === 'creature';
const ready = (c) => isCreature(c) && !c.spent;
const an = (c) => `${/^[AEIOU]/.test(CARDS[c.key].name) ? 'an' : 'a'} ${CARDS[c.key].name}`;
/** Find a card anywhere in the game: `{ card, zone, p }` or null. */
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
/** Does a Lantern Keeper of the card's owner light it? A Keeper lights whether it is ready or spent (since 19 Nov 2026, spent audit: a standing effect works either way). It lights every other spent card of that player's (19 Nov 2026; until then spent creatures only): spent creatures, every device (devices are always spent, so from the moment one enters play), and a Heart that has taken its first blow. Never a Lantern Keeper, itself or another (since 19 Nov 2026; until then a ready Keeper lit a spent one), never a Guardian (Guardians are never guarded; until 18 Nov 2026 a spent Guardian was reported lit in `light` events though it was not guarded). */
const lit = (s, c) => warlockMode(s)
  ? (((isCreature(c) && !protects(s, c)) || c.key === 'heart') && !!c.spent && s.players[c.owner].field.some((k) => k.key === 'lantern'))      // Warlock mode: your spent creatures (a protector never) and your spent Heart; never a device
  : c.key !== 'guardian' && c.key !== 'lantern' && !!c.spent && s.players[c.owner].field.some((k) => k.key === 'lantern');      // never a Keeper (19 Nov 2026: two spent Keepers lighting each other could never be hit)
/** A card is guarded while any Guardian guards it (ready or spent), or, if it is spent (a creature, a device or a Heart after its first blow), while its owner has a Lantern Keeper (ready or spent). A Guardian is never guarded. */
// Warlock mode: a protector is never guarded, and with your pile empty nothing of yours is.
export const isGuarded = (s, c) => c.key !== 'guardian' && !protects(s, c) && !(warlockMode(s) && outOfCards(s, c.owner)) && (guardiansOf(s, c).length > 0 || lit(s, c));
/** Is this player's draw pile empty? Then they have no Guardian in play and can bring none into play (see `startTurn`). A pure query: a pile's size is public. */
export const outOfCards = (s, seat) => s.players[seat].deck.length === 0;
/**
 * The routes `seat` still has to a blow on the enemy Heart (studies/2026-12-04-endgames): a pure count that no rule reads; it ignores guards and timing.
 * `bodies`: its Knights and Maniacs in play, in hand or in its pile, plus (Warlock mode) enemy attackers in play while it still has a Finders Keepers,
 * plus attackers its Witch's Kisses could take from a discard pile; `fire` (Warlock mode only, where a Fireball can finish a spent Heart): Fireballs it holds,
 * has wound or will draw, plus ones its spare Kisses could take. `win`: can it still, on its own, defeat the enemy Heart (a ready Heart needs two bodies, or
 * one body and a Fireball; a spent one needs either). Neither seat able to win is a dead board.
 */
export function offenceLeft(s, seat) {
  const p = s.players[seat], e = s.players[1 - seat], mine = [...p.hand, ...p.deck];
  const n = (cards, f) => cards.filter(f).length, fireball = (c) => c.key === 'fireball';
  const graves = [...p.discard, ...e.discard];
  let kisses = n(mine, (c) => c.key === 'kiss');
  const kissed = Math.min(kisses, n(graves, canAttack)); kisses -= kissed;
  const steal = warlockMode(s) && [...mine, ...p.chain].some((c) => c.key === 'finders') ? Math.min(1, n(e.field, canAttack)) : 0;
  const bodies = n([...p.field, ...mine], canAttack) + kissed + steal;
  const fire = warlockMode(s) ? n([...mine, ...p.chain], fireball) + Math.min(kisses, n(graves, fireball)) : 0;
  const spent = e.hearts.some((h) => h.spent);
  const win = spent ? bodies + fire > 0 : bodies >= 2 || (bodies >= 1 && fire >= 1);
  return { bodies, fire, win };
}
export const hasPortal = (s, seat) => s.players[seat].field.some((c) => c.key === 'portal');
export const hasResolve = (s, seat) => s.players[seat].field.some((c) => c.key === 'resolve');
/** Warlock modes (8 Dec 2026): is `c` a Maniac that may attack while spent and is defeated by doing so (`frenzy` in the mode's cards; V2 prints its plain `knight` as that Maniac)? */
export const frenzied = (s, c) => !!cardsFor(s.settings?.mode)[c.key]?.frenzy;
/** Can `c` attack now? A ready attacker can. A Maniac can while spent too ("Attacks twice, even while spent", 19 Nov 2026), and so can a spent Knight while a Lantern Keeper of its owner shelters it (it attacks as if ready, and stays spent). */
export const canStrike = (s, c) => canAttack(c) && (ready(c) || c.key === 'maniac' || frenzied(s, c) || (!warlockMode(s) && lit(s, c)));      // Warlock mode: the Keeper only guards (only "even while/if spent" text lets a spent attacker act)
/** Knight pair: does this Knight's owner have another Knight in play (ready or spent)? Enemy Knights and Maniacs don't count, and the other Knight takes no action. */
export const isBacked = (s, c) => !v2(s) && c.key === 'knight' && s.players[c.owner].field.some((k) => k.key === 'knight' && k.id !== c.id);      // Warlock V2: no Knight pairs
/** Does this creature attack a second time after its first attack? A Maniac always; a Knight while its owner has another Knight. Never a third. */
const attacksTwice = (s, c) => (c.key === 'maniac' && !frenzied(s, c)) || isBacked(s, c);
/** The cards a Guardian of `seat` could guard (not itself, not another Guardian), except `except`. */
const guardable = (s, seat, except) => inPlay(s, seat).filter((c) => GUARDABLE.includes(c.key) && c.id !== except && !protects(s, c) && !(firstLight(s) && c.key === 'heart'));      // First Light: after setup no Guardian can be placed or moved onto a Heart (the starting Guardian is the only one that ever guards it)
/** Does this card attack? Knights and Maniacs. Guardians and Angels never do. */
export const canAttack = (c) => CARDS[c.key].attacks === true;
/** What a creature of `seat` can attack: any unguarded enemy card, or every enemy card with a Warp Portal; never a Warp Portal, except in the Warlock mode (4 Dec 2026, studies/2026-12-04-portal: "Only spells can hit this" is gone there). */
/** Does `seat`'s Warp Portal open guarded cards to this attack? Always, in the original game. In the Warlock mode (round 1, 4 Dec 2026, studies/2026-12-04-warlock-proving) only to an attack a Shadow Step makes (`viaShadow`), and to the second attack that follows it. */
// Warlock V2 step 2 (6 Dec 2026): "Attacks can hit guarded cards, but not a Heart." A Portal of either player's opens every guarded card but a Heart to every attack, both players', and stays.
const portalOpens = (s, seat, viaShadow, t) => (v2(s) ? t.key !== 'heart' && (hasPortal(s, 0) || hasPortal(s, 1)) : hasPortal(s, seat) && (viaShadow || !warlockMode(s)));
/** First Light: may `k` (or, with no attacker named, any creature) not hit Heart `t` now? A creature that arrived on its owner's field this turn can't attack a Heart, and a Heart first wounded this turn can't be targeted again this turn. */
export const heartBarred = (s, t, k) => firstLight(s) && t.key === 'heart' && (t.woundTurn === s.turnNumber || (!!k && k.arrived === s.turnNumber));
export const attackTargets = (s, seat, viaShadow = false, k = null) => inPlay(s, 1 - seat).filter((t) => !heartBarred(s, t, k) && (!isGuarded(s, t) || portalOpens(s, seat, viaShadow, t)) && (t.key !== 'portal' || warlockMode(s)) && (t.key !== 'heart' || !!t.spent || !exposure(s)));      // Chain Exposure: a ready Heart can't be hit (every attack, Shadow Step, Summoned Knight and Encore attack comes through here)
const throughPortal = (s, seat, t, viaShadow = false) => t.owner !== seat && isGuarded(s, t) && portalOpens(s, seat, viaShadow, t);
/** The Angel that would take an attack on `seat`'s Heart, or undefined. A spent Angel protects too (since 19 Nov 2026, spent audit; until then only a ready one did). */
/** Is this card's standing effect in force right now? A Warp Portal and a Heaven's Resolve always are; so are a Lantern Keeper and an Angel, ready or spent (since 19 Nov 2026; until then only while ready). Any other card has none. (A pure query for a front end to mark them.) */
export const inForce = (s, c) => ['portal', 'resolve', 'lantern', 'angel', 'magicangel', 'avengingangel'].includes(c.key) || (c.key === 'jailer' && v2(s));      // Warlock V2: a Jailer's hold is a standing effect too
/** 20 Dec 2026 (designer): in the Warlock mode and both First Light choices an Angel answers a Fireball on its owner's Heart as it answers an attack (other Warlock-family modes keep the old rule). */
export const angelAnswersSpells = (s) => s.settings?.mode === 'warlock' || firstLight(s);
export const protector = (s, seat) => s.players[seat].field.find((c) => c.key === 'angel');
/** The cards this card's standing effect is acting on right now, as ids (empty when it is not in force or touches nothing): a Warp Portal the enemy Guardians it lets attacks pass; a Heaven's Resolve all its owner's creatures (the ones its free Recover stands, 19 Nov 2026; until then its owner's attackers); a Lantern Keeper the spent cards it lights (creatures, devices, a spent Heart); the protecting Angel its owner's Heart. A pure query for a front end to tie a card to what it affects. */
export const affects = (s, c) => {
  const own = s.players[c.owner], foe = s.players[1 - c.owner];
  if (c.key === 'portal' && v2(s)) return [...own.field, ...foe.field].filter((g) => g.key === 'guardian' && locate(s, g.guards)?.card.key !== 'heart').map((g) => g.id);      // Warlock V2: the Guardians it passes, both players', every one but a Heart's
  if (c.key === 'portal') return foe.field.filter((g) => g.key === 'guardian').map((g) => g.id);
  if (c.key === 'magicangel') return own.hearts[0] ? [own.hearts[0].id] : [];
  if (c.key === 'avengingangel') return avenger(s, c.owner)?.id === c.id ? own.field.filter((g) => isCreature(g) && !g.spent).map((g) => g.id) : [];      // Warlock V2: the creatures an attack on would be an exchange
  if (c.key === 'resolve') return own.field.filter(isCreature).map((g) => g.id);
  if (c.key === 'lantern') return inPlay(s, c.owner).filter((g) => g.id !== c.id && lit(s, g)).map((g) => g.id);      // spent creatures, devices and a spent Heart
  if (c.key === 'angel') return protector(s, c.owner)?.id === c.id && own.hearts[0] ? [own.hearts[0].id] : [];
  if (c.key === 'jailer' && v2(s)) return [...own.field, ...foe.field].filter((g) => (g.boundBy ?? []).includes(c.id) && isBound(s, g)).map((g) => g.id);      // Warlock V2 (7 Dec 2026): the creatures this Jailer holds, either side's (a Finders Keepers can move either card)
  return [];
};
/**
 * The release preview (5 Dec 2026, studies/2026-12-05-playtest-notes/PLAYTEST.md fix A): what releasing `seat`'s Chain now would surely cost `seat`'s own side, before any
 * choice. A pure query; no rule reads it. `caster`: the Warlock that would turn spent (Warlock modes), or null. `hits`: the cards of `seat`'s that its Behind Yous would hit,
 * in Chain order, on the board as it stands (each `{ id, by, defeats }`: `by` the Behind You, `defeats` true when that hit defeats the card). The other spells take targets the
 * player picks, so they cost nothing by themselves; what they change before a Behind You is reached is not foreseen.
 */
export function releaseCost(s, seat) {
  const g = JSON.parse(JSON.stringify(s)); g.events = [];
  const p = g.players[seat], hits = [], w = warlockMode(g) ? caster(g, seat) : null;
  if (!p.chain.length) return { caster: null, hits };
  if (w) w.spent = true;                                                  // the caster turns spent as the release begins (a Behind You can then defeat it)
  for (const c of [...p.chain]) {
    if (c.key !== 'behind') continue;
    for (const t of behindTargets(g)) { const mine = t.owner === seat; const defeats = !!t.spent; hit(g, t); if (mine) hits.push({ id: t.id, by: c.id, defeats }); }
  }
  return { caster: w?.id ?? null, hits };
}
/**
 * Check (5 Dec 2026, the same fix): what could finish `seat`'s Heart on the enemy's next turn, by the roads open now. Only a spent Heart that nothing guards can be finished
 * in one blow, so otherwise this is empty. Each entry `{ id, how }`: a Fireball wound in the enemy's Chain (`how: 'fireball'`, Warlock modes, where a Fireball can hit a spent
 * Heart), an enemy attacker in play that could attack it (`'attack'`; a spent one only if it attacks even while spent), or a Shadow Step wound in the enemy's Chain while they
 * have an attacker in play (`'shadow'`). A pure query for a front end to mark the Heart; it does not look at the enemy's hand, which is hidden.
 */
export function heartThreats(s, seat) {
  const h = s.players[seat].hearts[0], foe = s.players[1 - seat];
  if (!h?.spent || isGuarded(s, h)) return [];
  const out = [];
  for (const c of foe.chain) {
    if (c.key === 'fireball' && warlockMode(s) && !hasMagicAngel(s, seat)) out.push({ id: c.id, how: 'fireball' });      // (Warlock V2: a Magic Angel wards it)
    if (c.key === 'shadow' && foe.field.some(canAttack)) out.push({ id: c.id, how: 'shadow' });
  }
  for (const c of foe.field) if (canAttack(c) && (!c.spent || c.key === 'maniac' || frenzied(s, c) || slim(s)) && !isBound(s, c)) out.push({ id: c.id, how: 'attack' });      // Warlock-Slim: a Recover and the attack fit in one turn, so a spent attacker threatens too
  return out;
}
/** What a Fireball cast by `seat` can pick: any unguarded card that is not a Heart, either player's. Warlock mode (round 4): a spent Heart too, except (Warlock V2 step 2) an enemy Heart a Magic Angel wards. */
const fireballTargets = (s, seat) => everything(s).filter((t) => !heartBarred(s, t) && !isGuarded(s, t) && (t.key !== 'heart' || (warlockMode(s) && !!t.spent && (t.owner === seat || !hasMagicAngel(s, t.owner)))));      // (Chain Exposure: so a ready Heart is never a Fireball's target either)
/** What Behind You hits: every creature of either player that is not guarded, the caster's own too, taken as a snapshot before anything is hit. A Guardian is never guarded, so every Guardian is included. Hearts and devices are not creatures. (Enemy creatures only for part of 18 Nov 2026; both sides again since, so a second copy in the same Chain wipes the caster's open creatures too.) */
const behindTargets = (s) => everything(s).filter((c) => isCreature(c) && !isGuarded(s, c));
/** What Recover stands: without a Heaven's Resolve only Knights and Maniacs (18 Nov 2026: Guardians, Angels and Lantern Keepers then ready only through Rally); with a Resolve of the player's own, every creature of theirs (19 Nov 2026). Devices and Hearts never ready. */
const recovers = (s, p) => (hasResolve(s, p.idx) ? isCreature : warlockMode(s) ? (c) => canAttack(c) || c.key === 'warlock' : canAttack);      // Warlock mode: Warlocks too
/** Recover needs at least one spent card of the player's that it would stand. */
/** Is this player's Recover free (no Field action)? With a Heaven's Resolve in the original game; never in the Warlock mode, where the Resolve only widens what Recover readies (4 Dec 2026). */
const freeRecover = (s, seat) => hasResolve(s, seat) && !warlockMode(s);
const canRecover = (s, p) => { const stands = recovers(s, p); return p.field.some((c) => stands(c) && c.spent && !isBound(s, c)); };      // Warlock V2: a creature a Jailer holds is never readied
const rallyTargets = (s, seat) => [...(v2(s) ? s.players[seat].hearts.filter((h) => h.spent) : []), ...s.players[seat].field.filter((c) => isCreature(c) && c.spent && !isBound(s, c))];      // Warlock V2 (6 Dec 2026 playtest): a Rally can ready your spent Heart too
const bonusTargets = (s, b) => { const c = locate(s, b.cardId)?.card; return c ? attackTargets(s, c.owner, !!b.free, c) : []; };

// ---- setup -------------------------------------------------------------------------------------------------------------------------------
/** Deal the opening position onto a blank game: a Guardian guarding each Heart, five cards each, then the first turn. */
export function initialize(s) {
  if (firstLight(s)) for (const p of s.players) {      // First Light: the second Angel leaves the shuffled pile (the rest keep their order) and starts in play, ready
    const i = p.deck.findIndex((c) => c.id === `${p.idx}-angel-2`);
    if (i >= 0) p.field.push(...p.deck.splice(i, 1));
  }
  for (const p of s.players) {
    p.field.unshift({ id: `${p.idx}-guardian-s0`, key: 'guardian', owner: p.idx, guards: p.hearts[0].id });      // (first on the side: First Light's Angel stands beside it)
    drawCards(s, p, HAND_SIZE);
    if (warlockMode(s)) p.hand.push({ id: `${p.idx}-warlock-s0`, key: 'warlock', owner: p.idx });      // Warlock mode: your Warlock starts in your hand, outside the deck
  }
  s.turn = 0; s.turnNumber = 0; s.phase = 'play'; s.winner = null;
  startTurn(s);
  return s;
}
function startTurn(s) {
  s.turnNumber += 1;
  s.used = slim(s) ? { prep: false } : pa(s) ? { prep: false, act: false, guard: false } : { field: false, chain: false, guard: false }; delete s.lastAttack;      // (Warlock V2: the creature that made this turn's last Field attack, for an Encore at the top of the Chain)
  const p = s.players[s.turn], wasLive = !outOfCards(s, p.idx);
  const lim = handLimit(s);
  if (lim !== null && p.hand.length >= lim) ev(s, { t: 'full', p: p.idx });      // Warlock V2 (7 Dec 2026): a full hand draws nothing (no discarding)
  else if (!(lim !== null && s.turnNumber === 1)) drawCards(s, p, 1);              // Warlock V2: the first player's opening draw is skipped
  if (!warlockMode(s) && wasLive && outOfCards(s, p.idx)) for (const g of p.field.filter((c) => c.key === 'guardian')) { ev(s, { t: 'defeat', id: g.id }); remove(s, g); discard(s, g); }       // their last card is drawn: their Guardians are discarded
  s.events.push({ t: 'turn', p: s.turn });
}

// ---- what can be done --------------------------------------------------------------------------------------------------------------------
/** The slot a Chain card sits in (0 = slot I). Warlock mode (5 Dec 2026): slots are places; a spell keeps its `slot` until it is cast or taken, and a spell taken leaves its slot empty. Otherwise the Chain closes up and a card's slot is its place in `p.chain`. */
const slotOf = (p, c) => c.slot ?? p.chain.indexOf(c);
/** The slot the next spell is wound into: the lowest empty one (Warlock mode), or the end of the Chain. */
const freeSlot = (s, p) => (warlockMode(s) ? [0, 1, 2].find((k) => !p.chain.some((c) => slotOf(p, c) === k)) : p.chain.length);
/** Warlock mode: a Chain set up without slots (a test or a scene) takes its places as they stand. */
const stampSlots = (p) => p.chain.forEach((c, i) => { c.slot ??= i; });
/** Winding `c`: any empty slot in revision-two Chain Exposure, otherwise the next free slot; the spells already wound keep their order (and their slots). `pos` is that slot; `order`, `rearranged` and `keys` describe the result, `keys` in resolving order. */
const windMoves = (s, p, c) => {
  if (firstLight(s)) return [0, 1, 2].filter((pos) => pos <= freeSlot(s, p)).map((pos) => { const pushes = pushed(p, pos); return {
    type: 'wind', id: `wind:${c.id}:${pos}`, cardId: c.id, pos, pushes,
    order: p.chain.map((x) => x.id), rearranged: false,
    keys: [...p.chain.map((x) => ({ key: x.key, slot: slotOf(p, x) + (pushes.includes(x.id) ? 1 : 0) })), { key: c.key, slot: pos }].sort((a, b) => a.slot - b.slot).map((x) => x.key).join(),
  }; });
  if (deliberateChain(s)) return [0, 1, 2].filter(pos => !p.chain.some(x => slotOf(p, x) === pos)).map(pos => ({
    type: 'wind', id: `wind:${c.id}:${pos}`, cardId: c.id, pos,
    order: p.chain.map(x => x.id), rearranged: false,
    keys: [...p.chain.map(x => ({ ...x, slot: slotOf(p, x) })), { ...c, slot: pos }].sort((a, b) => a.slot - b.slot).map(x => x.key).join(),
  }));
  const pos = freeSlot(s, p), before = p.chain.filter((x) => slotOf(p, x) < pos).map((x) => x.key), after = p.chain.filter((x) => slotOf(p, x) > pos).map((x) => x.key); return [{ type: 'wind', id: `wind:${c.id}`, cardId: c.id, pos, order: p.chain.map((x) => x.id), rearranged: false, keys: [...before, c.key, ...after].join() }]; };
/**
 * First Light: the spells that slide one slot down when a spell is wound into slot `pos`: the one in that slot and every one right after it, up to the first
 * empty slot (the cards beyond that gap stay). Empty when `pos` is empty. In slot order; ids.
 */
const pushed = (p, pos) => { const at = (k) => p.chain.find((x) => slotOf(p, x) === k), out = []; for (let k = pos; k < CHAIN_MAX && at(k); k++) out.push(at(k).id); return out; };
/** Shift: an enemy Guardian, or any spell wound in the enemy's Chain; either goes back to its owner's hand. The enemy's Chain is never the one resolving. */
function shiftMoves(s, p) {
  const foe = s.players[1 - p.idx];
  return [...foe.field.filter((g) => g.key === 'guardian' && (g.guards || pa(s))), ...foe.chain].map((c) => ({ type: 'shift', id: `shift:${c.id}`, targetId: c.id }));
}
/** Shadow Step: any attacker of the player's (a Knight or Maniac), ready or spent (since 18 Nov 2026, at the designer's request), on any target it could attack with the Field action (the same targets, the same Guard and Warp Portal rules). */
function shadowMoves(s, p) {
  const out = [];
  for (const c of p.field) if (canAttack(c)) for (const t of attackTargets(s, p.idx, true, c)) out.push({ type: 'shadow', id: `shadow:${c.id}:${t.id}`, attackerId: c.id, targetId: t.id });
  return out;
}
/** Witch's Kiss: any card in either discard pile, or a wound spell in the enemy's Chain, in any slot; never another Witch's Kiss (19 Nov 2026: two Kisses took each other back for ever) and never a spell from your own Chain (19 Nov 2026: it only undid your own Wind). A Guardian needs a card to guard. */
function kissMoves(s, p) {
  const out = [];
  for (const q of s.players) for (const c of q.discard) {
    if (c.key === 'kiss') continue;                                                     // a Kiss never takes a Kiss
    if (c.key === 'guardian' && outOfCards(s, p.idx) && !warlockMode(s)) continue;     // with your pile empty, you have no Guardians (Warlock mode: nothing of yours is guarded instead)
    if (c.key === 'guardian') for (const t of guardable(s, p.idx)) out.push({ type: 'kiss', id: `kiss:${c.id}:${t.id}`, targetId: c.id, toId: t.id });
    else out.push({ type: 'kiss', id: `kiss:${c.id}`, targetId: c.id });
  }
  for (const c of s.players[1 - p.idx].chain) out.push({ type: 'kiss', id: `kiss:${c.id}`, targetId: c.id });      // the enemy's Chain only (it is never the one resolving)
  return out;
}
/**
 * Warlock V2: the Summoned Knight cast from a Chain. Cast at the head of a release (`head`), it enters play, and may attack an enemy card it could attack with
 * the Field action, without using the Field action (`enter: true`, with or without `targetId`). Cast again by an Encore, the Summoned Knight of the player's in play
 * (the first, if more) attacks again (`enter: false`): a ready one attacks, a spent one can't.
 */
function summonedMoves(s, p, head) {
  const targets = attackTargets(s, p.idx, false, head ? { arrived: s.turnNumber } : null);      // First Light: a Summoned Knight entering now has just arrived
  if (head) return [{ type: 'summoned', id: 'summoned:enter', enter: true }, ...targets.map((t) => ({ type: 'summoned', id: `summoned:${t.id}`, targetId: t.id, enter: true }))];
  const k = p.field.find((c) => c.key === 'summoned' && !c.spent);
  return k ? attackTargets(s, p.idx, false, k).map((t) => ({ type: 'summoned', id: `summoned:again:${t.id}`, attackerId: k.id, targetId: t.id, enter: false })) : [];
}
/**
 * Finders Keepers, from slot III only (the Warlock modes): any enemy creature or device but a Chain Warlock, guarded or not; a Guardian taken guards the card of
 * yours that `toId` names. (V2 from 7 Dec 2026, every Warlock mode from 8 Dec 2026.)
 */
function findersMoves(s, p) {
  if (p.chain[0]?.slot !== 2) return [];
  const move = (t, to) => ({ type: 'finders', id: to ? `finders:${t.id}:${to.id}` : `finders:${t.id}`, targetId: t.id, ...(to ? { toId: to.id } : {}) });
  const foes = s.players[1 - p.idx].field.filter((c) => c.key !== 'warlock');
  return foes.filter((c) => isCreature(c) || kindOf(c) === 'device').flatMap((t) => (t.key === 'guardian' ? guardable(s, p.idx).map((to) => move(t, to)) : [move(t)]));
}
/** The targets of one spell, as moves named for the spell; a hand cast and a Chain spell share them. `head`: the spell is the head of a release (not an Encore's recast). */
function spellMoves(s, p, key, head = false) {
  if (key === 'summoned') return summonedMoves(s, p, head);
  if (key === 'fireball') return fireballTargets(s, p.idx).map((t) => ({ type: 'fireball', id: `fireball:${t.id}`, targetId: t.id }));
  if (key === 'behind') return behindTargets(s).length ? [{ type: 'behind', id: 'behind' }] : [];       // it names no target: it hits every unguarded creature, both players'
  if (key === 'kiss') return kissMoves(s, p);
  if (key === 'shift') return shiftMoves(s, p);
  if (key === 'shadow') return shadowMoves(s, p);
  if (key === 'encore') { const q = s.castList ?? [], i = s.echo ?? 0; return i < q.length ? spellMoves(s, p, q[i], false) : v2(s) ? encoreAttackMoves(s, p) : []; }      // Warlock mode (round 4): every spell this release has cast before it, again, one at a time (first in the release, or after only skips, nothing)
  if (key === 'finders') return findersMoves(s, p);
  if (key === 'rally') return rallyTargets(s, p.idx).map((t) => ({ type: 'rally', id: `rally:${t.id}`, targetId: t.id }));
  return [];
}
/**
 * Warlock V2 (7 Dec 2026, designer): an Encore with nothing cast before it in its release (at the top of the Chain) repeats this turn's last Field attack: the
 * creature that made it, if it is still yours and in play, attacks again, free and even if spent, at any target a Field attack could hit. Played as a Shadow Step
 * move (`shadow`, with `attackerId` fixed), so it is the same attack sequence. No Field attack this turn, or that creature gone: the Encore can only be skipped.
 */
function encoreAttackMoves(s, p) {
  const k = s.lastAttack && p.field.find((c) => c.id === s.lastAttack);
  return k && canAttack(k) ? attackTargets(s, p.idx, true, k).map((t) => ({ type: 'shadow', id: `shadow:${k.id}:${t.id}`, attackerId: k.id, targetId: t.id })) : [];
}
/** Every way to deploy a creature or device from the hand. */
function deployMoves(s, p) {
  const moves = [];
  for (const c of p.hand) {
    if (kindIn(s, c) !== 'creature' && kindIn(s, c) !== 'device') continue;      // as the mode prints it: Warlock V2's Summoned Knight is a spell, so it is never deployed from the hand
    if (c.key === 'guardian' && outOfCards(s, p.idx) && !warlockMode(s)) continue;       // with your pile empty, you have no Guardians (Warlock mode: nothing of yours is guarded instead)
    if (c.key === 'guardian') for (const t of guardable(s, p.idx)) moves.push({ type: 'deploy', id: `deploy:${c.id}:${t.id}`, cardId: c.id, dest: 'guard', targetId: t.id });
    else moves.push({ type: 'deploy', id: `deploy:${c.id}`, cardId: c.id, dest: 'open' });
  }
  return moves;
}
/** Every attack the player's creatures could make now. */
function attackMoves(s, p) {
  const moves = [];
  for (const c of p.field) if (canStrike(s, c)) for (const t of attackTargets(s, p.idx, false, c)) moves.push({ type: 'attack', id: `attack:${c.id}:${t.id}`, cardId: c.id, targetId: t.id });     // a sheltered spent creature can still attack
  return moves;
}
/** The Field action: Deploy, Attack, or Recover. */
function fieldMoves(s, p) {
  const moves = [];
  const instantCreatures = () => p.hand.filter((c) => instantCreature(s, c)).map((c) => ({ type: 'deploy', id: `deploy:${c.id}`, cardId: c.id, dest: 'open' }));
  if (s.used.field) { if (canRecover(s, p) && freeRecover(s, p.idx)) moves.push({ type: 'recover', id: 'recover' }); moves.push(...instantCreatures()); return moves; }       // with a Heaven's Resolve, Recover is still open after the Field action is used; an instant creature is deployed without it
  moves.push(...deployMoves(s, p), ...attackMoves(s, p));
  if (!deliberateChain(s) && canRecover(s, p)) moves.push({ type: 'recover', id: 'recover' });
  return moves;
}
/** Every way to move a ready Guardian onto another card of its owner's that it could guard. */
function reguardMoves(s, p) {
  const moves = [];
  for (const c of p.field) if (c.key === 'guardian' && ready(c)) for (const t of guardable(s, p.idx, c.guards)) moves.push({ type: 'reguard', id: `reguard:${c.id}:${t.id}`, cardId: c.id, dest: 'to', targetId: t.id });
  return moves;
}
/** Moving a Guardian (19 Nov 2026): once a turn (`used.guard`), a ready Guardian onto another card of its owner's that it could guard, without the Field action. A spent Guardian cannot move. Never offered in the bonus phase. */
const guardMoves = (s, p) => (s.used.guard ? [] : reguardMoves(s, p));
/**
 * Warlock-Slim: the turn's moves while no attack is half done. The preparation (`used.prep`): deploy a creature or device, deploy a spell into the next free slot
 * (not while the Chain is being cast), Recover, or move a ready Guardian. The acts: any ready attacker may attack, and a ready Warlock may cast the Chain
 * (`release`; not while it is being cast). Nothing limits acting but readiness.
 */
function slimMoves(s, p) {
  const casting = s.phase === 'chain', prep = !s.used.prep;
  return [
    ...(prep ? deployMoves(s, p) : []),
    ...attackMoves(s, p),
    ...(prep && canRecover(s, p) ? [{ type: 'recover', id: 'recover' }] : []),
    ...(prep ? reguardMoves(s, p) : []),
    ...(prep && !casting && p.chain.length < CHAIN_MAX ? p.hand.filter((c) => windable(s, c)).flatMap((c) => windMoves(s, p, c)) : []),
    ...(!casting && p.chain.length && caster(s, p.idx) ? [{ type: 'release', id: 'release' }] : []),
  ];
}
/**
 * Prepare & Act: the turn's Prepare and Act moves while no attack is half done. Prepare (`used.prep`): deploy a creature or device, or deploy a spell into the
 * next free slot (not while the Chain is being cast). Act (`used.act`): attack, release the Chain with a ready Warlock (not while it is being cast), or Rest.
 */
function paMoves(s, p) {
  const casting = s.phase === 'chain', prep = !s.used.prep, act = !s.used.act;
  return [
    ...(prep ? deployMoves(s, p) : []),
    ...(prep && !casting && p.chain.length < CHAIN_MAX ? p.hand.filter((c) => windable(s, c)).flatMap((c) => windMoves(s, p, c)) : []),
    ...(act ? attackMoves(s, p) : []),
    ...(act && !casting && p.chain.length && caster(s, p.idx) ? [{ type: 'release', id: 'release' }] : []),
    ...(act && canRecover(s, p) ? [{ type: 'recover', id: 'recover' }] : []),
  ];
}
/** The instants in the hand, cast for free (a cast is complete with its target, and names the spell it casts). */
function instantMoves(s, p) {
  const moves = [];
  for (const c of p.hand) if (kindIn(s, c) === 'instant') for (const m of spellMoves(s, p, c.key)) moves.push({ ...m, type: 'cast', spell: c.key, cardId: c.id, id: `cast:${c.id}:${m.id}` });
  return moves;
}
/** The Chain action: Wind one spell (Fireball, Shift, Behind You or Shadow Step) into the next free slot, or Release the Chain. */
function chainMoves(s, p) {
  const moves = [];
  if (s.used.chain) return moves;
  if (deliberateChain(s) && canRecover(s, p)) moves.push({ type: 'recover', id: 'recover' });
  for (const c of p.hand) if (windable(s, c) && p.chain.length < CHAIN_MAX) moves.push(...windMoves(s, p, c));
  if (p.chain.length && (!warlockMode(s) || caster(s, p.idx))) moves.push({ type: 'release', id: 'release' });      // Warlock mode: only with a ready Warlock
  return moves;
}
/** Every move the player to move may take now. */
export function legalMoves(s) {
  if (s.phase === 'over') return [];
  const p = s.players[s.turn];
  if (slim(s) && s.phase === 'chain') return [...spellMoves(s, p, p.chain[0].key, true), { type: 'skip', id: 'skip' }, ...slimMoves(s, p)];
  if (slim(s) && s.phase === 'play') return [...slimMoves(s, p), { type: 'end', id: 'end' }];
  if (pa(s) && s.phase === 'chain') return [...spellMoves(s, p, p.chain[0].key, true), { type: 'skip', id: 'skip' }, ...instantMoves(s, p), ...paMoves(s, p), ...guardMoves(s, p)];      // between spells: an instant, an unused Prepare (never a new spell) or the Guardian move
  if (pa(s) && s.phase === 'play') return [...paMoves(s, p), ...guardMoves(s, p), ...instantMoves(s, p), { type: 'end', id: 'end' }];
  if (s.phase === 'chain') return [...spellMoves(s, p, p.chain[0].key, true), { type: 'skip', id: 'skip' }, ...instantMoves(s, p), ...fieldMoves(s, p), ...guardMoves(s, p)];       // the head spell (the owner may always skip it), an instant, the unused Field action or a Guardian move between spells
  if (s.phase === 'bonus') {                                                         // a second attack: another target, or stop; nothing may come between
    const c = locate(s, s.bonus.cardId).card;
    return [...bonusTargets(s, s.bonus).map((t) => ({ type: 'attack', id: `attack:${c.id}:${t.id}`, cardId: c.id, targetId: t.id, bonus: true })), { type: 'decline', id: 'decline' }];
  }
  return [...fieldMoves(s, p), ...guardMoves(s, p), ...chainMoves(s, p), ...instantMoves(s, p), { type: 'end', id: 'end' }];
}
export const moveError = (s, move, moves = legalMoves(s)) => (moves.some((m) => m.id === move.id) ? null : 'That is not a legal action now.');

// ---- what a move does --------------------------------------------------------------------------------------------------------------------
const ev = (s, e) => s.events.push(e);
const clean = (c) => { delete c.guards; delete c.spent; delete c.slot; delete c.boundBy; delete c.arrived; return c; };
const discard = (s, c) => s.players[c.owner].discard.push(clean(c));
/** A card leaves play; any Guardian guarding it goes back to its owner's hand (a Guardian in play always guards a card). */
function remove(s, c) {
  const p = s.players[c.owner];
  p.field.splice(p.field.indexOf(c), 1);
  for (const g of p.field.filter((x) => x.guards === c.id)) {
    if (pa(s)) { delete g.guards; ev(s, { t: 'unguard', id: g.id, from: c.id }); continue; }      // Prepare & Act (10 Dec 2026, designer): the Guardian stays in play, guarding nothing, until it is moved
    p.field.splice(p.field.indexOf(g), 1); p.hand.push(clean(g)); ev(s, { t: 'return', id: g.id, from: c.id });
  }
}
/** Warlock mode (4 Dec 2026, studies/2026-12-04-portal): "One Shadow Step of yours can hit a guarded card. Then this is defeated." After its one blow the Portal is defeated into the discard pile of whoever has it (`closes: true` on the event), so the second attack of a Knight pair or a Maniac no longer passes a guard. */
function closePortal(s, p) {
  const po = p.field.find((c) => c.key === 'portal'); if (!po) return;
  ev(s, { t: 'defeat', id: po.id, closes: true }); remove(s, po); discard(s, po);
}
function win(s, seat) { s.phase = 'over'; s.winner = seat; delete s.fullRelease; ev(s, { t: 'win', p: seat }); }      // (Chain Exposure: a release cut short by a win has nothing left to expose)
/** Hit a creature or device that is not a Heart: a ready card turns spent; a spent one is defeated (a device is always spent). */
function hit(s, t) {
  if (isCreature(t) && !t.spent) { t.spent = true; ev(s, { t: 'hit', id: t.id }); return; }
  defeat(s, t, { t: 'defeat', id: t.id });
}
/** `t` is defeated (`e` its event): it leaves play for its owner's discard pile, or (Warlock mode, round 4) a Warlock goes back to its owner's hand. */
function defeat(s, t, e) {
  ev(s, e);
  if (warlockMode(s) && t.key === 'warlock') { remove(s, t); s.players[t.owner].hand.push(clean(t)); return; }
  remove(s, t); discard(s, t);
}
/**
 * An attack reaches a Heart. An Angel of its owner (ready or spent) is defeated instead (automatic, no choice) and the Heart is untouched, whatever state it is in;
 * the attacker survives. Otherwise the attack lands: a ready Heart turns spent (it never readies again) and the attacker `k` is defeated, so it has no
 * second attack and it takes two creatures to defeat a Heart; a spent Heart is defeated: the attacker wins.
 */
function strikeHeart(s, t, k) {
  const angel = protector(s, t.owner);
  if (angel) { ev(s, { t: 'rescue', id: angel.id, saved: t.id }); remove(s, angel); discard(s, angel); return; }
  if (t.spent) { win(s, 1 - t.owner); return; }
  t.spent = true; ev(s, { t: 'hit', id: t.id });
  if (firstLight(s)) t.woundTurn = s.turnNumber;      // First Light: this Heart can't be targeted again this turn
  remove(s, k); discard(s, k); ev(s, { t: 'defeat', id: k.id });
}
/**
 * One attack: `k` turns spent, `t` is hit (a Heart takes a blow), and a creature that attacks twice is offered its second attack at once, with nothing allowed
 * in between (`phase: 'bonus'`). Whether it does is decided here, after the first attack has resolved, from the board as it then stands. `free` is an attack
 * made by Shadow Step: it does not use the Field action. The second attack itself (`second`) never leads to a third.
 */
function attack(s, p, k, t, { second = false, free = false } = {}) {
  const back = second ? s.bonus.back : s.phase === 'chain' ? 'chain' : 'play', via = throughPortal(s, p.idx, t, free || (second && !!s.bonus.free)), sheltered = !warlockMode(s) && !!k.spent && k.key !== 'maniac' && lit(s, k);      // Warlock mode: the Keeper never lets a spent creature attack, so no attack is `lit`
  if (!free && pa(s)) s.used.act = true; else if (!free && !slim(s)) s.used.field = true;
  const dies = !!k.spent && frenzied(s, k);          // a Maniac that attacks while spent is defeated once the attack has resolved
  k.spent = true;                                         // an attack is a hit, and the attacker turns spent
  ev(s, sheltered ? { t: 'attack', id: k.id, hit: t.id, portal: via, lit: true } : { t: 'attack', id: k.id, hit: t.id, portal: via });     // `lit`: a spent attacker that a Lantern Keeper lets attack
  const spends = isCreature(t) && !t.spent;              // (Warlock V2 step 2: an attack that spends a creature is what the Angel answers)
  if (t.key === 'heart') strikeHeart(s, t, k); else hit(s, t);
  const angel = spends && t.owner !== k.owner && s.players[t.owner].field.includes(t) && avenger(s, t.owner);
  if (angel && p.field.includes(k)) defeat(s, k, { t: 'defeat', id: k.id, by: angel.id, exchange: t.id });      // Warlock V2 step 2: "An enemy creature that spends one of your creatures is defeated" (`exchange`: the creature it spent)
  if (k.key === 'jailer' && v2(s) && p.field.includes(k) && isCreature(t) && s.players[t.owner].field.includes(t)) { t.boundBy = [...(t.boundBy ?? []).filter((id) => id !== k.id), k.id]; ev(s, { t: 'bind', id: t.id, by: k.id }); }      // Warlock V2: a creature the Jailer hits (and does not defeat) can't be readied while the Jailer is in play
  if (via && warlockMode(s) && !v2(s)) closePortal(s, p);           // Warlock mode (4 Dec 2026): the Portal opens once (Warlock V2 step 2: it stays)
  if (dies && s.phase !== 'over' && p.field.includes(k)) defeat(s, k, { t: 'defeat', id: k.id, frenzy: true });
  if (second) { if (s.phase !== 'over') s.phase = back; delete s.bonus; return; }
  if (s.phase === 'over' || !p.field.includes(k) || !attacksTwice(s, k)) return;        // an attacker defeated by striking a Heart has no second attack
  const bonus = { cardId: k.id, back, free };
  if (bonusTargets(s, bonus).length) { s.phase = 'bonus'; s.bonus = bonus; ev(s, { t: 'bonus', id: k.id }); }
}
function endTurn(s) {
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
/** The effect of a spell (`kind` is its name; `by` the id of the spell card casting it, which the effect's event repeats). */
function resolve(s, p, kind, legal, by) {
  const card = (id) => locate(s, id).card;
  if (kind === 'fireball') {
    const t = card(legal.targetId);
    ev(s, { t: 'fireball', hit: t.id, by });
    const angel = t.key === 'heart' && angelAnswersSpells(s) && protector(s, t.owner);
    if (angel) { ev(s, { t: 'rescue', id: angel.id, saved: t.id, spell: true }); remove(s, angel); discard(s, angel); }      // 20 Dec 2026 (designer): in the Warlock mode and First Light the Angel takes the spell too, and the Heart is untouched
    else if (t.key === 'heart') win(s, 1 - t.owner);           // Warlock mode (round 4): a Fireball on a spent Heart defeats it; with no Angel to answer it, that wins
    else hit(s, t);
  } else if (kind === 'behind') {
    const hits = behindTargets(s);                               // fixed before the first hit: a Guardian defeated here does not expose the card it guarded to this same effect
    ev(s, { t: 'behind', hits: hits.map((c) => c.id), by });
    for (const c of hits) hit(s, c);                             // a hit changes only its own target, so the order makes no difference
  } else if (kind === 'kiss') {
    const at = locate(s, legal.targetId), c = at.card, q = at.p; if (at.zone === 'chain' && warlockMode(s)) stampSlots(q); const slot = at.zone === 'chain' ? slotOf(q, c) : undefined;
    q[at.zone].splice(q[at.zone].indexOf(c), 1);                 // from a discard pile, or from a Chain (which closes up; in the Warlock mode its slot is left empty)
    clean(c); c.owner = p.idx;                                   // it changes sides
    const inPlay = (isCreature(c) && kindIn(s, c) === 'creature') || kindOf(c) === 'device';      // (Warlock V2: a Summoned Knight prints as a spell, so it goes to the hand)      // a creature or a device is played free (no Field action): every creature enters ready (18 Nov 2026), a Guardian guarding the card chosen; a device enters spent like any device
    if (inPlay) {
      if (kindOf(c) === 'device' || isSpentKissMode(s.settings?.mode)) c.spent = true;      // only First Light's Kiss test returns creatures spent; baseline creatures still enter ready
      p.field.push(c); c.arrived = s.turnNumber;
      if (c.key === 'guardian') c.guards = legal.toId;
    } else p.hand.push(c);                                       // a spell or an instant goes to the hand
    ev(s, { t: 'kiss', id: c.id, zone: at.zone, from: q.idx, slot, to: inPlay ? 'field' : 'hand', guards: c.guards, by });
  } else if (kind === 'rally') {
    const c = card(legal.targetId);
    delete c.spent;                                              // it readies at once; the Field action is still the player's
    ev(s, { t: 'rally', id: c.id, by });
  } else if (kind === 'shadow') {
    const k = card(legal.attackerId);
    ev(s, { t: 'shadow', id: k.id, by });
    attack(s, p, k, card(legal.targetId), { free: true });       // the same attack sequence as a Field attack, without using the Field action
  } else if (kind === 'summoned') {                          // Warlock V2: the Summoned Knight leaves the Chain and enters play ready (`s.entered`: so it is not also discarded), then may attack; an Encore's recast makes the one in play attack again
    let k;
    if (legal.enter) { k = p.chain.shift(); clean(k); p.field.push(k); k.arrived = s.turnNumber; s.entered = true; ev(s, { t: 'summon', id: k.id, by }); }
    else k = card(legal.attackerId);
    if (legal.targetId) attack(s, p, k, card(legal.targetId), { free: true });
  } else if (kind === 'finders') {                          // the card changes sides: a creature is readied, even one a Jailer holds (the hold ends); a device arrives spent, as it always is
    const c = card(legal.targetId), q = s.players[c.owner];
    remove(s, c); c.owner = p.idx; p.field.push(c); c.arrived = s.turnNumber;             // a Guardian on it goes back to its owner's hand, like any card leaving play
    if (isCreature(c)) { delete c.spent; delete c.boundBy; }
    if (c.key === 'guardian') c.guards = legal.toId;
    ev(s, { t: 'finders', id: c.id, from: q.idx, by, ...(c.guards ? { guards: c.guards } : {}) });
  } else if (kind === 'shift') {
    const at = locate(s, legal.targetId), c = at.card;
    if (at.zone === 'chain') {                                   // a spell goes back to its owner's hand, and the Chain closes up (Warlock mode: its slot is left empty)
      const q = at.p; if (warlockMode(s)) stampSlots(q); const slot = slotOf(q, c);
      q.chain.splice(q.chain.indexOf(c), 1); q.hand.push(clean(c));
      ev(s, { t: 'recall', id: c.id, from: q.idx, slot, by });
    } else {                                                     // a Guardian goes back to its owner's hand
      const q = at.p, was = c.guards;
      q.field.splice(q.field.indexOf(c), 1); q.hand.push(clean(c));
      ev(s, { t: 'shift', id: c.id, from: was, to: null, by });
    }
  }
}
/**
 * A Lantern Keeper's light comes on or goes out over cards that were already spent (creatures, devices, a spent Heart): it came into play, or it left play (a spent Keeper still lights, since 19 Nov 2026).
 * One `light` event per player whose light changed, after the move's own events: `on`, the cards (`ids`), and the Keeper (`by`). For the front end only. A card that turns
 * spent, or a device that enters play, beside a Keeper is lit at once but gets no `light` event: it was not spent before the move (`affects` lists it).
 */
function light(before, s) {
  const litIn = (g) => new Set(everything(g).filter((c) => lit(g, c)).map((c) => c.id));
  const onTable = (at) => at?.zone === 'field' || at?.zone === 'hearts';            // a spent Heart is lit too (19 Nov 2026)
  const was = litIn(before), now = litIn(s), spentThen = (id) => { const at = locate(before, id); return onTable(at) && !!at.card.spent; };
  const spentNow = (id) => { const at = locate(s, id); return onTable(at) && !!at.card.spent; };
  const keeper = (g, seat) => g.players[seat].field.find((k) => k.key === 'lantern')?.id;
  for (const seat of [0, 1]) {
    const mine = (id) => locate(s, id)?.card.owner === seat;
    const on = [...now].filter((id) => !was.has(id) && spentThen(id) && mine(id)), off = [...was].filter((id) => !now.has(id) && spentNow(id) && mine(id));
    if (on.length) ev(s, { t: 'light', p: seat, on: true, ids: on, by: keeper(s, seat) });
    if (off.length) ev(s, { t: 'light', p: seat, on: false, ids: off, by: keeper(before, seat) });
  }
}
function play(state, legal) {
  const s = JSON.parse(JSON.stringify(state)); s.events = [];
  const p = s.players[s.turn];
  const take = (zone, id) => p[zone].splice(p[zone].findIndex((c) => c.id === id), 1)[0];
  const card = (id) => locate(s, id).card;

  if (legal.type === 'deploy') {
    const c = take('hand', legal.cardId);
    p.field.push(c); c.arrived = s.turnNumber; if (slim(s) || pa(s)) s.used.prep = true; else if (!instantCreature(s, c)) s.used.field = true;              // an instant creature (the Lantern Keeper since 18 Nov 2026, the Maniac since 19 Nov 2026) is deployed without the Field action
    if ((c.key === 'maniac' && !frenzied(s, c)) || kindOf(c) === 'device') c.spent = true;             // the original Maniac and every device enter spent (a Warlock mode's Maniac enters ready, 8 Dec 2026) (Warlock V2 had the Warlock enter spent from 6 to 7 Dec 2026; the designer put it back to ready)
    if (legal.dest === 'guard') c.guards = legal.targetId;
    const touches = c.key === 'portal' && v2(s) ? affects(s, c) : c.key === 'portal' ? s.players[1 - p.idx].field.filter((g) => g.key === 'guardian').map((g) => g.id) : c.key === 'resolve' ? p.field.filter(isCreature).map((g) => g.id) : null;
    ev(s, touches ? { t: 'deploy', id: c.id, touches } : { t: 'deploy', id: c.id });   // what a Warp Portal or a Heaven's Resolve affects as it comes in (for the front end's effects)
  } else if (legal.type === 'decline') {
    s.phase = s.bonus.back || 'play'; delete s.bonus;
  } else if (legal.type === 'attack') {
    if (v2(s) && !legal.bonus) s.lastAttack = legal.cardId;      // what an Encore at the top of the Chain repeats
    attack(s, p, card(legal.cardId), card(legal.targetId), { second: !!legal.bonus, free: !!legal.bonus && s.bonus.free });
  } else if (legal.type === 'reguard') {
    const g = card(legal.cardId), was = g.guards ?? null;
    g.guards = legal.targetId;
    if (slim(s)) s.used.prep = true; else s.used.guard = true;      // Warlock-Slim: the move is the turn's preparation. Otherwise the turn's one free Guardian move (19 Nov 2026; until then it used the Field action); moving does not spend it (18 Nov 2026)
    ev(s, { t: 'reguard', id: g.id, from: was, to: g.guards });
  } else if (legal.type === 'recover') {
    const stands = recovers(s, p), free = freeRecover(s, p.idx);
    for (const c of p.field) if (stands(c) && !isBound(s, c)) delete c.spent;                      // Knights and Maniacs only (a spent defender waits for a Rally), or with a Resolve every creature, with no choosing
    if (slim(s)) s.used.prep = true; else if (pa(s)) s.used.act = true; else if (deliberateChain(s)) s.used.chain = true; else if (!free) s.used.field = true;        // Prepare & Act: Rest is the turn's Act. With a Heaven's Resolve it is free: the Field action is still there to use
    ev(s, { t: 'recover', p: p.idx, ...(free ? { free: true } : {}), ...(hasResolve(s, p.idx) ? { all: true } : {}) });      // `all`: a Heaven's Resolve stood every creature (in the Warlock mode it is not `free`)
  } else if (legal.type === 'wind') {
    const c = take('hand', legal.cardId);
    if (slim(s) || pa(s)) s.used.prep = true; else s.used.chain = true;
    if (warlockMode(s)) stampSlots(p);
    const pushes = firstLight(s) ? legal.pushes : [];
    for (const x of p.chain) if (pushes.includes(x.id)) x.slot += 1;      // First Light: the spells from that slot to the first gap slide one slot down, keeping their order
    if (warlockMode(s)) { c.slot = legal.pos; p.chain.splice(p.chain.filter((x) => x.slot < c.slot).length, 0, c); }      // into its slot; the Chain stays in slot order
    else p.chain.push(c);
    ev(s, pushes.length ? { t: 'wind', id: legal.cardId, slot: legal.pos, pushed: pushes } : { t: 'wind', id: legal.cardId, slot: legal.pos });      // `pushed`: First Light, the spells that slid one slot down
  } else if (legal.type === 'release') {
    if (exposure(s)) s.fullRelease = fullChain(s, p.idx);      // Chain Exposure: whether this release qualifies is decided as it begins, and kept while its cards leave the Chain
    s.phase = 'chain'; if (pa(s)) s.used.act = true; else if (!slim(s)) s.used.chain = true;      // Warlock-Slim: casting is an act, limited only by the Warlock being ready
    if (warlockMode(s)) {                                    // the Warlock casts it and turns spent as the release begins; Encore and Finders Keepers read what the release has done
      stampSlots(p); const w = caster(s, p.idx); w.spent = true; s.lastCast = null; s.castList = []; s.echo = 0;
      ev(s, { t: 'release', p: p.idx, caster: w.id });
    } else ev(s, { t: 'release', p: p.idx });
  } else if (legal.type === 'end') {
    ev(s, { t: 'end', p: p.idx });
  } else if (legal.type === 'cast') {                       // an instant played from the hand: free
    const c = take('hand', legal.cardId);
    ev(s, { t: 'cast', id: c.id, spell: c.key, p: p.idx, from: 'hand', to: 'discard' });
    resolve(s, p, legal.spell, legal, c.id);
    p.discard.push(clean(c));
  } else {                                                  // the head spell of a releasing Chain
    const spell = p.chain[0];
    // Warlock mode (round 4): an Encore stays at the head until it has cast, or skipped, every spell before it again, one at a time (`echo` counts them)
    const echoing = warlockMode(s) && spell.key === 'encore' && s.echo + 1 < s.castList.length, to = echoing ? 'chain' : 'discard';
    if (legal.type === 'skip') ev(s, { t: 'skip', id: spell.id, p: p.idx, to });
    else { ev(s, { t: 'cast', id: spell.id, spell: spell.key, p: p.idx, from: 'chain', to: legal.enter ? 'field' : to }); resolve(s, p, legal.type, legal, spell.id); }      // (a Summoned Knight entering play goes to the field)
    if (echoing && s.phase !== 'over') { s.echo += 1; light(state, s); return s; }
    if (s.entered) delete s.entered; else p.discard.push(clean(p.chain.shift()));      // a Summoned Knight that entered play has already left the Chain
    if (warlockMode(s)) { if (spell.key !== 'encore' && legal.type !== 'skip') s.castList.push(legal.type); s.echo = 0; s.lastCast = legal.type === 'skip' ? null : legal.type; }      // what an Encore after this repeats
  }
  light(state, s);

  if (s.phase === 'over') return s;
  if (s.phase === 'bonus') return s;                         // a second attack is on offer: nothing may come between
  if (s.phase === 'chain') {                                 // a released Chain is resolving
    if (p.chain.length) return s;                            // the next spell in it is reached, or the Chain goes on from the new position after a Field action at a breakpoint
    s.phase = 'play';                                        // the Chain is done: back to the turn it interrupted
    delete s.lastCast; delete s.castList; delete s.echo;                     // (Warlock mode only: nothing to remember once the release is over)
    const qualified = s.fullRelease; delete s.fullRelease;
    const heart = s.players[1 - p.idx].hearts[0];
    if (qualified && heart && !heart.spent) {                // Chain Exposure: a release that began full has finished, every spell cast or skipped: the enemy Heart turns spent for good, and the turn ends now
      heart.spent = true; ev(s, { t: 'expose', id: heart.id, by: p.idx });
      ev(s, { t: 'end', p: p.idx, exposure: true });
      endTurn(s);
      return s;
    }
  }
  if (legal.type === 'end' || legalMoves(s).every((m) => m.type === 'end')) endTurn(s);      // the turn ends when the player says so, or when nothing is left to do (the turn's Guardian move, while unused and possible, is something to do: the player chooses where it ends the turn)
  return s;
}

/**
 * Computer opponents. A bot is given the game and its seat and returns one of the engine's legal moves; it never makes a move the engine would refuse.
 *
 * It plays with what a player can see: its own hand, both fields, both Chains and both discard piles, and only the NUMBER of cards in the other hand
 * and in either pile. (`evaluate` reads nothing else, and a test swaps the other hand for different cards and checks the bot does not change its mind.)
 *
 * How it chooses: each legal move is tried on a copy of the game (`apply` never mutates), the resulting position is scored by `evaluate`, and the bot
 * looks a few moves further along its own turn (a deploy, an instant and an attack are one turn) before picking. The profiles differ in how far they
 * look, how much noise there is in their judgement, how much a threat counts, how often they settle for a lesser move, and whether they weigh the answer.
 */
import { legalMoves, apply, isGuarded, hasPortal, hasResolve, locate, canStrike, guardiansOf, isWarlockMode, isV2Mode, isSlimMode, isPrepareAct, isExposureMode, isFirstLight, isBound, hasMagicAngel, frenzied, fullChain, deliberateChain } from '../../src/index.js?v=f54bb1c';
import { chooseOneMove } from './bot-onemove.js?v=f54bb1c';

/** Bumped whenever a profile or `evaluate` changes, so saved game logs say which bots played them. bots/19 (19 Nov 2026, bot update for the day's rules): a Shadow Step counts with any Knight or Maniac, spent too, once per copy wound; a spent Heart under a Lantern Keeper is not opened by taking its Guardians off; Behind You counts against Guardians; open devices count as exposed (one hit defeats them); Heaven's Resolve is worth more with defenders on the board. bots/18 (19 Nov 2026, spent audit): a spent Angel still saves and a spent Keeper still lights, so both keep most of their value; a spent Maniac counts as an attacker. bots/17 (19 Nov 2026): one free Guardian move a turn; it is judged where it leaves the Guardian when the turn ends (see `chooseMove`). bots/16 had a loop guard for unlimited moves, no longer needed. */
export const BOT_VERSION = 'bots/45';      // bots/45 (18 Dec 2026): First Light only: every insertion is considered, an Encore may be wound into slot I as a setup, and search keys keep each spell's slot. Other modes play as bots/44. bots/44 (16 Dec 2026): Chain Exposure Recover + Battle threats and complete resolution/slot keys. Other modes unchanged. bots/43 (15 Dec 2026): Chain Exposure only: filling the Chain counts before the enemy Heart is exposed, a ready Heart is no threat without a full Chain; every other mode plays as bots/42. bots/42 (10 Dec 2026): Prepare & Act: attack and release share the turn's one Act; every other mode plays as bots/41. bots/41 (10 Dec 2026): One Move plays with its own search (bot-onemove.js); every other mode plays as bots/40.      // bots/40 (8 Dec 2026): Warlock modes: a Maniac attacks once at a time, and once more while spent, which defeats it; a Rally is wound. bots/39 (7 Dec 2026, Warlock V2): an Encore at the top of the Chain repeats this turn's last Field attack, so it may be wound into slot I and is worth most of a Shadow Step there; the deck's two Angels are both the original. bots/38 (7 Dec 2026, Warlock V2): a Warlock enters ready again, so one in hand counts as casting next turn. bots/37 (7 Dec 2026): Warlock V2's `angel` saves the Heart again and is counted; `avengingangel` is valued as V2's Angel was. bots/36 (7 Dec 2026, Warlock-Slim): every attacker counts, a Recover can send them again, a Warlock deployed or Recovered can cast the same turn; other modes play as bots/35. bots/35 (7 Dec 2026, Warlock V2): no change of play of its own; the deck lost the Maniac and a Knight, and a hand draws until it holds seven. bots/34 (7 Dec 2026): no bot winds an Encore into slot I, where it has nothing to cast. bots/33 (7 Dec 2026, Warlock V2): no discarding (a full hand skips its draw instead, in the engine), so bots/32's discard pick is gone. bots/32 (6 Dec 2026, Warlock V2 step 4): over the hand limit a bot discards what it values least, the Warlock last (`discardPick`), at once wherever a turn it plays or imagines ends, so every search sees the turn pass as before; the Summoned Knight is only wound. bots/31 (6 Dec 2026, designer's playtest): the Knight and Squire judge a release by its best resolution, not the greedy one (resolveBest; play-outs and the Warlock unchanged); Warlock V2: a Warlock in hand can't cast next turn (it enters spent), and a wound Rally is worth a spent Heart. bots/30 (6 Dec 2026, Warlock V2 step 2): the Angel no longer saves a Heart there (an attack on its owner's creatures is an exchange, which the search sees), a Magic Angel stops wound Fireballs finishing a Heart, and a Warp Portal of either player's opens every guarded card but a Heart to every attack; other modes unchanged. bots/29 (5 Dec 2026, Warlock V2): values for the Jailer and the Summoned Knight, Kiss, Rally and Summoned Knights in a Chain, no Knight pairs there; Warlock-mode play is unchanged. bots/28 (5 Dec 2026, Warlock mode): Chain slots are places, so Finders Keepers is valued by its slot (III), not its place in the list. bots/27 (4 Dec 2026, Warlock mode): the Warp Portal opens once (one Shadow Step through it counts, not every one) and attacks can hit it, so an enemy Portal counts as exposed.
// bots/26 (4 Dec 2026, Warlock mode, Doers and Protectors): a Heaven's Resolve no longer makes Recover free there, so next turn's strikes count only attackers that can strike, and the Resolve is valued as healing the protectors (studies/2026-12-04-elegance/SCRATCH-CHECK.md). bots/25 (4 Dec 2026, Warlock mode round 4): Encore is worth every spell before it; Fireballs that can be cast at an open spent Heart count as a winning threat (`burn`). bots/24 (4 Dec 2026): the Warlock tier plays its candidate turns out (rollMove). bots/23 (4 Dec 2026, Warlock mode round 2): the Maniac is deployed with the Field action there (no bot change; the version marks the rules). bots/22 (4 Dec 2026, Warlock mode round 1): a Warp Portal opens guards only to Shadow Steps there (portalShadows). bots/21 (4 Dec 2026, Warlock mode): an open Warlock is at risk, and its Chain with it (warlockRisk). bots/20 (3 Dec 2026): the Warlock mode (a Chain needs a Warlock to cast it, Encore, Finders Keepers); the other modes play as bots/19

/**
 * Squire is a beginner: it looks one move ahead, half-sees threats (`caution`) and now and then settles for a lesser move (`slip`), never a wild one.
 * Knight plays soundly, a move or two at a time. Warlock (since bots/14) plans whole turns: it searches every order of its moves to the end of the turn
 * (`plan` positions at most), so it finds turns that only pay when their moves come together, and answers each of its best few (`reply`) with your best
 * whole turn, played with what it can see of yours and hands dealt from the cards you could hold, never the cards in your hand (`replyBudget`, `deals`).
 * It reads its own hand (`ownHand`: a Rally in it counts towards its next attacks). Before bots/14 it was the Knight's search with a check on its Heart.
 */
export const PROFILES = {
  squire: { name: 'Squire', blurb: 'Plays loosely: misses threats, and sometimes settles for a lesser move.', hold: 0.6, depth: 1, beam: 5, noise: 2.5, slip: 0.5, slipRange: 8, caution: 0.2 },
  knight: { name: 'Knight', blurb: 'Plays soundly.', hold: 0.5, depth: 2, beam: 6, noise: 0.5, random: 0 },
  // bots/24 (4 Dec 2026, studies/2026-12-04-warlock-proving/TOPBOT.md): the Warlock plays its best whole turns out to the end of the game (`rollMove`); beat the Knight 70% (116 games). Before, it answered each turn with the other side's best turn (`planMove`, still here) and tied the Knight.
  warlock: { name: 'Warlock', blurb: 'Plays its best turns out to the end of the game, and keeps the one that wins most.', plan: 1500, keep: 6, roll: 8, rollDepth: 1, rollNoise: 0.5, hold: 0.35, noise: 0, ownHand: true, maxMs: 2500 },
};

// ---- how good a position is ----------------------------------------------------------------------------------------------------------------
/** Is this game played in the simple-tokyo mode (src/rules-simple.js)? There a turn is one card, one wound spell and one thing per card on the table, so attacks are counted per attacker. */
const simple = (s) => s.settings?.mode === 'simple-tokyo';
/** simple-tokyo: can card `c` still act this turn (`now`), i.e. it did not arrive or act this turn? On a fresh turn every card can. */
const live = (s, now) => (c) => !now || c.t !== s.turnNumber;
const READY_VALUE = { knight: 4, maniac: 6, angel: 3.2, guardian: 1.8, lantern: 2.6, warlock: 4, jailer: 4.4, summoned: 4, magicangel: 2.8, avengingangel: 3.2 }, SPENT_VALUE = { knight: 2.6, maniac: 4, angel: 2, guardian: 1.1, lantern: 1.6, warlock: 2.6, jailer: 3, summoned: 2.6, magicangel: 2.2, avengingangel: 2 };      // bots/30: the Magic Angel wards while spent too      // bots/29: Warlock V2's Jailer and Summoned Knight (as on the scratch engine, 5 Dec 2026)
/** The attackers: Knights and Maniacs, and Warlock V2's Jailer and Summoned Knight (bots/29). */
const ATK = new Set(['knight', 'maniac', 'jailer', 'summoned']);
/**
 * The Warlock mode (3 Dec 2026): can `P`'s Chain be cast? `now`: a ready Warlock in play (or the Chain already resolving); later: a Warlock in play or in hand.
 * A Chain with no Warlock to cast it is worth little. Always true in the other modes. (As tested on the scratch engine, studies/2026-12-03-the-chain-has-a-body/RESULTS.md;
 * the bots still don't see that a Knight pair kills an unguarded ready Warlock.)
 */
const warlockMode = (s) => isWarlockMode(s.settings?.mode);      // Warlock and Warlock V2
/** Warlock V2 (bots/30): a Warp Portal of either player's opens every guarded card but a Heart to every attack, and stays. Elsewhere only the attacker's own Portal counts. */
const v2bot = (s) => isV2Mode(s.settings?.mode);      // Warlock V2 and Warlock-Slim
/** Warlock-Slim: one preparation a turn (`used.prep`) and no limit on acting but readiness, so there is no Field or Chain allowance to read. */
const slim = (s) => isSlimMode(s.settings?.mode);
/** Prepare & Act (bots/42): one Prepare and one Act a turn (`used.prep`, `used.act`); otherwise the Warlock mode. */
const prepAct = (s) => isPrepareAct(s.settings?.mode);
/**
 * Chain Exposure (bots/43, 15 Dec 2026): a ready Heart can't be hit; a full release exposes it. Until the enemy Heart is exposed, each spell wound counts towards
 * that (`CHAIN_FILL`, by cards in the Chain: the study's starting point, studies/2026-12-15-payoff-arc, not tuned), and a ready Heart is under no threat unless the
 * attacker's Chain is full. The engine decides everything; this only changes what the bot likes.
 */
const exposeBot = (s) => isExposureMode(s.settings?.mode);
/**
 * First Light (bots/45, 18 Dec 2026): a spell may be inserted into the Chain (the engine offers one wind per slot), so an Encore in slot I can later get spells
 * wound ahead of it. It is wound there as a setup and valued at `FL_TOP_ENCORE` until something is in front of it (a starting point, not tuned). The search sees
 * every insertion, and its position key includes each spell's slot.
 */
const flBot = (s) => isFirstLight(s.settings?.mode);
const FL_TOP_ENCORE = 1.0;
const CHAIN_FILL = [0, 1, 3, 7];
const portalFor = (s, att) => (v2bot(s) ? hasPortal(s, 0) || hasPortal(s, 1) : hasPortal(s, att));
/**
 * bots/22 (4 Dec 2026, Warlock mode round 1): there a Warp Portal opens guarded cards only to Shadow Steps. How many attacks `P`'s wound Shadow Steps (and an
 * Encore after one) give through a Portal (since bots/27 at most one: it opens once), if its Chain can be cast; in the other modes the Portal opens every attack (`null`: no limit).
 */
const portalShadows = (s, P, now) => (!warlockMode(s) || v2bot(s) ? null : !hasPortal(s, P.idx) || !casts(s, P, now) || !P.field.some((c) => ATK.has(c.key)) ? 0 : Math.min(1, P.chain.filter((c, i) => c.key === 'shadow' || (c.key === 'encore' && P.chain[i - 1]?.key === 'shadow')).length));      // bots/27: the Portal opens once
const casts = (s, P, now) => (slim(s) ? slimCasts(s, P, now) : castsOriginal(s, P, now));
/** Warlock-Slim: a ready Warlock casts now; with the preparation unused (or on a fresh turn) one in hand can be deployed, and a spent one Recovered, and cast. */
const slimCasts = (s, P, now) => (now && s.phase === 'chain' && s.turn === P.idx) || P.field.some((c) => c.key === 'warlock' && !c.spent)
  || ((!now || !s.used.prep) && (P.field.some((c) => c.key === 'warlock' && !isBound(s, c)) || P.hand.some((c) => c.key === 'warlock')));
const castsOriginal = (s, P, now) => !warlockMode(s) || (now && s.phase === 'chain' && s.turn === P.idx) || (now ? P.field.some((c) => c.key === 'warlock' && !c.spent) : P.field.some((c) => c.key === 'warlock') || P.hand.some((c) => c.key === 'warlock'));      // bots/38: a Warlock enters ready again in Warlock V2, so one in hand can cast next turn (bots/31-37: it entered spent there)
// Since bots/13 (18 Nov 2026: Recover stands only attackers) a spent Guardian, Angel or Lantern Keeper stays spent until a Rally, so it is worth much less than
// its ready value. Since bots/18 (spent audit) a spent Angel still saves and a spent Keeper still lights, like a spent Guardian still guards, so each keeps most of it
// (bots/13 to 17: Angel 0.8, Keeper 0.8, when spent switched them off). Knights and Maniacs
// still stand with one Recover, and keep the bots/9 values below.
// A spent creature stands again with one Recover (one Field action stands them all), so it is worth well over half its ready value (since bots/9;
// before, a Knight was 1.3 and a Maniac 2). Too low, and defeating a spent creature, which is permanent, looked worth less than spending a ready
// one, which a Recover undoes: the bot spread its hits instead of finishing what it had spent.
const CHAIN_VALUE = { fireball: 2.2, shift: 2.7, behind: 2.4, shadow: 2.4, kiss: 2.6, rally: 1.4, summoned: 3.2 };      // bots/29: Warlock V2 winds Kisses, Rallies and Summoned Knights
// A spell that sits in the Chain is worth only about half of what it would do when released (since bots/10): it does nothing until released, and the other
// side's Witch's Kiss or Shift can take it first. At full value releasing a Fireball that defeated a spent Knight (2.6) barely beat keeping it (2.2), so the
// bots left loaded Chains standing about once a game (web/audit.mjs `heldKill`: 34 turns in 40 Knight games; 1 at 0.4). The playing strength was the same
// from 0.25 to 1 (head to head, 200 games each), so this changes what the bot does, not how well.
const HELD = 0.5;
/**
 * What a wound spell is worth to `P` against `O`. Behind You hits both sides' creatures (the rule again since later on 18 Nov 2026), so it is worth what it
 * takes from `O` less what it takes from `P`'s own, capped, and never below nothing (it can be skipped); for a while in bots/12 it hit only `O`'s and counted only theirs. Before bots/11 every wound Behind You counted 2.4
 * whatever stood on the board, so the bots wound it with nothing of the other side's open, and then skipped it. A Shift with no Guardian to take off and no spell in the other Chain does nothing yet,
 * so it counts a quarter.
 */
const TOP_ENCORE = 0.7, BEHIND_CAP = 8, DEAD_SHIFT = 0.25, RALLY_HEART = 6;      // bots/31: a wound Rally with your Heart spent (held at HELD, so 3 against the Heart's 10)
const hitCost = (c) => (c.spent ? SPENT_VALUE[c.key] : READY_VALUE[c.key] - SPENT_VALUE[c.key]);          // a hit defeats a spent creature, and only spends a ready one
const openCreatures = (s, Q) => Q.field.filter((c) => READY_VALUE[c.key] !== undefined && !isGuarded(s, c));
function chainValue(s, c, P, O) {
  if (c.key === 'behind') { const sum = (Q) => openCreatures(s, Q).reduce((a, x) => a + hitCost(x), 0); return Math.max(0, Math.min(BEHIND_CAP, sum(O) - sum(P))); }
  if (c.key === 'shift' && !O.chain.length && !O.field.some((g) => g.key === 'guardian' && g.guards)) return CHAIN_VALUE.shift * DEAD_SHIFT;
  if (c.key === 'encore') { const i = P.chain.indexOf(c); return i > 0 ? P.chain.slice(0, i).filter((x) => x.key !== 'encore').reduce((a, x) => a + chainValue(s, x, P, O), 0) : v2bot(s) ? CHAIN_VALUE.shadow * TOP_ENCORE : flBot(s) ? FL_TOP_ENCORE : 0.3; }      // bots/39: Warlock V2, at the top it repeats this turn's last Field attack (a Shadow Step that needs a Field attack first)      // Warlock mode (bots/25): worth every spell before it, which it casts again
  if (c.key === 'rally' && v2bot(s) && P.hearts[0]?.spent) return RALLY_HEART;                                       // bots/31: Warlock V2, a Rally can ready your spent Heart
  if (c.key === 'finders') return (c.slot ?? P.chain.indexOf(c)) === 2 ? 4 : 0.8;                                           // Warlock mode: only from slot III does it take
  return CHAIN_VALUE[c.key] ?? 0;
}
const HAND_CARD = 0.9, END_COST = 0.35, SLIP_RANGE = 2.5, LOSS_DANGER = 40;
const HEART_SPENT = 10;                                                                               // a Heart that has taken its first blow: one more blow ends the game
/**
 * How many attacks `P` can make: the best ready attacker's sequence with the Field action, plus the next best attacker's with a Shadow Step wound in the
 * Chain (each attacker is spent after its sequence, so one attacker cannot use both). With `now`, only what is still usable this turn counts: the Field
 * action if it is unused, and a wound spell only while the Chain can still be released (or is resolving); a second attack on offer counts as one more.
 */
const usable = (s, now, P = s.players[s.turn]) => (prepAct(s)
  ? { field: !now || (!s.used.act && s.phase !== 'bonus'), chain: casts(s, P, now) && (!now || s.phase === 'chain' || (!s.used.act && s.phase !== 'bonus')) }      // Prepare & Act: attacking and releasing share the one Act (bots/42)
  : { field: !now || (!s.used.field && s.phase !== 'bonus'), chain: casts(s, P, now) && (!now || s.phase === 'chain' || ((slim(s) || !s.used.chain) && s.phase !== 'bonus')) });
/** `{ n, by }`: `n` attacks in all, made by `by` different creatures (at most two: the Field action and a Shadow Step). */
// Since bots/19 (19 Nov 2026 rules): the Field action needs an attacker that can strike (ready, a Maniac, which attacks while spent, or a spent Knight under its
// owner's Lantern Keeper), but a Shadow Step takes ANY Knight or Maniac, ready or spent (the rule since 18 Nov 2026), and every Shadow Step wound is one more
// sequence, by the same creature if need be. Before bots/19 a Shadow Step was counted only for a second, ready attacker and only once, so a lone spent Knight
// with a Shadow Step wound looked harmless, and two wound Shadow Steps counted as one.
const strikes = (s, P, now = false, own = false, shadowOnly = false) => (simple(s) ? strikesSimple(s, P, now, shadowOnly) : slim(s) ? strikesSlim(s, P, now) : strikesOriginal(s, P, now, own));
/** Warlock-Slim: every ready attacker attacks; with the preparation unused (or on a fresh turn) a Recover readies the rest and sends the first ones again; each wound Shadow Step is one more. */
const strikesSlim = (s, P, now) => {
  const atk = P.field.filter((c) => ATK.has(c.key)), up = atk.filter((c) => !c.spent), back = !now || !s.used.prep ? atk.filter((c) => !isBound(s, c)) : [];
  const shadows = atk.length && usable(s, now, P).chain ? P.chain.filter((c, i) => c.key === 'shadow' || (c.key === 'encore' && P.chain[i - 1]?.key === 'shadow')).length : 0;
  const last = atk.filter((c) => frenzied(s, c));                                      // bots/40: a Maniac has one more attack while spent
  const spentUp = last.filter((c) => c.spent).length;
  return { n: up.length + back.length + last.length + shadows, by: Math.min(atk.length, Math.max(up.length + spentUp, back.length) + shadows) };
};
/**
 * simple-tokyo (one thing a turn, since 29 Nov 2026): a turn is EITHER one attacker's attacks (a Maniac's two) OR one released Chain, whose Shadow Steps
 * each send an attacker. `shadowOnly`: only the Chain counts (the way to the target is open only through the Chain or a Warp Portal). Mid-Chain only what is
 * left in it counts; mid-bonus, the one attack on offer.
 */
const strikesSimple = (s, P, now, shadowOnly) => {
  const atk = P.field.filter((c) => ATK.has(c.key));
  if (!atk.length) return { n: 0, by: 0 };
  if (now && s.phase === 'bonus') return { n: 1, by: 1 };
  const best = Math.max(...atk.map((c) => (c.key === 'maniac' ? 2 : 1))), shadows = P.chain.filter((c) => c.key === 'shadow').length;
  const chain = { n: shadows * best, by: Math.min(atk.length, shadows) };
  if ((now && s.phase === 'chain') || shadowOnly) return chain;
  return { n: Math.max(best, chain.n), by: Math.max(1, chain.by) };
};
const strikesOriginal = (s, P, now = false, own = false) => {
  const u = usable(s, now, P), shadows = u.chain ? P.chain.filter((c) => c.key === 'shadow' || (c.key === 'encore' && P.chain[P.chain.indexOf(c) - 1]?.key === 'shadow')).length : 0, atk = P.field.filter((c) => ATK.has(c.key));
  const len = (c) => (!frenzied(s, c) && (c.key === 'maniac' || (c.key === 'knight' && P.field.some((x) => x.key === 'knight' && x.id !== c.id))) ? 2 : 1);      // Warlock V2: no Knight pairs; a Warlock mode's Maniac attacks once at a time (bots/40)
  const best = (xs) => xs.reduce((a, c) => Math.max(a, len(c)), 0);
  // `own` (the Warlock, since bots/14): a player may read their own hand, and a Rally in it readies a spent attacker without an action
  const rally = own && !warlockMode(s) && P.hand.some((c) => c.key === 'rally');      // bots/40: in the Warlock modes a Rally is wound, not played from hand
  const strikers = atk.filter((c) => canStrike(s, c) || (rally && c.spent));
  // `free`: the Field action is there for an attack. Next turn (`now` false) a spent attacker may Recover first: with a Heaven's Resolve that is free, so every attacker strikes.
  const field = (fieldOk, xs) => (fieldOk ? best(xs) : 0);
  const count = (f) => { const slots = (f ? 1 : 0) + (atk.length ? shadows : 0), n = f + (atk.length ? shadows * best(atk) : 0); return { n, by: Math.min(slots, atk.length) }; };
  const r = count(field(u.field, strikers));
  if (now && s.phase === 'bonus') { r.n += 1; r.by = Math.max(r.by, 1); }
  if (now) return r;
  const q = count(field(true, hasResolve(s, P.idx) && !warlockMode(s) ? atk : strikers));      // Warlock mode (bots/26): a Resolve's Recover costs the Field action, so it frees no attack
  // Recovery uses Magic in revision two: it can enable Battle, but cannot also cast Shadows that turn.
  if (deliberateChain(s)) { const f = best(atk); return { n: Math.max(r.n, q.n, f), by: Math.max(r.by, q.by, f ? 1 : 0) }; }
  return { n: Math.max(r.n, q.n), by: Math.max(r.by, q.by) };
};

function material(s, P, O) {
  let v = P.hand.length * HAND_CARD;                                       // only how many cards, never which
  if (P.hearts[0]?.spent) v -= HEART_SPENT;
  if (exposeBot(s) && !O.hearts[0]?.spent) v += CHAIN_FILL[P.chain.length] ?? 0;      // bots/43: on the way to exposing their Heart
  for (const c of P.field) {
    if (c.key === 'portal') v += simple(s) ? 2.5 : 4.5;                    // simple-tokyo: it only opens the way for Shadow Steps
    else if (c.key === 'resolve' && warlockMode(s)) v += 1 + 0.6 * P.field.filter((x) => ['guardian', 'angel', 'lantern'].includes(x.key)).length;      // Warlock mode (bots/26): its Recover is paid; it is worth the protectors it can stand up again
    else if (c.key === 'resolve') v += 1.5 + 0.8 * P.field.filter((x) => ATK.has(x.key)).length + 0.4 * P.field.filter((x) => ['guardian', 'angel', 'lantern'].includes(x.key)).length;       // free Recover: worth more the more creatures it keeps standing (since bots/19 its Recover readies every creature, 19 Nov 2026; bots/13 to 18: attackers only)
    else v += (c.spent ? SPENT_VALUE : READY_VALUE)[c.key] ?? 0;
    if (c.key === 'guardian' && c.guards) v += c.guards === P.hearts[0]?.id ? 1.4 : 0.7;
  }
  for (const c of P.chain) v += chainValue(s, c, P, O) * HELD * (casts(s, P, false) ? 1 : 0.1);
  return v;
}
/**
 * Can the spells wound in `att`'s Chain take every Guardian off `def`'s Heart? A Shift takes one off; a Fireball defeats a spent Guardian, and two
 * defeat a ready one. Shifts go to the ready Guardians first (they cost two Fireballs). The order of the spells and Behind You are left out. Before bots/4 any wound Shift counted as an open door, however many Guardians stood on the Heart, so a
 * second Guardian or an Angel never looked like a defence and the bot kept them in hand.
 */
function chainOpens(s, att, def, now) {
  if (simple(s) ? now && s.phase === 'bonus' : !usable(s, now, s.players[att]).chain) return false;
  const chain = simple(s) ? s.players[att].chain.filter(live(s, now)) : s.players[att].chain, heart = s.players[def].hearts[0];      // simple-tokyo: a spell wound this turn waits
  let shifts = chain.filter((c) => c.key === 'shift').length, fireballs = chain.filter((c) => c.key === 'fireball').length;
  const behinds = chain.filter((c) => c.key === 'behind').length;
  if (!shifts && !fireballs && !behinds) return false;
  // Behind You hits every Guardian (a Guardian is never guarded): each copy is one hit on each of them (since bots/19). A Lantern Keeper guards a spent Heart
  // (19 Nov 2026), so the Keepers must go too: a Shift cannot touch them, a Fireball can while nothing guards them (since bots/19; before, the bot thought
  // taking the Guardians off a spent Heart under a Keeper opened it).
  const cost = (c) => Math.max(0, (c.spent ? 1 : 2) - (isGuardian(c) || c.key === 'lantern' ? behinds : 0));
  const guards = s.players[def].field.filter((c) => c.key === 'guardian' && c.guards === heart.id).sort((a, b) => !!a.spent - !!b.spent);       // ready ones first
  for (const g of guards) {
    if (!cost(g)) continue;
    if (shifts) { shifts--; continue; }
    fireballs -= cost(g);
  }
  if (heart.spent) for (const k of s.players[def].field.filter((c) => c.key === 'lantern')) {
    if (guardiansOf(s, k).length) return false;                              // a guarded Keeper: too far for one Chain to reckon with
    fireballs -= cost(k);
  }
  return fireballs >= 0;
}
const isGuardian = (c) => c.key === 'guardian';
/**
 * How close `att` is to winning against `def` with the attacks it has: this turn's (`now`) or a fresh turn's. Only a blow on a spent Heart wins; on a ready
 * Heart it is a first blow, worth far less (the spent Heart itself is counted in `material`), unless the attacker has a second blow to follow it with.
 */
/**
 * Warlock mode (bots/25, round 4): blows on `def`'s spent Heart from the Fireballs in `att`'s Chain (and an Encore after one, which casts it again) that the Chain
 * can cast. A Fireball is not an attack, so an Angel does not take it; a Guardian or a lit spent Heart (Lantern Keeper) does.
 */
function burn(s, att, def, now) {
  const heart = s.players[def].hearts[0];
  if (!warlockMode(s) || !heart.spent || isGuarded(s, heart) || hasMagicAngel(s, def) || !usable(s, now, s.players[att]).chain) return 0;      // Warlock V2: a Magic Angel wards the Heart from Fireballs
  const ch = s.players[att].chain;
  return ch.reduce((n, c, i) => n + (c.key === 'fireball' ? 1 : c.key === 'encore' ? ch.slice(0, i).filter((x) => x.key === 'fireball').length : 0), 0);
}
function pressure(s, att, def, now = false, own = false) {
  const core = pressureCore(s, att, def, now, own);
  return burn(s, att, def, now) ? Math.max(core, 32) : core;
}
function pressureCore(s, att, def, now = false, own = false) {
  const heart = s.players[def].hearts[0], bare = !isGuarded(s, heart), viaChain = chainOpens(s, att, def, now), ps = portalShadows(s, s.players[att], now);
  if (exposeBot(s) && !heart.spent && !fullChain(s, att)) return 0;      // bots/43: a ready Heart can't be hit, and only a full Chain exposes it
  const open = bare || viaChain || (!v2bot(s) && hasPortal(s, att) && ps !== 0);      // Warlock V2: a Portal never opens a Heart
  if (!open) return 0;
  let { n, by } = strikes(s, s.players[att], now, own, simple(s) && !bare);
  if (!bare && !viaChain && ps !== null) { n = Math.min(n, ps); by = Math.min(by, ps); }       // Warlock mode: a Heart opened only by the Portal is reached only by Shadow Steps       // simple-tokyo: a Heart opened by the Chain (or a Warp Portal) is reached only by that same Chain's Shadow Steps
  if (!n) return 0;
  // It takes two creatures to defeat a Heart (since bots/5): the creature whose attack lands on a ready Heart is defeated, so it has no second attack, and
  // a ready Heart falls only to two attackers. One creature's double on it is a first blow that costs that creature (counted in `material`), not a win.
  // Each Angel (ready or spent, since bots/18) takes one attack and the attacker survives it (since bots/6 the Angels are counted, not just seen): `left` attacks reach the Heart,
  // and each creature lands at most one of them. With a single Angel this gives the same numbers as bots/5; with more, every Angel taken is progress,
  // and a threat into a wall of Angels counts for little, so the bot no longer spends its turns keeping the other side's Knights spent.
  const a = angels(s, def), left = n - a;
  if (left <= 0) return 2.5 * n / a;                                      // only Angels are taken: a grind, worth more the fewer Angels are left
  if (heart.spent || exposeBot(s) || Math.min(left, by) > 1) return a ? 14 : 32;      // bots/43: in Chain Exposure one hit on the exposed Heart wins
  return a ? 7 : 5;
}
/**
 * What `att` could defeat of `def`'s spent creatures on a fresh turn (since bots/7): a hit defeats a spent creature, so each spent creature that is not
 * guarded (a ready Lantern Keeper guards them; a Warp Portal lets attacks ignore Guard) is at risk from `att`'s attacks and wound Fireballs, and every one
 * of them from a wound Behind You. The most valuable ones are counted, one per attack or Fireball, at what defeating it would cost (its spent value). Before, the bot only watched its Heart, so it had no reason to shelter its creatures or to deploy a Lantern.
 */
const EXPOSED = 0.6;
// Devices count too (since bots/19): they are always spent, so one hit defeats them, and since 19 Nov 2026 a Lantern Keeper guards them. A Warp Portal can be
// hit only by spells; Behind You never touches a device. Before bots/19 an open device looked safe, so the bot never covered one with a Keeper or a Guardian.
const DEVICE_VALUE = { portal: 4.5, resolve: 2.5 };
const WARLOCK_RISK = 0.6;
/**
 * The Warlock mode (bots/21, 4 Dec 2026): what `def` stands to lose through its Warlock. A ready Warlock that nothing guards falls to two hits in one turn (a
 * Knight pair, a Maniac, a Fireball and its Encore), a spent one to one hit, and with it goes every spell its Chain could have cast. Before bots/21 a Warlock
 * counted only as a creature, so the bots put a Guardian on one about 5% of the time and lost the Chain with it.
 */
function warlockRisk(s, att, def) {
  if (!warlockMode(s)) return 0;
  const A = s.players[att], D = s.players[def], hits = strikes(s, A).n + A.chain.filter((c) => c.key === 'fireball' || c.key === 'encore').length;
  let worst = 0;
  for (const w of D.field.filter((c) => c.key === 'warlock' && (!isGuarded(s, c) || (portalFor(s, att) && portalShadows(s, A, false) !== 0)))) {
    if (hits < (w.spent ? 1 : 2)) continue;
    const others = D.field.filter((c) => c.key === 'warlock' && c.id !== w.id).length;      // a second Warlock (a Kissed or taken one) still casts
    worst = Math.max(worst, (w.spent ? SPENT_VALUE.warlock : READY_VALUE.warlock) + (others ? 0 : D.chain.reduce((a, c) => a + chainValue(s, c, D, A), 0) * HELD));
  }
  return WARLOCK_RISK * worst;
}
function exposure(s, att, def) {
  const sim = simple(s), worthOf = (c) => SPENT_VALUE[c.key] ?? (sim && c.key === 'portal' ? 2.5 : DEVICE_VALUE[c.key]);
  const A = s.players[att], atRisk = (c) => c.spent && worthOf(c) !== undefined && c.key !== 'warlock';      // a spent Warlock: counted by warlockRisk
  const spent = s.players[def].field.filter((c) => atRisk(c) && !isGuarded(s, c));
  const ps = portalShadows(s, A, false), guardedSpent = !sim && portalFor(s, att) && ps !== 0 ? s.players[def].field.filter((c) => atRisk(c) && isGuarded(s, c) && c.key !== 'portal').slice(0, ps ?? Infinity) : [];      // simple-tokyo: attacks never pass Guard
  if (!spent.length && !guardedSpent.length) return warlockRisk(s, att, def);
  const sum = (xs) => xs.reduce((a, c) => a + worthOf(c), 0), byWorth = (xs) => [...xs].sort((a, b) => worthOf(b) - worthOf(a));
  const fireballs = A.chain.filter((c) => c.key === 'fireball').length, attacks = strikes(s, A).n, hittable = (c) => sim || c.key !== 'portal' || warlockMode(s);      // creatures never attack a Warp Portal, except in the Warlock mode (bots/27)
  const behind = A.chain.some((c) => c.key === 'behind'), swept = behind ? spent.filter((c) => READY_VALUE[c.key] !== undefined) : [];
  const byAttack = byWorth([...spent, ...guardedSpent].filter((c) => hittable(c) && !swept.includes(c))).slice(0, attacks);
  const rest = byWorth(spent.filter((c) => !byAttack.includes(c) && !swept.includes(c))).slice(0, fireballs);
  return EXPOSED * (sum(swept) + sum(byAttack) + sum(rest)) + warlockRisk(s, att, def);
}
/** Score of a position for `me` (higher is better). Reads only what a player can see. `caution` scales how much the other player's threat counts. */
export function evaluate(s, me, caution = 1, own = false) {
  if (s.phase === 'over') return s.winner === me ? 1e6 : -1e6;
  const foe = 1 - me, mine = s.turn === me;
  let v = material(s, s.players[me], s.players[foe]) - material(s, s.players[foe], s.players[me]);
  // my chance to win: in full only while this turn still has the actions to take it, otherwise as a threat for my next turn (`own`: counting my own Rallies)
  v += mine ? Math.max(pressure(s, me, foe, true, own), 0.55 * pressure(s, me, foe, false, own)) : 0.55 * pressure(s, me, foe, false, own);
  v -= pressure(s, foe, me) * (mine ? 0.8 : 1) * caution;                 // theirs
  v -= exposure(s, foe, me) * (mine ? 0.8 : 1) * caution;               // my spent creatures left open to a hit (only my own: counting theirs as a gain made two bots spend each other's Knights and Recover for ever)
  return v;
}

// ---- choosing --------------------------------------------------------------------------------------------------------------------------------
/** The moves that finish a forced sequence: resolving or skipping the head spell of a released Chain, and taking or declining a second attack. */
const FINISH = new Set(['fireball', 'shift', 'kiss', 'rally', 'behind', 'shadow', 'skip', 'attack', 'decline', 'finders', 'summoned']);
/**
 * A move and whatever it forces: a released Chain cannot be left half done, and a first attack is only worth what the second one after it is worth, so
 * such a position is never judged half way. Each spell left in the Chain and a second attack on offer is played with the best one-move-ahead choice.
 */
/**
 * bots/31 (6 Dec 2026 playtest): a release is judged by its best resolution, not the greedy one. The Chain is searched depth first, best-looking cast first (so
 * the first line found is the greedy one, and the answer is never worse), within RELEASE_BUDGET evaluations. Why: in the designer's game (seed 658728, turn 12)
 * the greedy estimate Fireballed a spent Maniac and then Behind You hit little (score about -8.6); Fireball spending the ready Knight first, so Behind You
 * defeats every spent creature, scored about -1. The bot saw only the first, judged the release worse than a Guardian on its Heart, and walled for four turns.
 */
const RELEASE_BUDGET = 160;
function resolveBest(g, me) {
  let best = null, left = RELEASE_BUDGET;
  const open = (x) => x.turn === me && (x.phase === 'chain' || x.phase === 'bonus');
  const leaf = (x, v) => { if (!best || v > best.v) best = { n: x, v }; };
  const dfs = (x, v, depth) => {
    const kids = open(x) && depth < (slim(x) ? 16 : 10) && left > 0 ? sensible(x).filter((f) => FINISH.has(f.type)) : [];
    if (!kids.length) { leaf(x, v ?? evaluate(x, me)); return; }
    const scored = kids.map((f) => { const n = apply(x, f); left -= 1; return { n, v: evaluate(n, me) }; }).sort((a, b) => b.v - a.v);
    for (const k of scored) { if (left <= 0 && best) { leaf(k.n, k.v); break; } dfs(k.n, k.v, depth + 1); }
  };
  dfs(g, null, 0);
  return best.n;
}
function step(s, m, me, wide = false) {
  let g = apply(s, m);
  if (wide && m.type === 'release' && g.turn === me && g.phase === 'chain') g = resolveBest(g, me);      // `wide`: only a bot's own choice of move (chooseMove, reach), never the play-outs, which stay greedy and cheap
  for (let i = 0; i < (slim(s) ? 12 : 6) && g.turn === me && (g.phase === 'chain' || g.phase === 'bonus'); i++) {      // Warlock-Slim: attacks may come between the spells
    let best = null;
    for (const f of sensible(g)) if (FINISH.has(f.type)) { const n = apply(g, f), v = evaluate(n, me); if (!best || v > best.v) best = { n, v }; }
    if (!best) break;
    g = best.n;
  }
  return g;
}
/** The best score reachable by playing up to `depth` more moves of this turn, trying only the `beam` most promising each time, and the position it leads to: `{ v, g }`. Guardian moves are left out (they are judged at the end of the turn, see `chooseMove`). */
function reach(s, me, depth, beam, wide = false) {
  const here = { v: evaluate(s, me), g: s };
  if (depth === 0 || s.phase === 'over' || s.turn !== me) return here;
  let best = here;
  const next = sensible(s).filter((m) => m.type !== 'end' && m.type !== 'reguard').map((m) => { const g = step(s, m, me, wide); return { g, v: evaluate(g, me) }; }).sort((a, b) => b.v - a.v).slice(0, beam);
  for (const { g, v } of next) { const r = depth > 1 ? reach(g, me, depth - 1, beam, wide) : { v, g }; if (r.v > best.v) best = r; }
  return best;
}

const GREEDY = { depth: 1, beam: 1, noise: 0, random: 0, quick: true }, steady = () => 0.5;
/** `seat`'s turn played out from `s` by a plain one-move-ahead choice (at most TURN_LIMIT moves, then wound up), and the position after it. */
function playOut(s, seat) {
  let g = s;
  for (let i = 0; g.phase !== 'over' && g.turn === seat && i < turnLimit(g); i++) g = apply(g, chooseMove(g, seat, GREEDY, steady));
  while (g.phase !== 'over' && g.turn === seat) { const all = legalMoves(g); g = apply(g, all.find((m) => m.type === 'end') ?? all.find((m) => m.type === 'decline') ?? all.find((m) => m.type === 'skip') ?? all[0]); }
  return g;
}
/**
 * The cards the other player could hold, as far as `me` can tell (since bots/11): their deck list less every card of theirs that is in the open (both fields, Chains and
 * discard piles, and any of theirs in `me`'s hand). Their own hand and both piles are never read, only the size of their hand (see `danger`).
 */
function unseenPool(s, me) {
  const foe = 1 - me, left = { ...(s.settings?.deck ?? {}) };
  for (const c of [...s.players.flatMap((p) => [...p.field, ...p.chain, ...p.discard]), ...s.players[me].hand]) {
    const [owner, key, n] = String(c.id).split('-');                      // the starting Guardian ('-s0') is not in the deck
    if (owner === String(foe) && n !== 's0' && left[key] > 0) left[key]--;
  }
  return Object.entries(left).flatMap(([key, n]) => Array(n).fill(key));
}
const lcg = (seed) => { let x = seed >>> 0; return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296); };
/** How many hands the other player is dealt from `unseenPool` when a Warlock weighs their answer. The same ones for every line it compares (`seed`), so lines are judged alike. */
const DEALS = 2;
/**
 * What the other player's answer to a position at the end of `me`'s turn would do to `me`'s Heart, judged with only what `me` can see of them: they
 * answer with their field and Chain and a hand dealt from the cards they could hold (`seed` given: the average over `DEALS` deals; before bots/11 they answered as if
 * their hand were empty, so a Warlock never feared a Fireball, a Shift or a Warp Portal it could not see, and its look at the answer was the Knight's with extra cost).
 * Without `seed` the hand is empty. Only the Heart is counted (a loss, a first blow, an Angel spent saving it): counting everything would teach the bot that cards kept in hand are safe, and it would stop deploying.
 */
function danger(s, me, seed = null) {
  if (s.phase === 'over') return 0;
  const foe = 1 - me, pool = seed === null ? null : unseenPool(s, me), tries = pool ? DEALS : 1, heart = (x) => x.players[me].hearts[0];
  let total = 0;
  for (let k = 0; k < tries; k++) {
    const g = JSON.parse(JSON.stringify(s)), f = g.players[foe], size = f.hand.length;
    f.hand = []; f.deck = simple(s) ? f.deck.slice(0, 1) : [];           // simple-tokyo: an empty pile would leave their cards unguarded, so one card stays
    if (pool) {
      const r = lcg(seed + 7919 * k), cards = pool.slice();
      for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
      f.hand = cards.slice(0, size).map((key, i) => ({ id: `${foe}-${key}-x${i}`, key, owner: foe }));
    }
    const after = playOut(g, foe);
    if (after.phase === 'over') total += after.winner === me ? 0 : LOSS_DANGER;
    else total += (heart(after).spent && !heart(s).spent ? HEART_SPENT + 2 : 0) + (after.events.some((e) => e.t === 'rescue') || angels(after, me) < angels(s, me) ? 2 : 0);
  }
  return total / tries;
}
const angels = (s, me) => s.players[me].field.filter((c) => c.key === 'angel').length;      // a spent Angel saves too (bots/18)
/**
 * For the scanner (web/sim/luck.js): `s` is the position just after `me`'s turn ended. Does the other player defeat `me`'s Heart next turn with only what
 * `me` can see of them (field and Chain, hand and pile treated as empty)? Every line of up to `depth` Releases, attacks and Recovers is tried (a released
 * Chain and a second attack are played out as the bots would play them). A kill that needs a card from their hand (a drawn Rally, a Kiss-returned
 * Portal) is not counted. This is wider than `danger`, whose one-move-ahead reply ends its turn before a "release, then attack" kill.
 */
const KILL_MOVES = new Set(['release', 'attack', 'recover', 'ready']);
export function visibleKill(s, me, depth = 3) {
  if (s.phase === 'over' || s.turn === me) return false;
  const foe = 1 - me, g = JSON.parse(JSON.stringify(s));
  g.players[foe].hand = []; g.players[foe].deck = simple(s) ? g.players[foe].deck.slice(0, 1) : [];
  const search = (x, d) => legalMoves(x).some((m) => {
    if (!KILL_MOVES.has(m.type)) return false;
    const y = step(x, m, foe);
    return y.phase === 'over' ? y.winner === foe : d > 1 && y.turn === foe && search(y, d - 1);
  });
  return search(g, depth);
}
/** For the scanner: a move and whatever it forces (a released Chain played to its end, a second attack taken or declined), as the bots judge a move. */
export const settle = (s, m, me) => step(s, m, me);

// ---- whole turns (the Warlock, since bots/14) ------------------------------------------------------------------------------------------------
/**
 * A key for a position within a turn: two orders of moves that reach the same board (Rally then Kiss, or Kiss then Rally) give the same key, so the
 * turn search looks at each position once. It covers everything a later move can depend on: both fields (in play order, which decides which Angel saves),
 * Hearts, hands, Chains, discard piles, the allowances and the Guardian move used, the phase and a second attack on offer.
 */
const cardKey = (c) => c.id + (c.t ?? '') + (c.spent ? '*' : '') + (c.guards ? '>' + c.guards : '');      // `t` (simple-tokyo): the turn a card arrived or acted in
export function posKey(s) {
  if (exposeBot(s)) return JSON.stringify([s.settings, s.turn, s.turnNumber, s.phase, s.winner, s.used, s.bonus, s.players, s.fullRelease, s.castList, s.echo, s.lastCast, s.lastAttack]);
  const side = (p) => [p.hearts.map(cardKey).join(','), p.field.map(cardKey).join(','), p.hand.map((c) => c.id).sort().join(','), p.chain.map((c) => c.id + (flBot(s) ? `@${c.slot ?? p.chain.indexOf(c)}` : '')).join(','), p.discard.map((c) => c.id).sort().join(',')].join('|');
  return [s.turn, s.turnNumber, s.phase, JSON.stringify(s.used), s.bonus ? `${s.bonus.cardId}${s.bonus.free ? 'f' : ''}${s.bonus.back ?? ''}` : '', ...s.players.map(side), ...(s.fullRelease ? ['full'] : [])].join('/');      // Chain Exposure: a release that began full is a different position from one that did not
}
/** A small binary heap, highest `pri` first. */
function heap() {
  const a = [];
  const up = (i) => { while (i) { const p = (i - 1) >> 1; if (a[p].pri >= a[i].pri) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } };
  const down = (i) => { for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l].pri > a[m].pri) m = l; if (r < a.length && a[r].pri > a[m].pri) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } };
  return { get size() { return a.length; }, push(x) { a.push(x); up(a.length - 1); }, pop() { const t = a[0], e = a.pop(); if (a.length) { a[0] = e; down(0); } return t; } };
}
/**
 * Every way `seat` could play the rest of its turn from `s`, searched best first: the positions that look best (by `evaluate` for `seat`) are opened first,
 * each position is opened once (`posKey`), and the search stops after `budget` positions have been opened. Every spell of a released Chain, every target,
 * a skip, the Field action taken between two spells and a second attack are branches of the search, not greedy picks, so a turn that only pays when its
 * moves come together (Rally, then a Fireball on the Guardian, then a paired Shadow Step) is found. Wherever the turn could end, that ending is a finished
 * turn: the position after "end", judged on the other side's turn. Returns the `keep` best finished turns, `{ v, g, line }` (the moves, in order), best first.
 * A turn that wins is `v >= 1e5`, and among them the shortest is first.
 */
const FINISH_OPEN = 16;
export function searchTurn(s, seat, { budget = 2000, keep = 6, own = false, deadline = Infinity } = {}) {
  const ev = (g) => evaluate(g, seat, 1, own);
  const done = new Map(), seen = new Set([posKey(s)]), open = heap();
  const finish = (g, line) => {                                         // a finished turn: keep the best one per resulting position
    const k = posKey(g), v = ev(g) - (g.phase === 'over' ? line.length : 0);
    const was = done.get(k);
    if (!was || v > was.v) done.set(k, { v, g, line });
  };
  open.push({ pri: ev(s), g: s, line: [] });
  let opened = 0;
  while (open.size && opened < budget && (opened % 16 || Date.now() < deadline)) {      // `deadline`: a hard stop in wall time (since bots/19), checked every 16 positions
    const { g, line } = open.pop();
    opened++;
    for (const m of sensible(g)) {
      const n = apply(g, m), l = [...line, m];
      if (m.type === 'end' || n.phase === 'over' || n.turn !== seat) { finish(n, l); continue; }
      const k = posKey(n);
      if (seen.has(k)) continue;
      seen.add(k);
      open.push({ pri: ev(n), g: n, line: l });
    }
  }
  const complete = !open.size;
  // the most promising positions the budget left unopened still finish (FINISH_OPEN of them; finishing them all could take seconds): each is played to
  // its end the way the Knight would see it, one move at a time
  for (let i = 0; open.size && i < (Date.now() < deadline ? FINISH_OPEN : 2); i++) { const { g, line } = open.pop(); finishGreedy(g, seat, line, finish); }
  const out = [...done.values()].sort((a, b) => b.v - a.v).slice(0, keep);
  out.opened = opened; out.complete = complete;
  return out;
}
/** Play `g` to the end of `seat`'s turn with the best one-move-ahead choice (ending as soon as it may), recording the moves. */
function finishGreedy(g, seat, line, finish) {
  const l = [...line];
  for (let i = 0; g.phase !== 'over' && g.turn === seat && i < turnLimit(g); i++) {
    const moves = sensible(g), end = moves.find((m) => m.type === 'end');
    const m = end ?? moves.map((x) => ({ x, v: evaluate(apply(g, x), seat) })).sort((a, b) => b.v - a.v)[0].x;
    g = apply(g, m); l.push(m);
  }
  finish(g, l);
}
/**
 * The other side's best answer to a finished turn `g` (it is their turn), judged with only what `me` can see: they play their field and Chain and a hand
 * dealt from the cards they could hold (`unseenPool`), `deals` times with the same seed for every turn compared. Each deal they play their best whole turn
 * (by their own judgement); the result is `me`'s score after it, averaged. This is the Warlock's look at the answer (since bots/14); it replaces `danger`,
 * whose one-move-ahead answer missed kills that need a Release and then an attack.
 */
function answer(g, me, seed, { budget, deals, own, deadline = Infinity }) {
  if (g.phase === 'over') return evaluate(g, me);
  const foe = 1 - me, pool = unseenPool(g, me);
  let total = 0;
  for (let k = 0; k < deals; k++) {
    const x = JSON.parse(JSON.stringify(g)), f = x.players[foe], size = f.hand.length, r = lcg(seed + 7919 * k), cards = pool.slice();
    for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
    const fake = cards.map((key, i) => ({ id: `${foe}-${key}-x${i}`, key, owner: foe }));
    f.hand = fake.slice(0, size);
    f.deck = fake.slice(size, size + f.deck.length);                     // the same number of cards (an empty pile changes what they may deploy), never which
    const mine = x.players[me].deck;                                       // its own pile: the cards are known (deck list less what it has seen), their order is not
    for (let i = mine.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [mine[i], mine[j]] = [mine[j], mine[i]]; }
    const [best] = searchTurn(x, foe, { budget, keep: 1, deadline });
    total += evaluate(best.g, me, 1, own);
  }
  return total / deals;
}
/**
 * The Warlock's choice (`profile.plan`): its best whole turns (`searchTurn`), each answered by the other side's best whole turn (`answer`, `profile.reply`
 * of them), and the first move of the turn that leaves it best placed after the answer. The rest of that turn is kept in `memo` with the position each
 * move expects, so the next moves of the turn are played without searching again, unless the position is not the one expected.
 */
function planMove(game, seat, profile, rng, trace, memo) {
  const planned = memo?.plan?.get(posKey(game));
  if (planned) return finishTrace(trace, 'plan', [[planned.id, 0]]) ?? planned;
  // Hard time blocks (since bots/19): the turn search may use half of `maxMs`, the answers the rest. Turns the clock leaves unanswered drop out (the best
  // one by its own score is always answered first), so a slow machine plays a shallower Warlock, never a frozen page.
  const t0 = Date.now(), maxMs = profile.maxMs ?? Infinity;
  const own = !!profile.ownHand, turns = searchTurn(game, seat, { budget: profile.plan, keep: profile.reply, own, deadline: t0 + maxMs / 2 });
  const deal = Math.floor(rng() * 2 ** 30);
  let pick;
  if (turns[0].v >= 1e5) pick = turns[0];                                 // a turn that wins: the shortest
  else {
    const answered = [];
    for (const t of turns) {
      if (answered.length && Date.now() > t0 + maxMs) break;
      t.score = answer(t.g, seat, deal, { budget: profile.replyBudget, deals: profile.deals ?? DEALS, own, deadline: t0 + maxMs }) + 0.1 * t.v + (rng() - 0.5) * 2 * profile.noise;
      answered.push(t);
    }
    pick = answered.reduce((a, b) => (b.score > a.score ? b : a));
  }
  if (memo) {                                                             // remember the rest of the turn, keyed by the position each move is played from
    memo.plan = new Map();
    let g = game;
    for (const m of pick.line) { memo.plan.set(posKey(g), m); g = apply(g, m); }
  }
  finishTrace(trace, 'turn', turns.map((t) => [t.line.map((m) => m.id).join(' > '), Math.round((t.score ?? t.v) * 100) / 100]));
  return pick.line[0];
}
// ---- the played-out planner (the Warlock tier since bots/24, after Sage, 27 Nov 2026) -----------------------------------------------------------------------
/** `g` with what `me` cannot see filled in: the other hand and pile dealt from the cards they could hold (`unseenPool`), `me`'s own pile shuffled. */
export function dealt(g, me, seed) {
  const foe = 1 - me, pool = unseenPool(g, me), x = JSON.parse(JSON.stringify(g)), f = x.players[foe], size = f.hand.length, r = lcg(seed), cards = pool.slice();
  for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
  const fake = cards.map((key, i) => ({ id: `${foe}-${key}-x${i}`, key, owner: foe }));
  f.hand = fake.slice(0, size); f.deck = fake.slice(size, size + f.deck.length);
  const mine = x.players[me].deck;
  for (let i = mine.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [mine[i], mine[j]] = [mine[j], mine[i]]; }
  return x;
}
/** The quick policy both sides play in the Warlock's played-out games (and in the win-probability trace, web/sim/wp.js): the Knight looking one move ahead. */
export const ROLL_POLICY = { ...PROFILES.knight, depth: 1, noise: 0.5, hold: 0, quick: true };      // `quick` (bots/31): a play-out policy, so no release search
/** Play `x` on to the end of the game (or 40 more turns: a half) with `policy` for both sides; 1 if `me` wins. */
export function rollout(x, me, policy = ROLL_POLICY, r = Math.random) {
  let g = x, made = 0, turn = g.turnNumber; const stop = g.turnNumber + 40;
  while (g.phase !== 'over' && g.turnNumber < stop) {
    if (g.turnNumber !== turn) { turn = g.turnNumber; made = 0; }
    let m;
    if (++made > turnLimit(g)) { const all = legalMoves(g); m = all.find((q) => q.type === 'end') ?? all.find((q) => q.type === 'decline') ?? all.find((q) => q.type === 'skip') ?? all[0]; }
    else m = chooseMove(g, g.turn, policy, r);
    g = apply(g, m);
  }
  return g.phase === 'over' ? (g.winner === me ? 1 : 0) : 0.5;
}
/**
 * The played-out choice (`profile.roll`): its `keep` best whole turns (`searchTurn`), each played on to the end of the game `roll` times on dealt hands by a
 * quick Knight-like policy for both sides; the turn that wins most is taken (its own score breaks ties). The rounds go candidate by candidate, so when the
 * clock (`maxMs`) runs out every candidate has had the same number of games. A Chain held for a later release, or a Warlock kept back, is judged by how the
 * game goes on from it, which a one-position score cannot see.
 */
function rollMove(game, seat, profile, rng, trace, memo) {
  const planned = memo?.plan?.get(posKey(game));
  if (planned) return finishTrace(trace, 'plan', [[planned.id, 0]]) ?? planned;
  const t0 = Date.now(), maxMs = profile.maxMs ?? Infinity;
  const turns = searchTurn(game, seat, { budget: profile.plan, keep: profile.keep, own: true, deadline: t0 + maxMs / 3 });
  let pick = turns[0];
  if (turns[0].v < 1e5 && turns.length > 1) {
    const seed = Math.floor(rng() * 2 ** 30), policy = { ...ROLL_POLICY, depth: profile.rollDepth ?? 1, noise: profile.rollNoise ?? 0.5 };      // every candidate is played on the same deals and dice in round k (paired), so they differ by the turn, not the luck
    for (const t of turns) { t.w = 0; t.n = 0; }
    const was = holding; holding = false;                                  // the played-out games are played by plain policies
    try {
      for (let k = 0; k < profile.roll && (k === 0 || Date.now() < t0 + maxMs); k++) for (const t of turns) {
        t.w += t.g.phase === 'over' ? (t.g.winner === seat ? 1 : 0) : rollout(dealt(t.g, seat, seed + 7919 * k), seat, policy, lcg(seed + 31 * k)); t.n++;
      }
    } finally { holding = was; }
    pick = turns.reduce((a, b) => (b.w / b.n + 1e-4 * b.v > a.w / a.n + 1e-4 * a.v ? b : a));
  }
  if (memo) { memo.plan = new Map(); let g = game; for (const m of pick.line) { memo.plan.set(posKey(g), m); g = apply(g, m); } }
  finishTrace(trace, 'roll', turns.map((t) => [t.line.map((m) => m.id).join(' > '), t.n ? Math.round((100 * t.w) / t.n) / 100 : 1]));
  return pick.line[0];
}
const finishTrace = (trace, kind, top) => { if (trace) { trace.kind = kind; trace.top = top; } return null; };

/**
 * The moves a bot considers. Some legal moves are ones no player makes, and a bot never chooses them: a Fireball at the player's own card (skipping it costs nothing),
 * and winding an Encore into slot I.
 * (bots/11 to 18 also never Kissed a Shift out of a Chain, because a Shift went back and forth between the Chains; since 19 Nov 2026 a Kiss takes only from the
 * enemy's Chain and never another Kiss, so each Kiss can do it once, and taking the Shift that threatens your Guardian is a real defence: allowed again in bots/19.)
 */
let holding = false;                                                      // set by a bot (see `makeBot`) for a turn in which it keeps its Witch's Kiss in hand
export const sensible = (game) => legalMoves(game).filter((m) => {      // (exported for tests)
  if (holding && m.type === 'cast' && m.spell === 'kiss') return false;
  if (m.type === 'fireball' && locate(game, m.targetId)?.p.idx === game.turn) return false;
  // bots/34: an Encore in slot I has nothing before it to cast, and nothing can ever be wound ahead of it (Wind fills the lowest empty slot).
  if (m.type === 'wind' && m.pos === 0 && !v2bot(game) && !flBot(game) && locate(game, m.cardId)?.card.key === 'encore') return false;      // bots/45: in First Light spells can be inserted ahead of it, so it is a setup there      // bots/39: in Warlock V2 a top Encore repeats the last Field attack
  return true;
});

/**
 * Choose a legal move for the player at `seat`, whose turn it is. `rng` returns [0, 1). If `trace` is given it is filled with why: `kind` is
 * 'only' (one move), 'random', 'win' or 'search', and `top` the best four candidates as `[id, score]`.
 */
export function chooseMove(game, seat, profile = PROFILES.knight, rng = Math.random, trace = null, memo = null) {
  if (game.settings?.mode === 'one-move') return chooseOneMove(game, seat, profile, rng, trace);      // bots/41: One Move's whole-move search
  const moves = sensible(game);
  const done = (m, kind, list = []) => { if (trace) { trace.kind = kind; trace.top = list.slice(0, 4).map((x) => [x.m.id, Math.round(x.score * 100) / 100]); } return m; };
  if (moves.length === 1) return done(moves[0], 'only');
  if (profile.greedyChain) {                                             // the ablation (web/sim: 'warlock.greedychain'): every Chain move it makes is the one the Knight, looking one move ahead, would make now
    const k = chooseMove(game, seat, ROLL_POLICY, rng);
    if (chainMove(game, k)) { if (memo) memo.plan = null; return done(k, 'chain-greedy'); }
    const m = rollMove(game, seat, { ...profile, greedyChain: false }, rng, trace, memo);
    if (!chainMove(game, m)) return m;
    if (memo) memo.plan = null;
    return done(k, 'chain-greedy');
  }
  if (profile.roll) return rollMove(game, seat, profile, rng, trace, memo);
  if (profile.plan) return planMove(game, seat, profile, rng, trace, memo);
  const nonEnd = moves.filter((m) => m.type !== 'end');
  if (profile.random && nonEnd.length && rng() < profile.random) return done(nonEnd[Math.floor(rng() * nonEnd.length)], 'random');
  const caution = profile.caution ?? 1, here = evaluate(game, seat, caution), wide = !profile.roll && !profile.plan && !profile.greedyChain && !profile.quick;      // bots/31: the release search is for the Knight's and Squire's own move; the Warlock and every play-out stay as they were
  const scored = moves.map((m) => {
    // Doing nothing more costs a little, so a useful move always beats it. Ending is scored as the position it really leaves, on the other player's turn
    // (since bots/10): before, it was this position judged as still mine, with their threats discounted, so in a bad position ending always looked a few
    // points better than any move that happened to end the turn (a free Recover after both actions are used passed the turn on its own).
    if (m.type === 'end') return { m, score: 1.25 * evaluate(apply(game, m), seat, caution) - END_COST };
    // A Guardian's place matters only when the turn ends (since bots/16 moving one is free, any time; once a turn since bots/17): a move is scored as the turn ending with it there, as
    // "end" is. Judged mid-turn, where the other side's threats count less, sliding a Guardian off the Heart looked a little better than ending, every turn.
    if (m.type === 'reguard') { const n = apply(game, m), ended = n.phase === 'play' ? apply(n, { id: 'end' }) : null; if (ended) return { m, score: 1.25 * evaluate(ended, seat, caution) - END_COST }; }
    const g = step(game, m, seat, wide);
    return { m, g, v: evaluate(g, seat, caution) };
  });
  const cands = scored.filter((x) => x.g).sort((a, b) => b.v - a.v);
  if (cands[0] && cands[0].v >= 1e5) {                                    // a move that wins now (or a forced line that does): of several, the one that does least harm on the way
    const wins = cands.filter((x) => x.v >= 1e5).map((x) => ({ ...x, score: evaluate(apply(game, x.m), seat) })).sort((a, b) => b.score - a.score);
    return done(wins[0].m, 'win', wins);
  }
  cands.forEach((x, i) => { const r = profile.depth > 1 && i < profile.beam + 2 ? reach(x.g, seat, profile.depth - 1, profile.beam, wide) : { v: x.v, g: x.g }; x.score = r.v + 0.25 * x.v; x.line = r.g; });
  for (const x of scored) x.score += (rng() - 0.5) * 2 * profile.noise;
  if (profile.slip && rng() < profile.slip) {                            // a believable mistake: one of the next few moves it likes, never one far worse
    const ranked = [...scored].sort((a, b) => b.score - a.score), near = ranked.slice(1, 4).filter((x) => x.m.type !== 'end' && x.score > ranked[0].score - (profile.slipRange ?? SLIP_RANGE));       // a lesser action, never passing
    if (near.length) return done(near[Math.floor(rng() * near.length)].m, 'slip', ranked);
  }
  if (profile.reply) {                                                   // the few best lines, each played to the end of the turn, less what the answer would do to the Heart
    const pool = [...cands].sort((a, b) => b.score - a.score).slice(0, profile.reply), stop = scored.find((x) => x.m.type === 'end'), deal = Math.floor(rng() * 2 ** 30);
    for (const x of pool) x.score -= danger(playOut(x.line, seat), seat, deal);
    if (stop) stop.score -= danger(apply(game, stop.m), seat, deal);
    const pick = [...pool, ...(stop ? [stop] : [])].sort((a, b) => b.score - a.score);
    return done(pick[0].m, 'search', pick);
  }
  return done(scored.reduce((a, b) => (b.score > a.score ? b : a)).m, 'search', [...scored].sort((a, b) => b.score - a.score));
}

/** A Chain decision: winding a spell, releasing, or (while the Chain resolves) the head spell's target or skipping it. Deploys, instants, attacks and Guardian moves made mid-release are not. */
export const chainMove = (g, m) => ['wind', 'release', 'skip'].includes(m.type) || (g.phase === 'chain' && !['deploy', 'recover', 'reguard', 'cast', 'attack', 'end'].includes(m.type));
/**
 * A profile by id, with variants for batches (web/sim.mjs): `warlock.fixed` plays every candidate out the full `roll` times with no clock, so a busy machine
 * plays the same bot as an idle one (since 4 Dec 2026: under load the 2.5 s clock left most candidates one or two games); `.greedychain` makes its Chain moves
 * (wind, release, the order, skipping) the Knight's, to measure what planning the Chain is worth. Variants combine: `warlock.fixed.greedychain`.
 */
export function profileFor(id) {
  const [base, ...mods] = String(id).split('.'), p = PROFILES[base];
  if (!p) return null;
  const out = { ...p };
  for (const m of mods) {
    if (m === 'fixed') out.maxMs = Infinity;
    else if (m === 'greedychain') out.greedyChain = true;
    else return null;
  }
  return out;
}

/** Most moves a bot may make in one turn before it is made to finish it: a backstop so that no turn can run on for ever, whatever it prefers. */
export const TURN_LIMIT = 16;
/** Warlock-Slim turns are longer (every ready creature acts), so its backstop is higher; still under the game loop's own limit (match.js `maxTurnActions`). */
export const turnLimit = (s) => (slim(s) ? 28 : TURN_LIMIT);

/**
 * A bot for one seat: `bot.move(game)` is the move to make now. It is `chooseMove` plus the backstop above, and it owns its random numbers
 * (`seed`), so the same seed plays the same game. Use this, not `chooseMove`, when a bot plays a whole game.
 */
export function makeBot(profile, seat, seed = 1) {
  let x = seed >>> 0, turn = -1, made = 0, heldTurn = -1, held = false;
  const memo = {};                                                        // the rest of a planned turn (the Warlock)
  const rng = () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
  return {
    seat, profile,
    move(game, trace = null) {
      if (game.turn !== seat) throw new Error(`It is not seat ${seat}'s turn.`);
      if (game.turnNumber !== turn) { turn = game.turnNumber; made = 0; }
      if (++made > turnLimit(game)) {                                          // wind the turn up: finish the Chain and any second attack, then end
        const all = legalMoves(game);
        if (trace) trace.kind = 'turn-limit';
        return all.find((m) => m.type === 'end') ?? all.find((m) => m.type === 'decline') ?? all.find((m) => m.type === 'skip') ?? all[0];
      }
      // A Witch's Kiss played the moment it is held is easy to read. Each turn the bot decides, by chance, whether to keep it back (`hold`), so it comes out
      // at different times. It never keeps it back once either Heart has been hit: then it is a race, and every card counts.
      if (game.turnNumber !== heldTurn) { heldTurn = game.turnNumber; held = rng() < (profile.hold ?? 0) && !game.players.some((p) => p.hearts[0]?.spent); }
      holding = held;
      try { return chooseMove(game, seat, profile, rng, trace, memo); } finally { holding = false; }
    },
  };
}

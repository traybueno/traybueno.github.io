/**
 * The animation board: made-up positions to watch the game's motion on again and again, without playing to get there. Each scenario is a board built through
 * the engine's own setup (match.js `prepare`) and a short script of real moves, each picked from `legalMoves`, so what plays is exactly what a game plays.
 * Nothing here decides a rule: a step only says which of the legal moves to make.
 *
 *   build(scenario)  the position, as a game state (seat 0 is the viewer; some scenarios are the opponent's turn)
 *   SCENARIOS        [{ id, group, name, mode?, pace?, setup, after, turn, steps }]   (pace 'quick': moves made 0.25 s apart, as a quick player would)
 */
import { newGame, legalMoves, apply } from '../../src/index.js?v=47f5dd9';
import { prepare } from './match.js?v=47f5dd9';

export const SEED = 5;

/** A step that makes the first legal move of this type (optionally: that `ok` accepts, given the move and the game). */
const move = (type, ok = () => true) => (moves, g) => moves.find((m) => m.type === type && ok(m, g));
/** A step that may find nothing (a second attack is not always on offer): the script goes on without it. */
const maybe = (step) => Object.assign((...a) => step(...a), { optional: true });
/** A move whose result has an event that `ok` accepts (picks a move by what it does, not by which card it names). */
const doing = (type, ok) => (moves, g) => moves.find((m) => m.type === type && apply(g, m).events.some(ok));
/** Is `id` one of the opponent's cards (ids keep the seat they were dealt to) of this kind? */
const foe = (g, id, k) => id.startsWith('1-') && key(g, id) === k;
/** Is `id` one of the viewer's own cards (seat 0) of this kind? */
const ours = (g, id, k) => id.startsWith('0-') && key(g, id) === k;
const key = (g, id) => g.players.flatMap((p) => [...p.hearts, ...p.field, ...p.hand, ...p.discard, ...p.chain]).find((c) => c.id === id)?.key;

const OPEN = { field: { 0: ['knight', 'knight', 'lantern'], 1: ['knight', 'knight', 'lantern'] }, discard: { 0: ['fireball', 'knight'], 1: ['fireball', 'rally'] } };
const WOUND = { 0: ['fireball', 'behind', 'shift'], 1: ['fireball', 'shadow'] };
/** The opponent's Heart in plain view: nothing guards it. */
const bare = (g) => { for (const c of g.players[1].field) delete c.guards; return g; };
/** A Guardian set out on the field guards a creature of its side (the first free one), or else the Heart. */
const guarded = (seat) => (g) => { const p = g.players[seat], ks = p.field.filter((c) => c.key === 'knight'); p.field.filter((c) => c.key === 'guardian' && !c.guards).forEach((c, i) => { c.guards = ks[i]?.id ?? p.hearts[0].id; }); return g; };
/** Whoever's turn it is has nothing else to do but this: their hand back in the deck but for the kinds named, the turn's Guardian move used, and (`field`) its Field action too. So the move ends the turn by itself. */
const alone = (keep = [], { field = false } = {}) => (g) => { const p = g.players[g.turn]; p.deck.push(...p.hand.filter((c) => !keep.includes(c.key))); p.hand = p.hand.filter((c) => keep.includes(c.key)); if (g.used) { g.used.guard = true; if (field) g.used.field = true; } return g; };
/** The first move that does something (not End, Skip or a declined second attack): the head spell, however it is aimed. */
const act = (moves) => moves.find((m) => !['end', 'skip', 'decline', 'release'].includes(m.type));
const spent = (g, seat, k) => { for (const c of g.players[seat].field) if (c.key === k) c.spent = true; return g; };

export const SCENARIOS = [
  // ---- the Chain ----
  { id: 'release', group: 'The Chain', name: 'Release the Chain', setup: { ...OPEN, chain: { 0: WOUND[0] } }, steps: [move('release')] },
  { id: 'release-all', group: 'The Chain', name: 'Release and resolve it all', setup: { ...OPEN, chain: { 0: WOUND[0] } },
    steps: [move('release'), move('fireball', (m, g) => foe(g, m.targetId, 'knight')), move('behind'), move('shift')] },
  { id: 'release-opp', group: 'The Chain', name: 'Opponent releases', turn: 1, setup: { ...OPEN, chain: WOUND }, steps: [move('release')] },
  { id: 'warlock-cast', group: 'The Chain', name: 'Chain Warlock casts the Chain', mode: 'warlock', setup: { field: { 0: ['knight', 'warlock', 'knight'], 1: ['knight', 'guardian'] }, chain: { 0: ['fireball', 'shift', 'behind'] } }, steps: [move('release')] },      // 10 Dec 2026: CHAIN-WARLOCK.md
  { id: 'warlock-cast-opp', group: 'The Chain', name: 'Opponent’s Chain Warlock casts', mode: 'warlock', turn: 1, setup: { field: { 0: ['knight'], 1: ['knight', 'warlock'] }, chain: { 1: ['fireball', 'shift'] } }, steps: [move('release')] },
  { id: 'wind', group: 'The Chain', name: 'Wind a spell into the Chain', setup: { ...OPEN, chain: { 0: ['shift'] }, hand: { 0: ['fireball', 'knight'] } }, steps: [move('wind', (m, g) => key(g, m.cardId) === 'fireball')] },
  // ---- playing cards ----
  { id: 'deploy', group: 'Cards', name: 'Deploy a creature', setup: { ...OPEN, hand: { 0: ['knight'] } }, steps: [move('deploy', (m, g) => m.dest === 'open' && key(g, m.cardId) === 'knight')] },
  { id: 'guard', group: 'Cards', name: 'Deploy a Guardian', setup: { ...OPEN, hand: { 0: ['guardian'] } }, steps: [move('deploy', (m, g) => m.dest === 'guard' && key(g, m.cardId) === 'guardian' && key(g, m.targetId) === 'knight')] },
  { id: 'deploy-opp', group: 'Cards', name: 'Opponent deploys', turn: 1, setup: { ...OPEN, hand: { 1: ['knight'] } }, steps: [move('deploy', (m, g) => m.dest === 'open')] },
  { id: 'reguard', group: 'Cards', name: 'Move a Guardian', setup: OPEN, steps: [move('reguard', (m, g) => m.dest === 'to' && key(g, m.targetId) === 'knight')] },
  { id: 'recover', group: 'Cards', name: 'Recover', after: (g) => spent(spent(g, 0, 'knight'), 0, 'lantern'), setup: OPEN, steps: [move('recover')] },
  { id: 'end', group: 'Cards', name: 'End the turn', setup: OPEN, steps: [move('end')] },
  // ---- blows ----
  { id: 'attack', group: 'Combat', name: 'Attack a creature', setup: OPEN, steps: [move('attack', (m, g) => foe(g, m.targetId, 'knight')), maybe(move('decline'))] },
  { id: 'defeat', group: 'Combat', name: 'Attack defeats a spent creature', after: (g) => spent(g, 1, 'knight'), setup: { ...OPEN, field: { 0: OPEN.field[0], 1: ['knight', 'knight'] } }, steps: [move('attack', (m, g) => foe(g, m.targetId, 'knight')), maybe(move('decline'))] },
  { id: 'heart', group: 'Combat', name: 'Attack the Heart', after: bare, setup: OPEN, steps: [move('attack', (m, g) => key(g, m.targetId) === 'heart'), maybe(move('decline'))] },
  { id: 'rescue', group: 'Combat', name: 'An Angel saves the Heart', after: bare, setup: { ...OPEN, field: { 0: OPEN.field[0], 1: ['angel', 'knight'] } }, steps: [move('attack', (m, g) => key(g, m.targetId) === 'heart'), maybe(move('decline'))] },
  // the Heart falls: no Lantern Keeper on that side, which would light the spent Heart (19 Nov 2026)
  { id: 'win', group: 'Combat', name: 'The Heart falls (win)', after: bare, setup: { ...OPEN, field: { 0: OPEN.field[0], 1: ['knight', 'knight'] }, spentHeart: [1] }, steps: [move('attack', (m, g) => key(g, m.targetId) === 'heart')] },
  { id: 'portal', group: 'Combat', name: 'Attack through a Warp Portal', setup: { ...OPEN, field: { 0: ['knight', 'portal'], 1: ['knight', 'lantern'] } }, steps: [doing('attack', (e) => e.t === 'attack' && e.portal), maybe(move('decline'))] },
  // the Warlock mode's Portal (4 Dec 2026): one Shadow Step past the Guardians, then it closes and goes to the discard pile
  { id: 'portal-once', group: 'Combat', name: 'Warp Portal opens once (Warlock mode)', mode: 'warlock', setup: { field: { 0: ['warlock', 'knight', 'knight', 'portal'], 1: ['knight', 'lantern'] }, chain: { 0: ['shadow', 'encore'] } }, steps: [move('release'), doing('shadow', (e) => e.t === 'attack' && e.portal && /heart/.test(e.hit))] },
  // Warlock V2 (5 Dec 2026): a Summoned Knight cast from the Chain enters play and attacks; a Jailer holds what it hits
  // Chain Exposure (15 Dec 2026, experimental): a release that began full exposes the enemy Heart when it finishes, and the turn passes at once
  { id: 'arc-slots', group: 'Chain Exposure', name: 'Choose a spell slot before preparing its setup', mode: 'chain-exposure', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight'] }, hand: { 0: ['fireball', 'encore'] } }, steps: [move('wind', m => m.pos === 2)] },
  { id: 'arc-recover', group: 'Chain Exposure', name: 'Recover with Magic, then attack with Battle', mode: 'chain-exposure', setup: { field: { 0: ['warlock:spent', 'knight:spent'], 1: ['knight'] } }, steps: [move('recover'), move('attack', (m, g) => foe(g, m.targetId, 'knight'))] },
  { id: 'arc-behind', group: 'Chain Exposure', name: 'Choose to skip a destructive Behind You', mode: 'chain-exposure', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight'] }, chain: { 0: ['behind'] } }, steps: [move('release'), move('skip')] },
  { id: 'expose', group: 'Chain Exposure', name: 'Full Chain exposes their Heart; the turn passes', mode: 'chain-exposure', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight', 'warlock'] }, chain: { 0: ['shift', 'fireball', 'rally'] } },
    steps: [move('release'), move('shift', (m, g) => foe(g, m.targetId, 'guardian')), move('fireball', (m, g) => foe(g, m.targetId, 'knight')), move('skip')] },
  { id: 'expose-keeper', group: 'Chain Exposure', name: 'Exposed under a Lantern Keeper: still guarded', mode: 'chain-exposure', setup: { field: { 0: ['warlock', 'knight'], 1: ['lantern', 'warlock'] }, chain: { 0: ['rally', 'shift', 'rally'] } },
    steps: [move('release'), move('skip'), move('skip'), move('skip')] },
  { id: 'expose-opp', group: 'Chain Exposure', name: 'Their full Chain exposes your Heart', mode: 'chain-exposure', turn: 1, setup: { field: { 0: ['knight', 'warlock'], 1: ['warlock', 'knight'] }, chain: { 1: ['fireball', 'shift', 'rally'] } },
    steps: [move('release'), move('fireball', (m, g) => ours(g, m.targetId, 'knight')), move('skip'), move('skip')] },
  { id: 'summon', group: 'Warlock V2', name: 'Summoned Knight enters play from the Chain', mode: 'warlock2', setup: { field: { 0: ['warlock'], 1: ['knight', 'warlock'] }, chain: { 0: ['summoned', 'fireball'] } }, steps: [move('release'), doing('summoned', (e) => e.t === 'attack' && /knight/.test(e.hit))] },
  { id: 'release-cost', group: 'Warlock V2', name: 'Release preview: Behind You will hit your own side', mode: 'warlock2', setup: { field: { 0: ['warlock', 'knight', 'jailer:spent'], 1: ['knight'] }, chain: { 0: ['behind'] } }, steps: [move('attack', (m, g) => key(g, m.targetId) === 'knight'), move('release'), move('behind')] },
  { id: 'encore-top', group: 'Warlock V2', name: 'Encore at the top repeats your last Field attack', mode: 'warlock2', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight', 'jailer', 'warlock'] }, chain: { 0: ['encore'] } }, steps: [move('attack', (m, g) => key(g, m.targetId) === 'knight'), move('release'), move('shadow', (m, g) => key(g, m.targetId) === 'knight')] },      // 7 Dec 2026, designer
  { id: 'bind', group: 'Warlock V2', name: 'Jailer holds a Maniac', mode: 'warlock2', setup: { field: { 0: ['jailer'], 1: ['knight', 'warlock'] } }, steps: [doing('attack', (e) => e.t === 'bind')] },
  { id: 'rally-heart', group: 'Warlock V2', name: 'Rally readies your spent Heart', mode: 'warlock2', setup: { field: { 0: ['warlock'], 1: ['knight', 'warlock'] }, chain: { 0: ['rally'] }, spentHeart: [0] }, steps: [move('release'), move('rally', (m, g) => key(g, m.targetId) === 'heart')] },      // 6 Dec 2026 playtest
  // (the 'exchange' scene left with the newer Angel: on 7 Dec 2026 both V2 Angels became the original, so no deck deals an avengingangel to place)
  { id: 'limit', group: 'Warlock V2', name: 'Hand limit: a full hand draws nothing', mode: 'warlock2', after: (g) => { g.players[1].hand.push(g.players[1].deck.pop()); }, setup: { field: { 0: ['warlock'], 1: ['knight'] }, hand: { 1: ['fireball', 'shift', 'jailer', 'guardian', 'kiss'] } }, steps: [move('end')] },      // their Warlock is still in hand, and `after` deals one more: seven cards, so their turn starts without a draw
  // ---- devices: the moments a Warp Portal, a Lantern Keeper and a Heaven's Resolve touch several cards ----
  { id: 'device-portal', group: 'Devices', name: 'Warp Portal comes in', after: guarded(1), setup: { field: { 0: ['knight', 'knight'], 1: ['knight', 'knight', 'guardian'] }, hand: { 0: ['portal'] } }, steps: [move('deploy', (m, g) => key(g, m.cardId) === 'portal')] },
  { id: 'device-portal-opp', group: 'Devices', name: 'Their Warp Portal comes in', turn: 1, after: guarded(0), setup: { field: { 0: ['knight', 'knight', 'guardian'], 1: ['knight'] }, hand: { 1: ['portal'] } }, steps: [move('deploy', (m, g) => key(g, m.cardId) === 'portal')] },
  { id: 'device-lantern', group: 'Devices', name: 'Lantern Keeper lights spent creatures', setup: { field: { 0: ['knight:spent', 'knight:spent', 'maniac'], 1: OPEN.field[1] }, hand: { 0: ['lantern'] } }, steps: [move('deploy', (m, g) => key(g, m.cardId) === 'lantern')] },
  { id: 'device-lantern-attack', group: 'Devices', name: 'A lit creature attacks', setup: { field: { 0: ['knight:spent', 'lantern'], 1: ['knight', 'knight'] } }, steps: [doing('attack', (e) => e.t === 'attack' && e.lit), maybe(move('decline'))] },
  { id: 'device-lantern-out', group: 'Devices', name: 'The Lantern’s light goes out', setup: { field: { 0: ['knight'], 1: ['knight:spent', 'knight:spent', 'lantern:spent'] }, chain: { 0: ['fireball'] } }, steps: [move('release'), move('fireball', (m, g) => foe(g, m.targetId, 'lantern'))] },      // a spent Keeper still lights (19 Nov 2026), so the light goes out only when it is defeated
  { id: 'device-resolve', group: 'Devices', name: 'Heaven’s Resolve comes in', setup: { field: { 0: ['knight:spent', 'knight', 'maniac'], 1: OPEN.field[1] }, hand: { 0: ['resolve'] } }, steps: [move('deploy', (m, g) => key(g, m.cardId) === 'resolve')] },
  { id: 'device-resolve-recover', group: 'Devices', name: 'A free Recover', setup: { field: { 0: ['knight:spent', 'knight:spent', 'resolve:spent'], 1: OPEN.field[1] } }, steps: [move('recover')] },
  // ---- spells ----
  { id: 'finders', group: 'Spells', name: 'Finders Keepers snatches a Knight', mode: 'warlock', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight', 'knight:spent', 'lantern'] }, chain: { 0: ['fireball', 'rally', 'finders'] } }, steps: [move('release'), move('skip'), move('skip'), move('finders', (m, g) => foe(g, m.targetId, 'knight'))] },      // 10 Dec 2026: the shadow hand
  { id: 'encore', group: 'Spells', name: 'Encore casts Fireball again', mode: 'warlock', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight', 'knight', 'knight'] }, chain: { 0: ['fireball', 'encore'] } }, steps: [move('release'), move('fireball', (m, g) => foe(g, m.targetId, 'knight')), move('fireball', (m, g) => foe(g, m.targetId, 'knight'))] },      // 10 Dec 2026: ENCORE.md
  { id: 'fireball', group: 'Spells', name: 'Fireball', setup: { ...OPEN, chain: { 0: ['fireball'] } }, steps: [move('release'), move('fireball', (m, g) => foe(g, m.targetId, 'knight'))] },
  { id: 'fireball-kill', group: 'Spells', name: 'Fireball defeats', after: (g) => spent(g, 1, 'knight'), setup: { ...OPEN, field: { 0: OPEN.field[0], 1: ['knight', 'knight'] }, chain: { 0: ['fireball'] } }, steps: [move('release'), move('fireball', (m, g) => foe(g, m.targetId, 'knight'))] },
  { id: 'behind', group: 'Spells', name: 'Behind You', setup: { ...OPEN, field: { 0: ['knight', 'knight'], 1: ['knight', 'knight', 'lantern'] }, chain: { 0: ['behind'] } }, steps: [move('release'), move('behind')] },
  { id: 'shift', group: 'Spells', name: 'Shift a Guardian off its card', setup: { ...OPEN, chain: { 0: ['shift'] } }, steps: [move('release'), doing('shift', (e) => e.t === 'shift')] },
  { id: 'recall', group: 'Spells', name: 'Shift returns a spell to hand', setup: { ...OPEN, chain: { 0: ['shift'], 1: ['fireball', 'behind'] } }, steps: [move('release'), doing('shift', (e) => e.t === 'recall')] },
  { id: 'shadow', group: 'Spells', name: 'Shadow Step', setup: { ...OPEN, chain: { 0: ['shadow'] } }, steps: [move('release'), move('shadow', (m, g) => foe(g, m.targetId, 'knight')), maybe(move('decline'))] },
  { id: 'rally', group: 'Spells', name: 'Rally', after: (g) => spent(g, 0, 'knight'), setup: { ...OPEN, hand: { 0: ['rally'] } }, steps: [move('cast', (m) => m.spell === 'rally')] },
  { id: 'rally-warlock', group: 'Spells', name: 'Rally raises a spent Knight (Warlock mode)', mode: 'warlock', setup: { field: { 0: ['warlock', 'knight:spent', 'knight'], 1: ['knight', 'knight'] }, chain: { 0: ['rally'] } }, steps: [move('release'), move('rally', (m, g) => key(g, m.targetId) === 'knight')] },      // 10 Dec 2026: RALLY.md
  { id: 'kiss', group: 'Spells', name: 'Witch’s Kiss (from a discard pile)', setup: { ...OPEN, hand: { 0: ['kiss'] } }, steps: [move('cast', (m, g) => m.spell === 'kiss' && key(g, m.targetId) === 'fireball')] },
  { id: 'kiss-chain', group: 'Spells', name: 'Witch’s Kiss (from a Chain)', setup: { ...OPEN, hand: { 0: ['kiss'] }, chain: { 1: ['fireball', 'shadow'] } }, steps: [move('cast', (m, g) => m.spell === 'kiss' && key(g, m.targetId) === 'shadow')] },
  // ---- the opponent's spells: what you see when they play them ----
  { id: 'finders-opp', group: 'Opponent spells', name: 'Opponent’s Finders Keepers snatches', mode: 'warlock', turn: 1, setup: { field: { 0: ['knight', 'knight', 'lantern'], 1: ['warlock', 'knight'] }, chain: { 1: ['fireball', 'rally', 'finders'] } }, steps: [move('release'), move('skip'), move('skip'), move('finders', (m, g) => m.targetId.startsWith('0-') && key(g, m.targetId) === 'knight')] },
  { id: 'encore-opp', group: 'Opponent spells', name: 'Their Encore casts Fireball again', mode: 'warlock', turn: 1, setup: { field: { 0: ['knight', 'knight', 'knight'], 1: ['warlock', 'knight'] }, chain: { 1: ['fireball', 'encore'] } }, steps: [move('release'), move('fireball', (m, g) => m.targetId.startsWith('0-') && key(g, m.targetId) === 'knight'), move('fireball', (m, g) => m.targetId.startsWith('0-') && key(g, m.targetId) === 'knight')] },
  { id: 'rally-opp', group: 'Opponent spells', name: 'Their Rally raises a spent Knight', mode: 'warlock', turn: 1, setup: { field: { 0: ['knight', 'knight'], 1: ['warlock', 'knight:spent', 'knight'] }, chain: { 1: ['rally'] } }, steps: [move('release'), move('rally', (m, g) => key(g, m.targetId) === 'knight')] },
  { id: 'kiss-opp', group: 'Opponent spells', name: 'Their Kiss takes from your pile', turn: 1, setup: { ...OPEN, hand: { 1: ['kiss'] } }, steps: [move('cast', (m, g) => m.spell === 'kiss' && ours(g, m.targetId, 'fireball'))] },
  { id: 'kiss-chain-opp', group: 'Opponent spells', name: 'Their Kiss takes from your Chain', turn: 1, setup: { ...OPEN, hand: { 1: ['kiss'] }, chain: { 0: ['fireball', 'shadow'] } }, steps: [move('cast', (m, g) => m.spell === 'kiss' && ours(g, m.targetId, 'shadow'))] },
  { id: 'kiss-creature-opp', group: 'Opponent spells', name: 'Their Kiss takes a creature', turn: 1, setup: { ...OPEN, hand: { 1: ['kiss'] } }, steps: [move('cast', (m, g) => m.spell === 'kiss' && ours(g, m.targetId, 'knight'))] },
  // ---- Between moves (A1, 10 Dec 2026: SEQUENCING.md): a quick player drops each spell a moment after the last one goes in, before its motion is over. Each still plays in full,
  // then the next: a move made while one is playing waits for it. (`pace: 'quick'`: the board makes its moves as you would, 0.25 s apart, through the same wait.) ----
  { id: 'quick-chain', group: 'Between moves', name: 'Quick player: Fireball, Shift, then Encore in slot III', mode: 'warlock', pace: 'quick', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight', 'knight', 'guardian'] }, chain: { 0: ['fireball', 'shift', 'encore'] } },
    steps: [move('release'), move('fireball', (m, g) => foe(g, m.targetId, 'knight')), act, act] },
  { id: 'quick-encore', group: 'Between moves', name: 'Quick player: Fireball, then Encore in slot II', mode: 'warlock', pace: 'quick', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight', 'knight', 'knight'] }, chain: { 0: ['fireball', 'encore'] } },
    steps: [move('release'), move('fireball', (m, g) => foe(g, m.targetId, 'knight')), move('fireball', (m, g) => foe(g, m.targetId, 'knight'))] },
  { id: 'quick-kiss', group: 'Between moves', name: 'Quick player: Kiss, Fireball, then Encore (Warlock V2)', mode: 'warlock2', pace: 'quick', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight', 'knight', 'warlock'] }, discard: { 1: ['shift', 'rally'] }, chain: { 0: ['kiss', 'fireball', 'encore'] } },
    steps: [move('release'), act, move('fireball', (m, g) => foe(g, m.targetId, 'knight')), act] },
  { id: 'quick-skip', group: 'Between moves', name: 'Quick player: Shift, then Skip', mode: 'warlock', pace: 'quick', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight', 'guardian'] }, chain: { 0: ['shift', 'fireball'] } },
    steps: [move('release'), act, move('skip')] },
  // ---- Inside one move (B1, 10 Dec 2026): a move that ends the turn lands first; then the next turn's draw comes, and the turn marker moves ----
  { id: 'turn-fireball', group: 'Inside one move', name: 'Last spell of the Chain ends the turn', mode: 'warlock', after: alone([], { field: true }), setup: { field: { 0: ['warlock'], 1: ['knight', 'knight'] }, chain: { 0: ['fireball'] } },
    steps: [move('release'), move('fireball', (m, g) => foe(g, m.targetId, 'knight'))] },
  { id: 'turn-attack', group: 'Inside one move', name: 'An attack on the Heart ends the turn', after: (g) => alone()(bare(g)), setup: { field: { 0: ['knight'], 1: ['knight'] } },
    steps: [move('attack', (m, g) => key(g, m.targetId) === 'heart')] },
  { id: 'turn-behind', group: 'Inside one move', name: 'Behind You ends the turn', mode: 'warlock2', after: alone([], { field: true }), setup: { field: { 0: ['warlock'], 1: ['knight', 'knight'] }, chain: { 0: ['behind'] } },
    steps: [move('release'), move('behind')] },
  { id: 'turn-fireball-opp', group: 'Inside one move', name: 'Their last spell ends their turn', mode: 'warlock', turn: 1, after: alone([], { field: true }), setup: { field: { 0: ['knight', 'knight'], 1: ['warlock'] }, chain: { 1: ['fireball'] } },
    steps: [move('release'), move('fireball', (m, g) => ours(g, m.targetId, 'knight'))] },
  // B3-B5 (10 Dec 2026): what a blow costs comes a beat after the blow, one thing at a time
  { id: 'beat-heart', group: 'Inside one move', name: 'Heart cracks, then the attacker breaks', after: bare, setup: OPEN, steps: [move('attack', (m, g) => key(g, m.targetId) === 'heart'), maybe(move('decline'))] },
  { id: 'beat-rescue', group: 'Inside one move', name: 'Angel steps in and takes the blow', after: bare, setup: { ...OPEN, field: { 0: OPEN.field[0], 1: ['angel', 'knight'] } }, steps: [move('attack', (m, g) => key(g, m.targetId) === 'heart'), maybe(move('decline'))] },
  { id: 'beat-rescue-fall', group: 'Inside one move', name: 'Angel takes the blow, then the lit attacker falls (Warlock V2)', mode: 'warlock2', after: bare, setup: { field: { 0: ['knight:spent', 'lantern', 'warlock'], 1: ['angel', 'knight'] } }, steps: [move('attack', (m, g) => key(g, m.targetId) === 'heart')] },
  { id: 'beat-behind', group: 'Inside one move', name: 'Behind You breaks each card as its wave passes', mode: 'warlock2', setup: { field: { 0: ['warlock', 'knight', 'jailer:spent'], 1: ['knight', 'knight'] }, chain: { 0: ['behind'] } }, steps: [move('attack', (m, g) => key(g, m.targetId) === 'knight'), move('release'), move('behind')] },
  // B6 (10 Dec 2026): one line under the table, so each line is up a second before the next replaces it; the same line twice is said once
  { id: 'line-portal', group: 'Inside one move', name: 'Lines in turn: Portal, then both Guardians go home', after: (g) => { const p = g.players[1], k = p.field.find((c) => c.key === 'knight'); for (const c of p.field) if (c.key === 'guardian') c.guards = k.id; return g; },
    setup: { field: { 0: ['knight', 'portal'], 1: ['knight:spent', 'guardian', 'lantern'] } }, steps: [doing('attack', (e) => e.t === 'attack' && e.portal), maybe(move('decline'))] },
  { id: 'line-heart', group: 'Inside one move', name: 'Lines in turn: Portal, then the Heart', setup: { ...OPEN, field: { 0: ['knight', 'portal'], 1: ['knight', 'lantern'] } }, steps: [doing('attack', (e) => e.t === 'attack' && e.portal && /heart/.test(e.hit)), maybe(move('decline'))] },
  { id: 'shift-opp', group: 'Opponent spells', name: 'Their Shift takes your Guardian', turn: 1, setup: { ...OPEN, chain: { 1: ['shift'] } }, steps: [move('release'), doing('shift', (e) => e.t === 'shift')] },
  { id: 'recall-opp', group: 'Opponent spells', name: 'Their Shift returns your spell', turn: 1, setup: { ...OPEN, chain: { 1: ['shift'], 0: ['fireball', 'behind'] } }, steps: [move('release'), doing('shift', (e) => e.t === 'recall')] },
  { id: 'fireball-opp', group: 'Opponent spells', name: 'Their Fireball', turn: 1, setup: { ...OPEN, chain: { 1: ['fireball'] } }, steps: [move('release'), move('fireball', (m, g) => ours(g, m.targetId, 'knight'))] },
  // First Light checks run on the same 3D board and engine as ordinary play.
  { id: 'first-light-insert', group: 'First Light', name: 'Insert Fireball before Encore', mode: 'first-light', setup: { field: { 0: ['warlock', 'knight'], 1: ['knight'] }, chain: { 0: ['encore'] }, hand: { 0: ['fireball'] } }, steps: [move('wind', (m, g) => key(g, m.cardId) === 'fireball' && m.pos === 0)] },
  { id: 'first-light-actions', group: 'First Light', name: 'Battle between spells; Encore repeats; second attack', mode: 'first-light', setup: { field: { 0: ['warlock', 'knight', 'knight'], 1: ['knight', 'knight'] }, chain: { 0: ['fireball', 'shadow', 'encore'] } }, steps: [move('release'), move('fireball', (m, g) => foe(g, m.targetId, 'guardian')), move('shadow', (m, g) => foe(g, m.targetId, 'guardian')), move('decline'), move('fireball', (m, g) => foe(g, m.targetId, 'knight')), move('shadow', (m, g) => foe(g, m.targetId, 'knight')), move('decline')] },
  ...[['first-light-kiss', 'first-light', 'Kiss returns a ready Knight'], ['first-light-kiss-spent', 'first-light-kiss-test', 'Kiss returns a spent Knight']].map(([id, mode, name]) => ({ id, group: 'First Light', name, mode, setup: { field: { 0: ['warlock', 'knight'], 1: ['knight'] }, hand: { 0: ['kiss'] }, discard: { 1: ['knight'] } }, steps: [move('cast', (m, g) => m.spell === 'kiss' && foe(g, m.targetId, 'knight'))] })),
];

/** The scenario's position: a dealt game with its cards set out, some tweaks, and whose turn it is. */
export function build(sc) {
  let g = prepare(newGame(SEED, sc.mode ? { mode: sc.mode } : undefined), sc.setup ?? {});      // `mode`: a scenario of another game mode (the Warlock mode's Portal)
  if (sc.turn !== undefined) g.turn = sc.turn;
  if (sc.after) g = sc.after(g) ?? g;
  g.events = [];
  legalMoves(g);
  return g;
}

/** The move a step makes in `game`, or null if the step finds none. */
export const stepMove = (game, step) => step(legalMoves(game), game) ?? null;

/** Run a scenario in memory: [{ move, events }] for every step that found a move (an optional step that finds none is skipped, any other throws). Used by the tests; the page runs the same steps with motion. */
export function rehearse(sc) {
  let g = build(sc); const out = [];
  for (const step of sc.steps) {
    const m = stepMove(g, step);
    if (!m) { if (!step.optional) throw new Error(`${sc.id}: a step found no legal move`); out.push({ move: null }); continue; }
    g = apply(g, m); out.push({ move: m, events: g.events.map((e) => e.t) });
  }
  return out;
}

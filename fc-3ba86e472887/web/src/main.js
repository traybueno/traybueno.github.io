/**
 * Field + Chain in the browser. The engine plays the game; this page draws what `viewFor` gives the player's seat, offers the moves `legalMoves` lists
 * (by dragging or tapping cards, and a few buttons) and sends the chosen one to `apply`. Nothing here decides anything about the rules.
 *
 * You play seat 0 against a bot at seat 1 (src/bot.js; pick Squire, Knight or Warlock on the start screen). `?vs=hotseat` plays two humans on one screen
 * instead, with a cover between turns. `?vs=bots&bot0=squire|knight|warlock&bot1=...` (or Developer tools › Watch two bots on the title screen, which also picks the game mode) lets two bots play each other
 * while you watch from seat 0 (`?mode=` names the mode, `?seat=1` flips the view); `?learn` opens Learn to play (tutorial.js; `?learn=warlock` the Warlock lesson, otherwise the lesson of `?mode=`); `?vs=anim` is the animation board (made-up positions and a menu of effects to replay, see animboard.js); the Bot vs Bot game's compact log is `fcLog()` in the console. Dev aids: ?bot=squire|knight|warlock skips the start screen, ?seed=N picks the deal, ?plies=K plays K random
 * legal moves first (a mid-game position to try things on), ?seat=0|1 fixes who is looking, key N deals a new game.
 */
import { newGame as dealGame, legalMoves, apply, viewFor, CARDS, MODES, DEFAULT_MODE, modeOf, referenceFor, caster, isWarlockMode, isV2Mode, isSlimMode, isPrepareAct, isOneMove, isExposureMode, isFirstLight, isWarlockBase, actors, releaseCost, releaseExposes, recoverAction, heartThreats, locate, cardName, turnActions } from '../../src/index.js?v=47f5dd9';
import { loadArt } from './assets.js?v=47f5dd9';
import { Scene } from './scene.js?v=47f5dd9';
import { Input } from './input.js?v=47f5dd9';
import { createSound } from './sound.js?v=47f5dd9';
import { createMusic } from './music.js?v=47f5dd9';
import { createUI } from './ui.js?v=47f5dd9';
import { PROFILES, BOT_VERSION } from './bot.js?v=47f5dd9';
import { createBots } from './botclient.js?v=47f5dd9';
import { MatchLog, turnGuard } from './match.js?v=47f5dd9';
import { saveGame, savedGames, clearGames, gameFileName } from './gamelog.js?v=47f5dd9';
import { SCENARIOS, build, stepMove } from './animboard.js?v=47f5dd9';
import { STORY, EXPOSURE_STORY, LESSONS, Tutor, buildLesson } from './tutorial.js?v=47f5dd9';
import { createGuide } from './guide.js?v=47f5dd9';

const params = new URLSearchParams(location.search);
const hotseat = params.get('vs') === 'hotseat', watch = params.get('vs') === 'bots', anim = params.get('vs') === 'anim';
const botIds = [0, 1].map((i) => (PROFILES[params.get(`bot${i}`)] ? params.get(`bot${i}`) : 'knight'));
const HUMAN = 0, BOT = 1;
let seed = params.has('seed') ? Number(params.get('seed')) : (Date.now() >>> 0) % 1000003;
const plies = Number(params.get('plies') ?? 0), fixedSeat = params.has('seat') ? Number(params.get('seat')) : null;
const remembered = (() => { try { return localStorage.getItem('fc-bot'); } catch { return null; } })();
let profileId = PROFILES[params.get('bot')] ? params.get('bot') : PROFILES[remembered] ? remembered : 'knight';
// The game mode (engine `MODES`): the original game unless another was picked on the title screen (remembered) or named in the address (`?mode=warlock`).
// Only the modes not `archived` are offered (10 Dec 2026: Original and Warlock); an archived one, named or remembered, falls back to the original game.
const OFFERED = Object.fromEntries(Object.entries(MODES).filter(([, m]) => !m.archived));
const rememberedMode = (() => { try { return localStorage.getItem('fc-mode'); } catch { return null; } })();
let mode = OFFERED[params.get('mode')] ? params.get('mode') : OFFERED[rememberedMode] ? rememberedMode : DEFAULT_MODE;
/** A new game in the chosen mode. */
const newGame = (s) => dealGame(s, { mode });

/** A position to try things on: the engine's own legal moves, picked by a small seeded generator, until `n` moves are made and a normal turn is on. */
function dealt(seed, n) {
  let g = newGame(seed), x = (seed * 2654435761) >>> 0, played = 0;
  const rnd = () => { x = (Math.imul(x ^ (x >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return x / 4294967296; };
  while (g.phase !== 'over' && (played < n || g.phase !== 'play') && played < 400) {
    const all = legalMoves(g), ms = all.filter((m) => m.type !== 'end' || rnd() < 0.15), pick = ms.length ? ms : all;
    g = apply(g, pick[Math.floor(rnd() * pick.length)]); played++;
  }
  return g;
}

try {
  const scene = new Scene(document.getElementById('table'));
  const art = await loadArt(scene.renderer);
  scene.setArt(art);
  scene.sound = createSound();                                             // the card, deck and button sounds (sound.js); the motion plan and the pointer play them
  // Every button on the page (start screen, End Turn and the rest, the corner switches) gives a faint sound as the pointer comes onto it, and another when pressed.
  addEventListener('pointerover', (e) => { const b = e.target.closest?.('button'); if (b && !b.disabled && !b.contains(e.relatedTarget)) scene.sound.play('hover', { gain: 0.8 }); });
  addEventListener('click', (e) => { if (e.target.closest?.('button')) scene.sound.play('click'); }, { capture: true });
  const music = createMusic();                                             // the music (music.js): the start screen's track, then a game's; its own On/Off beside the effects

  let guard = null;                                                         // Bot vs Bot: stops a match that is going nowhere (match.js)
  let tutor = null;                                                         // Learn to play (tutorial.js): the story being played, if any
  let lessonMode = null;                                                    // the mode of the lesson being played (Original or Warlock): Start over and Play the Squire keep it
  let game, viewer, bots = null, log = null, rec = null, recId = null, recTitle = '', recAt = 0, gather = null, gatherHeld = null, botTimer = null, autoTimer = null, gatherTimer = null, botMoves = 0, overTimer = null, note = '', noteTimer = null, paused = false;
  const SPEEDS = { normal: 1, fast: 0.55, off: 0 };
  let speed = (() => { try { return SPEEDS[localStorage.getItem('fc-speed')] !== undefined ? localStorage.getItem('fc-speed') : 'normal'; } catch { return 'normal'; } })();
  scene.fx.speed = SPEEDS[speed];
  const ui = createUI({
    faceOf: (key) => art.faces[key].image,
    onButton: (name) => { if (!input.enabled || paused) return; const m = input.buttons[name]; if (m) offer(m); },
    onCoverDone: () => { input.enabled = true; if (coverNote) { scene.say(coverNote); coverNote = ''; } },
    onMenu: () => openMenu(),
  });
  /** The settings panel's rows (the same on the title and in the pause menu). */
  const onOff = [[true, 'On'], [false, 'Off']];
  const SETTINGS = [
    { label: 'Motion', options: [['normal', 'Normal'], ['fast', 'Fast'], ['off', 'Off']], get: () => speed,
      set: (v) => { speed = v; scene.fx.speed = SPEEDS[speed]; try { localStorage.setItem('fc-speed', speed); } catch { /* storage may be unavailable */ } } },
    { label: 'Effects', options: onOff, get: () => scene.sound.on, set: (v) => { scene.sound.on = v; } },
    { label: 'Music', options: onOff, get: () => music.on, set: (v) => { music.on = v; } },
  ];
  /** The table shows the mode of the game on it: its card faces and its reference card. Learn to play selects the Original or Chain Exposure lesson. */
  let shownMode = DEFAULT_MODE;
  const showMode = (m) => { if (m === shownMode) return; shownMode = m; art.use(m); ui.setMode(referenceFor(m)); scene.clear(); };
  const input = new Input(scene, {
    onMove: (m, carried) => offer(m, carried),
    onGather: (ids, held = null) => {
      if (JSON.stringify([ids, held]) === JSON.stringify([gather, gatherHeld])) return;
      gather = ids; gatherHeld = ids ? held : null;
      // A Kiss that reaches the head of a Chain is picked up at once; laying its cards out redraws the table, which would finish the move still playing (a Fireball's blow)
      // in a single frame. So the row waits until the motion is over (a move, or Space, flushes it as before).
      clearTimeout(gatherTimer);
      const show = () => scene.show(viewFor(game, viewer), viewer, { gather, held: gatherHeld });
      const wait = () => { if (scene.fx.busy) gatherTimer = setTimeout(wait, 40); else show(); };
      if (scene.fx.busy && ids) wait(); else show();
    },
    onChange: () => { buttons(); hint(); },
    onPreview: (key, right) => ui.preview(key, right),
  });
  const guide = createGuide(scene, input);                                  // Learn to play: the mouse that shows each move (guide.js)
  const botsTurn = () => !anim && !hotseat && game.phase !== 'over' && !tutor?.done(game) && !tutor?.telling(game) && (watch || game.turn === BOT);       // a finished lesson stops the opponent too
  const botName = (seat) => `${PROFILES[botIds[seat]].name} (Bot ${seat + 1})`;
  const name = () => (watch ? botName(game.turn) : 'Opponent');

  /** One line saying what just happened (the motion alone can leave it unclear), shown for a few seconds. */
  scene.say = (text) => { note = text; hint(); clearTimeout(noteTimer); noteTimer = setTimeout(() => { note = ''; hint(); }, 4200); };
  /**
   * Warlock V2 (5 Dec 2026, studies/2026-12-05-playtest-notes/PLAYTEST.md fix A), on your own turn: when you could release now, what that surely costs your own side (the
   * engine's `releaseCost`); otherwise, when your spent Heart is open to a blow on their next turn, "check" (the engine's `heartThreats`). Words only, no numbers.
   */
  function v2Warning() {
    if (!isV2Mode(modeOf(game)) || game.phase !== 'play' || game.turn !== viewer || botsTurn() || tutor) return '';
    const names = (ids) => { const n = ids.map((id) => cardName(game, locate(game, id).card.key)); return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0]; };
    if (legalMoves(game).some((m) => m.type === 'release')) {
      const { hits } = releaseCost(game, viewer), dead = [...new Set(hits.filter((h) => h.defeats).map((h) => h.id))], hurt = [...new Set(hits.filter((h) => !h.defeats && !dead.includes(h.id)).map((h) => h.id))];
      if (hits.length) return `If you ${slim() ? 'cast now' : 'release'}: your Behind You ${[dead.length && `defeats your ${names(dead)}`, hurt.length && `spends your ${names(hurt)}`].filter(Boolean).join(', and ')}.`;
    }
    const threats = heartThreats(game, viewer);
    if (!threats.length) return '';
    const how = threats.some((t) => t.how === 'fireball') ? `their ${slim() ? 'prepared' : 'wound'} Fireball` : threats.some((t) => t.how === 'attack') ? 'an attack' : 'their Shadow Step';
    return `Check: your spent Heart is open, and ${how} can finish it next turn.`;
  }
  /**
   * Chain Exposure (15 Dec 2026), on your own turn: when you could cast a full Chain now, that finishing it exposes their Heart and ends your turn; otherwise, when
   * their Chain is full, that casting it would expose yours (it is public). Both from the engine's `releaseExposes`. Words only, no numbers.
   */
  function exposureWarning() {
    if (!exposure() || game.phase !== 'play' || game.turn !== viewer || botsTurn() || tutor) return '';
    if (releaseExposes(game, viewer) && legalMoves(game).some((m) => m.type === 'release')) return 'Your Chain is full: cast it to the end and their Heart is exposed for good, and your turn ends.';
    if (releaseExposes(game, 1 - viewer)) return 'Their Chain is full: if they cast it to the end, your Heart is exposed for good.';
    return '';
  }
  const slim = () => !!game && isSlimMode(modeOf(game));
  /** Chain Exposure (15 Dec 2026): the experimental mode where a full release exposes the enemy Heart. */
  const exposure = () => !!game && isExposureMode(modeOf(game));
  /** Hotseat: what the player behind the cover is told once they lift it (their Heart was exposed on the turn they did not see). */
  let coverNote = '';
  /** The action buttons as the input has them (Warlock and Warlock-Slim: Release reads Cast, as the Warlock card prints it since 10 Dec 2026). */
  const buttons = () => ui.buttons(input.buttons, slim() || (game && isWarlockBase(modeOf(game))) ? { release: 'Cast', ...(exposure() && recoverAction(game) === 'chain' ? { recover: 'Recover · Magic' } : {}) } : game && isPrepareAct(modeOf(game)) ? { recover: 'Rest' } : game && isOneMove(game) ? { release: 'Cast', recover: 'Rest', end: 'Pass' } : {});      // One Move: Rest, Cast, and Pass when nothing else is left
  /** Warlock-Slim: the spell being cast now, said with an Encore's repeat when it is one, or '' outside a casting. */
  function casting() {
    const head = game.phase === 'chain' || (game.phase === 'bonus' && game.bonus.back === 'chain') ? game.players[game.turn].chain[0] : null;
    if (!head) return '';
    const again = head.key === 'encore' ? game.castList?.[game.echo ?? 0] : null;
    return again ? `${cardName(game, again)}, repeated by Encore` : cardName(game, head.key);
  }
  /** First Light turn permissions and current resolution; archived modes keep their existing status displays. */
  function turnStatus() {
    const status = turnActions(game);
    if (status) {
      const { battle, magic, casting: spell, followUp } = status;
      const label = (state, choices) => state === 'used' ? '✓ Used' : state === 'paused' ? 'Unused · after this attack' : `○ Unused · ${choices}`;
      return ui.turn([
        [MODES[modeOf(game)].name, `${status.seat === viewer ? 'Your turn' : 'Opponent’s turn'} · ${status.turn}`],
        ['Battle', label(battle, 'Deploy / attack / recover'), battle === 'used'],
        ['Magic', label(magic, 'Prepare / cast'), magic === 'used'],
        ...(spell ? [['Casting', spell.encore ? spell.repeat ? `Encore → ${cardName(game, spell.key)} (${spell.repeat}/${spell.total})` : 'Encore · nothing to repeat' : `${['I', 'II', 'III'][spell.slot]} · ${cardName(game, spell.key)}`]] : []),
        ...(followUp ? [['Second attack', `${cardName(game, locate(game, followUp.cardId).card.key)} · attack again or Skip`]] : []),
      ], { detailed: true });
    }
    if (exposure() && game.phase !== 'over') return ui.turn(game.turn !== viewer ? null : [
      ['Battle', game.used.field ? 'Used' : 'Deploy or attack', game.used.field],
      ['Magic', game.used.chain ? 'Used' : recoverAction(game) === 'chain' ? 'Prepare, cast or recover' : 'Prepare or cast', game.used.chain],
    ]);
    if (!slim() || game.phase === 'over') return ui.turn(null);
    const can = actors(game).map((id) => cardName(game, locate(game, id).card.key)), now = casting();
    ui.turn([
      ['Prepare', game.used.prep ? 'Used' : 'Unused', game.used.prep],
      ['Can act', can.join(', ') || 'No creature', !can.length],
      ...(now ? [['Casting', now]] : []),
    ]);
  }
  /** One line of guidance, only when the situation is not obvious. */
  function hint() {
    let text = input.hintText;
    if (anim) text = note;                                                    // the animation board has no guidance, only the lines the motion itself says
    else if (tutor && game.phase !== 'over') text = (!botsTurn() && (input.choice || input.gathered) && text) || tutor.text(game) || note;      // the story's line wins (it already says what happened); only the second part of a two-part choice (the card to take, the card to guard), or a Witch's Kiss held up over its cards, says its own short line, so the long one doesn't cover the cards
    else if (note) text = note;                                               // a line about what just happened wins over guidance for a moment
    else if (botsTurn()) text = `${name()}’s turn`;
    else if (!text && isOneMove(game)) text = oneMoveHint();
    else if (!text && game.phase === 'chain' && !input.sel) { const head = game.players[game.turn].chain[0], next = game.castList?.[game.echo ?? 0], again = head?.key === 'encore' && next ? { ...head, key: next } : null;      // an Encore casts every spell before it again, one at a time (Warlock mode, round 4)
      if (slim()) { text = slimCasting(head, again); }
      else {
      const say = (c) => (c.key === 'shadow' ? 'Shadow Step: drag one of your attackers onto what it attacks, or Skip.' : c.key === 'summoned' ? 'Summoned Knight: drag it onto what it attacks, or onto your side to enter without attacking, or Skip.' : c.key === 'behind' ? 'Behind You hits every unguarded creature, yours too.' : `${cardName(game, c.key)} is up.`);
      text = head ? (again ? `Encore casts ${cardName(game, again.key)} again. ${again.key === 'shadow' || again.key === 'behind' ? say(again) : ''}`.trim() : head.key === 'encore' ? topEncore() : head.key === 'finders' && !legalMoves(game).some((m) => m.type === 'finders') ? 'Finders Keepers only takes when it is third: Skip.' : say(head)) : ''; } }
    else if (!text && (text = v2Warning() || exposureWarning())) { /* Warlock V2: the release preview, or check; Chain Exposure: a full Chain */ }
    else if (!text && isWarlockMode(modeOf(game)) && game.phase === 'play' && game.turn === viewer && !game.used.chain && !game.used.act && game.players[viewer].chain.length && !caster(game, viewer)) text = slim() ? slimNoCaster() : game.players[viewer].field.some((c) => c.key === 'warlock') ? (recoverAction(game) === 'chain' ? 'Your Warlock is spent. Recover uses Magic: ready it now to cast on a later turn.' : `Your Warlock is spent: ${isPrepareAct(modeOf(game)) ? 'Rest' : 'Recover'} readies it, then it can ${isWarlockBase(modeOf(game)) ? 'cast your spells' : 'release your Chain'}.`) : `Deploy your Warlock to ${modeOf(game) === 'warlock' || isFirstLight(modeOf(game)) ? 'cast your spells' : 'release your Chain'}.`;
    else if (!text && game.phase === 'bonus') text = 'Attack again, or Skip.';
    if (text && !note && !tutor && !anim && !botsTurn() && game.phase === 'chain' && game.turn === viewer && releaseExposes(game, viewer)) text = `${text} Full Chain: when it finishes, their Heart is exposed and your turn ends.`;      // Chain Exposure (the engine's query, true all through a release that began full)
    ui.hint(text, { prompt: !!note || !!tutor || (!anim && !botsTurn()) });              // what just happened, and what to tap next, stand out in the middle of the table; "Opponent's turn" stays in the corner
  }
  /** One Move: what the spell being cast asks for (every spell is cast; Encore casts the one above it again), a Knight pair on offer, or why the Chain can't be cast. */
  function oneMoveHint() {
    if (game.phase === 'over' || game.turn !== viewer || input.sel) return '';
    if (game.phase === 'bonus') return 'Another ready Knight may attack alongside: drag it onto what it hits, or Skip.';
    if (game.phase === 'chain') {
      const head = game.players[viewer].chain[0], key = head?.key === 'encore' ? game.lastCast : head?.key;
      if (!head) return '';
      const lead = head.key === 'encore' ? `Encore casts ${cardName(game, key)} again` : `Casting ${cardName(game, key)}`;
      const how = key === 'shadow' ? 'drag one of your attackers onto what it attacks' : key === 'behind' ? 'it hits every unguarded creature, yours too' : key === 'summoned' ? 'drag it onto your side' : 'drag it onto its target';
      return `${lead}: ${how}.`;
    }
    const me = game.players[viewer];
    if (me.chain.length && !caster(game, viewer)) return me.field.some((c) => c.key === 'warlock') ? 'Your Warlock is spent: Rest readies it, then it can cast your Chain.' : 'Play your Warlock to cast your Chain.';
    return '';
  }
  /** Warlock-Slim: what the spell being cast asks for. Skip is always there, and ready creatures may act first. */
  /** Warlock V2: an Encore at the top of the Chain repeats this turn's last Field attack (the engine offers it as a Shadow Step move with that attacker). */
  function topEncore() {
    const m = legalMoves(game).find((x) => x.type === 'shadow');
    if (m) return `Encore: your ${cardName(game, locate(game, m.attackerId).card.key)} attacks again, free. Drag it onto what it attacks, or Skip.`;
    return isV2Mode(modeOf(game)) ? 'Encore repeats your last Field attack this turn. There was none (or that creature is gone): Skip.' : 'Encore has nothing before it to cast: Skip.';
  }
  function slimCasting(head, again) {
    if (!head) return '';
    const moves = legalMoves(game), c = again ?? head, name = cardName(game, c.key), lead = again ? `Encore casts ${name} again` : `Casting ${name}`;
    const spells = moves.some((m) => !['attack', 'deploy', 'recover', 'reguard', 'skip'].includes(m.type));
    if (!spells) return `${lead}: it has nothing to do now. Act first, or Skip.`;
    if (head.key === 'encore' && !again) return topEncore();
    const how = c.key === 'shadow' ? 'drag one of your attackers onto what it attacks' : c.key === 'summoned' ? 'drag it onto what it attacks, or onto your side' : c.key === 'behind' ? 'press Behind You to hit every unguarded creature, yours too' : again ? 'drag the Encore onto its target' : 'drag it onto its target';
    return `${lead}: ${how}, or Skip.`;
  }
  /** Warlock-Slim: spells are prepared and no Warlock can cast them now. */
  function slimNoCaster() {
    const moves = legalMoves(game), mine = game.players[viewer];
    if (mine.field.some((c) => c.key === 'warlock')) return moves.some((m) => m.type === 'recover') ? 'Your Warlock is spent: Recover readies it to cast your prepared spells.' : '';
    return moves.some((m) => m.type === 'deploy' && locate(game, m.cardId)?.card.key === 'warlock') ? 'Deploy your Warlock to cast your prepared spells.' : '';
  }
  /** Show the game as it is now. `animate` plays the motion of the move that led here (its events); otherwise cards are simply put in place. */
  function sync({ snap = false, animate = false } = {}) {
    showMode(modeOf(game));
    const view = viewFor(game, viewer), all = anim || game.phase === 'over' || botsTurn() || game.turn !== viewer ? [] : legalMoves(game), moves = tutor ? tutor.allowed(game, all) : all;      // the story offers only the moves it teaches
    if (tutor) ui.lesson(tutor.banner(game));
    ui.cont(tutor?.telling(game) && !paused ? () => { tutor.next(game); sync(); } : null);      // Learn to play: a line to read waits for Continue (the opponent waits too)
    scene.show(view, viewer, { snap, gather, held: gatherHeld, events: animate ? view.events : null }); input.setContext({ view, moves, seat: viewer, actors: moves.length && slim() ? actors(game) : [] });
    buttons(); turnStatus(); hint();
    if (!animate && isV2Mode(modeOf(game)) && game.phase !== 'over' && !botsTurn() && heartThreats(game, viewer).length) scene.flash(game.players[viewer].hearts[0].id);      // Warlock V2: check, as a glow on your Heart
    guide.set(!!tutor && !paused && (moves.length > 0 || tutor.telling(game)));      // Learn to play's demonstration mouse (off by accident from 5 Dec to 18 Dec 2026: this call had slipped into the comment above)
    document.title = anim ? 'Field + Chain · Animation board' : `Field + Chain · ${watch ? `Bot ${game.turn + 1}` : botsTurn() ? 'Opponent' : 'Your'} turn`;
    window.fc = { game, viewer, view, scene, input };
    clearTimeout(botTimer); clearTimeout(autoTimer);
    // Legacy modes auto-cast Behind You. Chain Exposure and Slim leave the cast/skip timing to the player.
    const behind = !anim && !slim() && !exposure() && !botsTurn() && game.phase === 'chain' && moves.find((m) => m.type === 'behind');
    if (behind) autoTimer = setTimeout(() => { if (!paused && game.phase === 'chain' && !botsTurn()) { const m = legalMoves(game).find((x) => x.type === 'behind'); if (m) play(m); } }, 850 * Math.max(0.4, scene.fx.k) + scene.fx.remaining * 1000);
    // A beat before the bot acts, after the last move has finished playing, so each move can be followed.
    if (botsTurn()) botTimer = setTimeout(botMove, (botMoves++ ? 380 : 650) * Math.max(0.4, scene.fx.k) + scene.fx.remaining * 1000 + (tutor ? 1400 : 0));       // in Learn to play, a longer beat so "The opponent's turn" can be read
  }
  /** The bot thinks off the page's thread (botclient.js), so the table keeps moving; its move is played only if the position it was asked about still stands. */
  async function botMove() {
    if (paused || !botsTurn() || !bots) return;
    const asked = game, from = bots;
    const live = () => bots === from && game === asked && !paused && botsTurn();
    try { const move = await from.move(asked); if (live()) play(move); } catch (e) { console.error(e); if (watch && live()) endWatch(`Stopped: ${botName(game.turn)} failed`); }
  }
  /** Put a new game's opponents in place of the last one's (its thread, and anything it was thinking about, is dropped). */
  const seatBots = (next) => { bots?.stop?.(); bots = next; };
  /** Bot vs Bot is over (won, or stopped with no winner): finish the log, keep it in the history and show the result. */
  function endWatch(text) {
    clearTimeout(botTimer); paused = true;
    log.finish(game); remember();
    overTimer = setTimeout(() => ui.watchOver(text, log.text(), logFile(), { onHistory: showHistory, onNew: chooseWatch, onTitle: toTitle }), 900 * scene.fx.k + 200);
  }
  /**
   * A move of yours (A1, 10 Dec 2026). A move made while the last one is still playing waits for it to finish, then plays, so nothing is cut short: your next drag
   * during a Chain no longer ends the spell before it in a single frame. A dragged card stays where it was let go meanwhile. The bot and Behind You already wait
   * like this; Space still skips what is playing (and the move then goes at once). `then` runs once the move is made (the animation board's quick player).
   */
  let heldMove = null;
  function offer(m, carried = null, then = null) {
    if (heldMove) return;                                    // one move waits at a time: another drop meanwhile is ignored
    if (!scene.fx.busy) { play(m); then?.(); return; }
    const g = game, was = input.enabled; heldMove = m; input.enabled = false;
    if (carried) scene.drag = carried;
    const wait = () => {
      if (game !== g) { heldMove = null; return; }           // a new game (or board) was set out meanwhile: the move is dropped
      if (scene.fx.busy || paused) { setTimeout(wait, 40); return; }
      heldMove = null; if (scene.drag?.id === carried?.id) scene.drag = null; input.enabled = was; play(m); then?.();
    };
    setTimeout(wait, 40);
  }
  /** Run `fn` once nothing is playing: a redraw of the table finishes the motion in one frame, so one that only restarts timers waits (A2). */
  const whenStill = (fn) => { const w = () => (scene.fx.busy ? setTimeout(w, 40) : fn()); w(); };
  function play(move) {
    const before = game.turn, was = game;
    game = apply(game, move);
    if (log) { log.move(was, move, game); guard.moved(game); }
    if (rec) { rec.move(was, move, game); if (game.phase === 'over') rec.finish(game); keepRecord(); }
    if (game.turn !== before) botMoves = 0;
    if (tutor) { tutor.played(was, move, game); if (tutor.done(game)) { storyComplete(); return; } }
    if (game.phase === 'over') {
      sync({ animate: true }); if (watch) { endWatch(game.winner === null ? 'No winner: both passed' : `${botName(game.winner)} wins`); return; }
      const text = game.winner === null ? 'No winner: both passed' : hotseat ? `Player ${game.winner + 1} wins` : game.winner === HUMAN ? 'You win' : 'You lose';      // One Move: two passes in a row end the game with no winner
      overTimer = setTimeout(() => ui.won(text, { onAgain: () => { seed += 1; start(); }, onTitle: toTitle, log: rec?.partial() ?? null, file: recId && gameFileName(recId) }), 900 * scene.fx.k + 200); return;     // a moment for the last blow to be seen
    }
    if (hotseat && game.turn !== before && fixedSeat === null && game.events.some((e) => e.t === 'expose')) {      // Chain Exposure: the exposure is seen from the side that made it (the other hand stays hidden), then the cover comes down
      input.enabled = false; sync({ animate: true });
      const g = game, cover = () => { if (game !== g) return; viewer = game.turn; coverNote = 'Their full Chain exposed your Heart for good. The next hit on it defeats it.'; ui.cover(viewer); sync({ snap: true }); };
      whenStill(() => setTimeout(cover, 1400 * Math.max(0.4, scene.fx.k)));      // a beat to read the line before the cover comes down
      return;
    }
    if (hotseat && game.turn !== before && fixedSeat === null) { viewer = game.turn; input.enabled = false; ui.cover(viewer); sync({ snap: true }); return; }
    sync({ animate: true });
    if (watch && game.turnNumber !== was.turnNumber) { const stop = guard.turn(game); if (stop) endWatch(`No winner: ${stop.reason === 'turn-limit' ? 'the match ran too long' : 'the match stalled'}`); }
  }
  function start() {
    tutor = null; lessonMode = null; ui.lesson(null); ui.cont(null); guide.set(false);
    clearTimeout(botTimer); clearTimeout(autoTimer); clearTimeout(overTimer); clearTimeout(noteTimer); note = ''; coverNote = ''; botMoves = 0; gather = gatherHeld = null; music.game(); scene.sound.play('shuffle');
    game = plies ? dealt(seed, plies) : newGame(seed);
    // `?try=<scenario id>` (an animation-board position, animboard.js) is played by hand instead of replayed; a Chain scenario starts with the Chain released.
    const tried = SCENARIOS.find((x) => x.id === params.get('try'));
    if (tried) { game = build(tried); const first = stepMove(game, tried.steps[0]); if (first?.type === 'release') game = apply(game, first); }
    viewer = fixedSeat ?? (hotseat ? game.turn : HUMAN);
    seatBots(createBots(watch ? botIds.map((profileId, seat) => ({ profileId, seat, seed: seed * 2 + seat })) : [null, { profileId, seat: BOT, seed }]));
    log = watch ? new MatchLog(`seed=${seed} p0=${botIds[0]} p1=${botIds[1]} mode=${mode} ${BOT_VERSION}`) : null;
    guard = watch ? turnGuard() : null; guard?.turn(game);
    startRecord();
    ui.clearWin(); ui.closePanels(); ui.menuButton(true); paused = false; input.enabled = true;
    if (plies || tried) sync({ snap: true }); else { scene.clear(); sync({ animate: true }); }       // a new game is dealt: the opening hands are drawn
    if (hotseat && fixedSeat === null) { input.enabled = false; ui.cover(viewer); }
  }
  /** The lesson for a game mode: the Original's or the Warlock's (tutorial.js `LESSONS`); the archived Chain Exposure keeps its own; any other mode, the Original's. */
  const lessonFor = (m) => LESSONS[m] ?? (isExposureMode(m) ? EXPOSURE_STORY : isFirstLight(m) ? LESSONS.warlock : STORY);      // (First Light, experimental: the Warlock lesson; its two changes are on its reference card)
  /** Learn to play: one pretend game against a rival (tutorial.js), in the mode picked (`m`; the last lesson's on Start over). The rival plays the story's script; only the moves the story teaches are offered. */
  function startStory(m = lessonMode ?? mode) {
    clearTimeout(botTimer); clearTimeout(autoTimer); clearTimeout(overTimer); clearTimeout(noteTimer); note = ''; botMoves = 0; gather = gatherHeld = null; music.game(); scene.sound.play('shuffle');
    lessonMode = m; const lesson = lessonFor(m); tutor = new Tutor(lesson); game = buildLesson(lesson); viewer = HUMAN; const foe = tutor.foe(); seatBots({ move: async (g) => foe.move(g) }); log = null; rec = null;
    ui.hideTitle(); ui.clearWin(); ui.closePanels(); ui.menuButton(true); paused = false; input.enabled = true;
    scene.fx.flush(); scene.clear(); sync({ animate: true });       // as a game is dealt: the opening hands are drawn (buildLesson gives the draw events)
  }
  /** The story is won: what it taught, and the way on (a real game against the Squire, or the title). */
  function storyComplete() {
    sync({ animate: true }); input.enabled = false; guide.set(false);
    overTimer = setTimeout(() => ui.lessonDone({
      title: 'You win', text: tutor.story.outro, next: 'Play the Squire', back: 'Title',
      onNext: () => { profileId = 'squire'; if (OFFERED[lessonMode]) { mode = lessonMode; try { localStorage.setItem('fc-mode', mode); } catch { /* storage may be unavailable */ } } start(); }, onBack: () => toTitle(),      // the real game is played in the mode just learned
    }), 1100 * scene.fx.k + 300);       // a moment for the last blow to be seen
  }
  /** The title screen: pick an opponent (nothing starts), then Start game deals. Settings and the developer tools open from its two small links. */
  function choose() {
    ui.clearWin(); ui.closePanels(); seed += 1; music.menu();
    ui.title({
      profiles: PROFILES, pick: profileId, settings: SETTINGS,
      onPick: (id) => { profileId = id; try { localStorage.setItem('fc-bot', id); } catch { /* storage may be unavailable */ } },
      modes: OFFERED, mode,
      onMode: (id) => { mode = id; try { localStorage.setItem('fc-mode', id); } catch { /* storage may be unavailable */ } game = newGame(seed); sync({ snap: true }); },      // the table behind the title is dealt again in that mode
      onLeave: () => music.hush(0.9),                                        // Start game pressed: the menu track falls away into the dark beat
      onStart: (id) => { profileId = id; start(); },
      onLearn: (m) => startStory(m ?? mode),
      lessons: Object.keys(LESSONS).filter((m) => OFFERED[m]).map((m) => [m, MODES[m].name, m === 'original' ? 'The first game: a Field action and a Chain action each turn.' : 'Your Chain Warlock casts your spells: Battle and Magic each turn.']),      // Learn to play asks which game first
      dev: [
        ['Watch two bots', () => { location.search = '?vs=bots'; }, 'Any game mode, a bot for each side'],
        ['Animation board', () => { location.search = '?vs=anim'; }, 'Replay every effect on a set board'],
        ['Sound lab', () => { location.href = './sounds.html'; }, 'Hear and pick the card sounds'],
        ['Two players, one screen', () => { location.search = '?vs=hotseat'; }, 'Pass the device between turns'],
      ],
    });
  }
  /** Back to the title from anywhere. The plain game goes back in place; the other modes live in the address, so they reload without it. */
  function toTitle() {
    if (anim || watch || hotseat || params.has('bot') || params.has('learn') || plies) { location.search = ''; return; }
    clearTimeout(botTimer); clearTimeout(autoTimer); clearTimeout(overTimer); clearTimeout(noteTimer); note = ''; paused = false;
    tutor = null; lessonMode = null; ui.lesson(null); ui.cont(null); guide.set(false); ui.clearWin(); seatBots(null);
    scene.fx.flush(); scene.clear(); input.enabled = true; gather = gatherHeld = null;
    game = newGame(seed); viewer = HUMAN; sync({ snap: true }); choose();
  }
  /** The pause menu (the corner Menu button or Esc): the bot and any automatic move wait, the table takes no input, until it closes. */
  function openMenu() {
    if (ui.panelOpen || ui.onTitle) return;
    paused = true; clearTimeout(botTimer); clearTimeout(autoTimer); input.cancel(); guide.set(false); ui.cont(null);
    const wasEnabled = input.enabled; input.enabled = false; ui.preview(null);
    const items = [];
    if (anim) items.push(['Leave to title', toTitle]);
    else {
      if (tutor) items.push(['Start over', () => { ui.closePanels(); startStory(); }, 'Learn to play from the beginning']);
      else if (watch) items.push(['Next deal', () => { ui.closePanels(); seed += 1; startWatch(); }, 'Same bots and mode'], ['New match', () => { ui.closePanels(); chooseWatch(); }, 'Change the bots or mode'], ['History', () => { ui.closeMenu(); showHistory(); }]);
      else items.push(['New deal', () => { ui.closePanels(); seed += 1; start(); }, 'Same opponent']);
      if (!watch) items.push(['Game log', () => { ui.closeMenu(); showGames(); }, 'Every move of your games, kept here']);
      items.push(['Leave to title', () => (game.phase === 'over' ? toTitle() : ui.confirm('Leave this game?', 'Leave', 'Stay', toTitle))]);
    }
    ui.menu(items, SETTINGS, () => { paused = false; input.enabled = wasEnabled; if (!anim) whenStill(() => { if (!paused) sync(); }); });       // sync puts the bot's (or Behind You's) next move back on its timer
  }
  // Your own games (a game against a bot, or two people on one screen): every move is written down as it is made, in the same notation as the Bot vs Bot
  // logs (match.js), with your own hand listed (gamelog.js keeps them in this browser, and in web/game-logs/ when run from `npm start`). Not kept: Learn to
  // play, the animation board, and a game started from a saved position (`?plies`, `?try`).
  /** A new game is being recorded: its own id (day, time, seed, opponent) and the first line. */
  function startRecord() {
    rec = null;
    if (watch || anim || plies || params.has('try') || tutor) return;
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    const opp = hotseat ? 'two-players' : profileId;
    recId = `game-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-s${seed}-${opp}`;
    recAt = Date.now();
    recTitle = hotseat ? 'Two players, one screen' : `You vs ${PROFILES[profileId].name}`;
    rec = new MatchLog(`seed=${seed} p0=${hotseat ? 'player1' : 'you'} p1=${hotseat ? 'player2' : profileId} mode=${mode}`, { hands: hotseat ? [0, 1] : [0] });
    keepRecord();
  }
  /** Save the record as it stands (after each move, and at the end). Over: the result is written in too. */
  function keepRecord() {
    if (!rec) return;
    const over = game.phase === 'over';
    const result = !over ? 'unfinished' : hotseat ? `Player ${game.winner + 1} won` : game.winner === HUMAN ? 'You won' : `${PROFILES[profileId].name} won`;
    saveGame({ id: recId, at: recAt, title: recTitle, seed, mode, over, winner: game.winner, turns: game.turnNumber, result, log: rec.partial() });
  }
  /** The Game log panel: your own games, newest first. */
  function showGames() {
    const entries = savedGames();
    ui.history(entries.map((e) => ({ title: e.title, sub: `${new Date(e.at).toLocaleString()} · seed ${e.seed} · ${e.result} · ${e.turns} turns`, log: e.log, file: gameFileName(e.id) })),
      { onClear: () => clearGames(), heading: 'Your games', empty: 'No games yet. Each move is written down as you play.' });
  }
  // Bot vs Bot history: every match played to its end (or stopped) keeps its log in this browser (newest first, the last 40).
  const HKEY = 'fc-history';
  const entries = () => { try { return JSON.parse(localStorage.getItem(HKEY)) || []; } catch { return []; } };
  const fileName = (e) => `fc-${e.mode ? `${e.mode}-` : ''}${e.bots[0]}-vs-${e.bots[1]}-seed${e.seed}.txt`;
  const logFile = () => fileName({ mode, bots: botIds, seed });
  function remember() {
    const e = { seed, mode, bots: [...botIds], winner: game.winner, turns: game.turnNumber, at: Date.now(), log: log.text() };
    try { localStorage.setItem(HKEY, JSON.stringify([e, ...entries()].slice(0, 40))); } catch { /* storage may be unavailable */ }
  }
  /** The past bot matches. A match in progress waits while the list is open. */
  function showHistory() {
    const running = !paused && !ui.onTitle;
    if (running) { paused = true; clearTimeout(botTimer); }
    const name = (id) => PROFILES[id]?.name ?? id;
    const list = entries().map((e) => ({
      title: `${name(e.bots[0])} vs ${name(e.bots[1])}`,
      sub: [new Date(e.at).toLocaleString(), MODES[e.mode]?.name, `seed ${e.seed}`, e.winner === null ? 'no winner' : `Bot ${e.winner + 1} wins`, `${e.turns} turns`].filter(Boolean).join(' · '),
      log: e.log, file: fileName(e),
    }));
    ui.history(list, { onClear: () => { try { localStorage.removeItem(HKEY); } catch { /* storage may be unavailable */ } }, onClose: () => { if (running) { paused = false; whenStill(() => { if (!paused) sync(); }); } } });
  }
  /** Bot vs Bot: pick the game mode and a bot for each seat, then watch. */
  function chooseWatch() {
    clearTimeout(botTimer); clearTimeout(overTimer); paused = true; ui.clearWin(); ui.closePanels(); seed += 1; music.menu();
    ui.chooseBots({
      profiles: PROFILES, modes: OFFERED, bots: botIds, mode, onHistory: showHistory, onBack: toTitle,
      onStart: (ids, chosen) => { botIds.splice(0, 2, ...ids); mode = chosen; startWatch(); },
    });
  }
  /** Start the match that is picked, and put it in the address so a reload (or a shared link) plays the same one. */
  function startWatch() {
    const q = new URLSearchParams(location.search);
    for (const [k, v] of [['vs', 'bots'], ['mode', mode], ['bot0', botIds[0]], ['bot1', botIds[1]], ['seed', seed]]) q.set(k, v);
    history.replaceState(null, '', `?${q}`);
    scene.fx.flush(); start();
  }
  /** The animation board: a made-up position (animboard.js), and a script of real moves that plays on it; then the board is set out again. */
  let animTimer = null, animRun = 0, animMenu = null;
  function animLoad(sc) { clearTimeout(animTimer); animRun++; scene.fx.flush(); scene.clear(); note = ''; game = build(sc); viewer = 0; sync({ snap: true }); }
  function animPlay(sc) {
    animLoad(sc); animMenu.active(sc.id);
    const run = animRun; let i = 0;
    const next = () => {
      if (run !== animRun) return;
      if (i >= sc.steps.length) { animTimer = setTimeout(() => { if (run === animRun) animLoad(sc); }, 1500 + scene.fx.remaining * 1000); return; }       // a moment to take the last of it in, then the board is set out again
      const m = stepMove(game, sc.steps[i++]);
      if (sc.pace === 'quick') { const on = () => { if (run === animRun) animTimer = setTimeout(next, 250); }; if (m) offer(m, null, on); else on(); return; }      // a quick player: each move 0.25 s after the last goes in, through the same wait as yours (A1)
      if (m) { game = apply(game, m); sync({ animate: true }); }
      animTimer = setTimeout(next, 400 + scene.fx.remaining * 1000 + 300);
    };
    animTimer = setTimeout(next, 450);
  }
  function startAnim() {
    input.enabled = false;
    const groups = [], by = new Map();
    for (const sc of SCENARIOS) { if (!by.has(sc.group)) { const g = { name: sc.group, items: [] }; by.set(sc.group, g); groups.push(g); } by.get(sc.group).items.push({ id: sc.id, name: sc.name }); }
    animMenu = ui.animBoard(groups, { onPick: (id) => animPlay(SCENARIOS.find((x) => x.id === id)), onBack: () => { location.search = ''; } });
    animLoad(SCENARIOS[0]); ui.menuButton(true);
  }
  window.fcLog = () => (log ? log.text() : '');       // dev: the compact log of a Bot vs Bot game so far
  window.fcPlay = (m) => play(m); window.fcMoves = () => legalMoves(game);       // dev: make a move, list the moves
  window.fcLoad = (g) => { clearTimeout(botTimer); clearTimeout(overTimer); game = g; gather = gatherHeld = null; viewer = fixedSeat ?? (hotseat ? g.turn : HUMAN); ui.clearWin(); sync({ snap: true }); };       // dev: show a given game state
  // Esc: back one panel; otherwise, during play, open the menu. A card picked up or a choice in progress is let go first (input.js), so this
  // listens in the capture phase to see that before input.js clears it.
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (ui.panelOpen) { ui.panelBack(); return; }
    if (!input.sel && !input.choice && !input.drag && !ui.onTitle && !ui.covered) openMenu();
  }, { capture: true });
  addEventListener('keydown', (e) => {
    if (ui.panelOpen || ui.onTitle) return;
    if ((e.key === 'n' || e.key === 'N') && !tutor) { seed += 1; if (watch) startWatch(); else start(); }
    if (e.key === ' ' && scene.fx.busy) { e.preventDefault(); scene.fx.flush(); scene.settle(0.6); }       // Space: skip what is playing
  });

  if (anim) startAnim();
  else if (watch && params.has('bot0') && params.has('bot1')) start(); else if (watch) { game = newGame(seed); viewer = fixedSeat ?? 0; sync({ snap: true }); chooseWatch(); }
  else if (params.has('learn')) { game = newGame(seed); startStory(LESSONS[params.get('learn')] ? params.get('learn') : mode); }      // `?learn=warlock` (or `?learn` with `?mode=`)
  else if (hotseat || params.has('bot') || plies) start(); else { game = newGame(seed); viewer = HUMAN; sync({ snap: true }); choose(); }
  // A game that starts straight from the address has no title or chooser to lift the black loading screen (index.html), so it is lifted here.
  if (!ui.onTitle) document.getElementById('boot')?.remove();
} catch (e) {
  document.body.append(Object.assign(document.createElement('pre'), { textContent: String(e.message || e), style: 'color:#ece2bd;padding:16px' }));
  throw e;
}

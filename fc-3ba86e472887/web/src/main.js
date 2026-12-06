/**
 * Field + Chain in the browser. The engine plays the game; this page draws what `viewFor` gives the player's seat, offers the moves `legalMoves` lists
 * (by dragging or tapping cards, and a few buttons) and sends the chosen one to `apply`. Nothing here decides anything about the rules.
 *
 * You play seat 0 against a bot at seat 1 (src/bot.js; pick Squire, Knight or Warlock on the start screen). `?vs=hotseat` plays two humans on one screen
 * instead, with a cover between turns. `?vs=bots&bot0=squire|knight|warlock&bot1=...` (or Developer tools › Watch two bots on the title screen) lets two bots play each other
 * while you watch from seat 0 (`?seat=1` flips the view); `?learn` opens Learn to play (tutorial.js); `?vs=anim` is the animation board (made-up positions and a menu of effects to replay, see animboard.js); the Bot vs Bot game's compact log is `fcLog()` in the console. Dev aids: ?bot=squire|knight|warlock skips the start screen, ?seed=N picks the deal, ?plies=K plays K random
 * legal moves first (a mid-game position to try things on), ?seat=0|1 fixes who is looking, key N deals a new game.
 */
import { newGame as dealGame, legalMoves, apply, viewFor, CARDS, MODES, DEFAULT_MODE, modeOf, referenceFor, caster, isWarlockMode, releaseCost, heartThreats, locate } from '../../src/index.js?v=2fb88f2';
import { loadArt } from './assets.js?v=2fb88f2';
import { Scene } from './scene.js?v=2fb88f2';
import { Input } from './input.js?v=2fb88f2';
import { createSound } from './sound.js?v=2fb88f2';
import { createMusic } from './music.js?v=2fb88f2';
import { createUI } from './ui.js?v=2fb88f2';
import { makeBot, PROFILES } from './bot.js?v=2fb88f2';
import { MatchLog } from './match.js?v=2fb88f2';
import { saveGame, savedGames, clearGames, gameFileName } from './gamelog.js?v=2fb88f2';
import { SCENARIOS, build, stepMove } from './animboard.js?v=2fb88f2';
import { STORY, Tutor, buildLesson } from './tutorial.js?v=2fb88f2';
import { createGuide } from './guide.js?v=2fb88f2';

const params = new URLSearchParams(location.search);
const hotseat = params.get('vs') === 'hotseat', watch = params.get('vs') === 'bots', anim = params.get('vs') === 'anim';
const botIds = [0, 1].map((i) => (PROFILES[params.get(`bot${i}`)] ? params.get(`bot${i}`) : 'knight'));
const HUMAN = 0, BOT = 1;
let seed = params.has('seed') ? Number(params.get('seed')) : (Date.now() >>> 0) % 1000003;
const plies = Number(params.get('plies') ?? 0), fixedSeat = params.has('seat') ? Number(params.get('seat')) : null;
const remembered = (() => { try { return localStorage.getItem('fc-bot'); } catch { return null; } })();
let profileId = PROFILES[params.get('bot')] ? params.get('bot') : PROFILES[remembered] ? remembered : 'knight';
// The game mode (engine `MODES`): the original game unless another was picked on the title screen (remembered) or named in the address (`?mode=simple-tokyo`).
const rememberedMode = (() => { try { return localStorage.getItem('fc-mode'); } catch { return null; } })();
let mode = MODES[params.get('mode')] ? params.get('mode') : MODES[rememberedMode] ? rememberedMode : DEFAULT_MODE;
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

  let tutor = null;                                                         // Learn to play (tutorial.js): the story being played, if any
  let game, viewer, bots = [], log = null, rec = null, recId = null, recTitle = '', recAt = 0, gather = null, gatherHeld = null, botTimer = null, autoTimer = null, botMoves = 0, overTimer = null, note = '', noteTimer = null, paused = false;
  const SPEEDS = { normal: 1, fast: 0.55, off: 0 };
  let speed = (() => { try { return SPEEDS[localStorage.getItem('fc-speed')] !== undefined ? localStorage.getItem('fc-speed') : 'normal'; } catch { return 'normal'; } })();
  scene.fx.speed = SPEEDS[speed];
  const ui = createUI({
    faceOf: (key) => art.faces[key].image,
    onButton: (name) => { const m = input.buttons[name]; if (m) play(m); },
    onCoverDone: () => { input.enabled = true; },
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
  /** The table shows the mode of the game on it: its card faces and its reference card. Learn to play is always the original game. */
  let shownMode = DEFAULT_MODE;
  const showMode = (m) => { if (m === shownMode) return; shownMode = m; art.use(m); ui.setMode(referenceFor(m)); scene.clear(); };
  const input = new Input(scene, {
    onMove: (m) => play(m),
    onGather: (ids, held = null) => { if (JSON.stringify([ids, held]) !== JSON.stringify([gather, gatherHeld])) { gather = ids; gatherHeld = ids ? held : null; scene.show(viewFor(game, viewer), viewer, { gather, held: gatherHeld }); } },
    onChange: () => hint(),
    onPreview: (key, right) => ui.preview(key, right),
  });
  const guide = createGuide(scene, input);                                  // Learn to play: the mouse that shows each move (guide.js)
  const botsTurn = () => !anim && !hotseat && game.phase !== 'over' && !tutor?.done(game) && !tutor?.telling(game) && (watch || game.turn === BOT);       // a finished lesson stops the opponent too
  const name = () => (watch ? PROFILES[botIds[game.turn]].name : 'Opponent');

  /** One line saying what just happened (the motion alone can leave it unclear), shown for a few seconds. */
  scene.say = (text) => { note = text; hint(); clearTimeout(noteTimer); noteTimer = setTimeout(() => { note = ''; hint(); }, 4200); };
  /**
   * Warlock V2 (5 Dec 2026, studies/2026-12-05-playtest-notes/PLAYTEST.md fix A), on your own turn: when you could release now, what that surely costs your own side (the
   * engine's `releaseCost`); otherwise, when your spent Heart is open to a blow on their next turn, "check" (the engine's `heartThreats`). Words only, no numbers.
   */
  function v2Warning() {
    if (modeOf(game) !== 'warlock2' || game.phase !== 'play' || game.turn !== viewer || botsTurn() || tutor) return '';
    const names = (ids) => { const n = ids.map((id) => CARDS[locate(game, id).card.key].name); return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0]; };
    if (legalMoves(game).some((m) => m.type === 'release')) {
      const { hits } = releaseCost(game, viewer), dead = [...new Set(hits.filter((h) => h.defeats).map((h) => h.id))], hurt = [...new Set(hits.filter((h) => !h.defeats && !dead.includes(h.id)).map((h) => h.id))];
      if (hits.length) return `If you release: your Behind You ${[dead.length && `defeats your ${names(dead)}`, hurt.length && `spends your ${names(hurt)}`].filter(Boolean).join(', and ')}.`;
    }
    const threats = heartThreats(game, viewer);
    if (!threats.length) return '';
    const how = threats.some((t) => t.how === 'fireball') ? 'their wound Fireball' : threats.some((t) => t.how === 'attack') ? 'an attack' : 'their Shadow Step';
    return `Check: your spent Heart is open, and ${how} can finish it next turn.`;
  }
  /** One line of guidance, only when the situation is not obvious. */
  function hint() {
    let text = input.hintText;
    if (anim) text = note;                                                    // the animation board has no guidance, only the lines the motion itself says
    else if (tutor && game.phase !== 'over') text = (!botsTurn() && input.choice && text) || tutor.text(game) || note;      // the story's line wins (it already says what happened); only the second part of a two-part choice (the card to take, the card to guard) says its own line
    else if (note) text = note;                                               // a line about what just happened wins over guidance for a moment
    else if (botsTurn()) text = `${name()}’s turn`;
    else if (!text && game.phase === 'chain' && !input.sel) { const head = game.players[game.turn].chain[0], next = game.castList?.[game.echo ?? 0], again = head?.key === 'encore' && next ? { ...head, key: next } : null;      // an Encore casts every spell before it again, one at a time (Warlock mode, round 4)
      const say = (c) => (c.key === 'shadow' ? 'Shadow Step: drag one of your attackers onto what it attacks, or Skip.' : c.key === 'summoned' ? 'Summoned Knight: drag it onto what it attacks, or onto your side to enter without attacking, or Skip.' : c.key === 'behind' ? 'Behind You hits every unguarded creature, yours too.' : `${CARDS[c.key].name} is up.`);
      text = head ? (again ? `Encore casts ${CARDS[again.key].name} again. ${again.key === 'shadow' || again.key === 'behind' ? say(again) : ''}`.trim() : head.key === 'encore' ? 'Encore has nothing before it to cast: Skip.' : head.key === 'finders' && !legalMoves(game).some((m) => m.type === 'finders') ? 'Finders Keepers only takes when it is third: Skip.' : say(head)) : ''; }
    else if (!text && (text = v2Warning())) { /* Warlock V2: the release preview, or check */ }
    else if (!text && isWarlockMode(modeOf(game)) && game.phase === 'play' && game.turn === viewer && !game.used.chain && game.players[viewer].chain.length && !caster(game, viewer)) text = game.players[viewer].field.some((c) => c.key === 'warlock') ? 'Your Warlock is spent: Recover readies it, then it can release your Chain.' : 'Deploy your Warlock to release your Chain.';
    else if (!text && game.phase === 'bonus') text = 'Attack again, or Skip.';
    else if (!text && game.phase === 'discard') text = 'You hold more cards than you started with: drag one onto your discard pile.';      // Warlock V2: the hand limit, one card at a time
    ui.hint(text, { prompt: !!note || !!tutor || (!anim && !botsTurn()) });              // what just happened, and what to tap next, stand out in the middle of the table; "Opponent's turn" stays in the corner
  }
  /** Show the game as it is now. `animate` plays the motion of the move that led here (its events); otherwise cards are simply put in place. */
  function sync({ snap = false, animate = false } = {}) {
    showMode(modeOf(game));
    const view = viewFor(game, viewer), all = anim || game.phase === 'over' || botsTurn() ? [] : legalMoves(game), moves = tutor ? tutor.allowed(game, all) : all;      // the story offers only the moves it teaches
    if (tutor) ui.lesson(tutor.banner(game));
    ui.cont(tutor?.telling(game) && !paused ? () => { tutor.next(game); sync(); } : null);      // Learn to play: a line to read waits for Continue (the opponent waits too)
    scene.show(view, viewer, { snap, gather, held: gatherHeld, events: animate ? view.events : null }); input.setContext({ view, moves, seat: viewer });
    ui.buttons(input.buttons); hint();
    if (!animate && modeOf(game) === 'warlock2' && game.phase !== 'over' && !botsTurn() && heartThreats(game, viewer).length) scene.flash(game.players[viewer].hearts[0].id);      // Warlock V2: check, as a glow on your Heart guide.set(!!tutor && !paused && (moves.length > 0 || tutor.telling(game)));
    document.title = anim ? 'Field + Chain · Animation board' : `Field + Chain · ${watch ? `Bot ${game.turn + 1}` : botsTurn() ? 'Opponent' : 'Your'} turn`;
    window.fc = { game, viewer, view, scene, input };
    clearTimeout(botTimer); clearTimeout(autoTimer);
    // Behind You has no choice in it (it hits every unguarded creature), so when it reaches the head of a Chain it plays itself, after a beat so it can be seen coming up.
    const behind = !anim && !botsTurn() && game.phase === 'chain' && moves.find((m) => m.type === 'behind');
    if (behind) autoTimer = setTimeout(() => { if (!paused && game.phase === 'chain' && !botsTurn()) { const m = legalMoves(game).find((x) => x.type === 'behind'); if (m) play(m); } }, 850 * Math.max(0.4, scene.fx.k) + scene.fx.remaining * 1000);
    // A beat before the bot acts, after the last move has finished playing, so each move can be followed.
    if (botsTurn()) botTimer = setTimeout(botMove, (botMoves++ ? 380 : 650) * Math.max(0.4, scene.fx.k) + scene.fx.remaining * 1000 + (tutor ? 1400 : 0));       // in Learn to play, a longer beat so "The opponent's turn" can be read
  }
  function botMove() {
    if (paused || !botsTurn() || !bots[game.turn]) return;
    play(bots[game.turn].move(game));
  }
  function play(move) {
    const before = game.turn, was = game;
    game = apply(game, move);
    if (log) { log.move(was, move, game); if (game.phase === 'over') { log.finish(game); remember(); } }
    if (rec) { rec.move(was, move, game); if (game.phase === 'over') rec.finish(game); keepRecord(); }
    if (game.turn !== before) botMoves = 0;
    if (tutor) { tutor.played(was, move, game); if (tutor.done(game)) { storyComplete(); return; } }
    if (game.phase === 'over') {
      sync({ animate: true }); if (watch) { overTimer = setTimeout(() => ui.watchOver(`${PROFILES[botIds[game.winner]].name} (Bot ${game.winner + 1}) wins`, log.text(), logFile(), { onHistory: showHistory, onNew: chooseWatch, onTitle: toTitle }), 900 * scene.fx.k + 200); return; }
      const text = watch ? `${PROFILES[botIds[game.winner]].name} (Bot ${game.winner + 1}) wins` : hotseat ? `Player ${game.winner + 1} wins` : game.winner === HUMAN ? 'You win' : 'You lose';
      overTimer = setTimeout(() => ui.won(text, { onAgain: () => { seed += 1; start(); }, onTitle: toTitle, log: rec?.partial() ?? null, file: recId && gameFileName(recId) }), 900 * scene.fx.k + 200); return;     // a moment for the last blow to be seen
    }
    if (hotseat && game.turn !== before && fixedSeat === null) { viewer = game.turn; input.enabled = false; ui.cover(viewer); sync({ snap: true }); return; }
    sync({ animate: true });
  }
  function start() {
    tutor = null; ui.lesson(null); ui.cont(null); guide.set(false);
    clearTimeout(botTimer); clearTimeout(autoTimer); clearTimeout(overTimer); clearTimeout(noteTimer); note = ''; botMoves = 0; gather = gatherHeld = null; music.game(); scene.sound.play('shuffle');
    game = plies ? dealt(seed, plies) : newGame(seed);
    // `?try=<scenario id>` (an animation-board position, animboard.js) is played by hand instead of replayed; a Chain scenario starts with the Chain released.
    const tried = SCENARIOS.find((x) => x.id === params.get('try'));
    if (tried) { game = build(tried); const first = stepMove(game, tried.steps[0]); if (first?.type === 'release') game = apply(game, first); }
    viewer = fixedSeat ?? (hotseat ? game.turn : HUMAN);
    bots = watch ? botIds.map((id, seat) => makeBot(PROFILES[id], seat, seed * 2 + seat)) : [null, makeBot(PROFILES[profileId], BOT, seed)];
    if (watch) ui.historyButton(showHistory);
    log = watch ? new MatchLog(`seed=${seed} p0=${botIds[0]} p1=${botIds[1]}${mode === DEFAULT_MODE ? '' : ` mode=${mode}`}`) : null;
    startRecord();
    ui.clearWin(); ui.closePanels(); ui.menuButton(true); paused = false; input.enabled = true;
    if (plies || tried) sync({ snap: true }); else { scene.clear(); sync({ animate: true }); }       // a new game is dealt: the opening hands are drawn
    if (hotseat && fixedSeat === null) { input.enabled = false; ui.cover(viewer); }
  }
  /** Learn to play: one pretend game against a rival (tutorial.js). The rival plays the story's script; only the moves the story teaches are offered. */
  function startStory() {
    clearTimeout(botTimer); clearTimeout(autoTimer); clearTimeout(overTimer); clearTimeout(noteTimer); note = ''; botMoves = 0; gather = gatherHeld = null; music.game(); scene.sound.play('shuffle');
    tutor = new Tutor(STORY); game = buildLesson(STORY); viewer = HUMAN; bots = [null, tutor.foe()]; log = null; rec = null;
    ui.hideTitle(); ui.clearWin(); ui.closePanels(); ui.menuButton(true); paused = false; input.enabled = true;
    scene.fx.flush(); scene.clear(); sync({ animate: true });       // as a game is dealt: the opening hands are drawn (buildLesson gives the draw events)
  }
  /** The story is won: what it taught, and the way on (a real game against the Squire, or the title). */
  function storyComplete() {
    sync({ animate: true }); input.enabled = false; guide.set(false);
    overTimer = setTimeout(() => ui.lessonDone({
      title: 'You win', text: STORY.outro, next: 'Play the Squire', back: 'Title',
      onNext: () => { profileId = 'squire'; start(); }, onBack: () => toTitle(),
    }), 1100 * scene.fx.k + 300);       // a moment for the last blow to be seen
  }
  /** The title screen: pick an opponent (nothing starts), then Start game deals. Settings and the developer tools open from its two small links. */
  function choose() {
    ui.clearWin(); ui.closePanels(); seed += 1; music.menu();
    ui.title({
      profiles: PROFILES, pick: profileId, settings: SETTINGS,
      onPick: (id) => { profileId = id; try { localStorage.setItem('fc-bot', id); } catch { /* storage may be unavailable */ } },
      modes: MODES, mode,
      onMode: (id) => { mode = id; try { localStorage.setItem('fc-mode', id); } catch { /* storage may be unavailable */ } game = newGame(seed); sync({ snap: true }); },      // the table behind the title is dealt again in that mode
      onLeave: () => music.hush(0.9),                                        // Start game pressed: the menu track falls away into the dark beat
      onStart: (id) => { profileId = id; start(); },
      onLearn: () => startStory(),
      dev: [
        ['Watch two bots', () => { location.search = '?vs=bots'; }, 'Pick a level for each side'],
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
    tutor = null; ui.lesson(null); ui.cont(null); guide.set(false); ui.clearWin(); bots = [];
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
      else if (watch) items.push(['New match', () => { ui.closePanels(); chooseWatch(); }], ['History', () => { ui.closeMenu(); showHistory(); }]);
      else items.push(['New deal', () => { ui.closePanels(); seed += 1; start(); }, 'Same opponent']);
      if (!watch) items.push(['Game log', () => { ui.closeMenu(); showGames(); }, 'Every move of your games, kept here']);
      items.push(['Leave to title', () => (game.phase === 'over' ? toTitle() : ui.confirm('Leave this game?', 'Leave', 'Stay', toTitle))]);
    }
    ui.menu(items, SETTINGS, () => { paused = false; input.enabled = wasEnabled; if (!anim) sync(); });       // sync puts the bot's (or Behind You's) next move back on its timer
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
  // Bot vs Bot history: every finished game's log is kept in this browser (newest first, the last 40).
  const HKEY = 'fc-history';
  const entries = () => { try { return JSON.parse(localStorage.getItem(HKEY)) || []; } catch { return []; } };
  const logFile = () => `fc-${botIds[0]}-vs-${botIds[1]}-seed${seed}.txt`;
  function remember() {
    const e = { seed, bots: botIds, winner: game.winner, turns: game.turnNumber, at: Date.now(), log: log.text() };
    try { localStorage.setItem(HKEY, JSON.stringify([e, ...entries()].slice(0, 40))); } catch { /* storage may be unavailable */ }
  }
  function showHistory() {
    const name = (id) => PROFILES[id].name;
    ui.history(entries().map((e) => ({ title: `${name(e.bots[0])} vs ${name(e.bots[1])}`, sub: `${new Date(e.at).toLocaleString()} · seed ${e.seed} · ${e.winner === null ? 'no winner' : `Bot ${e.winner + 1} wins`} · ${e.turns} turns`, log: e.log, file: `fc-${e.bots[0]}-vs-${e.bots[1]}-seed${e.seed}.txt` })), { onClear: () => { try { localStorage.removeItem(HKEY); } catch { /* storage may be unavailable */ } } });
  }
  /** Bot vs Bot: pick a level for each seat, then watch. */
  function chooseWatch() {
    ui.clearWin(); ui.closePanels(); seed += 1; music.menu(); ui.historyButton(showHistory);
    ui.chooseBots(PROFILES, botIds, (ids) => { location.search = `?vs=bots&bot0=${ids[0]}&bot1=${ids[1]}&seed=${seed}${mode === DEFAULT_MODE ? '' : `&mode=${mode}`}`; });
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
    if ((e.key === 'n' || e.key === 'N') && !tutor) { seed += 1; start(); }
    if (e.key === ' ' && scene.fx.busy) { e.preventDefault(); scene.fx.flush(); scene.settle(0.6); }       // Space: skip what is playing
  });

  if (anim) startAnim();
  else if (watch && params.has('bot0') && params.has('bot1')) start(); else if (watch) { game = newGame(seed); viewer = fixedSeat ?? 0; sync({ snap: true }); chooseWatch(); }
  else if (params.has('learn')) { game = newGame(seed); startStory(); }
  else if (hotseat || params.has('bot') || plies) start(); else { game = newGame(seed); viewer = HUMAN; sync({ snap: true }); choose(); }
} catch (e) {
  document.body.append(Object.assign(document.createElement('pre'), { textContent: String(e.message || e), style: 'color:#ece2bd;padding:16px' }));
  throw e;
}

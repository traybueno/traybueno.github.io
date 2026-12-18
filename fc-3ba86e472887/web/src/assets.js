/** The supplied card art: one blank face per card key (the engine's `CARDS` keys; frame and picture, no words), with the engine's name, type and text drawn on it (face.js), and one card back. */
import * as THREE from 'three';
import { CARDS, MODES, DEFAULT_MODE, cardsFor } from '../../src/index.js?v=52156d5';
import { drawFace, FONT } from './face.js?v=52156d5';

const BASE = new URL('../assets/cards/', import.meta.url);
/** Engine card key -> blank image file (without .png). The Berserker is the `maniac` card. */
export const FACE_FILE = { heart: 'heart', knight: 'knight', maniac: 'maniac', guardian: 'guardian', angel: 'angel', avengingangel: 'angel', lantern: 'lanternkeeper', portal: 'warpportal', resolve: 'heavensresolve', fireball: 'fireball', shift: 'shift', behind: 'behindyou', shadow: 'shadowstep', rally: 'rally', kiss: 'witchkiss', encore: 'encore', finders: 'finderskeepers', jailer: 'jailer', summoned: 'summonedknight', warlock: 'chainwarlock' };
export const BACK_FILE = 'cardback';
/** A mode may print a card on another blank: Warlock V2's plain Knight is the Maniac (7 Dec 2026), so it wears the Maniac's art and white frame. */
export const MODE_FACE_FILE = { warlock2: { knight: 'maniac' }, 'warlock-slim': { knight: 'maniac' } };
/**
 * Cards that have no art yet (the Magic Angel): each borrows the frame of a supplied blank of its own type, with that card's picture painted out,
 * so it reads as a stand-in rather than as the card it borrows from. Replace by adding the designer's blank to FACE_FILE and removing it here.
 */
export const STAND_IN = { magicangel: 'angel' };      // the Magic Angel (Warlock V2, 6 Dec 2026) borrows the Angel's frame until its art comes
/** The picture box inside a blank's frame (every supplied blank has the same layout), in the 1024 x 1536 image. */
const PICTURE = { x: 70, y: 234, w: 882, h: 658 };
const standIn = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); g.fillStyle = '#000'; g.fillRect(PICTURE.x, PICTURE.y, PICTURE.w, PICTURE.h); return { image: c, dispose() {} }; };

const load = (loader, file) => new Promise((ok, fail) => loader.load(new URL(`${file}.png`, BASE).href, ok, undefined, () => fail(new Error(`missing art: ${file}.png`))));

/** Load every face and the back. Rejects naming any card the art folder does not cover. */
export async function loadArt(renderer) {
  const missing = Object.keys(CARDS).filter((k) => !FACE_FILE[k] && !STAND_IN[k]);
  if (missing.length) throw new Error(`no art mapped for: ${missing.join(', ')}`);
  const loader = new THREE.TextureLoader();
  const prep = (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
  const faces = {}, sets = Object.fromEntries(Object.keys(MODES).map((m) => [m, {}]));
  await Promise.all(FONT.weights.map((w) => document.fonts.load(`${w} 40px "${FONT.family}"`)));          // the lettering is drawn into the faces, so the font must be ready first
  await Promise.all([...[...Object.entries(FACE_FILE), ...Object.entries(STAND_IN)].map(async ([key, file]) => { const blank = STAND_IN[key] && !FACE_FILE[key] ? standIn((await load(loader, file)).image) : await load(loader, file); faces[key] = prep(new THREE.CanvasTexture(drawFace(blank.image, key)));
    // A game mode prints some cards differently (engine `cardsFor`): those get a face of their own; the rest share the original's.
    for (const m of Object.keys(MODES)) { const card = cardsFor(m)[key], same = m === DEFAULT_MODE || ['name', 'kind', 'text'].every((k) => card[k] === CARDS[key][k]) && !!card.instant === !!CARDS[key].instant; sets[m][key] = same ? faces[key] : prep(new THREE.CanvasTexture(drawFace(blank.image, key, card))); }
    blank.dispose(); }), load(loader, BACK_FILE).then((t) => { faces.__back = prep(t); })]);
  for (const [m, files] of Object.entries(MODE_FACE_FILE)) for (const [key, file] of Object.entries(files)) { const blank = await load(loader, file); sets[m][key] = prep(new THREE.CanvasTexture(drawFace(blank.image, key, cardsFor(m)[key]))); blank.dispose(); }
  const { __back: back, ...rest } = faces;
  const art = { faces: rest, back, sets, mode: DEFAULT_MODE, /** Show the faces of a game mode from now on (cards already on the table keep theirs until they are made again). */ use(mode) { this.mode = MODES[mode] ? mode : DEFAULT_MODE; this.faces = this.sets[this.mode]; this.edge = edges(this.faces); }, edge: edges(rest), backEdge: borderColor(back) };
  return art;
}

const edges = (faces) => Object.fromEntries(Object.entries(faces).filter(([k]) => k !== '__back').map(([k, t]) => [k, borderColor(t)]));
/** The colour of a card's outer border line, sampled from the art, for the card's edge. */
function borderColor(tex) {
  const img = tex.image, c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const [r, gr, b] = g.getImageData(34, Math.floor(img.height / 2), 1, 1).data;
  return new THREE.Color().setRGB(r / 255, gr / 255, b / 255, THREE.SRGBColorSpace);
}

// ARCTICA – moteur de règles (jeu de base). Tout l'état est sérialisable (JSON) pour l'annulation / sauvegarde.
'use strict';
const CARD = {}; for (const c of CARDS) CARD[c.id] = c;
class UndoSignal extends Error { constructor() { super('undo'); } }

// ---------- aléatoire déterministe ----------
function rnd(st) { let t = st.rng = (st.rng + 0x6D2B79F5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
function shuffle(st, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(st) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------- utilitaires ----------
const clone = o => JSON.parse(JSON.stringify(o));
const pname = (G, p) => `<b style="color:${PLAYER_COLORS[G.players[p].color].css}">${G.players[p].name}</b>`;
function log(G, msg) { G.log.push(msg); if (G.log.length > 400) G.log.shift(); }
function bonusToEffects(b) {
  const out = [];
  for (const x of b) {
    if (!x) continue;
    if (x === 'A') { out.push({ t: 'rep', col: 'any' }); continue; } // reproduction d'une colonne au choix
    if (x === 'mv') { out.push({ t: 'move', col: 'any' }); continue; }
    if (x === 'six') { out.push({ t: 'six' }); continue; }
    const m = x.match(/^([dpwfm])(\d)$/); if (!m) continue;
    out.push({ t: { d: 'draw', p: 'bp', w: 'wheel', f: 'flora', m: 'mig' }[m[1]], n: +m[2] });
  }
  return out;
}
function effText(e) {
  switch (e.t) {
    case 'token': return 'jeton du groupe';
    case 'wheel': return `roue ×${e.n}`; case 'flora': return `flore ×${e.n}`; case 'draw': return `${e.n} carte${e.n > 1 ? 's' : ''}`;
    case 'bp': return `${e.n} PB`; case 'mig': return `migration ×${e.n}`;
    case 'act': return `habileté ${e.col === 'L' ? 'longue' : 'courte'}`; case 'rep': return e.col === 'any' ? 'reproduction (colonne au choix)' : `reproduction ${e.col === 'L' ? 'longue' : 'courte'}`;
    case 'move': return e.col === 'any' ? 'déplacer une carte' : `déplacer ${e.col === 'L' ? 'longue' : 'courte'}`;
    case 'devour': return 'prédateur'; case 'play': return e.red ? `jouer une carte −${e.red}` : 'jouer une carte';
    case 'payFlora': return `payer ${e.n} flore ⇒`; case 'payCards': return `défausser ${e.n} carte${e.n > 1 ? 's' : ''} ⇒`;
    case 'bpPer': return `${e.n} PB / badge ${GROUP_FR[e.badge]}${e.max ? ` (max ${e.max})` : ''}`;
    case 'drawPer': return `${e.n} carte / badge ${GROUP_FR[e.badge]}${e.max ? ` (max ${e.max})` : ''}`;
    case 'six': return '−1 carte ⇒ retour +3 PB';
    case 'search': return `Recherche ${GROUP_FR[e.badge]}`; case 'symb': return `Symbiose ${GROUP_FR[e.badge]}`;
  }
  return e.t;
}
const bonusText = b => b.filter(Boolean).map(x => effText(bonusToEffects([x])[0] || { t: x })).join(' + ');

// ---------- construction du plateau ----------
function pageToBoard(x, y, region) {
  const a = REGION_ANGLE[region] * Math.PI / 180, dx = x - MAP_CX, dy = y - MAP_CY;
  return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
}
function subOf(x, y) { const th = Math.atan2(x - MAP_CX, MAP_CY - y) * 180 / Math.PI; return th < -20 ? 1 : th <= 20 ? 2 : 3; }
const _mapCache = {};
function buildMap(G) {
  const key = JSON.stringify(G.map.pieces); if (_mapCache[key]) return _mapCache[key];
  const spaces = {}, links = [], pieceInfo = {};
  for (const r of REGIONS) {
    pieceInfo[r] = {};
    const pc = G.map.pieces[r];
    for (let k = 1; k <= 3; k++) {
      const info = { spaces: [], ports: {}, kind: pc[k - 1] };
      if (pc[k - 1] === 'E') {
        const ev = EVENTS[r][k], tag = 'E' + k;
        ev.sp.forEach((s, i) => {
          const x = s.x + EV_DX, y = s.y + EV_DY, id = `${r}|${tag}|${i}`, [bx, by] = pageToBoard(x, y, r);
          spaces[id] = { id, region: r, sub: k, bx, by, g: s.g, b: s.b, cost: s.cost, shared: s.shared, event: true }; info.spaces.push(id);
        });
        for (const [a, b, bon] of ev.ln) links.push({ a: `${r}|${tag}|${a}`, b: `${r}|${tag}|${b}`, bonus: bon.split('+') });
        for (const [pn, [i, bon]] of Object.entries(ev.ports)) info.ports[pn] = { id: `${r}|${tag}|${i}`, bonus: bon ? bon.split('+') : [], ev: true };
      } else {
        const side = pc[k - 1], sd = SIDES[r][side];
        sd.sp.forEach((s, i) => {
          if (subOf(s.x, s.y) !== k) return;
          const id = `${r}|${side}|${i}`, [bx, by] = pageToBoard(s.x, s.y, r);
          spaces[id] = { id, region: r, sub: k, bx, by, g: s.g, b: s.b, cost: s.cost, shared: s.shared }; info.spaces.push(id);
        });
        for (const [a, b, bon, port] of sd.ln) {
          const sa = subOf(sd.sp[a].x, sd.sp[a].y), sb = subOf(sd.sp[b].x, sd.sp[b].y);
          if (sa === k && sb === k) links.push({ a: `${r}|${side}|${a}`, b: `${r}|${side}|${b}`, bonus: bon.split('+') });
          else if (port && (sa === k || sb === k)) info.ports[port] = { id: `${r}|${side}|${sa === k ? a : b}`, bonus: bon.split('+'), ev: false };
        }
        if (k === 1) info.ports.L = { id: `${r}|${side}|${sd.exit.L[0]}`, bonus: sd.exit.L[1] ? sd.exit.L[1].split('+') : [], ev: false };
        if (k === 3) info.ports.R = { id: `${r}|${side}|${sd.exit.R[0]}`, bonus: sd.exit.R[1] ? sd.exit.R[1].split('+') : [], ev: false };
      }
      pieceInfo[r][k] = info;
    }
    for (const [k1, k2, names] of [[1, 2, ['12u', '12l']], [2, 3, ['23u', '23l']]]) {
      for (const n of names) {
        const P = pieceInfo[r][k1].ports[n], Q = pieceInfo[r][k2].ports[n];
        if (!P || !Q) continue;
        let bonus;
        if (!P.ev && !Q.ev) bonus = P.bonus;
        else if (P.ev && Q.ev) bonus = [...P.bonus, ...Q.bonus];
        else { const E = P.ev ? P : Q, B = P.ev ? Q : P; bonus = E.bonus.length ? E.bonus : B.bonus; }
        links.push({ a: P.id, b: Q.id, bonus: bonus.filter(Boolean), cross: true });
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    const r = REGIONS[i], r2 = REGIONS[(i + 1) % 3];
    const P = pieceInfo[r][3].ports.R, Q = pieceInfo[r2][1].ports.L;
    if (P && Q) links.push({ a: P.id, b: Q.id, bonus: [...P.bonus, ...Q.bonus].filter(Boolean), cross: true, interRegion: true });
  }
  const adj = {}; for (const id in spaces) adj[id] = [];
  for (const L of links) { if (adj[L.a] && adj[L.b]) { adj[L.a].push(L); adj[L.b].push(L); } }
  return (_mapCache[key] = { spaces, links: links.filter(L => spaces[L.a] && spaces[L.b]), adj });
}
const ringSections = r => { const i = REGIONS.indexOf(r); return [2 * i, 2 * i + 1]; };
function ringBonus(G, sec) {
  const r = REGIONS[sec >> 1], side = G.map.sides[r];
  if (G.ring.ice[sec] != null) return [ICE_BONUS[G.ring.ice[sec]]];
  return SIDES[r][side].ring[sec % 2 ? 'right' : 'left'].split('+');
}

// ---------- mise en place ----------
function newGame(opts) {
  if (opts.solo && opts.players.length === 1) opts = { ...opts, players: soloSetupPlayers(opts) };
  const G = { v: 1, rng: opts.seed | 0, opts, log: [], round: 1, turn: 0, phase: 'setup', step: 0, over: false };
  const n = opts.players.length;
  G.players = opts.players.map((pl, i) => ({
    name: pl.name, color: pl.color, ai: pl.ai || null, automa: pl.automa || null, bp: 0, hand: [], cols: { L: ['GL'], S: ['GS'] }, gen: { L: false, S: false }, genId: { L: null, S: null }, flags: {},
    wheels: { L: [null, null, null, null, null], S: [null, null, null] }, release: { bird: 0, inv: 0, fish: 0, land: 0, mar: 0 }, rflora: 0,
    supply: { bird: 6, inv: 6, fish: 6, land: 6, mar: 6 }, sixth: !!opts.sixth, startCard: null
  }));
  G.flora = 40;
  G.map = { sides: { ...opts.sides }, pieces: {}, tokens: {} };
  for (const r of REGIONS) G.map.pieces[r] = [opts.sides[r], opts.sides[r], opts.sides[r]];
  G.evPiles = {}; for (const r of REGIONS) G.evPiles[r] = shuffle(G, [1, 2, 3]);
  G.doubles = shuffle(G, clone(DOUBLE_TOKENS));
  G.ring = { ice: shuffle(G, [1, 2, 3, 4, 5, 6]), tokens: [[], [], [], [], [], []] };
  G.wheelsRot = [0, 1, 2].map(() => Math.floor(rnd(G) * 4));
  G.markers = { stackPos: null, placed: [] };
  const starts = CARDS.filter(c => c.set === 'start').map(c => c.id);
  G.deck = CARDS.filter(c => c.set === 'base' || (opts.symb && c.set === 'symb')).map(c => c.id);
  G.discard = [];
  shuffle(G, starts);
  if (opts.advanced) G.deck.push(...starts);
  else { G.players.forEach((P, i) => P.startCard = starts[i]); G.deck.push(...starts.slice(n)); }
  shuffle(G, G.deck);
  if (opts.asym) G.asymDeck = shuffle(G, Object.keys(ASYM).map(Number));
  if (opts.solo) soloInit(G);
  G.leader = 0; G.firstLeader = 0;
  G.players.forEach((P, i) => { P.bp = START_BP[n][i]; P.wheels.L[1] = { k: 'flora' }; P.wheels.L[2] = { k: 'flora' }; G.flora -= 2; });
  log(G, `Nouvelle partie – ${n} joueur${n > 1 ? 's' : ''}. Faces : ${REGIONS.map(r => REGION_FR[r] + ' ' + opts.sides[r]).join(', ')}.`);
  return G;
}

// ---------- primitives joueur ----------
async function drawCards(G, p, n, quiet) {
  const P = G.players[p]; let got = 0;
  for (let i = 0; i < n; i++) {
    if (P.hand.length >= 10) break;
    if (!G.deck.length) { if (!G.discard.length) break; G.deck = shuffle(G, G.discard); G.discard = []; log(G, 'La défausse est mélangée pour reformer la pioche.'); }
    if (!quiet) await UI.anim(G, { t: 'draw', p, id: G.deck[G.deck.length - 1] });
    P.hand.push(G.deck.pop()); got++; ST(G, p).drawn++;
    if (!G._sim && UI.hidden) UI.hidden(G, p); // information cachée révélée : plus d'annulation possible
  }
  if (got) log(G, `${pname(G, p)} pioche ${got} carte${got > 1 ? 's' : ''}${got < n ? ' (limite de 10)' : ''}.`);
  return got;
}
// statistiques de fin de partie
function ST(G, p) { const P = G.players[p]; return P.st || (P.st = { bp: { maj: 0, ability: 0, colony: 0, migration: 0, other: 0 }, drawn: 0, floraGained: 0, colony: 0, fauna: 0, ability: 0, repro: 0, clicks: 0, migrations: 0, saved: 0, lost: 0, six: 0, floraEnd: 0 }); }
function gainBP(G, p, n, why, src) { if (!n) return; G.players[p].bp += n; const b = ST(G, p).bp, k = src || G.src || 'other'; b[k] = (b[k] || 0) + n; log(G, `${pname(G, p)} gagne ${n} PB${why ? ' (' + why + ')' : ''}.`); }
function addFauna(G, p, col, g) {
  const P = G.players[p];
  if (P.supply[g] <= 0) { log(G, `${pname(G, p)} n'a plus de jeton ${GROUP_FR[g]} en réserve.`); return false; }
  const w = P.wheels[col], i = w.findIndex(x => !x);
  if (i < 0) { log(G, `Roue ${col === 'L' ? 'longue' : 'courte'} pleine : jeton ${GROUP_FR[g]} perdu.`); return false; }
  w[i] = { k: 'fauna', g }; P.supply[g]--; return true;
}
function addFlora(G, p) {
  const P = G.players[p], w = P.wheels.L; let i = -1;
  for (let j = 1; j < w.length; j++) if (!w[j]) { i = j; break; }
  if (i < 0 || G.flora <= 0) return false;
  w[i] = { k: 'flora' }; G.flora--; ST(G, p).floraGained++; return true;
}
async function clickWheels(G, p, n) {
  const P = G.players[p]; ST(G, p).clicks += n;
  for (let k = 0; k < n; k++) {
    await UI.anim(G, { t: 'wheel', p });
    P.clicks = (P.clicks || 0) + 1;
    if (P.wheels.A) { const w = P.wheels.A, out = w[w.length - 1]; if (out) await automaFall(G, out, w.length - 1); for (let i = w.length - 1; i > 0; i--) w[i] = w[i - 1]; w[0] = null; }
    for (const col of ['L', 'S']) {
      const w = P.wheels[col], out = w[w.length - 1];
      for (let i = w.length - 1; i > 0; i--) w[i] = w[i - 1]; w[0] = null;
      if (out) { if (out.k === 'flora') P.rflora++; else P.release[out.g]++; }
    }
  }
  log(G, `${pname(G, p)} tourne ses roues (${n} clic${n > 1 ? 's' : ''}).`);
}
function badgeCount(G, p, badge) {
  const P = G.players[p], ids = [...P.cols.L, ...P.cols.S].filter(x => typeof x === 'number');
  if (badge === 'end') return ids.filter(i => CARD[i].end).length;
  if (badge === 'diff') return new Set(ids.map(i => CARD[i].group)).size;
  return ids.filter(i => CARD[i].group === badge).length;
}
function prereqOk(G, p, c) { return c.pre.every(q => badgeCount(G, p, q.badge) >= q.n); }
function canPlayAny(G, p, red) { const P = G.players[p]; return P.hand.some(id => prereqOk(G, p, CARD[id]) && P.hand.length - 1 >= Math.max(0, CARD[id].cost - red)); }
function cardLabel(ref) { return ref === 'GL' ? 'Génération longue' : ref === 'GS' ? 'Génération courte' : ref === 'GA' ? 'Génération de l\'Automa' : CARD[ref] ? CARD[ref].fr : String(ref); }
function tokensOnBoard(G, p, g) {
  let n = 0; for (const arr of Object.values(G.map.tokens)) for (const t of arr) if (t.p === p && (!g || t.g === g)) n++;
  for (const arr of G.ring.tokens) for (const t of arr) if (t.p === p && (!g || t.g === g)) n++;
  return n;
}

// ---------- interaction ----------
// ask(G, spec) -> Promise(valeur). Fourni par l'UI (window.UI.ask)
async function ask(G, spec) {
  // tour simultané : on rejoue d'abord les réponses préparées par le joueur ; si l'une n'est plus valable, on lui redemande
  const F = G._feed;
  if (F && spec.p === F.p) { while (F.q.length) { const v = F.q.shift(); if (validAns(spec, v)) { if (typeof AI !== 'undefined' && !G._sim) AI.record(v); return v; } F.q.length = 0; } }
  return G._sim ? G._sim(spec) : UI.ask(G, spec);
}
function validAns(spec, v) {
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), T = Object.values(spec.targets || {}).map(t => t && typeof t === 'object' && !Array.isArray(t) && 'v' in t ? t.v : t);
  if (spec.multi) return Array.isArray(v) && v.length === spec.multi && new Set(v.map(x => JSON.stringify(x))).size === v.length && v.every(x => T.some(t => eq(t, x)));
  return T.some(t => eq(t, v)) || (spec.options || []).some(o => !o.disabled && eq(o.v, v));
}
async function yesNo(G, p, title, yes = 'Oui', no = 'Non') { return (await ask(G, { p, title, options: [{ v: 1, label: yes }, { v: 0, label: no }] })) === 1; }
async function chooseCards(G, p, n, title, exclude = []) {
  const P = G.players[p], pool = P.hand.filter(x => !exclude.includes(x));
  if (n <= 0) return [];
  if (pool.length <= n) return pool.slice(0, n);
  return ask(G, { p, title, multi: n, targets: Object.fromEntries(pool.map(id => ['hand:' + id, id])) });
}
async function discardCards(G, p, ids) { const P = G.players[p]; if (ids.length) await UI.anim(G, { t: 'paycards', p, ids }); for (const id of ids) { P.hand.splice(P.hand.indexOf(id), 1); G.discard.push(id); } }
async function payFlora(G, p, n) { const P = G.players[p]; if (n > 0) await UI.anim(G, { t: 'payflora', p, n }); P.rflora -= n; G.flora += n; }

// ---------- effets ----------
async function runEffects(G, p, effs, ctx = {}) {
  const prevSrc = G.src; if (ctx.src) G.src = ctx.src;
  try { await runEffects0(G, p, effs, ctx); } finally { G.src = prevSrc; }
}
async function runEffects0(G, p, effs, ctx) {
  ctx.depth = (ctx.depth || 0) + 1;
  if (ctx.depth > 14) { log(G, 'Réaction en chaîne interrompue (boucle).'); return; }
  for (const e of effs) {
    const P = G.players[p];
    switch (e.t) {
      case 'token': if (ctx.card) { if (addFauna(G, p, CARD[ctx.card].col, CARD[ctx.card].group)) log(G, `${pname(G, p)} ajoute un jeton ${GROUP_FR[CARD[ctx.card].group]} à sa roue.`); } break;
      case 'wheel': await clickWheels(G, p, e.n); break;
      case 'flora': { let k = 0; for (let i = 0; i < e.n; i++) { const w = P.wheels.L, j = w.findIndex((x, q) => q >= 1 && !x); if (j > 0 && G.flora > 0) await UI.anim(G, { t: 'flora', p, slot: `wslot:L:${j}` }); if (addFlora(G, p)) k++; } log(G, `${pname(G, p)} place ${k} flore${k < e.n ? ` (sur ${e.n})` : ''}.`); break; }
      case 'draw': await drawCards(G, p, e.n, ctx.quiet); break;
      case 'bp': if (e.n > 0 && !ctx.quiet) await UI.anim(G, { t: 'pvgain', p, n: e.n, from: ctx.from }); gainBP(G, p, e.n); break;
      case 'mig': await doMigration(G, p, e.n); break;
      case 'act': await activateColumn(G, p, e.col, ctx); break;
      case 'rep': {
        let col = e.col;
        if (col === 'any') col = await ask(G, { p, title: 'Reproduction : quelle colonne ?', targets: { 'col:L:0': 'L', 'col:S:0': 'S' }, options: [{ v: 'L', label: 'Colonne longue : ' + cardLabel(P.cols.L[0]) }, { v: 'S', label: 'Colonne courte : ' + cardLabel(P.cols.S[0]) }] });
        await reproduceColumn(G, p, col, ctx); break;
      }
      case 'move': await moveCard(G, p, e.col); break;
      case 'devour': await devour(G, p, ctx); break;
      case 'play': await playFauna(G, p, e.red, { optional: true, depth: ctx.depth }); break;
      case 'payFlora':
        if (P.rflora < e.n || !(await yesNo(G, p, `Payer ${e.n} flore (zone de libération) pour : ${ctx.rest || 'la suite'} ?`))) { log(G, `${pname(G, p)} ne paie pas : effets suivants ignorés.`); return; }
        await payFlora(G, p, e.n); log(G, `${pname(G, p)} paie ${e.n} flore.`); break;
      case 'payCards':
        if (P.hand.length < e.n || !(await yesNo(G, p, `Défausser ${e.n} carte${e.n > 1 ? 's' : ''} pour : ${ctx.rest || 'la suite'} ?`))) { log(G, `${pname(G, p)} ne paie pas : effets suivants ignorés.`); return; }
        await discardCards(G, p, await chooseCards(G, p, e.n, `Choisissez ${e.n} carte(s) à défausser`)); break;
      case 'bpPer': { let v = e.n * badgeCount(G, p, e.badge); if (e.max) v = Math.min(v, e.max); if (v > 0) await UI.anim(G, { t: 'pvgain', p, n: v, from: ctx.from }); gainBP(G, p, v, `badges ${GROUP_FR[e.badge]}`); break; }
      case 'drawPer': { let v = e.n * badgeCount(G, p, e.badge); if (e.max) v = Math.min(v, e.max); await drawCards(G, p, v); break; }
      case 'six': {
        const t = ctx.ringToken;
        if (t && P.hand.length && await yesNo(G, p, 'Banquise 6 : défausser 1 carte pour ramener ce jeton dans votre zone de libération et gagner 3 PB ?')) {
          await discardCards(G, p, await chooseCards(G, p, 1, 'Carte à défausser'));
          const arr = G.ring.tokens[t.sec]; arr.splice(arr.indexOf(t.tok), 1); P.release[t.tok.g]++; ST(G, p).six++; await UI.anim(G, { t: 'pvgain', p, n: 3, from: 'ring:' + t.sec }); gainBP(G, p, 3, 'banquise 6');
        }
        break;
      }
      case 'symb': await symbiotic(G, p, e.badge, ctx); break;
      case 'search': await searchCard(G, p, e.badge); break;
    }
    ctx.rest = undefined;
  }
}
async function symbiotic(G, p, badge, ctx) {
  if (ctx.inSymb) { log(G, 'Une capacité Symbiotique ne peut pas en déclencher une autre.'); return; }
  const P = G.players[p], targets = {};
  for (const col of ['L', 'S']) P.cols[col].forEach((ref, i) => {
    if (typeof ref === 'number' && CARD[ref].group === badge && !CARD[ref].ability.some(e => e.t === 'symb')) targets[`col:${col}:${i}`] = [col, i];
  });
  if (!Object.keys(targets).length) { log(G, `${pname(G, p)} n'a aucune carte ${GROUP_FR[badge]} utilisable pour la symbiose.`); return; }
  const v = await ask(G, { p, title: `Symbiose : utilisez l'habileté d'une de vos cartes ${GROUP_FR[badge]} (n'importe où dans vos colonnes)`, targets, options: [{ v: null, label: 'Ne pas l\'utiliser' }] });
  if (!v) return;
  const [col, i] = v;
  await UI.anim(G, { t: 'cardback', p, col, idx: i, kind: 'ability' });
  const ref = P.cols[col].splice(i, 1)[0]; P.cols[col].push(ref);
  log(G, `${pname(G, p)} utilise par symbiose l'habileté de <i>${CARD[ref].fr}</i>.`);
  await runEffects(G, p, CARD[ref].ability, { depth: ctx.depth, card: ref, inSymb: true });
}
async function searchCard(G, p, badge) {
  // Interprétation provisoire : on révèle la pioche jusqu'à une carte de la famille, on la prend, le reste est défaussé.
  const P = G.players[p], seen = [];
  if (P.hand.length >= 10) return;
  for (let guard = 0; guard < 200; guard++) {
    if (!G.deck.length) { if (!G.discard.length) break; G.deck = shuffle(G, G.discard); G.discard = []; }
    const id = G.deck.pop();
    if (CARD[id].group === badge) { P.hand.push(id); G.discard.push(...seen); log(G, `${pname(G, p)} recherche un ${GROUP_FR[badge]} : <i>${CARD[id].fr}</i> (${seen.length} carte(s) défaussée(s)).`); return; }
    seen.push(id);
  }
  G.discard.push(...seen);
}
const genDef = (G, p, col) => { const id = G.players[p].genId && G.players[p].genId[col]; return id ? ASYM[id] : GEN[col]; };
const genEffects = (G, p, col, kind) => genDef(G, p, col)[G.players[p].gen[col] ? 'back' : 'front'][kind];
function asymCondOk(G, p, c) {
  const P = G.players[p], ids = [...P.cols.L, ...P.cols.S].filter(x => typeof x === 'number'), cnt = g => ids.filter(i => CARD[i].group === g).length;
  switch (c.t) {
    case 'badges': return Object.entries(c.req).every(([g, n]) => cnt(g) >= n);
    case 'mammals': return cnt('land') + cnt('mar') >= c.n;
    case 'end': return ids.filter(i => CARD[i].end).length >= c.n;
    case 'diff': return new Set(ids.map(i => CARD[i].group)).size >= c.n;
    case 'same': return GROUPS.some(g => cnt(g) >= c.n);
    case 'noRing': return !G.ring.tokens.some(arr => arr.some(t => t.p === p));
    case 'colL': return P.cols.L.length >= c.n;
    case 'colS': return P.cols.S.length >= c.n;
    case 'total': return P.cols.L.length + P.cols.S.length >= c.n;
    case 'colo4': return !!(P.flags && P.flags.colo4);
    case 'collapse': return !!(P.flags && P.flags.collapse);
  }
  return false;
}
async function activateColumn(G, p, col, ctx = {}) {
  const P = G.players[p], c = P.cols[col]; if (!c.length) return;
  await UI.anim(G, { t: 'cardback', p, col, idx: 0, kind: 'ability' });
  const ref = c.shift(); c.push(ref); ST(G, p).ability++;
  log(G, `${pname(G, p)} active l'habileté de ${cardLabel(ref)}.`);
  const effs = typeof ref === 'number' ? CARD[ref].ability : genEffects(G, p, col, 'ability');
  await runEffects(G, p, effs, { depth: ctx.depth, card: typeof ref === 'number' ? ref : null, inSymb: ctx.inSymb, src: 'ability', from: `col:${col}:${c.length - 1}` });
}
async function reproduceColumn(G, p, col, ctx = {}) {
  const P = G.players[p], c = P.cols[col]; if (!c.length) return;
  const ref0 = c[0];
  await UI.anim(G, { t: 'cardback', p, col, idx: 0, kind: 'rep', g: typeof ref0 === 'number' && P.supply[CARD[ref0].group] > 0 ? CARD[ref0].group : null });
  const ref = c.shift(); c.push(ref); ST(G, p).repro++;
  if (typeof ref === 'number') { if (addFauna(G, p, col, CARD[ref].group)) log(G, `${pname(G, p)} reproduit ${CARD[ref].fr} (+1 ${GROUP_FR[CARD[ref].group]}).`); }
  else { log(G, `${pname(G, p)} active la reproduction de sa ${cardLabel(ref)}.`); await runEffects(G, p, genEffects(G, p, col, 'rep'), { depth: ctx.depth }); }
}
async function moveCard(G, p, col) {
  const P = G.players[p];
  const cols = col === 'any' ? ['L', 'S'] : [col];
  const targets = {};
  for (const c of cols) P.cols[c].forEach((ref, i) => { targets[`col:${c}:${i}`] = [c, i]; });
  if (!Object.keys(targets).length) return;
  const v = await ask(G, { p, title: `Déplacer une carte à l'avant de ${col === 'any' ? 'une colonne' : 'la colonne ' + (col === 'L' ? 'longue' : 'courte')}`, targets, options: [{ v: null, label: 'Ne rien déplacer' }] });
  if (!v) return;
  const [c, i] = v;
  if (i === 0) { log(G, `${pname(G, p)} garde sa carte devant.`); return; }
  await UI.anim(G, { t: 'cardfront', p, col: c, idx: i });
  const ref = P.cols[c].splice(i, 1)[0]; P.cols[c].unshift(ref);
  log(G, `${pname(G, p)} place ${cardLabel(ref)} à l'avant de sa colonne.`);
}
async function devour(G, p, ctx) {
  const P = G.players[p], g = ctx.card ? CARD[ctx.card].group : null; if (!g) return;
  const opts = GROUPS.filter(x => x !== g && P.release[x] > 0);
  if (!opts.length) { log(G, `${pname(G, p)} n'a aucune proie dans sa zone de libération.`); return; }
  if (P.supply[g] <= 0) { log(G, `${pname(G, p)} n'a plus de ${GROUP_FR[g]} en réserve : dévorer ne rapporterait rien.`); return; }
  const gain = Math.min(2, P.supply[g]);
  const v = await ask(G, { p, title: `Prédateur (${CARD[ctx.card].fr}) : dévorer quel jeton ? (vous gagnez ${gain} ${GROUP_FR[g]} de votre réserve)`, targets: Object.fromEntries(opts.map(x => ['release:' + x, x])), options: [...opts.map(x => ({ v: x, label: GROUP_FR[x] })), { v: null, label: 'Ne pas dévorer' }] });
  if (!v) return;
  await UI.anim(G, { t: 'lose', p, g: v, from: 'release:' + v });
  P.release[v]--; P.supply[v]++;
  const k = Math.min(2, P.supply[g]);
  for (let j = 0; j < k; j++) { await UI.anim(G, { t: 'fly', p, g, from: 'supply:' + g, to: 'release:' + g, quick: true }); P.supply[g]--; P.release[g]++; }
  log(G, `${pname(G, p)} dévore un ${GROUP_FR[v]} et gagne ${k} ${GROUP_FR[g]}.`);
}
async function doMigration(G, p, n) {
  let moved = 0;
  for (let k = 0; k < n; k++) {
    const targets = {};
    G.ring.tokens.forEach((arr, sec) => arr.forEach((t, i) => { if (t.p === p) targets[`ringtok:${sec}:${i}`] = [sec, i]; }));
    if (!Object.keys(targets).length) { if (k === 0) log(G, `${pname(G, p)} n'a aucun jeton sur le cercle arctique.`); return; }
    const v = await ask(G, { p, title: `Migration ${k + 1}/${n} : choisissez un jeton sur le cercle arctique`, targets, options: [{ v: null, label: 'Arrêter la migration' }] });
    if (!v) return;
    const [sec, i] = v, tok = G.ring.tokens[sec][i];
    let dest = (sec + 1) % 6; const path = [dest];
    if (tok.g === 'bird' || tok.g === 'land') { let guard = 0; while (G.ring.ice[dest] == null && guard++ < 6) { dest = (dest + 1) % 6; path.push(dest); } }
    await UI.anim(G, { t: 'path', p, g: tok.g, from: `ringtok:${sec}:${i}`, path: ['ring:' + dest] });
    G.ring.tokens[sec].splice(i, 1); G.ring.tokens[dest].push(tok); 
    log(G, `${pname(G, p)} migre un ${GROUP_FR[tok.g]} vers ${G.ring.ice[dest] != null ? 'la banquise ' + G.ring.ice[dest] : 'une zone de fonte'}.`);
    ST(G, p).migrations++;
    await runEffects(G, p, bonusToEffects(ringBonus(G, dest)), { ringToken: { sec: dest, tok }, src: 'migration', from: 'ring:' + dest });
  }
}

// ---------- action Faune ----------
async function playFauna(G, p, red = 0, o = {}) {
  const P = G.players[p];
  for (;;) {
    const playable = P.hand.filter(id => prereqOk(G, p, CARD[id]) && P.hand.length - 1 >= Math.max(0, CARD[id].cost - red));
    if (!playable.length) { log(G, `${pname(G, p)} ne peut jouer aucune carte.`); return false; }
    const id = await ask(G, { p, title: `Jouer une carte Faune${red ? ` (réduction −${red})` : ''} : cliquez la carte dans votre main`, targets: Object.fromEntries(playable.map(x => ['hand:' + x, x])), options: o.optional ? [{ v: null, label: 'Ne pas jouer' }] : [] });
    if (!id) return false;
    const c = CARD[id], cost = Math.max(0, c.cost - red), idx = P.hand.indexOf(id);
    await UI.anim(G, { t: 'card', p, id, from: 'hand:' + id, to: `col:${c.col}:0` });
    P.hand.splice(idx, 1); P.cols[c.col].unshift(id);
    let disc = [];
    if (cost > 0) {
      const r = await ask(G, { p, title: `${c.fr} : payez ${cost} carte${cost > 1 ? 's' : ''} de votre main`, multi: cost, targets: Object.fromEntries(P.hand.map(x => ['hand:' + x, x])), options: [{ v: 'back', label: 'Reprendre la carte' }] });
      if (r === 'back') { P.cols[c.col].shift(); P.hand.splice(idx, 0, id); continue; }
      disc = r;
    }
    await discardCards(G, p, disc);
    log(G, `${pname(G, p)} joue <i>${c.fr}</i> (${c.col === 'L' ? 'longue' : 'courte'}, coût ${cost}).`);
    await runEffects(G, p, c.play, { card: id, depth: o.depth });
    await checkFlips(G, p);
    return true;
  }
}
async function checkFlips(G, p) {
  const P = G.players[p];
  for (const col of ['L', 'S']) {
    if (P.gen[col]) continue;
    const aid = P.genId && P.genId[col];
    if (aid ? !asymCondOk(G, p, ASYM[aid].cond) : P.cols[col].length < GEN[col].flipAt) continue;
    const ref = 'G' + col, c = P.cols[col];
    await UI.anim(G, { t: 'genflip', p, col, idx: c.indexOf(ref) });
    P.gen[col] = true; c.splice(c.indexOf(ref), 1); c.unshift(ref);
    log(G, `${pname(G, p)} retourne sa carte Génération ${col === 'L' ? 'longue' : 'courte'} !`);
  }
}

// ---------- Colonisation ----------
function spaceFree(G, sp) { return sp.shared || !(G.map.tokens[sp.id] && G.map.tokens[sp.id].length); }
function canAffordCost(G, p, cost) {
  if (!cost) return true; const m = cost.match(/^x([cf])(\d)$/), P = G.players[p];
  return m[1] === 'c' ? P.hand.length >= +m[2] : P.rflora >= +m[2];
}
// une action est-elle faisable ? (sinon elle est grisée et ne peut pas être choisie)
function canDoAction(G, p, a) {
  const P = G.players[p];
  switch (a) {
    case 'fauna': return canPlayAny(G, p, 0);
    case 'migration': return G.ring.tokens.some(arr => arr.some(t => t.p === p));
    case 'colony': {
      if (P.rflora < 1) return false;
      const M = buildMap(G);
      return GROUPS.some(g => P.release[g] > 0 && Object.values(M.spaces).some(sp => sp.g.includes(g) && spaceFree(G, sp) && canAffordCost(G, p, sp.cost)));
    }
    default: return true;
  }
}
async function useSixth(G, p) {
  const P = G.players[p];
  const ok = await ask(G, { p, title: 'Sixième sens : utiliser votre jeton pour regarder le prochain événement d\'une région ?', options: [{ v: 1, label: 'Utiliser le Sixième sens', primary: true }, { v: 0, label: 'Annuler' }] });
  if (!ok) return;
  const regs = REGIONS.filter(r => G.evPiles[r].length);
  const r = await ask(G, { p, title: 'Sixième sens : cliquez la région dont vous voulez connaître le prochain événement', targets: Object.fromEntries(regs.map(x => ['region:' + x, x])), options: regs.map(x => ({ v: x, label: REGION_FR[x] })), regions: regs });
  const k = G.evPiles[r][0];
  P.sixth = false; P.sixthSeen = { r, k }; if (!G._sim && UI.hidden) UI.hidden(G, p);
  log(G, `${pname(G, p)} utilise son jeton Sixième sens (${REGION_FR[r]}).`);
  await UI.anim(G, { t: 'sixth', p, r, k });
}
async function colonize(G, p) {
  const P = G.players[p], M = buildMap(G);
  if (P.rflora < 1) { log(G, `${pname(G, p)} n'a pas de flore à défausser : colonisation impossible.`); return false; }
  const groups = GROUPS.filter(g => P.release[g] > 0);
  if (!groups.length) { log(G, `${pname(G, p)} n'a aucun jeton Faune dans sa zone de libération.`); return false; }
  let g;
  for (;;) {
    // le jeton Sixième sens est utilisable dès le début de la colonisation
    const canSix0 = G.opts.sixth && P.sixth && G.round < 4 && REGIONS.some(r => G.evPiles[r].length);
    const tg = Object.fromEntries(groups.map(x => ['release:' + x, x])); if (canSix0) tg['sixth:' + p] = '__sixth';
    g = await ask(G, { p, title: 'Colonisation : défaussez 1 flore et choisissez un groupe' + (canSix0 ? ' — ou cliquez votre jeton Sixième sens' : ''), targets: tg, options: groups.map(x => ({ v: x, label: GROUP_FR[x] + ` (${P.release[x]})` })) });
    if (g === '__sixth') { await useSixth(G, p); continue; }
    break;
  }
  if (!g) return false;
  P.rflora--; G.flora++;
  log(G, `${pname(G, p)} colonise avec ses ${GROUP_FR[g]}.`);
  let placed = 0;
  while (P.release[g] > 0) {
    const targets = {};
    for (const sp of Object.values(M.spaces)) if (sp.g.includes(g) && spaceFree(G, sp) && canAffordCost(G, p, sp.cost)) targets['space:' + sp.id] = sp.id;
    if (!Object.keys(targets).length) { log(G, 'Plus aucun espace disponible.'); break; }
    const canSix = G.opts.sixth && P.sixth && G.round < 4 && REGIONS.some(r => G.evPiles[r].length);
    if (canSix) targets['sixth:' + p] = '__sixth';
    const sid = await ask(G, { p, title: `Placez un ${GROUP_FR[g]} (${P.release[g]} restant${P.release[g] > 1 ? 's' : ''})${canSix ? ' — ou cliquez votre jeton Sixième sens' : ''}`, targets, options: [{ v: null, label: 'Terminer la colonisation' }] });
    if (sid === '__sixth') { await useSixth(G, p); continue; }
    if (!sid) break;
    await placeToken(G, p, g, sid);
    if (++placed >= 4) (P.flags = P.flags || {}).colo4 = true; // Génération asymétrique n°10
  }
  return true;
}
async function placeToken(G, p, g, sid) {
  const P = G.players[p], M = buildMap(G), sp = M.spaces[sid];
  if (sp.cost) {
    const m = sp.cost.match(/^x([cf])(\d)$/);
    if (m[1] === 'c') await discardCards(G, p, await chooseCards(G, p, +m[2], `Coût de l'espace : défaussez ${m[2]} carte(s)`));
    else await payFlora(G, p, +m[2]);
  }
  await UI.anim(G, { t: 'fly', p, g, from: 'release:' + g, to: 'space:' + sid });
  P.release[g]--; (G.map.tokens[sid] = G.map.tokens[sid] || []).push({ p, g });
  log(G, `${pname(G, p)} place un ${GROUP_FR[g]} en ${REGION_FR[sp.region]} (sous-région ${sp.sub}).`);
  await runEffects(G, p, bonusToEffects(sp.b), { src: 'colony', from: 'space:' + sid });
  for (const L of M.adj[sid]) {
    const other = L.a === sid ? L.b : L.a;
    const ot = G.map.tokens[other]; if (!ot || !ot.length || M.spaces[other].shared) continue;
    const q = ot[0].p;
    log(G, `Connexion créée ${q === p ? '' : 'avec ' + pname(G, q) + ' '}: ${bonusText(L.bonus) || 'aucun bonus'}.`);
    const be = bonusToEffects(L.bonus);
    await UI.anim(G, { t: 'gain', p, from: [sid, other], effs: G.players.length === 2 ? [{ t: 'bp', n: 1 }, ...be] : be });
    if (q !== p && be.length) await UI.anim(G, { t: 'gain', p: q, from: [sid, other], effs: G.players[q].automa ? be.filter(e => e.t === 'bp') : be });
    if (G.players.length === 2) gainBP(G, p, 1, 'connexion à 2 joueurs', 'colony');
    await runEffects(G, p, be, { src: 'colony', quiet: true });
    if (q !== p) await runEffects(G, q, bonusToEffects(L.bonus).filter(e => !G.players[q].automa || e.t === 'bp'), { src: 'colony', quiet: true });
  }
}

// ---------- actions ----------
async function doAction(G, p, a) {
  const ok = await doAction0(G, p, a);
  if (ok && (a === 'colony' || a === 'fauna')) ST(G, p)[a]++;
  return ok;
}
async function doAction0(G, p, a) {
  switch (a) {
    case 'fauna': return playFauna(G, p, 0, { optional: false });
    case 'discovery': await drawCards(G, p, 2); return true;
    case 'flora': await runEffects(G, p, [{ t: 'flora', n: 2 }]); return true;
    case 'wheels2': await clickWheels(G, p, 2); return true;
    case 'wheelmig': await clickWheels(G, p, 1); await doMigration(G, p, 1); return true;
    case 'migration': await doMigration(G, p, 2); return true;
    case 'ability': case 'repro': {
      const P = G.players[p];
      const col = await ask(G, { p, title: a === 'ability' ? 'Habileté : quelle colonne ?' : 'Reproduction : quelle colonne ?', targets: { 'col:L:0': 'L', 'col:S:0': 'S' }, options: [{ v: 'L', label: 'Colonne longue : ' + cardLabel(P.cols.L[0]) }, { v: 'S', label: 'Colonne courte : ' + cardLabel(P.cols.S[0]) }] });
      if (a === 'ability') await activateColumn(G, p, col); else { await reproduceColumn(G, p, col); await drawCards(G, p, 1); }
      return true;
    }
    case 'colony': return colonize(G, p);
  }
}
function availableActions(G, space) { return ACTION_SPACES[space].w.map(([w, q]) => ACTION_WHEELS[w][((q - G.wheelsRot[w]) % 4 + 4) % 4]); }

// ---------- boucle de jeu ----------
async function step(G) {
  await step0(G);
  if (G.players) for (let q = 0; q < G.players.length; q++) await checkFlips(G, q);
}
async function step0(G) {
  const n = G.players.length;
  if (G.phase === 'setup') {
    // un joueur à la fois
    const p = G.step;
    const P = G.players[p];
    if (isSolo(G) && !G.soloReady) { G.soloReady = true; await soloSetup(G); }
    if (G.opts.advanced) {
      await drawCards(G, p, 8, true);
      if (G.opts.asym && G.asymDeck && G.asymDeck.length) {
        const three = G.asymDeck.splice(0, 3);
        const id = await ask(G, { p, kind: 'asym', title: 'Générations asymétriques : choisissez 1 carte Génération parmi ces 3', cards: three.map(i => 'A' + i), targets: Object.fromEntries(three.map(i => ['asym:' + i, i])) });
        await UI.anim(G, { t: 'asymswap', p, id, col: ASYM[id].col, idx: P.cols[ASYM[id].col].indexOf('G' + ASYM[id].col) });
        P.genId[ASYM[id].col] = id;
        log(G, `${pname(G, p)} prend une Génération ${ASYM[id].col === 'L' ? 'longue' : 'courte'} asymétrique (n°${id}).`);
      }
      let ok = P.hand.filter(id => !CARD[id].pre.length && P.hand.length - 1 >= CARD[id].cost);
      while (!ok.length) { G.discard.push(...P.hand.splice(0)); await drawCards(G, p, 8, true); ok = P.hand.filter(id => !CARD[id].pre.length && P.hand.length - 1 >= CARD[id].cost); }
      for (;;) {
        const id = await ask(G, { p, title: 'Mise en place avancée : cliquez votre première carte Faune', targets: Object.fromEntries(ok.map(x => ['hand:' + x, x])) });
        const cc = CARD[id], idx = P.hand.indexOf(id);
        await UI.anim(G, { t: 'card', p, id, from: 'hand:' + id, to: `col:${cc.col}:0` });
        P.hand.splice(idx, 1); P.cols[cc.col].unshift(id);
        let disc = [];
        if (cc.cost > 0) {
          const r = await ask(G, { p, title: `${cc.fr} : payez ${cc.cost} carte${cc.cost > 1 ? 's' : ''} de votre main`, multi: cc.cost, targets: Object.fromEntries(P.hand.map(x => ['hand:' + x, x])), options: [{ v: 'back', label: 'Reprendre la carte' }] });
          if (r === 'back') { P.cols[cc.col].shift(); P.hand.splice(idx, 0, id); continue; }
          disc = r;
        }
        await discardCards(G, p, disc); P.startCard = id; break;
      }
    } else await drawCards(G, p, 5, true);
    const c = CARD[P.startCard];
    if (!G.opts.advanced) P.cols[c.col].unshift(c.id);
    const six = G.ring.ice.indexOf(6);
    for (let k = 0; k < 2; k++) { if (P.supply[c.group] > 0) { P.supply[c.group]--; G.ring.tokens[six].push({ p, g: c.group }); } }
    log(G, `${pname(G, p)} commence avec <i>${c.fr}</i>.`);
    await runEffects(G, p, c.play, { card: c.id });
    await checkFlips(G, p);
    G.step++;
    if (G.step >= n || (isSolo(G) && G.step >= 1)) { G.phase = 'leader'; G.step = 0; log(G, `— Manche 1 — Majorités : ${G.doubles[0].map(r => REGION_FR[r]).join(' & ')}.`); }
    return;
  }
  if (G.phase === 'leader') {
    const p = G.leader;
    if (G.players[p].automa) { await automaLeaderStep(G); G.phase = 'act'; G.step = 0; return; }
    const free = [0, 1, 2, 3, 4, 5].filter(i => !G.markers.placed.includes(i) && i !== G.markers.stackPos);
    const human = !G.players[p].ai, backOpt = human ? [{ v: 'back', label: '↶ Replacer la pile ailleurs' }] : [];
    let sp;
    for (;;) {
      sp = await ask(G, { p, title: `Meneur : placez la pile de marqueurs (tour ${G.turn + 1}/5)`, targets: Object.fromEntries(free.map(i => ['aspace:' + i, i])) });
      // la pile se déplace tout de suite, puis on choisit une roue et un sens avec les flèches
      const pos0 = G.markers.stackPos, placed0 = G.markers.placed.length;
      if (G.markers.stackPos != null) G.markers.placed.push(G.markers.stackPos);
      G.markers.stackPos = sp;
      const targets = {};
      for (const [w] of ACTION_SPACES[sp].w) for (const d of [1, -1]) {
        const save = G.wheelsRot[w]; G.wheelsRot[w] = (save + d + 4) % 4; const acts = availableActions(G, sp); G.wheelsRot[w] = save;
        targets[`wrot:${w}:${d}`] = { v: [w, d], acts };
      }
      let back = false;
      for (;;) {
        const r = await ask(G, { p, title: 'Tournez une des deux roues reliées d\'un quart de tour : cliquez une flèche', targets: Object.fromEntries(Object.entries(targets).map(([k, o]) => [k, o.v])), rot: targets, wheels: ACTION_SPACES[sp].w.map(x => x[0]), options: backOpt });
        if (r === 'back') { back = true; break; }
        const [w, d] = r;
        G.wheelsRot[w] = (G.wheelsRot[w] + d + 4) % 4;
        const acts = availableActions(G, sp);
        const ok = await ask(G, { p, title: `Rotation choisie : ${ACTION_FR[acts[0]]} + ${ACTION_FR[acts[1]]}. Valider ?`, icons: acts, wheels: [w], options: [{ v: 1, label: 'Valider', primary: true }, { v: 0, label: 'Choisir un autre sens' }, ...backOpt] });
        if (ok === 1) break;
        G.wheelsRot[w] = (G.wheelsRot[w] - d + 4) % 4;
        if (ok === 'back') { back = true; break; }
      }
      if (!back) break;
      G.markers.stackPos = pos0; G.markers.placed.length = placed0; // on reprend la pile
    }
    G.avail = availableActions(G, sp);
    log(G, `${pname(G, p)} (meneur) : ${ACTION_FR[G.avail[0]]} + ${ACTION_FR[G.avail[1]]}.`);
    G.phase = 'act'; G.step = 0; return;
  }
  if (G.phase === 'specact') { G.deck = G.sim.sub[G.specP]; await actTurn(G, G.specP, G.specLeader); G.sim.sub[G.specP] = G.deck; G.deck = []; G.phase = 'specdone'; return; }
  if (G.phase === 'specdone') return;
  if (G.phase === 'act') {
    let p = (G.leader + G.step) % n, isLeader = G.step === 0;
    if (isSolo(G)) { // l'Automa agit toujours en premier
      if (G.step === 0) { await automaActStep(G, G.leader === HUMAN); G.step = 1; return; }
      p = HUMAN; isLeader = G.leader === HUMAN;
    }
    if (!isSolo(G) && G.step === 0 && G.opts.simul && n >= 2 && !G.avail.includes('colony')) {
      const order = [...Array(n).keys()].map(i => (G.leader + i) % n);
      await simulTurn(G, order); G.step = n - 1;
    } else await actTurn(G, p, isLeader);
    G.step++;
    if (G.step >= n) {
      G.turn++; const last = G.leader; G.leader = (G.leader + 1) % n; G.lastLeader = last;
      if (G.turn >= 5) { G.phase = 'end'; G.step = 0; } else G.phase = 'leader';
    }
    return;
  }
  if (G.phase === 'end') return endRoundStep(G);
}

// tour d'un joueur pendant la phase d'actions (meneur : ses 2 actions ; autres : une action du meneur ou piocher)
async function actTurn(G, p, isLeader) {
  if (isLeader) {
    const rest = [...G.avail];
    while (rest.length) {
      const okA = rest.map(a => canDoAction(G, p, a));
      if (!okA.some(Boolean)) { for (const a of rest) log(G, `${pname(G, p)} ne peut pas faire ${ACTION_FR[a]}.`); break; }
      let i;
      if (rest.length === 2 && okA[0] && okA[1]) i = await ask(G, { p, title: 'Meneur : cliquez l\'action à faire en premier', boxes: true, options: rest.map((a, k) => ({ v: k, label: ACTION_FR[a], icons: [a] })) });
      else if (rest.length === 2) { i = okA[0] ? 0 : 1; await ask(G, { p, title: 'Meneur : une seule action est possible', boxes: true, options: rest.map((a, k) => ({ v: k, label: ACTION_FR[a], icons: [a], disabled: !okA[k] })) }); }
      else { i = 0; await ask(G, { p, title: 'Meneur : il reste cette action', boxes: true, options: [{ v: 0, label: ACTION_FR[rest[0]], icons: [rest[0]] }] }); }
      const act = rest.splice(i, 1)[0];
      if (!(await doAction(G, p, act))) log(G, `${pname(G, p)} ne fait pas ${ACTION_FR[act]}.`);
    }
  } else {
    const opts = [...new Set(G.avail)].map(a => ({ v: a, label: ACTION_FR[a], icons: [a], disabled: !canDoAction(G, p, a) }));
    const a = await ask(G, { p, title: 'Choisissez une des actions du meneur, ou piochez 1 carte', boxes: true, options: [...opts, { v: null, label: 'Piocher 1 carte', icons: ['draw1'] }] });
    if (!a) { log(G, `${pname(G, p)} pioche 1 carte.`); await drawCards(G, p, 1); }
    else if (!(await doAction(G, p, a))) log(G, `${pname(G, p)} ne fait pas ${ACTION_FR[a]}.`);
  }
  if (!G._sim && G._simP == null && UI.confirmTurn) await UI.confirmTurn(G, p);
}
// ---------- tour simultané (en ligne, sans Colonisation) ----------
// chaque joueur prépare son tour sur son appareil, sur une copie de la partie ; la pioche est distribuée à l'avance
// entre les joueurs pour que les cartes de l'un ne dépendent pas de l'autre. Puis on résout dans l'ordre normal.
async function simulTurn(G, order) {
  const sub = {}; order.forEach(p => sub[p] = []);
  for (let k = 0; k < 12 * order.length && G.deck.length; k++) sub[order[k % order.length]].push(G.deck.pop());
  order.forEach(p => sub[p].reverse());
  G.sim = { sub, key: `${G.round}-${G.turn}`, order };
  const feeds = (!G._sim && UI.simulCollect) ? await UI.simulCollect(G, order) : null;
  for (const p of order) {
    const deck0 = G.deck; G.deck = G.sim.sub[p];
    Object.defineProperty(G, '_feed', { configurable: true, writable: true, enumerable: false, value: feeds && feeds[p] ? { p, q: feeds[p].slice() } : null });
    Object.defineProperty(G, '_simP', { configurable: true, writable: true, enumerable: false, value: p });
    try { await actTurn(G, p, p === order[0]); }
    finally { G.sim.sub[p] = G.deck; G.deck = deck0; G._feed = null; G._simP = null; }
  }
  for (const p of [...order].reverse()) G.deck.push(...G.sim.sub[p]);
  delete G.sim;
}
// secteur de la prochaine tuile banquise qui fondra (1, puis 2, puis 3)
function nextMeltSec(G) { for (const v of [1, 2, 3]) { const s = G.ring.ice.indexOf(v); if (s >= 0) return s; } return -1; }
const END_STEPS = ['melt', 'majority', 'collapse', 'endangered', 'events', 'prepare'];
async function endRoundStep(G) {
  const R = G.round, cfg = END_ROUND[R], n = G.players.length;
  const st = END_STEPS[G.step];
  const order = [...Array(n).keys()].map(i => (G.lastLeader + i) % n);
  if (st === 'melt') {
    if (cfg.melt) {
      const sec = G.ring.ice.indexOf(cfg.melt);
      if (sec >= 0) {
        if (isSolo(G)) await automaMelt(G, sec);
        for (const t of G.ring.tokens[sec]) G.players[t.p].supply[t.g]++;
        if (G.ring.tokens[sec].length) log(G, `${G.ring.tokens[sec].length} jeton(s) disparaissent avec la banquise.`);
        await UI.anim(G, { t: 'melt', sec });
        G.ring.tokens[sec] = []; G.ring.ice[sec] = null; log(G, `— Fin de manche ${R} — La banquise ${cfg.melt} fond.`);
        const nm = nextMeltSec(G); if (nm >= 0) await UI.anim(G, { t: 'floemove', from: sec, to: nm });
      }
    } else log(G, `— Fin de manche ${R} —`);
    G.step++; return;
  }
  if (st === 'majority') {
    const regs = R === 4 ? REGIONS : G.doubles[R - 1];
    for (const r of regs) {
      const { cnt, pts } = majorityPreview(G, r, R);
      G.majShow = r; await UI.anim(G, { t: 'majority', r, R, cnt, pts }); G.majShow = null;
      for (let q = 0; q < n; q++) if (pts[q]) gainBP(G, q, pts[q], `majorité ${REGION_FR[r]}`, 'maj');
      log(G, `Majorité ${REGION_FR[r]} : ${[...Array(n).keys()].filter(q => cnt[q]).sort((a, b) => cnt[b] - cnt[a]).map(q => `${G.players[q].name} ${cnt[q]}`).join(', ') || 'personne'}.`);
    }
    G.step++; return;
  }
  if (st === 'collapse') {
    if (cfg.collapse) {
      const p = order[G.sub || 0];
      if (!G.players[p].automa) for (const g of GROUPS) if (G.players[p].supply[g] === 0) await collapse(G, p, g);
      G.sub = (G.sub || 0) + 1; if (G.sub < n) return; G.sub = 0;
    }
    G.step++; return;
  }
  if (st === 'endangered') {
    const p = order[G.sub || 0], P = G.players[p];
    const ends = [...P.cols.L, ...P.cols.S].filter(x => typeof x === 'number' && CARD[x].end);
    if (ends.length) {
      const canPay = P.rflora >= ends.length;
      const v = await ask(G, { p, title: `Espèces menacées : ${ends.length} carte(s) en danger. Payer ${ends.length} flore${R === 4 ? ` (et gagner ${2 * ends.length} PB)` : ''} ou défausser 1 carte en danger ?`, options: [...(canPay ? [{ v: 'pay', label: `Payer ${ends.length} flore` }] : []), { v: 'lose', label: 'Défausser 1 carte en danger' }] });
      if (v === 'pay') { await payFlora(G, p, ends.length); ST(G, p).floraEnd += ends.length; log(G, `${pname(G, p)} protège ses espèces menacées.`); if (R === 4) gainBP(G, p, 2 * ends.length, 'espèces menacées'); }
      else {
        const targets = {}; for (const col of ['L', 'S']) P.cols[col].forEach((ref, i) => { if (typeof ref === 'number' && CARD[ref].end) targets[`col:${col}:${i}`] = [col, i]; });
        const [col, i] = await ask(G, { p, title: 'Choisissez l\'espèce qui s\'éteint', targets });
        const ref = P.cols[col].splice(i, 1)[0]; G.discard.push(ref); log(G, `${pname(G, p)} perd <i>${CARD[ref].fr}</i> (extinction).`);
      }
    }
    G.sub = (G.sub || 0) + 1; if (G.sub < n) return; G.sub = 0;
    G.step++; return;
  }
  if (st === 'events') {
    if (cfg.events) await runEvents(G, G.doubles[R - 1], order);
    G.step++; return;
  }
  if (st === 'prepare') {
    if (R === 4) { await finalScoring(G); return; }
    G.round++; G.turn = 0; G.markers = { stackPos: null, placed: [] };
    G.phase = 'leader'; G.step = 0;
    log(G, `— Manche ${G.round} — Majorités : ${G.round === 4 ? 'les 3 régions' : G.doubles[G.round - 1].map(r => REGION_FR[r]).join(' & ')}.`);
  }
}
function majorityPreview(G, r, R) {
  const n = G.players.length, M = buildMap(G), cnt = Array(n).fill(0), pts = Array(n).fill(0), vals = END_ROUND[R || G.round].maj;
  for (const [sid, arr] of Object.entries(G.map.tokens)) if (M.spaces[sid] && M.spaces[sid].region === r) for (const t of arr) cnt[t.p]++;
  const ranked = [...Array(n).keys()].filter(i => cnt[i] > 0).sort((a, b) => cnt[b] - cnt[a]);
  let pos = 0, i = 0;
  while (i < ranked.length) {
    let j = i; while (j < ranked.length && cnt[ranked[j]] === cnt[ranked[i]]) j++;
    const tied = ranked.slice(i, j); let sum = 0; for (let k = pos; k < pos + tied.length; k++) sum += vals[k] || 0;
    for (const q of tied) pts[q] = Math.ceil(sum / tied.length);
    pos += tied.length; i = j;
  }
  return { cnt, pts, vals };
}
async function collapse(G, p, g) {
  const P = G.players[p];
  log(G, `Effondrement : ${pname(G, p)} n'a plus de ${GROUP_FR[g]} en réserve.`);
  (P.flags = P.flags || {}).collapse = true;
  for (let k = 0; k < 3; k++) {
    const targets = {};
    for (const [sid, arr] of Object.entries(G.map.tokens)) arr.forEach((t, i) => { if (t.p === p && t.g === g) targets[`maptok:${sid}:${i}`] = ['map', sid, i]; });
    G.ring.tokens.forEach((arr, sec) => arr.forEach((t, i) => { if (t.p === p && t.g === g) targets[`ringtok:${sec}:${i}`] = ['ring', sec, i]; }));
    if (P.release[g] > 0) targets['release:' + g] = ['release'];
    for (const col of ['L', 'S']) P.wheels[col].forEach((t, i) => { if (t && t.k === 'fauna' && t.g === g) targets[`wslot:${col}:${i}`] = ['wheel', col, i]; });
    if (!Object.keys(targets).length) break;
    const v = await ask(G, { p, title: `Effondrement ${GROUP_FR[g]} : retirez un jeton (${k + 1}/3)`, targets });
    await UI.anim(G, { t: 'lose', p, g, from: v[0] === 'map' ? `maptok:${v[1]}:${v[2]}` : v[0] === 'ring' ? `ringtok:${v[1]}:${v[2]}` : v[0] === 'release' ? 'release:' + g : `wslot:${v[1]}:${v[2]}` });
    if (v[0] === 'map') G.map.tokens[v[1]].splice(v[2], 1);
    else if (v[0] === 'ring') G.ring.tokens[v[1]].splice(v[2], 1);
    else if (v[0] === 'release') P.release[g]--;
    else P.wheels[v[1]][v[2]] = null;
    P.supply[g]++;
  }
  await runEffects(G, p, [{ t: 'flora', n: 2 }, { t: 'draw', n: 4 }]);
}
// Événements de fin de manche : les 2 sous-régions touchées sont entourées de rouge, chaque joueur clique les animaux
// qu'il sauve (1 flore chacun), les autres retournent dans sa réserve, puis les tuiles Événement se posent.
async function runEvents(G, regs, order) {
  const evs = regs.map(r => ({ r, k: G.evPiles[r][0] })).filter(e => e.k);
  if (!evs.length) return;
  for (const e of evs) log(G, `Événement en ${REGION_FR[e.r]} : <b>${EVENTS[e.r][e.k].name}</b> (sous-région ${e.k}).`);
  G.evShow = evs.map(e => [e.r, e.k]);
  await UI.anim(G, { t: 'evshow' });
  const M = buildMap(G), hit = new Set(), affected = new Set();
  for (const e of evs) for (const s of Object.values(M.spaces)) if (s.region === e.r && s.sub === e.k) { hit.add(s.id); affected.add(s.id); }
  for (const L of M.links) { if (hit.has(L.a)) affected.add(L.b); if (hit.has(L.b)) affected.add(L.a); }
  const fleeSecs = (sp, t) => { let secs = ringSections(sp.region); if (sp.sub === 1) secs = [secs[0]]; else if (sp.sub === 3) secs = [secs[1]]; if (t.g === 'bird' || t.g === 'land') secs = secs.filter(s => G.ring.ice[s] != null); return secs; };
  const mine = p => { const out = []; for (const sid of affected) (G.map.tokens[sid] || []).forEach((t, i) => { if (t.p === p) out.push({ sid, i, t }); }); return out; };
  for (const p of order) {
    const P = G.players[p];
    if (P.automa) { // un seul jeton sauvé par événement : le plus à gauche, remis sur la roue de l'Automa
      for (const e of evs) {
        const pick = automaRescuePick(G, M, mine(p).filter(o => M.spaces[o.sid].region === e.r));
        const w = G.players[HUMAN].wheels.A, j = w ? w.findIndex(x => !x) : -1;
        if (!pick || j < 0) continue;
        await UI.anim(G, { t: 'fly', p, g: pick.t.g, from: `maptok:${pick.sid}:${pick.i}`, to: `wslot:A:${j}`, toP: HUMAN });
        G.map.tokens[pick.sid].splice(pick.i, 1); w[j] = { k: 'fauna', g: pick.t.g, a: true }; ST(G, p).saved++;
        log(G, `L'Automa sauve un ${GROUP_FR[pick.t.g]} sur sa roue.`);
      }
    }
    for (;;) {
      if (P.automa) break;
      const savable = mine(p).filter(o => fleeSecs(M.spaces[o.sid], o.t).length);
      if (!savable.length || P.rflora < 1) break;
      const v = await ask(G, { p, title: `Événement : cliquez un animal menacé pour le sauver (1 flore chacun, il vous reste ${P.rflora} flore)`, targets: Object.fromEntries(savable.map(o => [`maptok:${o.sid}:${o.i}`, [o.sid, o.i]])), options: [{ v: null, label: 'Terminer le sauvetage' }] });
      if (!v) break;
      const [sid, i] = v, t = G.map.tokens[sid][i], sp = M.spaces[sid], secs = fleeSecs(sp, t);
      const sec = secs.length === 1 ? secs[0] : await ask(G, { p, title: `Sauvetage : sur quelle banquise fuit votre ${GROUP_FR[t.g]} ?`, targets: Object.fromEntries(secs.map(s => ['ring:' + s, s])), options: secs.map(s => ({ v: s, label: `${G.ring.ice[s] != null ? 'Banquise ' + G.ring.ice[s] : 'Zone de fonte'} (${bonusText(ringBonus(G, s))})` })) });
      await UI.anim(G, { t: 'fly', p, g: t.g, from: `maptok:${sid}:${i}`, to: 'ring:' + sec });
      await payFlora(G, p, 1); G.map.tokens[sid].splice(i, 1); G.ring.tokens[sec].push(t); ST(G, p).saved++;
      log(G, `${pname(G, p)} sauve un ${GROUP_FR[t.g]} vers le cercle arctique.`);
      await runEffects(G, p, bonusToEffects(ringBonus(G, sec)), { ringToken: { sec, tok: t } });
    }
    // animaux non sauvés : retour dans la réserve du joueur
    for (let rest = mine(p); rest.length; rest = mine(p)) {
      const o = rest[rest.length - 1];
      await UI.anim(G, { t: 'lose', p, g: o.t.g, from: `maptok:${o.sid}:${o.i}` });
      G.map.tokens[o.sid].splice(o.i, 1); P.supply[o.t.g]++; ST(G, p).lost++;
      log(G, `${pname(G, p)} perd un ${GROUP_FR[o.t.g]}.`);
    }
  }
  G.evShow = null;
  for (const e of evs) {
    G.evPiles[e.r].shift();
    for (const sid of hit) if (M.spaces[sid].region === e.r) delete G.map.tokens[sid];
    G.map.pieces[e.r][e.k - 1] = 'E';
    await UI.anim(G, { t: 'evtile', r: e.r, k: e.k });
  }
}
async function finalScoring(G) {
  for (let p = 0; p < G.players.length; p++) await UI.anim(G, { t: 'finalpv', p });
  G.over = true; G.phase = 'over';
  log(G, '— Décompte final —');
  G.final = G.players.map((P, p) => {
    const rel = Object.values(P.release).reduce((a, b) => a + b, 0) + P.rflora;
    const wh = [...P.wheels.L, ...P.wheels.S].filter(Boolean).length;
    const cards = [...P.cols.L, ...P.cols.S].filter(x => typeof x === 'number');
    const vp = cards.reduce((a, id) => a + CARD[id].vp, 0);
    const af = P.automa ? automaFinal(G, p) : null;
    const st = ST(G, p), row = { p, base: P.bp, rel: af ? af.rel : rel, wheels: af ? 0 : Math.floor(wh / 2), cards: af ? af.cards : vp, nCards: af ? af.nCards : cards.length, start: START_BP[G.players.length][p], ends: cards.filter(id => CARD[id].end).length, st };
    row.total = P.bp + row.rel + row.wheels + row.cards; P.bp = row.total;
    log(G, `${pname(G, p)} : ${row.base} + ${row.rel} (${P.automa ? "jetons" : "zone"}) + ${row.wheels} (roues) + ${row.cards} (cartes) = <b>${row.total} PB</b>.`);
    return row;
  });
  const best = [...G.final].sort((a, b) => b.total - a.total || b.nCards - a.nCards)[0];
  log(G, `🏆 ${pname(G, best.p)} remporte la partie !`);
}

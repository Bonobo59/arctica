// ARCTICA – IA : évaluation pondérée + simulations (rejeu de l'étape en cours), poids entraînés par auto-jeu
'use strict';
const AI_FEATURES = ['pb', 'main', 'faune_lib', 'flore_lib', 'roue_faune', 'roue_flore', 'pv_cartes', 'nb_cartes', 'gen_retournee',
  'en_danger', 'majorites', 'jetons_carte', 'cercle_sur', 'cercle_fonte', 'reserve_vide', 'habiletes_devant', 'badges', 'asym_progres', 'main_jouable', 'pret_colonie', 'main_preparee'];
const AI_FEAT_FR = ['Points de biodiversité', 'Cartes en main', 'Faune libérée', 'Flore libérée', 'Faune sur les roues', 'Flore sur les roues', 'PV des cartes posées', 'Nombre de cartes posées', 'Générations retournées', 'Espèces en danger', 'Majorités probables', 'Jetons sur la carte', 'Jetons sur le cercle', 'Jetons sur la banquise qui fond', 'Groupes épuisés en réserve', 'Habiletés de devant', 'Familles différentes', 'Progrès vers le retournement asymétrique', 'Qualité des cartes jouables en main', 'Prêt à coloniser', 'Cartes en préparation (prérequis en cours)'];
const AI_DEFAULT_W = [1, 0.6, 1.4, 0.8, 0.9, 0.45, 1, 0.8, 2, -0.7, 0.9, 0.6, 0.4, -0.6, -0.4, 0.3, 0.35, 2, 0, 0, 0];
const AI_DEFAULT_OPP = 0.5;
const AI_LEVELS = {
  facile: { rollouts: 0, noise: 0.35, lambda: 0.2 },
  normale: { rollouts: 1, noise: 0, lambda: 0.5, maxCand: 10 },
  difficile: { rollouts: 2, noise: 0, lambda: 0.5, maxCand: 40 }
};
const AI = {
  W: typeof AI_TRAINED !== 'undefined' ? [...AI_TRAINED.w, ...AI_DEFAULT_W.slice(AI_TRAINED.w.length)] : AI_DEFAULT_W.slice(),
  OPP: typeof AI_TRAINED !== 'undefined' ? AI_TRAINED.opp : AI_DEFAULT_OPP,
  LAM: typeof AI_TRAINED !== 'undefined' && AI_TRAINED.lam != null ? AI_TRAINED.lam : undefined,
  snap: null, answers: [], plan: null, stats: { rollouts: 0 },
  beginStep(snapStr) { this.snap = snapStr; this.answers = []; },
  record(v) { this.answers.push(v); }
};

// ---------- évaluation ----------
function effStrength(effs) {
  let v = 0;
  for (const e of effs || []) {
    switch (e.t) {
      case 'bp': v += e.n; break; case 'draw': v += 0.7 * e.n; break; case 'flora': v += 0.5 * e.n; break;
      case 'wheel': v += 0.6 * e.n; break; case 'mig': v += 0.5 * e.n; break; case 'token': v += 1; break;
      case 'act': case 'rep': case 'symb': v += 1.2; break; case 'play': v += 1.5; break; case 'move': v += 0.3; break;
      case 'devour': v += 1; break; case 'bpPer': case 'drawPer': v += 2; break; case 'search': v += 0.8; break;
      case 'payFlora': v -= 0.5 * e.n; break; case 'payCards': v -= 0.6 * e.n; break;
    }
  }
  return v;
}
// avancement vers les prérequis d'une carte (0 à 1)
function prereqProg(G, p, c) { if (!c.pre.length) return 1; let a = 0, b = 0; for (const q of c.pre) { a += Math.min(badgeCount(G, p, q.badge), q.n); b += q.n; } return a / b; }
// une carte posée aide-t-elle une autre carte de la main à remplir ses prérequis ?
function helpsPrereq(G, p, id, other) { const c = CARD[id], o = CARD[other]; return o.pre.some(q => badgeCount(G, p, q.badge) < q.n && (q.badge === c.group || (q.badge === 'end' && c.end) || (q.badge === 'diff' && !badgeCount(G, p, c.group)))); }
// valeur « plan » d'une carte en main : sa valeur pondérée par la faisabilité (prérequis, coût)
function planValue(G, p, id) { const P = G.players[p], c = CARD[id]; return cardValue(id) * Math.pow(prereqProg(G, p, c), 1.5) * Math.min(1, (P.hand.length - 1 + 2) / Math.max(1, c.cost + 1)); }
function cardValue(id) { const c = CARD[id]; return c.vp + 0.35 * effStrength(c.play) + 0.45 * effStrength(c.ability) - 0.15 * c.cost; }
function regionChance(G, r, R) {
  // probabilité qu'une région soit comptée à la manche R (jetons doubles cachés pour le futur)
  if (R === 4) return 1;
  if (R === G.round) return G.doubles[R - 1].includes(r) ? 1 : 0;
  let seen = 0; for (let k = 0; k < G.round; k++) if (G.doubles[k].includes(r)) seen++;
  const left = 3 - G.round; return left > 0 ? Math.max(0, 2 - seen) / left : 0;
}
function aiFeatures(G, p) {
  const P = G.players[p], f = Array(AI_FEATURES.length).fill(0);
  const prog = Math.min(1, ((G.round - 1) * 5 + G.turn) / 20), late = 1 - 0.7 * prog;
  f[0] = P.bp;
  f[1] = Math.min(P.hand.length, 8) * late;
  f[2] = Object.values(P.release).reduce((a, b) => a + b, 0);
  f[3] = P.rflora;
  for (const col of ['L', 'S']) P.wheels[col].forEach((t, i) => { if (!t) return; const adv = (i + 1) / P.wheels[col].length; if (t.k === 'fauna') f[4] += 0.5 + 0.5 * adv; else f[5] += 0.5 + 0.5 * adv; });
  const cards = [...P.cols.L, ...P.cols.S].filter(x => typeof x === 'number');
  f[6] = cards.reduce((a, id) => a + CARD[id].vp, 0);
  f[7] = cards.length * late;
  f[8] = (P.gen.L ? 1 : 0) + (P.gen.S ? 1 : 0);
  f[9] = cards.filter(id => CARD[id].end).length * Math.max(0, 5 - G.round);
  const n = G.players.length;
  for (const r of REGIONS) for (let R = Math.max(1, Math.min(G.round, 4)); R <= 4; R++) {
    const ch = regionChance(G, r, R); if (!ch) continue;
    f[10] += ch * majorityPreview(G, r, R).pts[p];
  }
  for (const arr of Object.values(G.map.tokens)) for (const t of arr) if (t.p === p) f[11] += late;
  const meltSec = G.round <= 3 ? G.ring.ice.indexOf(G.round) : -1;
  G.ring.tokens.forEach((arr, s) => arr.forEach(t => { if (t.p !== p) return; if (s === meltSec) f[13]++; else f[12] += late; }));
  f[14] = GROUPS.filter(g => P.supply[g] === 0).length;
  for (const col of ['L', 'S']) { const ref = P.cols[col][0]; f[15] += late * (typeof ref === 'number' ? effStrength(CARD[ref].ability) : effStrength(genEffects(G, p, col, 'ability'))); }
  f[16] = badgeCount(G, p, 'diff') * late;
  // Générations asymétriques : avancement vers la condition de retournement (0 à 1 par carte non retournée)
  if (P.genId) for (const col of ['L', 'S']) { const id = P.genId[col]; if (id && !P.gen[col]) f[17] += asymProgress(G, p, ASYM[id].cond) * (0.4 + 0.6 * late); }
  // qualité de la main : valeur des 3 meilleures cartes jouables maintenant (prérequis et coût)
  if (P.hand) { const pv = P.hand.filter(id => prereqOk(G, p, CARD[id]) && P.hand.length - 1 >= CARD[id].cost).map(cardValue).sort((a, b) => b - a); f[18] = pv.slice(0, 3).reduce((a, b) => a + b, 0) * late; }
  // prêt à coloniser : jetons du plus gros groupe libéré, si on a de la flore pour payer
  if (P.release) f[19] = (P.rflora > 0 ? 1 : 0.3) * Math.min(4, Math.max(0, ...GROUPS.map(g => P.release[g] || 0))) * late;
  // cartes en préparation : grosses cartes pas encore jouables, pondérées par l'avancement de leurs prérequis
  if (P.hand) { const pv = P.hand.filter(id => !prereqOk(G, p, CARD[id])).map(id => planValue(G, p, id)).sort((a, b) => b - a); f[20] = pv.slice(0, 2).reduce((a, b) => a + b, 0) * late; }
  return f;
}
function asymProgress(G, p, c) {
  const P = G.players[p], ids = [...P.cols.L, ...P.cols.S].filter(x => typeof x === 'number'), cnt = g => ids.filter(i => CARD[i].group === g).length;
  const fr = (a, b) => Math.max(0, Math.min(1, a / b));
  switch (c.t) {
    case 'badges': { let a = 0, b = 0; for (const [g, n] of Object.entries(c.req)) { a += Math.min(cnt(g), n); b += n; } return a / b; }
    case 'mammals': return fr(cnt('land') + cnt('mar'), c.n);
    case 'end': return fr(ids.filter(i => CARD[i].end).length, c.n);
    case 'diff': return fr(new Set(ids.map(i => CARD[i].group)).size, c.n);
    case 'same': return fr(Math.max(0, ...GROUPS.map(cnt)), c.n);
    case 'colL': return fr(P.cols.L.length - 1, c.n - 1);
    case 'colS': return fr(P.cols.S.length - 1, c.n - 1);
    case 'total': return fr(P.cols.L.length + P.cols.S.length - 2, c.n - 2);
    case 'noRing': { let k = 0; for (const arr of G.ring.tokens) for (const t of arr) if (t.p === p) k++; return 1 / (1 + k); }
    case 'colo4': return P.flags && P.flags.colo4 ? 1 : 0.9 * fr(Math.max(0, ...GROUPS.map(g => P.release[g] || 0)), 4) * (P.rflora > 0 ? 1 : 0.6);
    case 'collapse': return P.flags && P.flags.collapse ? 1 : 0.5 * fr(6 - Math.min(...GROUPS.map(g => P.supply[g])), 6);
  }
  return 0;
}
// poids : 18 de base, + 18 « écarts de fin de partie » optionnels (le poids glisse de w vers w + d au fil des manches)
function aiValueAbs(G, p, W) {
  W = W || AI.W; if (G.over && G.final) return G.final[p].total;
  const f = aiFeatures(G, p), n = f.length; let v = 0;
  if (W.length >= 4 * n) { const o = (Math.min(4, Math.max(1, G.round)) - 1) * n; for (let i = 0; i < n; i++) v += W[o + i] * f[i]; }
  else if (W.length >= 2 * n) { const prog = Math.min(1, ((G.round - 1) * 5 + G.turn) / 20); for (let i = 0; i < n; i++) v += (W[i] + prog * W[n + i]) * f[i]; }
  else for (let i = 0; i < n; i++) v += (W[i] || 0) * f[i];
  return v;
}
// profil de poids selon le nombre de joueurs (entraîné séparément à 2, 3 et 4)
function aiProfile(G) {
  if (AI.local) return { w: AI.W, opp: AI.OPP, lam: AI.LAM };
  const P = typeof AI_PROFILES !== 'undefined' ? AI_PROFILES[G.players.length] : null;
  return P ? P : { w: AI.W, opp: AI.OPP, lam: AI.LAM };
}
function aiValue(G, p, W, opp) {
  const n = G.players.length; const me = aiValueAbs(G, p, W);
  if (n < 2) return me; let o = 0; for (let q = 0; q < n; q++) if (q !== p) o += G.players[q].automa ? (G.over && G.final ? G.final[q].total : G.players[q].bp) : aiValueAbs(G, q, W);
  return me - (opp ?? AI.OPP) * o / (n - 1);
}

// ---------- politique rapide (simulations et niveau facile) ----------
function bonusScore(b) { return effStrength(bonusToEffects(b || [])); }
function quickScore(G, spec, key, v) {
  const p = spec.p, P = G.players[p], t = spec.title || '';
  if (/^Effondrement/.test(t)) return key.startsWith('release:') ? 3 : key.startsWith('wslot:') ? 1 : key.startsWith('ringtok:') ? -1 : -2;
  if (key.startsWith('asym:')) { const a = ASYM[v]; return effStrength(a.front.ability) + 0.6 * effStrength(a.front.rep) + 0.5 * effStrength(a.back.ability); }
  if (key.startsWith('hand:')) {
    const id = +key.slice(5);
    if (AI.V2 === false) return /payez|défauss|Défauss|Choisissez \d carte|à défausser/i.test(t) ? -cardValue(id) : cardValue(id) + (prereqOk(G, p, CARD[id]) ? 0 : -5);
    if (/payez|défauss|Défauss|Choisissez \d carte|à défausser/i.test(t)) return -planValue(G, p, id);
    let s = cardValue(id) + (prereqOk(G, p, CARD[id]) ? 0 : -5);
    for (const o of P.hand) if (o !== id && helpsPrereq(G, p, id, o)) s += 0.25 * cardValue(o);
    return s;
  }
  if (key.startsWith('space:')) {
    const M = buildMap(G), sp = M.spaces[v]; let s = bonusScore(sp.b);
    for (const L of M.adj[v] || []) { const o = L.a === v ? L.b : L.a; if ((G.map.tokens[o] || []).length) s += 0.8 + bonusScore(L.bonus) * 0.6; }
    const R = Math.min(G.round, 4); s += 1.5 * regionChance(G, sp.region, R);
    if (sp.cost) s -= 0.8 * +sp.cost[2];
    return s;
  }
  if (key.startsWith('ringtok:')) { const [, sec, i] = key.split(':').map(Number), tok = G.ring.tokens[sec][i]; let d = (sec + 1) % 6; if (tok.g === 'bird' || tok.g === 'land') { let k = 0; while (G.ring.ice[d] == null && k++ < 6) d = (d + 1) % 6; } return bonusScore(ringBonus(G, d)) + (sec === G.ring.ice.indexOf(G.round) ? 2 : 0); }
  if (key.startsWith('ring:')) return bonusScore(ringBonus(G, +key.slice(5)));
  if (key.startsWith('col:')) { const [, c, i] = key.split(':'), ref = P.cols[c][+i]; const val = typeof ref === 'number' ? (/éteint|extinction/i.test(t) ? -CARD[ref].vp : effStrength(CARD[ref].ability)) : effStrength(genEffects(G, p, c, 'ability')); return val; }
  if (key.startsWith('release:')) { const g = key.slice(8), c = P.release[g] || 0; return /Prédateur|dévorer/i.test(t) ? -c : c; }
  if (key.startsWith('wslot:')) return 2; if (key.startsWith('maptok:')) return 0; if (key.startsWith('ringtok')) return 1;
  return 0;
}
function aiCandidates(G, spec) {
  const out = [];
  for (const [k, v] of Object.entries(spec.targets || {})) out.push({ key: k, v });
  (spec.options || []).forEach((o, i) => { if (!o.disabled) out.push({ key: 'opt:' + i, v: o.v, o }); });
  return out;
}
function quickPick(G, spec, noise = 0) {
  const P = G.players[spec.p];
  if (spec.multi) {
    const pool = Object.entries(spec.targets || {}).map(([k, v]) => ({ v, s: quickScore(G, spec, k, v) })).sort((a, b) => b.s - a.s);
    return pool.slice(0, spec.multi).map(x => x.v);
  }
  if (spec.rot) { const ks = Object.values(spec.targets); return ks[Math.floor(Math.random() * ks.length)]; }
  const C = aiCandidates(G, spec); if (!C.length) return null;
  let best = C[0], bs = -1e9;
  for (const c of C) {
    let s;
    if (c.o) {
      const L = (c.o.label || '').toLowerCase();
      s = c.o.primary || /valider|effectuer|^oui|payer|^payer|protège/.test(L) ? 3 : (c.v === null || c.v === 0 || /ne pas|ne rien|terminer|arrêter|reprendre|autre sens|non/.test(L)) ? -2 : 1;
      if (/défausser 1 carte en danger/.test(L)) s = 0;
      if (/piocher 1 carte/.test(L)) s = -1;
      if (/^payer \d+ flore/.test(L)) s = P.rflora > 4 ? 3 : 1;
      if (c.o.icons && c.o.icons.length && !/piocher/.test(L)) s = 2 + Math.random() * 0.5;
    } else s = quickScore(G, spec, c.key, c.v) || 0;
    s += noise * (Math.random() * 6 - 3);
    if (s > bs) { bs = s; best = c; }
  }
  return best.v;
}

// ---------- simulations ----------
function cloneG(G) { const g = JSON.parse(typeof G === 'string' ? G : JSON.stringify(G)); g.log = []; return g; }
function hideFuture(g) { g.rng = (Math.random() * 2 ** 31) | 0; shuffle(g, g.deck); }
async function simStep(snapStr, answers, candidate, p, W, opp, depth = 0) {
  const g = cloneG(snapStr); let i = 0;
  Object.defineProperty(g, '_sim', { enumerable: false, writable: true, value: async spec => {
    if (i < answers.length) return answers[i++];
    if (i === answers.length) { i++; hideFuture(g); return candidate; }
    i++; return quickPick(g, spec);
  } });
  AI.stats.rollouts++;
  try {
    await step(g);
    // regard plus loin : on joue la suite du tour (politique rapide) jusqu'au prochain meneur
    for (let k = 0; k < depth && !g.over && g.phase === 'act'; k++) await step(g);
  } catch (e) { return -1e6; }
  return aiValue(g, p, W, opp);
}
async function simActions(G, p, acts, W) {
  const g = cloneG(G); hideFuture(g);
  Object.defineProperty(g, '_sim', { enumerable: false, writable: true, value: async spec => quickPick(g, spec) });
  const v0 = aiValueAbs(g, p, W); AI.stats.rollouts++;
  try { for (const a of acts) { if (canDoAction(g, p, a)) await doAction(g, p, a); } } catch (e) { return -50; }
  return aiValueAbs(g, p, W) - v0;
}
// valeur pour le meneur de chaque emplacement + rotation
async function leaderPlan(G, p, lvl, W, lam) {
  const n = G.players.length, single = {}, pair = {}, reps = Math.max(1, lvl.rollouts);
  const av = async (q, a) => { const k = q + a; if (single[k] == null) { let s = 0; for (let r = 0; r < reps; r++) s += await simActions(G, q, [a], W); single[k] = s / reps; } return single[k]; };
  const drawV = 0.6 * ((W || AI.W)[1] || 0.6);
  let best = null;
  const free = [0, 1, 2, 3, 4, 5].filter(i => !G.markers.placed.includes(i) && i !== G.markers.stackPos);
  for (const sp of free) for (const [w] of ACTION_SPACES[sp].w) for (const d of [1, -1]) {
    const save = G.wheelsRot[w]; G.wheelsRot[w] = (save + d + 4) % 4; const acts = availableActions(G, sp); G.wheelsRot[w] = save;
    const key = acts.slice().sort().join('+');
    if (pair[key] == null) { let s = 0; for (let r = 0; r < reps; r++) s += Math.max(await simActions(G, p, [acts[0], acts[1]], W), await simActions(G, p, [acts[1], acts[0]], W)); pair[key] = s / reps; }
    let opp = 0; for (let q = 0; q < n; q++) if (q !== p) opp += Math.max(drawV, await av(q, acts[0]), await av(q, acts[1]));
    const score = pair[key] - (lam ?? lvl.lambda) * opp / Math.max(1, n - 1) + (Math.random() - 0.5) * 0.01;
    if (!best || score > best.score) best = { sp, w, d, score };
  }
  return best;
}

// ---------- décision ----------
async function aiDecide(G, spec, level, W, opp, lam) {
  const lvl = AI_LEVELS[level] || AI_LEVELS.normale;
  if (!W) { const pr = aiProfile(G); W = pr.w; if (opp == null) opp = pr.opp; if (lam == null) lam = pr.lam; }
  const p = spec.p;
  // tour du meneur : emplacement puis rotation
  if (spec.targets && Object.keys(spec.targets)[0] && Object.keys(spec.targets)[0].startsWith('aspace:')) {
    if (!lvl.rollouts) { const ks = Object.values(spec.targets); return ks[Math.floor(Math.random() * ks.length)]; }
    AI.plan = await leaderPlan(G, p, lvl, W, lam); return AI.plan.sp;
  }
  if (spec.rot) {
    if (AI.plan && AI.plan.sp === G.markers.stackPos) { const k = `wrot:${AI.plan.w}:${AI.plan.d}`; if (k in spec.targets) return spec.targets[k]; }
    return quickPick(G, spec);
  }
  if (/Valider \?/.test(spec.title || '')) return 1;
  if (spec.multi || !lvl.rollouts || !AI.snap) return quickPick(G, spec, lvl.noise);
  let C = aiCandidates(G, spec);
  if (C.length <= 1) return C.length ? C[0].v : null;
  if (C.length > lvl.maxCand) {
    C = C.map(c => ({ ...c, q: c.o ? 0 : quickScore(G, spec, c.key, c.v) })).sort((a, b) => b.q - a.q);
    const opts = C.filter(c => c.o), tg = C.filter(c => !c.o).slice(0, lvl.maxCand - opts.length); C = [...tg, ...opts];
  }
  let best = null, bs = -1e9;
  for (const c of C) {
    let s = 0; for (let r = 0; r < lvl.rollouts; r++) s += await simStep(AI.snap, AI.answers, c.v, p, W, opp, lvl.depth || 0);
    s /= lvl.rollouts; if (s > bs) { bs = s; best = c; }
  }
  return best.v;
}

// ---------- poids : localStorage > fichier entraîné > défaut ----------
(function loadLocalWeights() {
  try { const o = JSON.parse(localStorage.getItem('arctica_ai_w')); if (o && o.w && o.w.length === AI_DEFAULT_W.length) { AI.W = o.w.slice(); AI.OPP = o.opp; AI.local = o; } } catch (e) { }
})();

// ---------- partie sans affichage (entraînement) ----------
async function aiHeadlessGame(seats, seed) {
  const sides = {}; let rs = seed; for (const r of REGIONS) { rs = (rs * 1103515245 + 12345) & 0x7fffffff; sides[r] = rs % 2 ? 'B' : 'A'; }
  const g = newGame({ players: seats.map((s, i) => ({ name: 'IA' + i, color: i, ai: s.level })), sides, advanced: false, sixth: false, symb: seed % 2 === 0, seed });
  let asks = 0;
  Object.defineProperty(g, '_sim', { enumerable: false, writable: true, value: async spec => {
    if (++asks > 30000) throw new Error('trop d\'invites'); const s = seats[spec.p];
    const v = await aiDecide(g, spec, s.level, s.W, s.opp); AI.record(v); return v;
  } });
  let guard = 0;
  while (!g.over) { AI.beginStep(JSON.stringify(g)); await step(g); if (++guard > 3000) throw new Error('boucle'); }
  return g.final.map(f => f.total);
}
async function aiEvalPair(A, B, N, seed0, onGame) {
  let win = 0, margin = 0, done = 0;
  for (let s = 0; s < N; s++) {
    if (AI.trainer && AI.trainer.stop) break;
    const nP = s % 4 === 3 ? 3 : 2, ia = s % nP, seats = [];
    for (let i = 0; i < nP; i++) seats.push({ level: 'normale', ...(i === ia ? A : B), W: (i === ia ? A : B).w });
    let sc; try { sc = await aiHeadlessGame(seats, seed0 + s); } catch (e) { continue; }
    const o = sc.filter((_, i) => i !== ia), b = Math.max(...o);
    win += sc[ia] > b ? 1 : sc[ia] === b ? 0.5 : 0; margin += sc[ia] - o.reduce((a, c) => a + c, 0) / o.length; done++;
    if (onGame) await onGame(done, N);
  }
  return { rate: done ? win / done : 0, margin: done ? margin / done : 0, done };
}
const gaussR = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
// champion / challenger : un challenger aux poids perturbés doit battre le champion (≥ 56 % puis confirmation ≥ 52 %)
async function aiTrain(T) {
  const base = AI.local || (typeof AI_TRAINED !== 'undefined' ? AI_TRAINED : { w: AI_DEFAULT_W, opp: AI_DEFAULT_OPP, gens: 0, accepted: 0 });
  let champ = { w: AI.W.slice(), opp: AI.OPP }; T.gen = base.gens || 0; T.acc = base.accepted || 0;
  const N = 60, tick = () => new Promise(r => setTimeout(r, 0));
  while (!T.stop) {
    T.gen++; const sigma = Math.max(0.08, 0.22 * Math.pow(0.97, T.gen / 10));
    const ch = { w: champ.w.map(x => x * (1 + sigma * gaussR()) + 0.04 * gaussR()), opp: Math.max(0, Math.min(1, champ.opp + 0.08 * gaussR())) };
    T.phase = 'test'; const seed = (Math.random() * 1e9) | 0;
    const r = await aiEvalPair(ch, champ, N, seed, async (d, n) => { T.prog = d / n; T.onUpdate && T.onUpdate(); await tick(); });
    if (T.stop) break;
    let res = `gén ${T.gen} : ${(r.rate * 100).toFixed(0)} % (marge ${r.margin.toFixed(1)})`;
    if (r.rate >= 0.56) {
      T.phase = 'confirmation';
      const r2 = await aiEvalPair(ch, champ, N, seed + N, async (d, n) => { T.prog = d / n; T.onUpdate && T.onUpdate(); await tick(); });
      if (T.stop) break;
      if (r2.rate >= 0.52) {
        champ = ch; T.acc++; AI.W = ch.w.slice(); AI.OPP = ch.opp;
        AI.local = { w: ch.w.map(x => +x.toFixed(3)), opp: +ch.opp.toFixed(3), gens: T.gen, accepted: T.acc, date: new Date().toISOString().slice(0, 10) };
        res += ` → confirmé ${(r2.rate * 100).toFixed(0)} % : nouveau champion`;
      } else res += ` → confirmation ratée (${(r2.rate * 100).toFixed(0)} %)`;
    }
    if (AI.local) AI.local.gens = T.gen;
    try { localStorage.setItem('arctica_ai_w', JSON.stringify(AI.local || { w: champ.w, opp: champ.opp, gens: T.gen, accepted: T.acc })); } catch (e) { }
    T.lines.unshift(res); T.lines.length = Math.min(T.lines.length, 12); T.onUpdate && T.onUpdate();
  }
  T.running = false; T.onUpdate && T.onUpdate();
}

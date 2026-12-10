// ARCTICA – interface : rendu plateau / joueurs, invites, animations, annulation, sauvegarde
'use strict';
// annulation fine : réponses données pendant le pas en cours, rejouées pour revenir à la décision précédente
let STEPANS = [], REPLAY = [], STEP_FLOOR = 0, REPLAYING = false, SPEC = null, UNDO_LATER = null;
let UNDO_FLOOR = 0, HISTH = [], G = null, HIST = [], pending = null, viewP = 0, multiSel = [], boardZoom = 1;
let ANIM = true, prevRot = null, prevStack = null;
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BW = 1562, BC = 781, LAYER_H = Math.round(891 * 1562 / 2168);
// contours exacts des espaces partagés (masques extraits de la carte)
const SHARED_MASK = {"bear|A|11": [1322, 700, 134, 175], "bear|A|13": [1275, 882, 177, 150], "lynx|A|9": [435, 1178, 135, 240], "eagle|A|12": [445, 88, 279, 126], "bear|B|11": [1322, 701, 133, 174], "bear|B|12": [1275, 882, 176, 150], "lynx|B|9": [435, 1178, 134, 240], "eagle|B|12": [445, 88, 279, 126], "bear|E3|0": [1328, 718, 127, 158], "bear|E3|2": [1277, 883, 177, 163], "lynx|E3|1": [433, 1178, 133, 240], "eagle|E3|1": [450, 88, 274, 126]};
const TOK_MAP = 58;          // diamètre d'un jeton sur la carte = rond d'emplacement
const PB_SCALE = 0.46;       // échelle du plateau joueur (plateau.png = 973 × 725)
const GEARS = {              // roues du plateau joueur (coordonnées plateau.png)
  A: { x: 546.5, y: 211.7, img: 'gearA', d: 351, dir: -1, step: 60 },
  L: { x: 355, y: 496, img: 'gearL', d: 351, dir: 1, step: 60 },
  S: { x: 735, y: 496, img: 'gearS', d: 351, dir: 1, step: 60 },
  T: { x: 803.6, y: 180, img: 'gearTiny', d: 173, dir: 1, step: 120 }
};
const HOLE_R = 89.6, SLOT_ANG = { L: [240, 300, 0, 60, 120], S: [0, 60, 120], A: [240, 180, 120, 60] };

const UI = {
  ask(Gs, spec) {
    if (Gs._net) return Gs._net === NETG && Gs === G ? netAsk(spec) : Promise.reject(new QuitSignal());
    if (UNDO_LATER && Gs === G) { const f = UNDO_LATER; UNDO_LATER = null; f(); return Promise.reject(new UndoSignal()); }
    if (REPLAY.length && Gs === G) { const v = REPLAY.shift(), P0 = spec.p != null ? G.players[spec.p] : null; STEPANS.push({ v, h: !(P0 && P0.ai) }); AI.record(v); return Promise.resolve(v); }
    REPLAYING = false;
    return new Promise((resolve, reject) => {
      const P = spec.p != null && Gs === G ? G.players[spec.p] : null;
      pending = { spec, resolve, reject, ai: !!(P && P.ai) }; multiSel = [];
      if (spec.p != null) viewP = spec.p;
      if (!pending.ai) HISTH[HIST.length - 1] = true;
      render();
      if (pending.ai) {
        const me = pending;
        setTimeout(async () => {
          if (pending !== me) return;
          const g = cloneG(G); let v; try { v = await aiDecide(g, spec, P.ai); } catch (e) { console.error(e); v = quickPick(g, spec); }
          if (pending === me) answer(v);
        }, ANIM ? AI_DELAY : 30);
      }
    });
  },
  // un joueur humain a vu une information cachée (pioche, Sixième sens) : on ne peut plus revenir avant
  hidden(Gs, p) { if (Gs !== G || NETG) return; const P = G.players[p]; if (P.ai || P.automa) return; UNDO_FLOOR = HIST.length; STEP_FLOOR = STEPANS.length; },
  // fin du tour d'un humain : valider, ou annuler pour le rejouer (impossible s'il a pioché)
  async confirmTurn(Gs, p) {
    if (Gs !== G || NETG) return; const P = G.players[p]; if (P.ai || P.automa) return;
    if (HIST.length - 1 < UNDO_FLOOR) return;
    const v = await UI.ask(G, { p, title: 'Fin de votre tour : validez-le, ou annulez pour le rejouer', options: [{ v: 'ok', label: '✔ Valider le tour', primary: true }, { v: 'undo', label: '↶ Annuler mon tour' }] });
    if (v === 'undo') { G = JSON.parse(HIST[HIST.length - 1]); prevRot = null; prevStack = null; throw new UndoSignal(); }
    UNDO_LATER = null; UNDO_FLOOR = HIST.length; STEP_FLOOR = STEPANS.length; // tour validé : définitif
  },
  simulCollect(Gs, order) {
    if (NETG) return typeof netSimulCollect === 'function' ? netSimulCollect(Gs, order) : null;
    return localSimulCollect(Gs, order);
  },
  async anim(Gs, ev) { if (UNDO_LATER && Gs === G) { const f = UNDO_LATER; UNDO_LATER = null; f(); throw new UndoSignal(); } if (REPLAYING || !ANIM || Gs !== G || (NETG && NETG.catchup)) return; if (Gs._simP != null && (NETG ? NETG.meta.seats[Gs._simP] === NETG.me : !G.players[Gs._simP].ai)) return; try { await playAnim(ev); } catch (e) { console.warn(e); } }
};
function answer(v) { if (!pending) return; if (pending.net) return netAnswer(v); const pd = pending, r = pd.resolve; pending = null; if (!pd.local) { STEPANS.push({ v, h: !pd.ai }); AI.record(v); } r(v); }
const AI_DELAY = 550;
let SIXHL = null; // sous-région révélée par le Sixième sens
let RELPREV = null; // aperçu des emplacements d'un groupe de la zone de libération (survol / appui long)
let RP = null; // plateau joueur en cours de rendu (les cibles ne s'affichent que sur celui du joueur qui choisit)
function tgt(key) { if (!pending || pending.ai || pending.wait || !key) return null; if (RP != null && pending.spec.p != null && RP !== pending.spec.p) return null; const T = pending.spec.targets || {}; return key in T ? { v: T[key] } : null; }

// ---------- cartes ----------
const hdSrc = s => s.replace(/img\/cards\/(?!hd\/)/, 'img/cards/hd/');
function cardSrc(ref, P) {
  if (typeof ref === 'number') return `img/cards/${ref}.webp`;
  if (ref === 'GA') return `img/cards/GA-${P && P.agen ? 'back' : 'front'}.webp`;
  if (ref[0] === 'A') return `img/cards/${ref}-front.webp`;
  const id = P && P.genId && P.genId[ref[1]];
  return `img/cards/${id ? 'A' + id : ref}-${P && P.gen[ref[1]] ? 'back' : 'front'}.webp`;
}
function asymTip(id, flipped) {
  const a = ASYM[id], f = flipped ? a.back : a.front;
  return `Génération ${a.col === 'L' ? 'longue' : 'courte'} asymétrique n°${id} (${flipped ? 'améliorée' : 'face de départ'})\nHabileté : ${f.ability.map(effText).join(', ')}\nReproduction : ${f.rep.map(effText).join(', ')}${flipped ? '' : `\nFace améliorée : ${a.back.ability.map(effText).join(', ')} / repro. ${a.back.rep.map(effText).join(', ')}\nSe retourne en : ${asymCondText(a.cond)}.`}`;
}
function cardTip(ref, P) {
  if (ref === 'GA') return `Génération de l'Automa (${P && P.agen ? 'améliorée' : 'face de départ'})\nHabileté ou Reproduction : ${P && P.agen ? 4 : 2} PB puis reproduction de la carte suivante\nSe retourne à 6 cartes dans la colonne.`;
  if (typeof ref !== 'number' && ref[0] === 'A') return asymTip(+ref.slice(1), false);
  if (typeof ref !== 'number' && P && P.genId && P.genId[ref[1]]) return asymTip(P.genId[ref[1]], P.gen[ref[1]]);
  if (typeof ref !== 'number') {
    const col = ref[1], g = GEN[col][P && P.gen[col] ? 'back' : 'front'];
    return `${col === 'L' ? 'Génération longue' : 'Génération courte'} (${P && P.gen[col] ? 'améliorée' : 'face de départ'})\nHabileté : ${g.ability.map(effText).join(', ')}\nReproduction : ${g.rep.map(effText).join(', ')}\nSe retourne à ${GEN[col].flipAt} cartes dans la colonne.`;
  }
  const c = CARD[ref];
  return `${c.fr} (${c.en}) – n°${c.id}\n${GROUP_FR[c.group]}${c.end ? ' · En danger' : ''} · ${c.col === 'L' ? 'Génération longue' : 'Génération courte'}\nCoût ${c.cost} · ${c.vp} PB${c.pre.length ? '\nPrérequis : ' + c.pre.map(q => q.n + ' ' + GROUP_FR[q.badge]).join(' + ') : ''}\nJeu : ${c.play.map(effText).join(', ')}\nHabileté : ${c.ability.map(effText).join(', ')}${c.set === 'symb' ? '\n(Booster Symbiotic)' : ''}`;
}
function cardHTML(ref, w, P, key, extra = '') {
  const t = tgt(key), sel = t && multiSel.includes(t.v);
  return `<img class="card zoomable ${t ? 'tgt' : ''} ${sel ? 'sel' : ''} ${extra}" ${key ? `data-k="${key}"` : ''} src="${cardSrc(ref, P)}" srcset="${cardSrc(ref, P)} 303w, ${hdSrc(cardSrc(ref, P))} 606w" sizes="${w}px" width="${w}" height="${Math.round(w * 477 / 303)}" data-tip="${esc(cardTip(ref, P))}" alt="${esc(cardLabel(ref))}">`;
}

// ---------- jetons ----------
function tokenImg(color, g, size) {
  const col = g === 'flora' ? 0 : TOKEN_COL[g], row = g === 'flora' ? 4 : PLAYER_COLORS[color].row;
  const cell = 1234 / 5, s = size / cell;
  return `<span class="tok" style="width:${size}px;height:${size}px;background-image:url(img/tokens.webp);background-size:${1234 * s}px ${1232 * s}px;background-position:-${col * cell * s}px -${row * cell * s}px"></span>`;
}

// ---------- plateau central ----------
function ringPos(s, i, n) {
  const r = REGIONS[s >> 1], c = REGION_ANGLE[r] + (s % 2 ? 34 : -34);
  const per = 5, row = Math.floor(i / per), k = i % per, cnt = Math.min(per, n - row * per);
  const a = (c + (k - (cnt - 1) / 2) * 10.5 - 90) * Math.PI / 180, rr = 334 - row * 34;
  return [BC + rr * Math.cos(a), BC + rr * Math.sin(a)];
}
function hullPath(pts, pad) {
  const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (P.length < 3) { const [x, y] = P[0] || [0, 0]; return `M${x - pad} ${y}a${pad} ${pad} 0 1 0 ${2 * pad} 0a${pad} ${pad} 0 1 0 ${-2 * pad} 0`; }
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of [...P].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const H = lo.slice(0, -1).concat(up.slice(0, -1)), cx = H.reduce((a, p) => a + p[0], 0) / H.length, cy = H.reduce((a, p) => a + p[1], 0) / H.length;
  const E = H.map(([x, y]) => { const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1; return [x + dx / d * pad, y + dy / d * pad]; });
  return 'M' + E.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L') + 'Z';
}
function renderBoard2() { renderBoard(); }
// position du jeton banquise sur une tuile (bout droit de la tuile, coordonnées plateau)
function floePos(s) {
  const r = REGIONS[s >> 1], c = REGION_ANGLE[r] + (s % 2 ? 34 : -34), t = (c - 90) * Math.PI / 180, x = BC + 381 * Math.cos(t), y = BC + 381 * Math.sin(t);
  const a = c * Math.PI / 180, lx = 80, ly = 58; return [x + lx * Math.cos(a) - ly * Math.sin(a), y + lx * Math.sin(a) + ly * Math.cos(a)];
}
function renderBoard() {
  const M = buildMap(G);
  let h = '';
  for (const r of REGIONS) {
    const a = REGION_ANGLE[r];
    h += `<img class="layer wedge" src="img/${r}_${G.map.sides[r]}.webp" style="transform:rotate(${a}deg)">`;
    G.map.pieces[r].forEach((pc, k) => { if (pc === 'E') h += `<img class="layer wedge" data-ev="${r}:${k + 1}" src="img/ev_${r}_${k + 1}.webp" style="transform:rotate(${a}deg)">`; });
  }
  // liserés : région comptée (vert) et sous-régions touchées par un événement (rouge)
  { const sps = Object.values(M.spaces), hulls = [];
    const mask = (cls, src, r) => `<div class="layer wedge rmask ${cls}" style="height:${LAYER_H}px;transform:rotate(${REGION_ANGLE[r]}deg);-webkit-mask-image:url(${src});mask-image:url(${src})"></div>`;
    if (G.majShow) h += mask('maj', `img/${G.majShow}_${G.map.sides[G.majShow]}.webp`, G.majShow);
    for (const [r, k] of G.evShow || []) h += mask('ev', `img/ev_${r}_${k}.webp`, r);
    if (SIXHL) h += mask('six', `img/ev_${SIXHL[0]}_${SIXHL[1]}.webp`, SIXHL[0]);
    if (pending && pending.spec.regions && !pending.ai && !pending.wait) for (const r of pending.spec.regions) { h += mask('pick', `img/${r}_${G.map.sides[r]}.webp`, r); hulls.push(['pick', sps.filter(s => s.region === r), 'region:' + r]); }
    if (hulls.length) h += `<svg class="hulls ${hulls.some(x => x[0] === 'pick') ? 'top' : ''}" viewBox="0 0 ${BW} ${BW}">${hulls.map(([c, l, k]) => l.length ? `<path class="hull ${c} ${k ? 'tgt' : ''}" ${k ? `data-k="${k}"` : ''} d="${hullPath(l.map(s => [BC + s.bx, BC + s.by]), c === 'pick' ? 40 : 58)}"/>` : '').join('')}</svg>`; }
  // tuiles banquise (illustrations des tuiles) + zones cliquables
  const iceW = 336, iceH = 109, cell = [467, 152];
  for (let s = 0; s < 6; s++) {
    const r = REGIONS[s >> 1], c = REGION_ANGLE[r] + (s % 2 ? 34 : -34), ice = G.ring.ice[s];
    const t = (c - 90) * Math.PI / 180, x = BC + 381 * Math.cos(t), y = BC + 381 * Math.sin(t);
    if (ice != null) {
      const k = ice - 1, sx = iceW / 466, sy = iceH / 151;
      h += `<div class="icetile ${tgt('ring:' + s) ? 'tgt' : ''}" data-sec="${s}" style="left:${x - iceW / 2}px;top:${y}px;width:${iceW}px;height:${iceH}px;transform:rotate(${c}deg);background-size:${937 * sx}px ${455 * sy}px;background-position:-${(k % 2) * 468 * sx}px -${Math.floor(k / 2) * 152 * sy}px" title="Banquise ${ice} : ${esc(bonusText([ICE_BONUS[ice]]))}"></div>`;
    }
    const tt = tgt('ring:' + s);
    if (s === nextMeltSec(G)) { const [fx, fy] = floePos(s); h += `<img class="icefloe" data-a="icefloe" src="img/icefloe.webp" style="left:${fx - 32}px;top:${fy - 29}px;transform:rotate(${c}deg)" title="Jeton banquise : cette tuile fondra à la fin de la manche">`; }
    h += `<div class="ringzone ${tt ? (ice != null ? 'tgt onice' : 'tgt') : ''}" data-k="ring:${s}" data-a="ring:${s}" style="left:${x - 150}px;top:${y}px;transform:rotate(${c}deg)" title="${ice != null ? 'Banquise ' + ice : 'Zone de fonte'} : ${esc(bonusText(ringBonus(G, s)))}"></div>`;
  }
  // plateau d'action
  h += `<img class="abimg" src="img/actionboard.webp" style="left:${BC - 385}px;top:${BC - 385}px;width:770px">`;
  const hiW = pending && pending.spec.wheels ? pending.spec.wheels : [];
  WHEEL_POS.forEach(([x, y], w) => { h += `<img class="awheel ${hiW.includes(w) ? 'hi' : ''}" data-w="${w}" src="img/wheel${w}.webp" style="left:${BC - 385 + x - 76}px;top:${BC - 385 + y - 76}px;transform:rotate(${G.wheelsRot[w] * 90}deg)">`; });
  ACTION_SPACES.forEach((sp, i) => {
    const x = BC - 385 + sp.pos[0], y = BC - 385 + sp.pos[1], t = tgt('aspace:' + i);
    let inner = '';
    if (G.markers.placed.includes(i)) inner = `<span class="marker white"></span>`;
    if (G.markers.stackPos === i) inner = stackHTML(5 - G.markers.placed.length);
    const acts = availableActions(G, i);
    h += `<div class="aspace ${t ? 'tgt' : ''}" data-k="aspace:${i}" style="left:${x - 47}px;top:${y - 47}px" title="${esc(acts.map(a => ACTION_FR[a]).join(' + '))}">${inner}</div>`;
  });
  if (pending && pending.spec.rot) {
    const byW = {};
    for (const [k, o] of Object.entries(pending.spec.rot)) (byW[o.v[0]] = byW[o.v[0]] || []).push([k, o]);
    const P = (a, r) => { const t = a * Math.PI / 180; return [110 + r * Math.sin(t), 110 - r * Math.cos(t)]; };
    for (const [w, list] of Object.entries(byW)) {
      const [x, y] = WHEEL_POS[w], cx = BC - 385 + x, cy = BC - 385 + y;
      h += `<svg class="rotsvg" viewBox="0 0 220 220" style="left:${cx - 110}px;top:${cy - 110}px">`;
      for (const [k, o] of list) {
        const d = o.v[1], a0 = d > 0 ? 35 : 325, a1 = d > 0 ? 145 : 215, R = 93;
        const [x0, y0] = P(a0, R), [x1, y1] = P(a1, R), t = a1 * Math.PI / 180, tx = d > 0 ? Math.cos(t) : -Math.cos(t), ty = d > 0 ? Math.sin(t) : -Math.sin(t);
        const nx = -ty, ny = tx, hx = x1 + tx * 22, hy = y1 + ty * 22;
        h += `<g class="rot tgt" data-k="${k}"><title>${esc(`${d > 0 ? 'Sens horaire' : 'Sens antihoraire'} → ${ACTION_FR[o.acts[0]]} + ${ACTION_FR[o.acts[1]]}`)}</title>
          <path class="hit" d="M110 110 L${P(d > 0 ? 2 : 358, 120).join(' ')} A120 120 0 0 ${d > 0 ? 1 : 0} ${P(d > 0 ? 178 : 182, 120).join(' ')} Z"/>
          <path class="arc" d="M${x0} ${y0} A${R} ${R} 0 0 ${d > 0 ? 1 : 0} ${x1} ${y1}"/>
          <path class="head" d="M${hx} ${hy} L${x1 + nx * 16} ${y1 + ny * 16} L${x1 - nx * 16} ${y1 - ny * 16} Z"/></g>`;
      }
      h += `</svg>`;
    }
  }
  // espaces + jetons
  for (const sp of Object.values(M.spaces)) {
    const x = BC + sp.bx, y = BC + sp.by, t = tgt('space:' + sp.id), toks = G.map.tokens[sp.id] || [];
    const pv = !t && RELPREV && sp.g.includes(RELPREV.g) && spaceFree(G, sp) && canAffordCost(G, RELPREV.p, sp.cost);
    const hl = pending && pending.spec.highlight === 'space:' + sp.id, R = sp.shared ? 44 : TOK_MAP / 2;
    if (sp.shared && (t || hl || pv) && SHARED_MASK[sp.id]) { const [mx, my, mw, mh] = SHARED_MASK[sp.id], src = `img/sh/${sp.id.replace(/\|/g, '_')}.png`; h += `<div class="shm" style="left:${mx}px;top:${my}px;width:${mw}px;height:${mh}px;-webkit-mask-image:url(${src});mask-image:url(${src})"></div>`; }
    h += `<div class="mspace ${sp.shared ? 'shared' : ''} ${t ? 'tgt' : ''} ${pv ? 'prevtgt' : ''} ${hl ? 'hl' : ''}" data-k="space:${sp.id}" style="left:${x - R}px;top:${y - R}px;width:${2 * R}px;height:${2 * R}px" title="${esc(`${REGION_FR[sp.region]} – sous-région ${sp.sub}\n${sp.g.map(g => GROUP_FR[g]).join(' / ')}${sp.shared ? ' (espace partagé)' : ''}\nBonus : ${bonusText(sp.b) || 'aucun'}${sp.cost ? '\nCoût : défausser ' + sp.cost[2] + (sp.cost[1] === 'c' ? ' carte' : ' flore') : ''}`)}">`;
    toks.forEach((tk, i) => {
      const off = sp.shared ? [[-22, -22], [22, -22], [-22, 22], [22, 22], [0, 0], [-44, 0], [44, 0], [0, -44], [0, 44]][i % 9] : [0, 0];
      const sz = TOK_MAP, tt = tgt(`maptok:${sp.id}:${i}`);
      h += `<span class="mtok ${tt ? 'tgt' : ''}" data-k="maptok:${sp.id}:${i}" style="left:${R + off[0] - sz / 2}px;top:${R + off[1] - sz / 2}px">${tokenImg(G.players[tk.p].color, tk.g, sz)}</span>`;
    });
    h += `</div>`;
  }
  // jetons sur le cercle arctique
  G.ring.tokens.forEach((arr, s) => arr.forEach((tk, i) => {
    const [x, y] = ringPos(s, i, arr.length), tt = tgt(`ringtok:${s}:${i}`);
    h += `<span class="rtok ${tt ? 'tgt' : ''}" data-k="ringtok:${s}:${i}" style="left:${x - TOK_MAP / 2}px;top:${y - TOK_MAP / 2}px">${tokenImg(G.players[tk.p].color, tk.g, TOK_MAP)}</span>`;
  }));
  // piste de score
  const at = {};
  G.players.forEach((P, p) => {
    const v = ((P.bp % 80) + 80) % 80; at[v] = (at[v] || 0) + 1; const k = at[v] - 1;
    const a = (v * 4.5 - 90) * Math.PI / 180, rr = 752 - k * 10;
    h += `<span class="scorem" title="${esc(P.name)} : ${P.bp} PB" style="left:${BC + rr * Math.cos(a) - 13}px;top:${BC + rr * Math.sin(a) - 13}px;background:${PLAYER_COLORS[P.color].css}"></span>`;
  });
  const regs = G.round === 4 ? REGIONS : G.doubles[G.round - 1] || [];
  for (const r of REGIONS) {
    const a = (REGION_ANGLE[r] - 90) * Math.PI / 180, x = BC + 342 * Math.cos(a), y = BC + 342 * Math.sin(a);
    if (regs.includes(r) && !G.over) h += `<img class="goldtok" src="img/maj_${r}.webp" style="left:${x - 37}px;top:${y - 33}px;transform:rotate(${REGION_ANGLE[r]}deg)" title="Jeton majorité : ${REGION_FR[r]} comptée en fin de manche">`;

  }
  $('#boardInner').innerHTML = h;
  // rotation animée des roues d'action et déplacement de la pile
  if (ANIM && prevRot) G.wheelsRot.forEach((r, w) => {
    if (r === prevRot[w]) return;
    let d = ((r - prevRot[w]) % 4 + 4) % 4; if (d === 3) d = -1;
    $(`.awheel[data-w="${w}"]`).animate([{ transform: `rotate(${(r - d) * 90}deg)` }, { transform: `rotate(${r * 90}deg)` }], { duration: 650, easing: 'ease-in-out' });
  });
  if (ANIM && prevStack != null && G.markers.stackPos != null && prevStack !== G.markers.stackPos) {
    const a = ACTION_SPACES[prevStack].pos, b = ACTION_SPACES[G.markers.stackPos].pos, el = document.querySelector(`[data-k="aspace:${G.markers.stackPos}"] .stack`);
    if (el) el.animate([{ transform: `translate(${a[0] - b[0]}px,${a[1] - b[1]}px)` }, { transform: 'none' }], { duration: 600, easing: 'ease-in-out' });
  }
  prevRot = G.wheelsRot.slice(); prevStack = G.markers.stackPos;
}
const LEAD_ICON = '<img class="leadic" src="img/chip_turq.webp" alt="Meneur" title="Meneur (jeton de la pile d\u2019actions)">';
const MAJ_POS = { eagle: 'tl', bear: 'tr', lynx: 'br' };
function acardTip(i) { const c = AUTOMA_CARDS[i]; return `Carte Action de l'Automa n°${i + 1}\nPile : avance de ${c.n} case${c.n > 1 ? 's' : ''} (sens horaire, cases occupées sautées)\nRoue : ${c.up ? 'celle du haut ↑' : 'celle du bas ↓'}, sens ${c.cw ? 'horaire' : 'antihoraire'}${c.block ? '\nIcône : quand vous êtes meneur, l\u2019Automa ne peut pas faire Faune' : ''}${c.bonus ? '\nBonus : ' + (c.bonus === 'repro' ? 'Reproduction' : 'Colonie') : ''}`; }
function renderMaj() {
  const el = $('#majBoxes'); if (!el) return;
  if (!G || G.over) { el.innerHTML = ''; return; }
  const R = Math.min(G.round, 4), regs = R === 4 ? REGIONS : (G.doubles[R - 1] || []);
  el.innerHTML = regs.map(r => {
    const { cnt, pts, vals } = majorityPreview(G, r, R);
    const order = [...G.players.keys()].filter(q => cnt[q]).sort((a, b) => cnt[b] - cnt[a] || a - b);
    // une colonne par place : le jeton du joueur sous le logo PV de sa place ; en cas d'égalité, la valeur affichée est la valeur partagée
    const cols = vals.map((v, k) => { const q = order[k]; return { v: q != null ? pts[q] : v, q, tie: q != null && pts[q] !== v }; });
    return `<div class="majbox ${MAJ_POS[r]} r-${r}" data-maj="${r}" title="${esc(`Majorité ${REGION_FR[r]} en fin de manche ${R}` + (order.length ? ' — ' + order.map(q => `${G.players[q].name} : ${cnt[q]} jeton(s) → ${pts[q]} PB`).join(', ') : ''))}">
      <img class="mreg" src="img/reg_${r}.webp" alt="${REGION_FR[r]}">
      ${cols.map((c, k) => `<span class="mcol"><span class="pvb sm ${c.tie ? 'tie' : ''}" data-a="majpv:${r}:${k}"><b>${c.v}</b></span>${c.q != null ? blankToken(G.players[c.q].color, cnt[c.q], 26) : '<span class="mslot"></span>'}</span>`).join('')}</div>`;
  }).join('') + REGIONS.filter(r => !regs.includes(r)).map(r => `<div class="majbox nomaj ${MAJ_POS[r]} r-${r}"><img class="mreg" src="img/reg_${r}.webp" alt="${REGION_FR[r]}"><span class="nomajt">Pas de majorité ni d\u2019événements sur cette région</span></div>`).join('') + (isSolo(G) ? `<div class="abox bl" title="Carte Action de l'Automa">${G.acard != null ? `<img class="zoomable aface" data-a="aface" src="img/cards/AC${G.acard + 1}.webp" data-tip="${esc(acardTip(G.acard))}" alt="">` : '<span class="aface empty" data-a="aface"></span>'}</div>` : '');
}
function blankToken(color, n, size = 46) {
  const cell = 1234 / 5, s = size / cell, col = PLAYER_COLORS[color].row + 1;
  return `<span class="btok" style="width:${size}px;height:${size}px;background-image:url(img/tokens.webp);background-size:${1234 * s}px ${1232 * s}px;background-position:-${col * cell * s}px -${4 * cell * s}px"><b>${n}</b></span>`;
}
function stackHTML(n, extra = '') {
  return `<span class="stack ${extra}" style="--n:${n}">${Array.from({ length: n }, (_, i) => `<span class="chip ${i === n - 1 && n === 1 ? 'turq' : i === 0 ? '' : ''}" style="bottom:${i * 7}px"></span>`).join('')}<span class="chip top turq" style="bottom:${(n - 1) * 7}px"></span>${n > 1 ? `<span class="stackn" style="bottom:${(n - 1) * 7 + 52}px">${n}</span>` : ''}</span>`;
}

// ---------- zone joueur ----------
function gearHTML(P, key) {
  const g = GEARS[key], s = PB_SCALE, rot = (P.clicks || 0) * g.step * g.dir;
  let h = `<div class="gear" data-gear="${key}" style="left:${(g.x - g.d / 2) * s}px;top:${(g.y - g.d / 2) * s}px;width:${g.d * s}px;height:${g.d * s}px;transform:rotate(${rot}deg)"><img src="img/${g.img}.webp">`;
  if ((key === 'L' || key === 'S' || key === 'A') && P.wheels[key]) P.wheels[key].forEach((t, i) => {
    const a = (SLOT_ANG[key][i] - rot - 90) * Math.PI / 180, cx = g.d * s / 2 + HOLE_R * s * Math.cos(a), cy = g.d * s / 2 + HOLE_R * s * Math.sin(a), k = `wslot:${key}:${i}`, tt = tgt(k), sz = 62 * s;
    h += `<span class="wslot ${tt ? 'tgt' : ''}" data-k="${k}" data-a="${k}" style="left:${cx - sz / 2}px;top:${cy - sz / 2}px;width:${sz}px;height:${sz}px;transform:rotate(${-rot}deg)">${t ? tokenImg(t.a ? G.players[AP(G)].color : P.color, t.k === 'flora' ? 'flora' : t.g, sz) : ''}</span>`;
  });
  return h + `</div>`;
}
function columnHTML(P, col) {
  const cards = P.cols[col], w = 108;
  let h = `<div class="column"><div class="coltitle">${col === 'L' ? 'Génération longue' : 'Génération courte'} <small>${cards.length}${P.gen[col] ? '' : P.genId && P.genId[col] ? ' · ⚙' : '/' + GEN[col].flipAt}</small></div><div class="stackcol">`;
  for (let i = cards.length - 1; i >= 1; i--) {
    const k = `col:${col}:${i}`;
    h += `<div class="banner ${tgt(k) ? 'tgt' : ''}" data-k="${k}"><img class="zoomable" src="${cardSrc(cards[i], P)}" width="${w}" data-tip="${esc(cardTip(cards[i], P))}"></div>`;
  }
  h += cardHTML(cards[0], w, P, `col:${col}:0`, 'front');
  return h + `</div></div>`;
}
function renderAutoma(p) {
  const P = G.players[p], w = 108;
  let h = `<div class="reserve"><span class="rlabel">Réserve</span>${GROUPS.map(g => P.supply[g] ? `<span class="rtok2" data-a="supply:${g}" title="${GROUP_FR[g]} en réserve">${tokenImg(P.color, g, 30)}<b>${P.supply[g]}</b></span>` : `<span class="rtok2 empty" data-a="supply:${g}">${tokenImg(P.color, g, 30)}<i class="rx">✕</i></span>`).join('')}<span class="pvscore" title="Points de biodiversité"><b>${P.bp}</b></span></div>`;
  h += `<div class="acolwrap"><div class="column"><div class="coltitle">Colonne de l'Automa <small>${P.acol.length}${P.agen ? '' : '/6'}</small></div><div class="stackcol">`;
  for (let i = P.acol.length - 1; i >= 1; i--) h += `<div class="banner" data-k="col:A:${i}"><img class="zoomable" src="${cardSrc(P.acol[i], P)}" width="${w}" data-tip="${esc(cardTip(P.acol[i], P))}"></div>`;
  h += cardHTML(P.acol[0], w, P, 'col:A:0', 'front') + `</div></div>`;
  h += `<div class="ainfo"><p><b>Niveau ${P.automa}</b> : ${AUTOMA_BP[P.automa]} PB par habileté.</p><p>Ses jetons tombent de la roue du haut de votre plateau sur les banquises des régions de majorité.</p></div></div>`;
  return h;
}
function renderPlayer(p) {
  if (G.players[p].automa) return renderAutoma(p);
  RP = p;
  const P = G.players[p], s = PB_SCALE;
  let h = `<div class="pbody"><div class="reserve"><span class="rlabel">Réserve</span>${GROUPS.map(g => P.supply[g] ? `<span class="rtok2" data-a="supply:${g}" title="${GROUP_FR[g]} en réserve">${tokenImg(P.color, g, 30)}<b>${P.supply[g]}</b></span>` : `<span class="rtok2 empty" data-a="supply:${g}" title="Plus aucun ${GROUP_FR[g]} en réserve : effondrement en fin de manche 2 et 3">${tokenImg(P.color, g, 30)}<i class="rx">✕</i><img class="rcol" src="img/ic_collapse.webp" alt=""></span>`).join('')}<span class="pvscore" title="Points de biodiversité"><b>${P.bp}</b></span></div>`;
  h += `<div class="pmain">${columnHTML(P, 'L')}<div class="pboard"><div class="plateau" style="width:${973 * s}px;height:${725 * s}px">`;
  h += ['A', 'L', 'S', 'T'].map(k => gearHTML(P, k)).join('');
  h += `<div class="release">`;
  for (const g of GROUPS) { const k = 'release:' + g, tt = tgt(k); h += `<span class="rel ${tt ? 'tgt' : ''} ${P.release[g] ? '' : 'zero'}" data-k="${k}" data-a="${k}" title="${GROUP_FR[g]} dans la zone de libération">${tokenImg(P.color, g, 34)}<b>${P.release[g]}</b></span>`; }
  h += `</div><div class="relflora ${P.rflora ? '' : 'zero'}" data-a="relflora" title="Flore dans la zone de libération">${tokenImg(P.color, 'flora', 40)}<b>${P.rflora}</b></div>`;
  if (G.opts.sixth) { const k = 'sixth:' + p, tt = tgt(k), seen = P.sixthSeen && canSeeHand(p) && G.evPiles[P.sixthSeen.r][0] === P.sixthSeen.k; h += `<img class="sixtok ${P.sixth ? '' : 'used'} ${tt ? 'tgt' : ''}" src="img/sixth.webp" data-k="${k}" ${seen ? `data-six="${P.sixthSeen.r}:${P.sixthSeen.k}"` : ''} title="${P.sixth ? 'Jeton Sixième sens : cliquez-le pendant une colonisation pour voir le prochain événement d’une région' : seen ? 'Sixième sens utilisé : survolez pour revoir la sous-région qui sera touchée' : 'Sixième sens utilisé'}" alt="Sixième sens">`; }
  h += `</div>`;
  h += `<div class="badges">${GROUPS.map(g => `<span title="Badges ${GROUP_FR[g]}" class="${badgeCount(G, p, g) ? '' : 'none'}"><img src="img/badge_${g}.webp" alt="${GROUP_SHORT[g]}"><b>${badgeCount(G, p, g)}</b></span>`).join('')}<span title="Cartes en danger" class="${badgeCount(G, p, 'end') ? '' : 'none'}"><img src="img/badge_end.webp" alt="En danger"><b>${badgeCount(G, p, 'end')}</b></span></div></div>${columnHTML(P, 'S')}</div></div>`;
  const showHand = canSeeHand(p);
  const payBtn = pending && !pending.ai && !pending.wait && pending.spec.multi && pending.spec.p === p ? (multiSel.length === pending.spec.multi ? `<button class="paybtn" data-multi="1">Valider le paiement</button>` : `<span class="payhint">Sélectionnez ${pending.spec.multi} carte${pending.spec.multi > 1 ? 's' : ''} (${multiSel.length}/${pending.spec.multi})</span>`) : '';
  h += `<div class="hand"><div class="coltitle">Main (${P.hand.length}/10) ${payBtn}</div>`;
  h += '<div class="hcards">' + (showHand ? P.hand.map(id => { const c = cardHTML(id, 92, P, 'hand:' + id); return G.phase !== 'setup' && !G.over && !(prereqOk(G, p, CARD[id]) && P.hand.length - 1 >= CARD[id].cost) ? `<span class="hwrap">${c}<i class="nox" title="${esc(whyNot(p, id))}">✕</i></span>` : c; }).join('') : `<div class="hidden">${P.ai ? 'Main de l\u2019IA cachée' : 'Main de ' + esc(P.name) + ' cachée'}</div>`) + '</div>';
  return h + `</div>`;
}
function whyNot(p, id) {
  const c = CARD[id], P = G.players[p], out = [];
  const miss = c.pre.filter(q => badgeCount(G, p, q.badge) < q.n);
  if (miss.length) out.push('Prérequis manquant : ' + miss.map(q => `${q.n} badge${q.n > 1 ? 's' : ''} ${GROUP_FR[q.badge]} (vous en avez ${badgeCount(G, p, q.badge)})`).join(' et '));
  if (P.hand.length - 1 < c.cost) out.push(`Coût ${c.cost} : il faut ${c.cost} autre${c.cost > 1 ? 's' : ''} carte${c.cost > 1 ? 's' : ''} en main pour payer (vous en avez ${P.hand.length - 1})`);
  return out.join('\n') || 'Injouable pour l’instant';
}
function canSeeHand(p) { const P = G.players[p]; return G.over || (NETG ? p === NETG.mySeat : !P.ai); }
function mySeat() { return NETG ? Math.max(0, NETG.mySeat) : Math.max(0, G.players.findIndex(P => !P.ai)); }
function boardOrder() { const me = mySeat(); return [me, ...G.players.map((_, i) => i).filter(i => i !== me)]; }
function statBox(p) {
  const P = G.players[p], rel = GROUPS.filter(g => P.release[g] > 0);
  return `<button class="pstat ${pending && pending.spec.p === p ? 'act' : ''}" data-view="${p}" style="--pc:${PLAYER_COLORS[P.color].css}">
    <span class="psn">${G.leader === p && !G.over ? LEAD_ICON : ''}${esc(P.name)}${P.ai ? ' <small class="aitag">IA</small>' : ''}</span><span class="pvscore" data-a="pv:${p}" title="Points de biodiversité"><b>${P.bp}</b></span>
    <span class="psrow"><span class="psrel" title="Zone de libération">${rel.map(g => `<i title="${GROUP_FR[g]}">${tokenImg(P.color, g, 24)}<b>${P.release[g]}</b></i>`).join('')}${P.rflora ? `<i title="Flore">${tokenImg(P.color, 'flora', 24)}<b>${P.rflora}</b></i>` : ''}</span>
    ${P.automa ? `<i class="psi" data-a="phand:${p}" title="Cartes dans la colonne de l'Automa"><img src="img/ic_hand.webp" alt=""><b>${P.acol.length}</b></i>` : `<i class="psi" data-a="phand:${p}" title="Cartes en main"><img src="img/ic_hand.webp" alt=""><b>${P.hand.length}</b></i>`}<i class="psi" title="Animaux en danger dans les colonnes"><img src="img/badge_end.webp" alt=""><b>${badgeCount(G, p, 'end')}</b></i></span></button>`;
}
function renderPlayers() {
  $('#ptabs').innerHTML = `<div class="pstats">${G.players.map((_, p) => statBox(p)).join('')}</div>`;
  const me = mySeat();
  $('#parea').innerHTML = boardOrder().map(p => {
    const P = G.players[p];
    return `<div class="pb ${p === me ? 'me' : 'opp'}" data-p="${p}">${p === me ? '' : `<div class="pbhead" style="--pc:${PLAYER_COLORS[P.color].css}">${G.leader === p && !G.over ? LEAD_ICON : ''}${esc(P.name)}${P.ai ? ' <small class="aitag">IA</small>' : ''} <span class="pvscore"><b>${P.bp}</b></span></div>`}${renderPlayer(p)}</div>`;
  }).join('');
  RP = null;
}

// ---------- invite ----------
// le panneau sous le bandeau (cartes à choisir, scores finaux) vit à côté du bandeau, pas dedans :
// sinon certains navigateurs (Safari) le coupent avec le bandeau.
function renderPrompt() {
  renderPrompt0();
  const w = $('#promptwrap'); if (!w) return;
  w.querySelectorAll(':scope > .qextra').forEach(x => x.remove());
  $('#prompt').querySelectorAll('.qextra').forEach(x => w.appendChild(x));
}
function renderPrompt0() {
  const el = $('#prompt');
  const head = `<div class="status"><span class="sfull">Manche ${Math.min(G.round, 4)} · Tour ${Math.min(G.turn + 1, 5)}/5 · Meneur : ${esc(G.players[G.leader].name)}</span><span class="sshort" title="Manche · Tour">M${Math.min(G.round, 4)} · T${Math.min(G.turn + 1, 5)}/5</span></div>`;
  if (G.over) {
    const rows = [...G.final].sort((a, b) => b.total - a.total || b.nCards - a.nCards).map((r, i) => `<tr><td>${i + 1}</td><td>${esc(G.players[r.p].name)}</td><td>${r.base}</td><td>${r.rel}</td><td>${r.wheels}</td><td>${r.cards}</td><td><b>${r.total}</b></td></tr>`).join('');
    const win = [...G.final].sort((a, b) => b.total - a.total)[0];
    el.innerHTML = `<div class="qrow"><span class="q">Fin de partie — 🏆 ${esc(G.players[win.p].name)} (${win.total} PB)</span>${head}</div><div class="qextra"><table class="final"><tr><th></th><th>Joueur</th><th>Partie</th><th>Zone</th><th>Roues</th><th>Cartes</th><th>Total</th></tr>${rows}</table></div><div class="opts"><button class="opt primary" id="goStats">📊 Statistiques détaillées</button></div>`;
    $('#goStats').onclick = statsDialog;
    if (renderPrompt.statsFor !== G) { renderPrompt.statsFor = G; setTimeout(statsDialog, ANIM ? 900 : 0); }
    return;
  }
  if (!pending && typeof NETG !== 'undefined' && NETG && NETG.rp) {
    const R = NETG.rp, P = R.p != null ? G.players[R.p] : null;
    el.innerHTML = `<div class="qrow">${P ? `<span class="who" style="--pc:${PLAYER_COLORS[P.color].css}">${esc(P.name)}</span>` : ''}<span class="q">Coups manqués : ${R.k} / ${R.n}</span>${head}</div><div class="opts"><button class="opt" id="rpSkip">Passer le rattrapage ⏭</button></div>`;
    $('#rpSkip').onclick = skipReplay; return;
  }
  if (!pending) { el.innerHTML = `<div class="qrow">${head}<span class="q muted">…</span></div>`; return; }
  const s = pending.spec, P = s.p != null ? G.players[s.p] : null;
  if (pending.ai) { el.innerHTML = `<div class="qrow"><span class="who" style="--pc:${PLAYER_COLORS[P.color].css}">${esc(P.name)}</span><span class="aibadge">IA ${P.ai}</span><span class="q muted">réfléchit… <i>${s.title}</i></span>${head}</div>`; return; }
  if (pending.wait && !P) { el.innerHTML = `<div class="qrow"><span class="q muted"><i>${s.title}</i></span>${head}</div>`; return; }
  if (pending.wait) { el.innerHTML = `<div class="qrow"><span class="who" style="--pc:${PLAYER_COLORS[P.color].css}">${esc(P.name)}</span><span class="aibadge wait">en ligne</span><span class="q muted">doit jouer… <i>${s.title}</i></span>${head}</div>`; return; }
  let h = `<div class="qrow"><span class="who" style="--pc:${P ? PLAYER_COLORS[P.color].css : '#555'}">${P ? esc(P.name) : ''}</span>${(s.icons || []).map(a => `<img class="qicon" src="img/act_${a}.webp" alt="">`).join('')}<span class="q">${s.title}</span>${head}</div>`;
  if (s.cards) h += `<div class="qextra qcards">${s.cards.map(r => `<img class="card zoomable tgt" data-k="asym:${r.slice(1)}" src="${hdSrc(cardSrc(r))}" data-tip="${esc(cardTip(r))}" alt="">`).join('')}</div>`;
  if (s.targets && Object.keys(s.targets).length && !s.rot) h += `<div class="hint">${s.multi ? `Sélectionnez ${s.multi} carte(s) (${multiSel.length}/${s.multi})` : 'Cliquez un élément surligné'}</div>`;
  h += `<div class="opts ${s.boxes ? 'boxes' : ''}">`;
  (s.options || []).forEach((o, i) => { h += `<button class="opt ${s.boxes ? 'box' : ''} ${o.primary ? 'primary' : ''} ${o.icons ? 'wicon' : ''} ${o.disabled ? 'dis' : ''}" ${o.disabled ? 'disabled title="Action impossible"' : `data-opt="${i}"`}>${o.icons ? `<span class="icos">${o.icons.map(a => `<img src="img/act_${a}.webp" alt="">`).join('')}</span>` : ''}<span>${esc(o.label)}</span></button>`; });
  el.innerHTML = h + `</div>`;
}
function renderLog() { $('#log').innerHTML = G.log.slice(-150).map(l => `<div>${l}</div>`).join(''); $('#log').scrollTop = 1e9; }
function render() {
  if (!G) return;
  renderBoard(); renderMaj(); renderPlayers(); renderPrompt(); renderLog();
  if (MOB) mobAfter();
  { const ok = canUndo(); $('#undo').disabled = !ok; $('#undo').title = ok ? 'Revenir à la décision précédente' : 'Impossible d\u2019annuler : rien à annuler, ou une carte a été piochée / un événement regardé'; }
}

// ---------- animations ----------
function anchor(key) { return document.querySelector(`[data-a="${key}"]`) || document.querySelector(`[data-k="${key}"]`); }
function center(el) { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width]; }
// les éléments qui volent sont posés dans un calque qui suit la page : si on fait défiler pendant l'animation, ils arrivent au bon endroit
function flyHost() {
  document.querySelectorAll('.flyhost').forEach(h => { if (!h.childElementCount && h.dataset.t < Date.now() - 50) h.remove(); });
  const h = document.createElement('div'); h.className = 'flyhost'; h.dataset.t = Date.now();
  h.style.transform = `translate(${scrollX}px,${scrollY}px)`; document.body.appendChild(h); return h;
}
async function flyToken(html, from, to, ms = 650, sizeFrom, sizeTo) {
  const f = document.createElement('div'); f.className = 'flyer'; f.innerHTML = html; flyHost().appendChild(f);
  const [x0, y0] = from, [x1, y1] = to, k = (sizeTo || 1) / (sizeFrom || 1);
  const a = f.animate([
    { transform: `translate(${x0}px,${y0}px) translate(-50%,-50%) scale(1)` },
    { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 40}px) translate(-50%,-50%) scale(${(1 + k) / 2 * 1.15})`, offset: .5 },
    { transform: `translate(${x1}px,${y1}px) translate(-50%,-50%) scale(${k})` }], { duration: ms, easing: 'ease-in-out', fill: 'forwards' });
  await a.finished; f.remove();
}
async function playAnim(ev) {
  render();
  const root = ev.p != null ? document.querySelector(`.pb[data-p="${ev.p}"]`) : null;
  const q = sel => (root && root.querySelector(sel)) || document.querySelector(sel);
  const anchor = key => (root && (root.querySelector(`[data-a="${key}"]`) || root.querySelector(`[data-k="${key}"]`))) || document.querySelector(`[data-a="${key}"]`) || document.querySelector(`[data-k="${key}"]`);
  const P = G.players[ev.p];
  if (ev.t === 'wheel') {
    const outs = [];
    for (const col of ['L', 'S']) { const w = P.wheels[col], t = w[w.length - 1]; if (t) outs.push({ col, t, i: w.length - 1 }); }
    const anims = [];
    for (const k of ['A', 'L', 'S', 'T']) {
      const el = q(`.gear[data-gear="${k}"]`); if (!el) continue;
      const g = GEARS[k], r0 = (P.clicks || 0) * g.step * g.dir;
      anims.push(el.animate([{ transform: `rotate(${r0}deg)` }, { transform: `rotate(${r0 + g.step * g.dir}deg)` }], { duration: 700, easing: 'ease-in-out', fill: 'forwards' }).finished);
    }
    await Promise.all(anims);
    await Promise.all(outs.map(async o => {
      const slot = q(`[data-a="wslot:${o.col}:${o.i}"]`); if (!slot) return;
      const from = center(slot), dest = anchor(o.t.k === 'flora' ? 'relflora' : 'release:' + o.t.g); if (!dest) return;
      slot.style.visibility = 'hidden';
      const sz = from[2];
      await flyToken(tokenImg(P.color, o.t.k === 'flora' ? 'flora' : o.t.g, sz), from, center(dest), 600);
    }));
    return;
  }
  if (ev.t === 'asymswap') {
    // la carte Génération de base s'envole, la carte asymétrique choisie prend sa place
    const slot = anchor(`col:${ev.col}:${Math.max(0, ev.idx)}`); if (!slot) return;
    const r = slot.getBoundingClientRect(), img = slot.tagName === 'IMG' ? slot : slot.querySelector('img'), w = r.width || 108;
    const old = document.createElement('img'); old.src = img ? img.getAttribute('src') : cardSrc('G' + ev.col); old.className = 'flycard'; flyHost().appendChild(old);
    slot.style.visibility = 'hidden';
    const nw = document.createElement('img'); nw.src = hdSrc(`img/cards/A${ev.id}-front.webp`); nw.className = 'flycard'; flyHost().appendChild(nw);
    const W = 250, cx = innerWidth / 2 - W / 2, cy = innerHeight / 2 - W * 477 / 303 / 2;
    nw.style.left = cx + 'px'; nw.style.top = cy + 'px'; nw.style.width = W + 'px';
    const a1 = nw.animate([{ transform: 'scale(.3) rotate(-12deg)', opacity: 0 }, { transform: 'scale(1) rotate(0deg)', opacity: 1 }], { duration: 450, easing: 'ease-out', fill: 'forwards' }).finished;
    const a2 = old.animate([{ left: r.left + 'px', top: r.top + 'px', width: w + 'px', transform: 'rotate(0deg)', opacity: 1 }, { left: r.left - 60 + 'px', top: r.top - 40 + 'px', width: w * 1.1 + 'px', transform: 'rotate(-8deg)', opacity: 1, offset: .35 }, { left: innerWidth + 80 + 'px', top: r.top - 260 + 'px', width: w + 'px', transform: 'rotate(35deg)', opacity: 0 }], { duration: 900, easing: 'ease-in', fill: 'forwards' }).finished;
    await Promise.all([a1, a2]); old.remove(); await sleep(450);
    await nw.animate([{ left: cx + 'px', top: cy + 'px', width: W + 'px' }, { left: r.left + 'px', top: r.top + 'px', width: w + 'px' }], { duration: 650, easing: 'ease-in-out', fill: 'forwards' }).finished;
    nw.remove(); return;
  }
  if (ev.t === 'pause') { await sleep(ev.ms || 500); return; }
  if (ev.t === 'aaction') {
    const to = document.querySelector('[data-a="aface"]'); if (!to) return;
    const rb = to.getBoundingClientRect(), ra = { left: -140, top: rb.top - 60, width: rb.width };
    const f = document.createElement('img'); f.src = 'img/cards/AC-back.webp'; f.className = 'flycard'; flyHost().appendChild(f);
    await f.animate([{ left: ra.left + 'px', top: ra.top + 'px', width: ra.width + 'px' }, { left: rb.left + 'px', top: rb.top + 'px', width: rb.width + 'px' }], { duration: 380, easing: 'ease-out', fill: 'forwards' }).finished;
    await f.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 120, fill: 'forwards' }).finished;
    f.src = hdSrc(`img/cards/AC${ev.id + 1}.webp`);
    await f.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1) scale(2.2)', offset: .6 }, { transform: 'scale(2.2)' }], { duration: 900, fill: 'forwards' }).finished;
    await sleep(500); f.remove(); return;
  }
  if (ev.t === 'acard') {
    const b = anchor('col:A:0'); if (!b) return;
    const rb = b.getBoundingClientRect(), f = document.createElement('img'); f.src = 'img/cards/back.webp'; f.className = 'flycard'; flyHost().appendChild(f);
    await f.animate([{ left: innerWidth + 30 + 'px', top: rb.top - 100 + 'px', width: '110px' }, { left: rb.left + 'px', top: rb.top + 'px', width: rb.width + 'px' }], { duration: 480, easing: 'ease-out', fill: 'forwards' }).finished;
    await f.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 120, fill: 'forwards' }).finished;
    f.src = cardSrc(ev.id); await f.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 140, fill: 'forwards' }).finished;
    await sleep(150); f.remove(); return;
  }
  if (ev.t === 'fly') {
    const a = anchor(ev.from), b = ev.toP != null ? (document.querySelector(`.pb[data-p="${ev.toP}"] [data-a="${ev.to}"]`) || anchor(ev.to)) : anchor(ev.to); if (!a || !b) return;
    const ca = center(a), cb = center(b), scale = parseFloat(getComputedStyle($('#boardInner')).transform.split(',')[0].slice(7)) || 1;
    const sz = TOK_MAP * scale;
    await flyToken(tokenImg(ev.color != null ? ev.color : P.color, ev.g, sz), ca, cb, ev.quick ? 480 : 800);
    return;
  }
  if (ev.t === 'card') {
    const a = anchor(ev.from), b = anchor(ev.to); if (!a || !b) return;
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    const f = document.createElement('img'); f.src = a.getAttribute('src'); f.className = 'flycard'; flyHost().appendChild(f);
    a.style.visibility = 'hidden';
    const an = f.animate([{ left: ra.left + 'px', top: ra.top + 'px', width: ra.width + 'px' }, { left: rb.left + 'px', top: rb.top + 'px', width: rb.width + 'px' }], { duration: 600, easing: 'ease-in-out', fill: 'forwards' });
    await an.finished; f.remove(); return;
  }
  if (ev.t === 'evshow') { await sleep(1100); return; }
  if (ev.t === 'flora') {
    const slot = q(`[data-a="${ev.slot}"]`); if (!slot) return;
    const c = center(slot), sz = Math.max(26, c[2]);
    await flyToken(tokenImg(P.color, 'flora', sz), [innerWidth + 40, Math.max(80, c[1] - 160)], c, 650);
    return;
  }
  if (ev.t === 'sixth') {
    if (!canSeeHand(ev.p)) { await sleep(400); return; }
    SIXHL = [ev.r, ev.k]; render();
    const path = document.querySelector('.hull.six');
    if (path) path.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(-9px,4px)' }, { transform: 'translate(8px,-5px)' }, { transform: 'translate(-6px,-3px)' }, { transform: 'translate(5px,5px)' }, { transform: 'translate(0,0)' }], { duration: 420, iterations: 7 });
    await sleep(3000); SIXHL = null; render(); return;
  }
  if (ev.t === 'majority') {
    await sleep(500);
    const M = buildMap(G), order = [...G.players.keys()].filter(q => ev.cnt[q]).sort((a, b) => ev.cnt[b] - ev.cnt[a] || a - b);
    // comptage : les jetons de chaque joueur clignotent l'un après l'autre
    for (const q of order) {
      const els = [];
      for (const [sid, arr] of Object.entries(G.map.tokens)) if (M.spaces[sid] && M.spaces[sid].region === ev.r) arr.forEach((t, i) => { if (t.p === q) { const e = document.querySelector(`[data-k="maptok:${sid}:${i}"]`); if (e) els.push(e); } });
      for (const e of els) { e.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.45)', filter: 'drop-shadow(0 0 8px #3fbf5a)' }, { transform: 'scale(1)' }], { duration: 260 }); await sleep(110); }
      await sleep(180);
    }
    // gains : un logo PV vide vole vers la case du joueur pour chaque point
    for (let k = 0; k < order.length; k++) {
      const q = order[k], from = document.querySelector(`[data-a="majpv:${ev.r}:${k}"]`) || document.querySelector(`[data-maj="${ev.r}"]`), to = document.querySelector(`[data-a="pv:${q}"]`) || document.querySelector(`[data-view="${q}"]`);
      if (!from || !to || !ev.pts[q]) continue;
      for (let i = 0; i < ev.pts[q]; i++) { flyToken('<span class="pvb sm"></span>', center(from), center(to), 520); await sleep(140); }
      await sleep(450);
    }
    await sleep(300); return;
  }
  if (ev.t === 'lose') {
    const a = anchor(ev.from); if (!a) return;
    const c = center(a), sk = document.createElement('div'); sk.className = 'skull'; sk.textContent = '💀';
    sk.style.left = c[0] + 'px'; sk.style.top = c[1] + 'px'; flyHost().appendChild(sk);
    await sk.animate([{ transform: 'translate(-50%,-50%) scale(0)', opacity: 0 }, { transform: 'translate(-50%,-90%) scale(1.4)', opacity: 1, offset: .5 }, { transform: 'translate(-50%,-110%) scale(1)', opacity: 0 }], { duration: 520, easing: 'ease-out' }).finished;
    sk.remove();
    const to = (root && root.querySelector(`[data-a="supply:${ev.g}"]`)) || document.querySelector(`[data-view="${ev.p}"]`);
    a.style.visibility = 'hidden';
    if (to) await flyToken(tokenImg(P.color, ev.g, Math.max(28, c[2])), c, center(to), 620, 1, 30 / Math.max(28, c[2]));
    return;
  }
  if (ev.t === 'evtile') {
    const el = document.querySelector(`img[data-ev="${ev.r}:${ev.k}"]`); if (!el) return;
    const sps = Object.values(buildMap(G).spaces).filter(s => s.region === ev.r && s.sub === ev.k); if (!sps.length) return;
    const Cx = sps.reduce((a, s) => a + s.bx, 0) / sps.length, Cy = sps.reduce((a, s) => a + s.by, 0) / sps.length;
    const a0 = REGION_ANGLE[ev.r], phi = -25, s = 1.9, f = phi * Math.PI / 180;
    const tx = -s * (Cx * Math.cos(f) - Cy * Math.sin(f)), ty = -s * (Cx * Math.sin(f) + Cy * Math.cos(f));
    el.style.zIndex = 40; el.style.filter = 'drop-shadow(0 10px 30px #0009)';
    await el.animate([
      { transform: `translate(${tx + 1700}px,${ty - 200}px) rotate(${a0 + phi + 40}deg) scale(${s})`, opacity: 0 },
      { transform: `translate(${tx}px,${ty}px) rotate(${a0 + phi}deg) scale(${s})`, opacity: 1, offset: .35 },
      { transform: `translate(${tx}px,${ty}px) rotate(${a0 + phi}deg) scale(${s})`, opacity: 1, offset: .55 },
      { transform: `rotate(${a0}deg) scale(1)`, opacity: 1 }], { duration: 2300, easing: 'ease-in-out' }).finished;
    el.style.zIndex = ''; el.style.filter = ''; return;
  }
  if (ev.t === 'draw') {
    // dos de carte qui arrive de l'extérieur de l'écran jusque dans la main, puis se retourne
    let tl, tt, tw = 92, flip = false;
    const hand = root && canSeeHand(ev.p) ? root.querySelector('.hand') : null;
    if (hand) {
      const hr = hand.getBoundingClientRect(), cards = hand.querySelectorAll('img.card');
      if (cards.length) {
        const r = cards[cards.length - 1].getBoundingClientRect(); tw = r.width; tl = r.right + 6; tt = r.top;
        if (tl + tw > hr.right) { tl = cards[0].getBoundingClientRect().left; tt = r.bottom + 6; }
      } else { tl = hr.left + 8; tt = hr.top + 26; }
      flip = canSeeHand(ev.p);
    } else {
      const tab = document.querySelector(`[data-a="phand:${ev.p}"]`); if (!tab) return;
      const r = tab.getBoundingClientRect(); tw = 34; tl = r.left + r.width / 2 - tw / 2; tt = r.top - 4;
    }
    const f = document.createElement('img'); f.src = 'img/cards/back.webp'; f.className = 'flycard'; flyHost().appendChild(f);
    const sw = 120, sl = innerWidth + 30, st = Math.max(70, Math.min(innerHeight - 240, tt - 120));
    await f.animate([{ left: sl + 'px', top: st + 'px', width: sw + 'px', transform: 'rotate(18deg)' }, { left: tl + 'px', top: tt + 'px', width: tw + 'px', transform: 'rotate(0deg)' }], { duration: 430, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' }).finished;
    if (flip && ev.id != null) {
      await f.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 110, easing: 'ease-in', fill: 'forwards' }).finished;
      f.src = cardSrc(ev.id);
      await f.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 130, easing: 'ease-out', fill: 'forwards' }).finished;
      await sleep(60);
    }
    f.remove(); return;
  }
  if (ev.t === 'pvgain') {
    // gain de PV : logo PV qui part de l'origine (tuile, carte…) vers le score du joueur
    const to = document.querySelector(`[data-a="pv:${ev.p}"]`); if (!to) return;
    const fe = (ev.from && anchor(ev.from)) || document.querySelector(`.pb[data-p="${ev.p}"]`) || to;
    const c = center(fe); fe.animate && fe.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.5) drop-shadow(0 0 10px #ffd54f)' }, { filter: 'brightness(1)' }], { duration: 500 });
    const k = Math.min(ev.n, 12);
    for (let i = 0; i < k; i++) { flyToken('<span class="pvb"><b>+1</b></span>', c, center(to), 700).then(() => to.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 220 })); await sleep(170); }
    await sleep(600);
    to.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 350 });
    return;
  }
  if (ev.t === 'melt') {
    const tile = document.querySelector(`.icetile[data-sec="${ev.sec}"]`); if (!tile) return;
    await tile.animate([{ filter: 'drop-shadow(0 0 0 #4fc3ff)' }, { filter: 'drop-shadow(0 0 14px #4fc3ff) drop-shadow(0 0 28px #8fdcff) brightness(1.25)' }, { filter: 'drop-shadow(0 0 10px #4fc3ff) brightness(1.15)' }], { duration: 900, easing: 'ease-in-out', fill: 'forwards' }).finished;
    await tile.animate([{ opacity: 1, filter: 'drop-shadow(0 0 10px #4fc3ff) brightness(1.15)', transform: tile.style.transform + ' scale(1)' }, { opacity: 0.55, filter: 'drop-shadow(0 0 4px #4fc3ff) brightness(1.4) blur(1px)', transform: tile.style.transform + ' scale(0.93,0.8)', offset: .5 }, { opacity: 0, filter: 'brightness(1.6) blur(3px)', transform: tile.style.transform + ' scale(0.85,0.4)' }], { duration: 1100, easing: 'ease-in', fill: 'forwards' }).finished;
    return;
  }
  if (ev.t === 'floemove') {
    const el = document.querySelector('[data-a="icefloe"]'), inner = $('#boardInner'); if (!el || !inner) return;
    const ir = inner.getBoundingClientRect(), k = ir.width / BW, [bx, by] = floePos(ev.to), r = el.getBoundingClientRect();
    const tx = ir.left + bx * k - r.width / 2, ty = ir.top + by * k - r.height / 2;
    const f = el.cloneNode(); f.style.cssText = `position:fixed;z-index:180;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;transform:none`; flyHost().appendChild(f); el.style.visibility = 'hidden';
    await f.animate([{ left: r.left + 'px', top: r.top + 'px' }, { left: (r.left + tx) / 2 + 'px', top: Math.min(r.top, ty) - 80 + 'px', offset: .5 }, { left: tx + 'px', top: ty + 'px' }], { duration: 1100, easing: 'ease-in-out', fill: 'forwards' }).finished;
    await sleep(150); f.remove(); return;
  }
  if (ev.t === 'paycards') {
    // les cartes payées quittent la main et filent vers la défausse
    const els = ev.ids.map(id => anchor('hand:' + id)).filter(Boolean);
    await Promise.all(els.map((el, k) => { const r = el.getBoundingClientRect(), f = document.createElement('img'); f.src = el.getAttribute('src'); f.className = 'flycard'; flyHost().appendChild(f); el.style.visibility = 'hidden';
      return f.animate([{ left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', transform: 'rotate(0deg)', opacity: 1 }, { left: r.left + 'px', top: r.top - 50 + 'px', width: r.width + 'px', transform: 'rotate(-6deg)', opacity: 1, offset: .3 }, { left: innerWidth + 60 + 'px', top: innerHeight - 120 + 'px', width: r.width * .6 + 'px', transform: 'rotate(40deg)', opacity: 0 }], { duration: 750, delay: k * 120, easing: 'ease-in', fill: 'forwards' }).finished.then(() => f.remove()); }));
    return;
  }
  if (ev.t === 'payflora') {
    const a = q('[data-a="relflora"]'); if (!a) return;
    const c = center(a);
    for (let k = 0; k < ev.n; k++) { flyToken(tokenImg(P.color, 'flora', 34), c, [innerWidth + 40, c[1] - 140], 650); await sleep(160); }
    await sleep(520); return;
  }
  if (ev.t === 'gain') {
    // bonus d'une connexion : du milieu de la liaison jusqu'au joueur
    const a = document.querySelector(`[data-k="space:${ev.from[0]}"]`), b = document.querySelector(`[data-k="space:${ev.from[1]}"]`); if (!a || !b) return;
    const ca = center(a), cb = center(b), mid = [(ca[0] + cb[0]) / 2, (ca[1] + cb[1]) / 2];
    const icons = [];
    for (const e of ev.effs) for (let k = 0; k < Math.min(e.n || 1, 6); k++) {
      if (e.t === 'bp') icons.push(['<span class="pvb sm"></span>', `[data-a="pv:${ev.p}"]`]);
      else if (e.t === 'flora') icons.push([tokenImg(P.color, 'flora', 30), `[data-a="pv:${ev.p}"]`]);
      else if (e.t === 'draw') icons.push(['<img src="img/cards/back.webp" style="width:30px;border-radius:3px">', `[data-a="phand:${ev.p}"]`]);
    }
    if (!icons.length) return;
    const pulse = document.createElement('div'); pulse.className = 'linkpulse'; pulse.style.left = mid[0] + 'px'; pulse.style.top = mid[1] + 'px'; flyHost().appendChild(pulse); setTimeout(() => pulse.remove(), 700);
    for (const [html, sel] of icons) { const to = document.querySelector(sel) || document.querySelector(`[data-view="${ev.p}"]`); if (to) flyToken(html, mid, center(to), 700); await sleep(150); }
    await sleep(600); return;
  }
  if (ev.t === 'genflip' || ev.t === 'cardfront') {
    // retournement de la Génération (mise en avant puis flip) / carte remise à l'avant (inverse du passage à l'arrière)
    const card = anchor(`col:${ev.col}:${ev.idx}`); if (!card) return;
    const img = card.tagName === 'IMG' ? card : card.querySelector('img'); if (!img) return;
    const r0 = card.getBoundingClientRect(), w0 = img.getBoundingClientRect().width, h0 = w0 * 477 / 303;
    const stack = card.closest('.stackcol'), front = stack ? stack.querySelector('[data-k$=":0"]') || stack.lastElementChild : card, fr = front.getBoundingClientRect();
    const W = Math.round(w0 + (230 - w0) / 2), H = W * 477 / 303, cx = r0.left + r0.width / 2, cy = r0.top + Math.min(r0.height, h0) / 2;
    const tx = Math.min(innerWidth - W - 10, Math.max(10, cx - W / 2)), ty = Math.min(innerHeight - H - 10, Math.max(60, cy - H / 2));
    const f = document.createElement('div'); f.className = 'flyback'; f.innerHTML = `<img src="${hdSrc(img.getAttribute('src'))}">`; flyHost().appendChild(f);
    card.style.visibility = 'hidden';
    await f.animate([{ left: r0.left + 'px', top: r0.top + 'px', width: w0 + 'px' }, { left: tx + 'px', top: ty + 'px', width: W + 'px' }], { duration: 420, easing: 'ease-out', fill: 'forwards' }).finished;
    await sleep(350);
    if (ev.t === 'genflip') {
      const im = f.querySelector('img');
      await f.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 220, easing: 'ease-in', fill: 'forwards' }).finished;
      im.src = hdSrc(img.getAttribute('src').replace('-front.webp', '-back.webp'));
      await f.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 260, easing: 'ease-out', fill: 'forwards' }).finished;
      f.animate([{ boxShadow: '0 0 0 0 #ffd54f' }, { boxShadow: '0 0 30px 12px #ffd54f' }, { boxShadow: '0 0 0 0 #ffd54f' }], { duration: 900 }); await sleep(900);
    }
    await f.animate([{ left: tx + 'px', top: ty + 'px', width: W + 'px' }, { left: fr.left + 'px', top: fr.top + 'px', width: fr.width + 'px' }], { duration: 520, easing: 'ease-in-out', fill: 'forwards' }).finished;
    f.remove(); return;
  }
  if (ev.t === 'finalpv') {
    // décompte final : PV de chaque carte, puis de chaque ressource libérée, puis de chaque paire de jetons sur les roues
    const P2 = G.players[ev.p], to = document.querySelector(`[data-a="pv:${ev.p}"]`); if (!to || !root) return;
    const tc = center(to), shot = async (el, label) => { if (!el) return; const c = center(el); el.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.6) drop-shadow(0 0 8px #ffd54f)' }, { filter: 'brightness(1)' }], { duration: 400 }); flyToken(`<span class="pvb sm"><b>${label}</b></span>`, c, tc, 600); await sleep(170); };
    await sleep(150);
    if (P2.automa) {
      for (let i = 0; i < P2.acol.length; i++) { const id = P2.acol[i]; if (typeof id === 'number' && CARD[id].vp) await shot(root.querySelector(`[data-k="col:A:${i}"]`), CARD[id].vp); }
    } else {
      for (const col of ['L', 'S']) for (let i = 0; i < P2.cols[col].length; i++) { const id = P2.cols[col][i]; if (typeof id === 'number' && CARD[id].vp) await shot(root.querySelector(`[data-k="col:${col}:${i}"]`), CARD[id].vp); }
      for (const g of GROUPS) for (let k = 0; k < P2.release[g]; k++) await shot(root.querySelector(`[data-k="release:${g}"]`), 1);
      for (let k = 0; k < P2.rflora; k++) await shot(root.querySelector('[data-a="relflora"]'), 1);
      const toks = []; for (const col of ['L', 'S']) P2.wheels[col].forEach((t, i) => { if (t) toks.push(root.querySelector(`[data-a="wslot:${col}:${i}"]`)); });
      for (let k = 0; k + 1 < toks.length; k += 2) await shot(toks[k + 1], 1);
    }
    await sleep(500); return;
  }
  if (ev.t === 'cardback') {
    const card = anchor(`col:${ev.col}:${ev.idx}`); if (!card) return;
    const img = card.tagName === 'IMG' ? card : card.querySelector('img'); if (!img) return;
    const r0 = card.getBoundingClientRect(), w0 = img.getBoundingClientRect().width, h0 = w0 * 477 / 303;
    const stack = card.closest('.stackcol'), top = stack ? stack.getBoundingClientRect() : r0;
    const W = Math.round(w0 + Math.max(0, 230 - w0) / 4), H = W * 477 / 303, cx = r0.left + r0.width / 2, cy = r0.top + Math.min(r0.height, h0) / 2;
    const f = document.createElement('div'); f.className = 'flyback ' + ev.kind;
    f.innerHTML = `<img src="${hdSrc(img.getAttribute('src'))}"><span class="hl"></span>`;
    flyHost().appendChild(f);
    const startTop = card.classList.contains('banner') ? r0.top : r0.top;
    card.style.visibility = 'hidden';
    const tx = Math.min(innerWidth - W - 10, Math.max(10, cx - W / 2)), ty = Math.min(innerHeight - H - 10, Math.max(60, cy - H / 2));
    await f.animate([{ left: r0.left + 'px', top: startTop + 'px', width: w0 + 'px' }, { left: tx + 'px', top: ty + 'px', width: W + 'px' }], { duration: 380, easing: 'ease-out', fill: 'forwards' }).finished;
    f.classList.add('lit'); await sleep(650);
    let tokFrom = null;
    if (ev.kind === 'rep') { const r = f.getBoundingClientRect(); tokFrom = [r.left + r.width * 0.87, r.top + r.height * 0.075]; }
    if (ev.kind === 'rep' && ev.g) {
      const w = P.wheels[ev.col], i = w.findIndex(x => !x), slot = i >= 0 ? q(`[data-a="wslot:${ev.col}:${i}"]`) : null;
      if (slot) await flyToken(tokenImg(P.color, ev.g, 44), tokFrom, center(slot), 650, 1, center(slot)[2] / 44);
    }
    f.classList.remove('lit');
    await f.animate([{ left: tx + 'px', top: ty + 'px', width: W + 'px', opacity: 1 }, { left: top.left + 'px', top: (top.top - 6) + 'px', width: w0 + 'px', opacity: .9 }], { duration: 520, easing: 'ease-in-out', fill: 'forwards' }).finished;
    f.remove(); return;
  }
  if (ev.t === 'path') {
    const a = anchor(ev.from); if (!a) return;
    let cur = center(a); a.style.visibility = 'hidden';
    const scale = parseFloat(getComputedStyle($('#boardInner')).transform.split(',')[0].slice(7)) || 1;
    for (const key of ev.path) {
      const b = anchor(key); if (!b) continue;
      const nx = center(b); await flyToken(tokenImg(P.color, ev.g, TOK_MAP * scale), cur, nx, 520); cur = nx;
    }
  }
}

// ---------- zoom des cartes (survol 0,75 s) ----------
let zoomT = null;
document.addEventListener('mouseover', e => {
  if (MOB || Date.now() - LAST_TOUCH < 1200) return;
  const el = e.target.closest && e.target.closest('.zoomable'); if (!el) return;
  clearTimeout(zoomT);
  zoomT = setTimeout(() => {
    const z = $('#zoom'), r = el.getBoundingClientRect(), W = 300, H = 472;
    const src = /img\/cards\//.test(el.getAttribute('src')) && !/cards\/back\.webp$/.test(el.getAttribute('src')) ? hdSrc(el.getAttribute('src')) : el.getAttribute('src'), gm = src.match(/(G[LS]|A\d+)-(front|back)\.webp$/);
    const other = gm ? `<div class="zother"><span>${gm[2] === 'front' ? 'Face retournée' : 'Face de départ'}</span><div style="background-image:url(${src.replace(/-(front|back)\.webp$/, gm[2] === 'front' ? '-back.webp' : '-front.webp')})"></div></div>` : '';
    z.innerHTML = `<img src="${src}" width="${W}" height="${H}">${other}<pre>${el.dataset.tip || ''}</pre>`;
    let x = r.right + 12; if (x + W > innerWidth - 8) x = r.left - W - 12; if (x < 8) x = 8;
    let y = Math.min(Math.max(8, r.top + r.height / 2 - H / 2), innerHeight - H - (gm ? 250 : 160));
    z.style.left = x + 'px'; z.style.top = Math.max(8, y) + 'px'; z.classList.add('on');
  }, 750);
});
document.addEventListener('mouseover', e => { if (Date.now() - LAST_TOUCH < 1200) return; const t = e.target.closest && e.target.closest('[data-six]'); if (t && G) { SIXHL = t.dataset.six.split(':').map((x, i) => i ? +x : x); renderBoard2(); } });
// survol d'un groupe de la zone de libération : emplacements possibles sur la carte, comme pendant une colonisation
function relPrevKey(el) {
  const g = el.dataset.k.slice(8), holder = el.closest('[data-p]'), p = holder ? +holder.dataset.p : (RP != null ? RP : 0);
  if (!G || !G.players[p] || !G.players[p].release || !(G.players[p].release[g] > 0)) return null;
  if (pending && pending.spec.targets && Object.keys(pending.spec.targets).some(k => k.startsWith('space:'))) return null; // colonisation en cours : déjà affiché
  return { p, g };
}
function setRelPrev(v) { const a = RELPREV ? RELPREV.p + RELPREV.g : '', b = v ? v.p + v.g : ''; if (a === b) return; RELPREV = v; renderBoard2(); }
document.addEventListener('mouseover', e => { if (Date.now() - LAST_TOUCH < 1200) return; const t = e.target.closest && e.target.closest('.rel[data-k^="release:"]'); if (t) setRelPrev(relPrevKey(t)); });
document.addEventListener('mouseout', e => { const t = e.target.closest && e.target.closest('.rel[data-k^="release:"]'); if (t && !(e.relatedTarget && t.contains(e.relatedTarget))) setRelPrev(null); });
(() => { let tm = null;
  document.addEventListener('touchstart', e => { clearTimeout(tm); const t = e.touches.length === 1 && e.target.closest && e.target.closest('.rel[data-k^="release:"]'); if (!t) return; tm = setTimeout(() => { const v = relPrevKey(t); if (v) { LONGP = Date.now(); setRelPrev(v); } }, 380); }, { passive: true });
  const end = () => { clearTimeout(tm); tm = null; if (RELPREV) { LONGP = Date.now(); setRelPrev(null); } };
  document.addEventListener('touchend', end); document.addEventListener('touchcancel', end);
})();
document.addEventListener('mouseout', e => { const t = e.target.closest && e.target.closest('[data-six]'); if (t && G && SIXHL) { SIXHL = null; renderBoard2(); } });
document.addEventListener('mouseout', e => { if (e.target.closest && e.target.closest('.zoomable')) { clearTimeout(zoomT); $('#zoom').classList.remove('on'); } });
document.addEventListener('mousedown', () => { if (Date.now() - LAST_TOUCH < 1200) return; clearTimeout(zoomT); const z = $('#zoom'); if (z) z.classList.remove('on'); });

// ---------- clics ----------
document.addEventListener('click', e => {
  if (Date.now() - LONGP < 600) { e.preventDefault(); e.stopPropagation(); return; }
  if (Date.now() - LAST_TOUCH < 1200) { const zz = $('#zoom'); if (zz.classList.contains('on')) { zz.classList.remove('on'); e.preventDefault(); e.stopPropagation(); return; } }
  const v = e.target.closest('[data-view]'); if (v) { const b = document.querySelector(`.pb[data-p="${v.dataset.view}"]`); if (b) b.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (pending && (pending.ai || pending.wait) && e.target.closest('[data-opt],[data-multi],.tgt[data-k]')) return;
  const o = e.target.closest('[data-opt]'); if (o && pending) { answer(pending.spec.options[+o.dataset.opt].v); return; }
  const m = e.target.closest('[data-multi]'); if (m && pending) { answer(multiSel.slice()); return; }
  const k = e.target.closest('.tgt[data-k]');
  if (k && pending) {
    e.stopPropagation();
    const val = pending.spec.targets[k.dataset.k];
    if (pending.spec.multi) { const i = multiSel.indexOf(val); if (i >= 0) multiSel.splice(i, 1); else if (multiSel.length < pending.spec.multi) multiSel.push(val); render(); }
    else answer(val);
  }
});

// ---------- boucle, annulation, sauvegarde ----------
function save() { if (NETG) return; try { localStorage.setItem('arctica_save2', JSON.stringify({ G, HIST: HIST.slice(-60) })); } catch (e) { } }
async function mainLoop() {
  while (G && !G.over) {
    if (UNDO_LATER) { const f = UNDO_LATER; UNDO_LATER = null; f(); }
    const snap = JSON.stringify(G);
    if (HIST[HIST.length - 1] !== snap) { HIST.push(snap); HISTH.length = HIST.length; HISTH[HIST.length - 1] = false; }
    AI.beginStep(snap); STEPANS = []; STEP_FLOOR = 0;
    try { await step(G); save(); }
    catch (e) {
      if (e instanceof UndoSignal) continue;
      console.error(e); G.log.push('<span style="color:red">Erreur : ' + esc(e.message) + '</span>'); render(); return;
    }
  }
  save(); render();
}
function abortPending() { if (pending) { const rj = pending.reject; pending = null; rj(new UndoSignal()); return true; } return false; }
function canUndo() {
  if (NETG || !G || G.over) return false;
  if (SPEC) return SPEC.can();
  const lastH = STEPANS.map(a => a.h).lastIndexOf(true);
  if (lastH >= 0 && lastH >= STEP_FLOOR) return true;
  return HIST.length > 0 && HIST.length - 1 >= UNDO_FLOOR && !(JSON.stringify(G) === HIST[HIST.length - 1] && HIST.length - 2 < UNDO_FLOOR);
}
function undo() {
  if (SPEC) { SPEC.undo(); return; }
  const lastH = STEPANS.map(a => a.h).lastIndexOf(true);
  if (lastH >= 0 && lastH >= STEP_FLOOR && HIST.length) {
    const go = () => { REPLAY = STEPANS.slice(0, lastH).map(a => a.v); REPLAYING = true; G = JSON.parse(HIST[HIST.length - 1]); prevRot = null; prevStack = null; };
    if (pending) { go(); abortPending(); } else UNDO_LATER = go;
    return;
  }
  if (!pending) { UNDO_LATER = () => undoStep(); return; }
  if (undoStep()) abortPending();
}
function undoStep() {
  if (!HIST.length || HIST.length - 1 < UNDO_FLOOR) return false;
  const cur = JSON.stringify(G);
  if (cur === HIST[HIST.length - 1] && HIST.length - 2 < UNDO_FLOOR) return false;
  if (cur === HIST[HIST.length - 1] && HIST.length > 1) { HIST.pop(); HISTH.length = HIST.length; }
  // contre l'IA : revenir jusqu'à la dernière décision d'un humain
  if (G.players.some(P => P.ai)) while (HIST.length > 1 && HIST.length - 2 >= UNDO_FLOOR && HISTH[HIST.length - 1] === false) { HIST.pop(); HISTH.length = HIST.length; }
  G = JSON.parse(HIST[HIST.length - 1]); prevRot = null; prevStack = null; REPLAY = []; REPLAYING = false;
  return true;
}
// hors ligne contre l'IA : le joueur prépare son tour sur une copie, puis tout le monde se déroule dans l'ordre
async function localSimulCollect(Gr, order) {
  if (Gr !== G) return null;
  const S = JSON.stringify(Gr), got = {}, saveAI = [AI.snap, AI.answers.slice()];
  for (const p of order) { const P = Gr.players[p]; if (P.ai || P.automa) continue; const r = await specHuman(null, Gr, S, p, order); got[p] = r.rec; }
  G = Gr; pending = null; AI.snap = saveAI[0]; AI.answers = saveAI[1];
  // tour validé : pendant la résolution on ne peut plus revenir en arrière (sinon tout le tour serait rejoué)
  UNDO_LATER = null; UNDO_FLOOR = HIST.length; STEP_FLOOR = STEPANS.length; render();
  return got;
}
function startGame(opts) { if (NETG) netQuit(true); G = newGame(opts); save(); HIST = []; HISTH = []; UNDO_FLOOR = 0; viewP = 0; prevRot = null; prevStack = null; if (!abortPending()) mainLoop(); }
// la piste de score autour du plateau est masquée : on ne garde que le disque intérieur (rayon CRAD)
const CRAD = 722, CD = 2 * CRAD;
function fitBoard() {
  if (MOB) return mobFit();
  const wrap = $('#boardWrap'), w = wrap.clientWidth, h = Math.max(420, window.innerHeight - ($('header').offsetHeight || 46) - ($('#promptbar').offsetHeight || 112) - 8);
  const side = Math.min(w, h), s = side / CD * boardZoom, off = (BW - CD) / 2 * s;
  const inner = $('#boardInner');
  inner.style.transform = `scale(${s})`; inner.style.left = Math.max(0, (w - CD * s) / 2) - off + 'px'; inner.style.top = Math.max(0, (side - CD * s) / 2) - off + 'px';
  wrap.style.height = Math.max(side, CD * s) + 'px';
}
window.addEventListener('resize', () => { mobCheck(); fitBoard(); });

// ---------- mobile : stats en haut, menu flottant, carte zoomable, plateaux à l'échelle ----------
let MOB = false, LAST_TOUCH = 0, LONGP = 0;
const MZ = { base: 1, z: 1, x: 0, y: 0, spec: null };
function mobCheck() {
  const m = matchMedia('(max-width: 1100px)').matches;
  if (m === MOB && document.body.classList.contains('mob') === m) return;
  MOB = m; document.body.classList.toggle('mob', m); document.documentElement.style.overflowX = m ? 'hidden' : '';
  const pt = $('#ptabs'); if (!pt) return;
  if (m) $('#promptbar').parentNode.insertBefore(pt, $('#promptbar')); else $('#players').insertBefore(pt, $('#parea'));
  MZ.z = 1; MZ.x = MZ.y = 0; if (!m) $('#boardWrap').style.width = '';
  if (G && !HOME.show) render();
}
function mobApply(anim) {
  const wrap = $('#boardWrap'), inner = $('#boardInner'), w = wrap.clientWidth, s = MZ.base * MZ.z;
  MZ.x = MZ.y = 0; const off = (BW - CD) / 2 * s;
  inner.style.left = inner.style.top = -off + 'px';
  inner.style.transition = anim ? 'transform .45s ease' : '';
  inner.style.transform = `translate(${MZ.x}px,${MZ.y}px) scale(${s})`;
  wrap.classList.toggle('zoomed', MZ.z > 1.01);
}
function mobFit() {
  const wrap = $('#boardWrap'), top = $('#promptbar').offsetHeight || 0;
  const w = Math.max(280, Math.min(document.documentElement.clientWidth, innerHeight - top - 8));
  wrap.style.width = w + 'px'; wrap.style.height = w + 'px'; MZ.base = w / CD; mobApply();
  document.documentElement.style.setProperty('--mtop', ($('#promptbar').offsetHeight || 0) + 'px');
}
function mobZoomTo(bx, by, z, anim) { const w = $('#boardWrap').clientWidth; MZ.z = Math.max(1, Math.min(4, z)); const s = MZ.base * MZ.z; MZ.x = w / 2 - bx * s; MZ.y = w / 2 - by * s; mobApply(anim); }
// après chaque rendu : plateaux à la largeur de l'écran, cadrage auto sur les éléments à cliquer
function mobAfter() {
  const W = Math.min(document.documentElement.clientWidth - 12, 760);
  document.querySelectorAll('.pbody').forEach(el => { el.style.zoom = ''; const nw = el.scrollWidth; el.style.zoom = nw > W ? (W / nw).toFixed(3) : ''; });
  mobFit();
}
// appui long : infobulle (title / data-tip) ou zoom de carte ; tap sur une carte = zoom
function showZoomTouch(el) {
  const z = $('#zoom'), W = Math.min(300, innerWidth * 0.78), H = W * 472 / 300;
  const raw = el.getAttribute('src') || '', isCard = el.classList.contains('zoomable') && raw;
  const src = isCard && /img\/cards\//.test(raw) && !/cards\/back\.webp$/.test(raw) ? hdSrc(raw) : raw;
  const tip = el.dataset.tip || el.getAttribute('title') || el.dataset.tipT || '';
  z.innerHTML = (isCard ? `<img src="${src}" width="${W}" height="${H}">` : '') + (tip ? `<pre>${esc(tip)}</pre>` : '');
  if (!z.innerHTML) return;
  z.style.left = Math.max(8, (innerWidth - W) / 2) + 'px'; z.style.top = Math.max(8, (innerHeight - (isCard ? H + 120 : 120)) / 2) + 'px';
  z.classList.add('on');
}
(() => {
  let t = null, sx = 0, sy = 0, held = false;
  document.addEventListener('touchstart', e => {
    LAST_TOUCH = Date.now(); held = false; clearTimeout(t); if (e.touches.length !== 1) return;
    if (e.target.closest && e.target.closest('.rel[data-k^="release:"]')) return; // appui long = aperçu des emplacements
    const el = e.target.closest && e.target.closest('.zoomable,[title],[data-tip]'); if (!el) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    t = setTimeout(() => { held = true; LONGP = Date.now(); showZoomTouch(el); }, 480);
  }, { passive: true });
  document.addEventListener('touchmove', e => { if (t && e.touches[0] && Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) > 10) { clearTimeout(t); t = null; } }, { passive: true });
  document.addEventListener('touchend', () => { clearTimeout(t); t = null; if (held) LONGP = Date.now(); held = false; });
  document.addEventListener('touchcancel', () => { clearTimeout(t); t = null; });
  document.addEventListener('contextmenu', e => { if (Date.now() - LAST_TOUCH < 1500) e.preventDefault(); });
})();

// ---------- menu principal ----------
let HOME = { show: true, cat: 'all' };
function showHome(on) {
  HOME.show = on;
  document.body.classList.toggle('home-on', on);
  if (on) renderHome(); else { fitBoard(); render(); }
}
function savedGame() { try { const o = JSON.parse(localStorage.getItem('arctica_save2')); return o && o.G && !o.G.over ? o : null; } catch (e) { return null; } }
// carte : normale (face A partout) ou avancée (configuration au choix ou aléatoire parmi les 8)
function mapPicker(px, mode, pick) {
  mode = mode || 'normal'; pick = pick || { bear: 'A', lynx: 'A', eagle: 'A' };
  return `<label class="mf">Carte<select id="${px}Map" onchange="document.getElementById('${px}Sides').hidden=this.value!=='choice'">
    <option value="normal" ${mode === 'normal' ? 'selected' : ''}>Normale (face A)</option>
    <option value="random" ${mode === 'random' ? 'selected' : ''}>Avancée : configuration aléatoire</option>
    <option value="choice" ${mode === 'choice' ? 'selected' : ''}>Avancée : configuration au choix</option></select></label>
  <div class="msides" id="${px}Sides" ${mode === 'choice' ? '' : 'hidden'}>${REGIONS.map(r => `<label class="mf"><span><img src="img/reg_${r}.webp" alt=""> ${REGION_FR[r]}</span><select data-r="${r}"><option ${pick[r] !== 'B' ? 'selected' : ''}>A</option><option ${pick[r] === 'B' ? 'selected' : ''}>B</option></select></label>`).join('')}</div>`;
}
function readMap(px) {
  const mode = document.getElementById(px + 'Map').value, pick = {}, sides = {};
  document.querySelectorAll(`#${px}Sides select`).forEach(s => pick[s.dataset.r] = s.value);
  for (const r of REGIONS) sides[r] = mode === 'normal' ? 'A' : mode === 'choice' ? pick[r] : (Math.random() < 0.5 ? 'A' : 'B');
  return { mode, pick, sides };
}
function renderHome() {
  const sv = (G && !G.over && !NETG) ? { G } : savedGame();
  let pr = {}; try { pr = JSON.parse(localStorage.getItem('ar_prefs') || '{}'); } catch (e) { }
  const nAI = pr.n ?? 1, lvl = pr.lvl || 'normale', ext = { symb: pr.symb ?? true, adv: !!pr.adv, six: !!pr.six, asym: !!pr.asym };
  const chip = (id, on, t, sub) => `<label class="xchip"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span><b>${t}</b><small>${sub}</small></span></label>`;
  const myCol = Math.min(3, Math.max(0, pr.col ?? 0));
  const seg = (id, cur, items) => `<div class="seg" id="${id}">${items.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  $('#home').innerHTML = `<div class="mhero"><div class="hrow"><div class="hleft"><img class="logo" src="img/logo.webp" alt="ARCTICA"><p class="tagline">Un jeu de Rémi Mathieu et Sams<br>Illustré par Christine Aubertin et Emilien Rotival</p></div><img class="box" src="img/box.webp" alt="ARCTICA — boîte du jeu"></div><img class="pub" src="img/thisway.webp" alt="This Way!"></div>
  <div class="hgrid">
    <div class="hcol">
      <div class="mcard online"><h2><span class="mic">🌐</span>Jouer en ligne</h2>
        <p class="msub">Tables de 2 à 4 joueurs, en direct ou en tour par tour.</p>
        <button class="big" id="goOnline">Entrer dans le salon</button></div>
      ${sv ? `<button class="hresume" id="goResume"><span class="play">▶</span><span><b>Reprendre la partie</b><br><small>${sv.G.players.map(P => esc(P.name)).join(', ')} · manche ${Math.min(sv.G.round, 4)}, tour ${Math.min(sv.G.turn + 1, 5)}</small></span></button>` : ''}
      <div class="htiles">
        <button class="htile" id="goCards"><img src="img/cards/back.webp" alt="">Voir les cartes</button>
        <button class="htile" id="goRules"><img src="img/cog.webp" alt="">Résumé des règles</button>
      </div>
    </div>
    <div class="mcard ai"><h2><span class="mic">🤖</span>Partie contre l’IA</h2>
      <p class="msub">Les autres joueurs sont joués par l’ordinateur. En solo, tu affrontes l’Automa, comme dans la règle.</p>
      <div class="mf">Adversaires${seg('mN', nAI, [[0, 'Solo (Automa)'], [1, '1 IA'], [2, '2 IA'], [3, '3 IA']])}</div>
      <div class="mf">Niveau${seg('mLvl', lvl, [['facile', 'Facile'], ['normale', 'Normal'], ['difficile', 'Difficile']])}</div>
      <div class="mnrow">
        <label class="mf">Ton nom<input id="meName" maxlength="18" value="${esc(localStorage.getItem('ar_name') || 'Joueur')}"></label>
        <div class="mf">Ta couleur<div class="cols" id="mCol">${PLAYER_COLORS.map((c, i) => `<button type="button" class="sw ${i === myCol ? 'on' : ''}" data-v="${i}" title="${c.name}" style="background:${c.css}"></button>`).join('')}</div></div>
      </div>
      ${mapPicker('m', pr.map, pr.sides)}
      <div class="mf">Extensions et variantes</div>
      <div class="xchips">${chip('optSymb', ext.symb, 'Booster Symbiotic', '15 cartes Faune')}${chip('optAdv', ext.adv, 'Mise en place avancée', 'choisir sa 1re carte')}${chip('optAsym', ext.asym, 'Générations asymétriques', 'avec la mise en place avancée')}${chip('optSix', ext.six, 'Sixième sens', 'variante')}</div>
      <button class="big go" id="goStart">Lancer la partie</button>
    </div>
  </div>`;
  $('#goStart').onclick = () => {
    const segv = id => { const b = document.querySelector('#' + id + ' .on'); return b ? b.dataset.v : null; };
    const n = +segv('mN'), lv = segv('mLvl'), col = +segv('mCol') || 0, name = $('#meName').value.trim().slice(0, 18) || 'Joueur';
    const mp = readMap('m');
    const o = { n, lvl: lv, col, symb: $('#optSymb').checked, adv: $('#optAdv').checked, six: $('#optSix').checked, asym: $('#optAsym').checked, map: mp.mode, sides: mp.pick };
    if (o.asym) o.adv = true;
    try { localStorage.setItem('ar_name', name); localStorage.setItem('ar_prefs', JSON.stringify(o)); } catch (e) { }
    const names = ['Arcticus', 'Borealis', 'Taïga'];
    const others = [0, 1, 2, 3].filter(c => c !== col);
    const players = [{ name, color: col, ai: null }, ...names.slice(0, n).map((nm, i) => ({ name: nm, color: others[i], ai: lv }))];
    const solo = n === 0 ? lv : null;
    const seed = Math.floor(Math.random() * 1e9) + 1, sides = mp.sides;
    showHome(false);
    startGame({ players, sides, advanced: o.adv, sixth: o.six, symb: o.symb, asym: o.asym, solo, seed, simul: !solo });
  };
  document.querySelectorAll('#mN button, #mLvl button, #mCol button').forEach(b => b.onclick = () => { b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#optAsym').onchange = e => { if (e.target.checked) $('#optAdv').checked = true; };
  $('#optAdv').onchange = e => { if (!e.target.checked) $('#optAsym').checked = false; };
  if ($('#goResume')) $('#goResume').onclick = () => {
    if (G && !G.over) { showHome(false); return; }
    const o = savedGame(); G = o.G; HIST = o.HIST || []; HISTH = []; UNDO_FLOOR = HIST.length; prevRot = null; prevStack = null; showHome(false); if (!abortPending()) mainLoop();
  };
  $('#goOnline').onclick = () => netStart();
  $('#goCards').onclick = () => catalog();
  $('#goRules').onclick = () => rulesDialog();
}
function catalog() {
  const d = $('#setup'), F = [['all', 'Toutes'], ['bird', 'Oiseaux'], ['inv', 'Invertébrés'], ['fish', 'Poissons'], ['land', 'Mam. terrestres'], ['mar', 'Mam. marins'], ['symb', 'Symbiotic'], ['end', 'En danger'], ['L', 'Génération longue'], ['S', 'Génération courte'], ['asym', 'Générations asymétriques']];
  const draw = () => {
    const f = HOME.cat;
    if (f === 'asym') {
      d.innerHTML = `<div class="cathead"><h2>Générations asymétriques <small>14</small></h2><button id="catClose">Fermer</button></div><div class="catf">${F.map(([k, l]) => `<button class="${k === f ? 'on' : ''}" data-cf="${k}">${l}</button>`).join('')}</div><p class="muted">Face de départ puis face améliorée. Cartes 1 à 7 : courtes ; 8 à 14 : longues.</p><div class="catgrid asymg">${Object.keys(ASYM).map(i => `<span class="apair"><img class="zoomable" src="img/cards/A${i}-front.webp" loading="lazy" data-tip="${esc(asymTip(+i, false))}" alt=""><img class="zoomable" src="img/cards/A${i}-back.webp" loading="lazy" data-tip="${esc(asymTip(+i, true))}" alt=""></span>`).join('')}</div>`;
      d.querySelectorAll('[data-cf]').forEach(b => b.onclick = () => { HOME.cat = b.dataset.cf; draw(); }); $('#catClose').onclick = () => d.close(); return;
    }
    const list = CARDS.filter(c => f === 'all' || c.group === f || (f === 'symb' && c.set === 'symb') || (f === 'end' && c.end) || c.col === f);
    d.innerHTML = `<div class="cathead"><h2>Cartes Faune <small>${list.length}</small></h2><button id="catClose">Fermer</button></div><div class="catf">${F.map(([k, l]) => `<button class="${k === f ? 'on' : ''}" data-cf="${k}">${l}</button>`).join('')}</div><div class="catgrid">${list.map(c => `<img class="zoomable" src="img/cards/${c.id}.webp" loading="lazy" data-tip="${esc(cardTip(c.id))}" alt="${esc(c.fr)}">`).join('')}</div>`;
    d.querySelectorAll('[data-cf]').forEach(b => b.onclick = () => { HOME.cat = b.dataset.cf; draw(); });
    $('#catClose').onclick = () => d.close();
  };
  d.className = 'wide'; draw(); d.showModal();
}
function statsDialog() {
  if (!G || !G.final) return;
  const d = $('#setup'); d.className = 'wide';
  const F = [...G.final].sort((a, b) => b.total - a.total || b.nCards - a.nCards);
  const bpo = r => r.base - r.start - r.st.bp.maj - r.st.bp.ability - r.st.bp.colony - r.st.bp.migration;
  const rows = [
    ['sec', 'Points de biodiversité'],
    ['PB de majorité', r => r.st.bp.maj], ['PB des cartes', r => r.cards], ['PB d’habiletés', r => r.st.bp.ability], ['PB en colonisant', r => r.st.bp.colony],
    ['PB en migration (banquise 6 comprise)', r => r.st.bp.migration], ['PB avec les pions et jetons en fin de partie', r => r.rel + r.wheels], ['PB de départ', r => r.start], ['Autres PB (cartes jouées, reproductions, événements…)', bpo],
    ['tot', 'Total', r => r.total],
    ['sec', 'Partie'],
    ['Cartes piochées', r => r.st.drawn], ['Jetons Flore gagnés', r => r.st.floraGained], ['Actions Colonie', r => r.st.colony], ['Actions Faune', r => r.st.fauna],
    ['Habiletés de cartes', r => r.st.ability], ['Reproductions', r => r.st.repro], ['Rotations de roue', r => r.st.clicks], ['Migrations', r => r.st.migrations],
    ['Animaux sauvés lors d’événements', r => r.st.saved], ['Animaux perdus suite à un événement', r => r.st.lost], ['Animaux récupérés sur la banquise n° 6', r => r.st.six],
    ['Animaux menacés (en fin de partie)', r => r.ends], ['Flore dépensée pour conserver les animaux menacés', r => r.st.floraEnd]
  ];
  const th = F.map((r, i) => `<th style="--pc:${PLAYER_COLORS[G.players[r.p].color].css}">${i === 0 ? '🏆 ' : ''}${esc(G.players[r.p].name)}</th>`).join('');
  const body = rows.map(x => x[0] === 'sec' ? `<tr class="sec"><td colspan="${F.length + 1}">${x[1]}</td></tr>` : x[0] === 'tot' ? `<tr class="tot"><td>${x[1]}</td>${F.map(r => `<td>${x[2](r)}</td>`).join('')}</tr>` : `<tr><td>${x[0]}</td>${F.map(r => { const v = x[1](r), m = Math.max(...F.map(x[1])); return `<td class="${v === m && v > 0 && F.length > 1 ? 'best' : ''}">${v}</td>`; }).join('')}</tr>`).join('');
  d.innerHTML = `<div class="cathead"><h2>Statistiques de la partie</h2><button id="catClose">Fermer</button></div><table class="stats"><tr><th></th>${th}</tr>${body}</table>`;
  $('#catClose').onclick = () => d.close(); d.showModal();
}
function rulesDialog() {
  const d = $('#setup'); d.className = 'wide';
  const A = (k, t) => `<li><img src="img/act_${k}.webp" alt=""><span><b>${ACTION_FR[k]}</b> — ${t}</span></li>`;
  d.innerHTML = `<div class="cathead"><h2>Résumé des règles</h2><button id="catClose">Fermer</button></div><div class="rules">
  <p><b>4 manches de 5 tours.</b> À chaque tour, le meneur déplace la pile de marqueurs sur un espace libre, tourne d'un quart de tour une des deux roues reliées, puis fait les deux actions qui font face à l'espace. Les autres joueurs en choisissent une, ou piochent 1 carte.</p>
  <ul class="acts">${A('fauna', 'jouer une carte en défaussant autant de cartes que son coût')}${A('discovery', 'piocher 2 cartes')}${A('flora', 'placer 2 flore sur la roue longue')}${A('wheels2', 'tourner ses roues de 2 clics')}${A('wheelmig', '1 clic de roue puis 1 migration')}${A('migration', '2 migrations sur le cercle arctique')}${A('ability', 'habileté de la carte de devant d’une colonne, qui passe au fond')}${A('repro', 'reproduction de la carte de devant, puis piocher 1 carte')}${A('colony', 'défausser 1 flore puis placer des jetons d’un groupe sur la carte')}</ul>
  <p><b>Fin de manche :</b> fonte de la banquise, majorités des régions indiquées, effondrements (manches 2 et 3), espèces menacées, événements.</p>
  <p><b>Symbiotic :</b> la capacité Symbiotique utilise l'habileté de n'importe quelle carte de la famille indiquée dans votre écosystème (elle passe au fond de sa colonne). Une capacité Symbiotique ne peut pas en déclencher une autre.</p>
  <p><b>Générations asymétriques :</b> avec la mise en place avancée, chaque joueur pioche 3 des 14 cartes Génération asymétriques et en garde 1, avant de choisir son animal de départ. Elle remplace sa Génération de base de la même longueur (courte ou longue). Elle a ses propres habileté et reproduction, et se retourne quand sa condition est remplie (survolez la carte pour la voir).</p>
  <p class="muted">Recherche (loupe) : interprétation provisoire — on révèle la pioche jusqu'à une carte de la famille, on la prend, le reste est défaussé.</p></div>`;
  $('#catClose').onclick = () => d.close(); d.showModal();
}
function trainDialog() {
  const d = $('#setup'); d.className = 'wide';
  const T = AI.trainer || (AI.trainer = { running: false, stop: false, lines: [], gen: 0, acc: 0, prog: 0 });
  const src = () => AI.local ? `entraînés dans ce navigateur (${AI.local.gens} générations, ${AI.local.accepted} champions)` : typeof AI_TRAINED !== 'undefined' ? `fournis avec le jeu (${AI_TRAINED.gens} générations d'auto-jeu, ${AI_TRAINED.accepted} champions)` : 'par défaut';
  const draw = () => {
    if (!d.open) return;
    d.innerHTML = `<div class="cathead"><h2>Entraîner l'IA</h2><button id="catClose">Fermer</button></div><div class="rules">
    <p>L'IA évalue chaque choix en simulant la suite du tour, puis note la position avec ${AI_FEATURES.length} critères pondérés (PB, main, jetons libérés, roues, cartes, majorités probables, cercle arctique…). L'entraînement fait jouer un <b>challenger</b> aux poids légèrement modifiés contre le <b>champion</b> : 60 parties (2 et 3 joueurs), puis 60 de confirmation. S'il gagne, il devient le nouveau champion et les poids sont gardés dans ce navigateur.</p>
    <p>Poids actuels : <b>${src()}</b>.</p>
    ${T.running ? `<p><b>${T.phase === 'confirmation' ? 'Confirmation' : 'Test'} de la génération ${T.gen}</b> — ${Math.round(T.prog * 100)} %</p><div class="tbar"><i style="width:${Math.round(T.prog * 100)}%"></i></div>` : ''}
    <div class="topts"><button class="big" id="trGo">${T.running ? 'Arrêter' : 'Lancer l’entraînement'}</button>
    <button id="trReset" ${T.running ? 'disabled' : ''}>Revenir aux poids du jeu</button><button id="trCopy">Copier les poids</button></div>
    <pre class="tlog">${T.lines.map(esc).join('\n') || 'Aucune génération dans cette session.'}</pre>
    <table class="final wts"><tr><th>Critère</th><th>Poids</th></tr>${AI_FEATURES.map((f, i) => `<tr><td>${AI_FEAT_FR[i]}</td><td>${AI.W[i].toFixed(2)}</td></tr>`).join('')}<tr><td>poids des adversaires</td><td>${AI.OPP.toFixed(2)}</td></tr></table></div>`;
    $('#catClose').onclick = () => d.close();
    $('#trGo').onclick = () => { if (T.running) { T.stop = true; } else { T.running = true; T.stop = false; aiTrain(T); } draw(); };
    $('#trReset').onclick = () => { localStorage.removeItem('arctica_ai_w'); AI.local = null; const b = typeof AI_TRAINED !== 'undefined' ? AI_TRAINED : { w: AI_DEFAULT_W, opp: AI_DEFAULT_OPP }; AI.W = b.w.slice(); AI.OPP = b.opp; draw(); };
    $('#trCopy').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(JSON.stringify({ w: AI.W, opp: AI.OPP })); $('#trCopy').textContent = 'Copié'; };
  };
  let last = 0; T.onUpdate = () => { const t = Date.now(); if (t - last > 250 || !T.running) { last = t; draw(); } };
  d.showModal(); draw();
}
async function importFile(e) { const f = e.target.files[0]; if (!f) return; const o = JSON.parse(await f.text()); G = o.G; HIST = o.HIST || []; prevRot = null; prevStack = null; showHome(false); if (!abortPending()) mainLoop(); }
window.addEventListener('DOMContentLoaded', () => {
  $('#undo').onclick = undo;
  $('#menu').onclick = () => { if (NETG) { netQuit(); netStart(); return; } $('#home').classList.remove('lobby'); showHome(true); };
  $('#zoomIn').onclick = () => { boardZoom = Math.min(2.5, boardZoom * 1.2); fitBoard(); };
  $('#zoomOut').onclick = () => { boardZoom = Math.max(0.6, boardZoom / 1.2); fitBoard(); };
  $('#animOn').onchange = e => { ANIM = e.target.checked; };
  $('#export').onclick = () => {
    const d = $('#setup'); d.className = ''; d.innerHTML = `<h2>Exporter la partie</h2><p>Copiez ce texte et gardez-le dans un fichier .json ; « Importer une partie » le recharge.</p><textarea id="expTxt" style="width:min(520px,80vw);height:220px">${esc(JSON.stringify({ G }))}</textarea><br><button id="expCopy">Copier</button> <button id="expClose">Fermer</button>`;
    d.showModal(); $('#expClose').onclick = () => d.close();
    $('#expCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#expTxt').value); $('#expCopy').textContent = 'Copié'; } catch (e) { $('#expTxt').select(); } };
  };
  { const u = $('#undo'), pr = $('#prompt'), w = document.createElement('div'); w.id = 'promptwrap'; pr.parentNode.insertBefore(w, pr); w.appendChild(pr); w.appendChild(u); }
  mobCheck(); showHome(true);
});

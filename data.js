// ARCTICA – données statiques (plateau, événements, roues, cartes génération)
// Coordonnées des espaces : points (72 dpi) dans le repère des planches "Map V5" (centre du plateau = 749.5, 845).
// Bonus : d<n> piocher n cartes · p<n> n PB · w<n> n clics de roue · f<n> n flore · m<n> n migrations
//         A action Faune (jouer une carte, coût plein) · mv déplacer une carte dans une colonne
// Coût  : xc<n> défausser n cartes · xf<n> défausser n flore
'use strict';
const MAP_CX = 749.5, MAP_CY = 845, EV_DX = 18.5, EV_DY = 29.4;
const GROUPS = ['bird', 'inv', 'fish', 'land', 'mar'];
const GROUP_FR = { bird: 'Oiseau', inv: 'Invertébré', fish: 'Poisson', land: 'Mammifère terrestre', mar: 'Mammifère marin', end: 'En danger', diff: 'badge différent' };
const GROUP_SHORT = { bird: 'Oiseaux', inv: 'Invert.', fish: 'Poissons', land: 'Mam. terr.', mar: 'Mam. marins' };
const REGIONS = ['bear', 'lynx', 'eagle'];            // ordre horaire depuis le haut
const REGION_ANGLE = { bear: 60, lynx: 180, eagle: 300 };
const REGION_FR = { bear: 'Ours', lynx: 'Lynx', eagle: 'Aigle' };
const DOUBLE_TOKENS = [['eagle', 'lynx'], ['eagle', 'bear'], ['lynx', 'bear']];

// s(x, y, groupes, bonus, coût, partagé)
function S(x, y, g, b, cost, shared) { return { x, y, g: g.split(','), b: b ? b.split('+') : [], cost: cost || null, shared: !!shared }; }
// lien : [a, b, bonus, port]
const SIDES = {
  lynx: {
    A: {
      sp: [S(322, 352, 'fish', 'd2'), S(364, 538, 'inv', 'd2'), S(464, 270, 'mar', 'A'), S(482, 440, 'mar', 'd2'),
        S(634, 348, 'land', 'd2'), S(690, 208, 'bird', 'd2'), S(794, 364, 'bird', ''), S(910, 198, 'fish,land', 'A'),
        S(1008, 458, 'fish,inv', ''), S(1060, 330, 'fish,mar,inv', 'w1', null, true), S(1148, 522, 'mar,bird', ''), S(1270, 422, 'land', 'A')],
      ln: [[0, 2, 'p1'], [0, 1, 'p1'], [1, 3, 'p1'], [3, 4, 'p1', '12l'], [2, 5, 'p2', '12u'], [4, 6, 'w1'], [5, 7, 'd1'], [6, 7, 'p2'],
        [6, 8, 'p2', '23l'], [8, 10, 'd3'], [10, 11, 'p2']],
      exit: { L: [1, ''], R: [10, ''] },
      ring: { left: 'd1+p1', right: 'f1+p1' }
    },
    B: {
      sp: [S(266, 418, 'fish,inv', ''), S(364, 538, 'inv,fish', ''), S(464, 270, 'mar', ''), S(502, 432, 'mar', ''),
        S(634, 348, 'land,bird', 'A'), S(692, 208, 'land', 'm2'), S(794, 364, 'bird', 'f2'), S(908, 198, 'land', 'd2'),
        S(1008, 458, 'mar', 'p2'), S(1060, 330, 'fish,mar,inv', 'm1', null, true), S(1148, 522, 'land', 'm1'), S(1270, 422, 'bird', 'm2')],
      ln: [[0, 2, 'd3+w1'], [1, 3, 'd3+w1'], [2, 5, 'p1', '12u'], [3, 4, 'p1', '12l'], [4, 7, 'w1'], [4, 6, 'p1'], [6, 8, 'f2', '23l'], [10, 11, 'p2']],
      exit: { L: [1, ''], R: [10, ''] },
      ring: { left: 'd2', right: 'mv+p1' }
    }
  },
  eagle: {
    A: {
      sp: [S(276, 360, 'land', 'm1'), S(398, 484, 'mar,fish', ''), S(454, 250, 'land', ''), S(534, 418, 'inv,fish', ''),
        S(640, 306, 'mar', 'd1'), S(646, 184, 'bird,land', 'w1'), S(800, 396, 'inv', 'm2'), S(816, 306, 'fish', 'm1'), S(834, 186, 'bird', 'p2'),
        S(970, 384, 'fish', 'f1'), S(1018, 282, 'bird', 'w1'), S(1116, 498, 'mar,inv', ''), S(1207, 360, 'land,bird,inv', 'f1', null, true)],
      ln: [[0, 1, 'p2'], [1, 2, 'A'], [2, 3, 'p2'], [2, 5, 'd3', '12u'], [3, 6, 'd3', '12l'], [4, 5, 'p2'], [4, 7, 'p1'], [7, 8, 'p1'],
        [7, 10, 'p1', '23u'], [10, 11, 'd3'], [9, 11, 'p1']],
      exit: { L: [1, 'p1'], R: [11, 'p2'] },
      ring: { left: 'w1+p1', right: 'd2' }
    },
    B: {
      sp: [S(278, 364, 'land,fish', 'd1'), S(394, 484, 'mar,bird', 'p2'), S(452, 252, 'land', 'd1'), S(534, 418, 'inv,fish', 'd1'),
        S(640, 306, 'inv', 'd2'), S(646, 184, 'bird', 'f2'), S(798, 394, 'mar', 'f2'), S(816, 306, 'fish', 'd2'), S(834, 186, 'land', ''),
        S(970, 384, 'mar', 'mv'), S(1018, 286, 'fish', 'w1'), S(1116, 498, 'mar', ''), S(1207, 360, 'land,bird,inv', 'A', null, true)],
      ln: [[0, 2, 'd1'], [0, 3, 'd1'], [2, 3, 'd1+A'], [2, 5, 'p2', '12u'], [3, 6, 'p2', '12l'], [4, 8, 'w2'], [5, 8, 'w1'],
        [7, 10, 'w1', '23u'], [9, 11, 'd2+A']],
      exit: { L: [1, 'p1'], R: [11, 'A'] },
      ring: { left: 'f1+p1', right: 'd1+p1' }
    }
  },
  bear: {
    A: {
      sp: [S(244, 436, 'land', 'p2'), S(368, 540, 'fish,mar', 'f1'), S(400, 442, 'inv', 'm1'), S(418, 278, 'land,bird', ''),
        S(530, 424, 'fish,inv', 'w1'), S(570, 250, 'land', 'f1'), S(688, 212, 'bird', ''), S(696, 384, 'fish', ''), S(802, 370, 'mar', 'w1'),
        S(906, 216, 'bird,inv', 'A'), S(950, 424, 'inv', 'f1'), S(1020, 327, 'land,mar', 'A', null, true), S(1080, 516, 'fish,mar', 'd1'),
        S(1193, 433, 'bird,fish', 'm1', null, true)],
      ln: [[0, 2, 'p1'], [1, 2, 'p1'], [2, 3, 'p1'], [3, 4, 'p2'], [3, 5, 'f2', '12u'], [5, 6, 'p2'], [4, 7, 'd3', '12l'], [6, 8, 'w1'],
        [6, 9, 'd3'], [8, 10, 'f2', '23l'], [10, 12, 'p2']],
      exit: { L: [1, ''], R: [12, 'w1'] },
      ring: { left: 'f1+p1', right: 'mv+p1' }
    },
    B: {
      sp: [S(246, 438, 'land,bird', 'A'), S(368, 540, 'fish,inv', 'd1'), S(416, 276, 'bird', 'd2'), S(526, 424, 'fish', ''),
        S(570, 250, 'inv', ''), S(680, 392, 'mar', 'd2'), S(728, 212, 'land', ''), S(802, 372, 'mar,fish', 'w1'), S(906, 216, 'land,inv', ''),
        S(952, 424, 'inv', 'w1'), S(1080, 514, 'fish,bird', 'f1'), S(1020, 327, 'land,fish', 'f1', null, true), S(1193, 433, 'bird,mar', 'w1', null, true)],
      ln: [[0, 1, 'p2'], [1, 3, 'A+w1'], [2, 3, 'p1'], [2, 4, 'p2', '12u'], [3, 5, 'A', '12l'], [4, 6, 'f2'], [4, 5, 'p2'], [6, 8, 'p2'],
        [7, 8, 'p2'], [7, 9, 'p2', '23l'], [9, 10, 'p2']],
      exit: { L: [1, ''], R: [10, 'p2'] },
      ring: { left: 'w1+p1', right: 'f1+p1' }
    }
  }
};

// Tuiles Événement (coordonnées dans le repère des planches Événements, converties à la volée)
// ports : { nomDuPort: [indexEspace, bonus] } ; L / R = sorties vers la région voisine
const EVENTS = {
  lynx: {
    1: { name: 'Plateforme pétrolière', sp: [S(346, 508, 'inv,mar', '', 'xc1'), S(364, 274, 'fish,inv', '', 'xc1'), S(464, 412, 'fish,mar', '', 'xc1')],
      ln: [[0, 1, 'p3'], [1, 2, 'p3'], [0, 2, 'p3']], ports: { '12u': [1, ''], '12l': [2, 'A'], L: [0, ''] } },
    2: { name: 'Base militaire au Groenland', sp: [S(602, 194, 'mar,fish', 'p2'), S(616, 320, 'bird', 'd1'), S(776, 336, 'land', 'A')],
      ln: [[0, 1, 'p2'], [1, 2, 'f2']], ports: { '12u': [0, 'd2'], '12l': [1, ''], '23l': [2, 'p2'] } },
    3: { name: 'Implantation humaine', sp: [S(954, 414, 'inv', 'A'), S(1040, 300, 'fish,mar,inv', 'mv+p1', 'xc1', true), S(1130, 492, 'bird,land', ''),
      S(1156, 338, 'bird', 'mv'), S(1258, 388, 'land', 'mv')],
      ln: [[0, 2, 'w2'], [2, 4, 'd2'], [3, 4, 'p3']], ports: { '23l': [0, ''], R: [2, ''] } }
  },
  eagle: {
    1: { name: 'Surpêche', sp: [S(252, 328, 'land,inv', 'w1'), S(368, 460, 'mar', ''), S(432, 220, 'bird', 'w1'), S(508, 394, 'mar,fish', '')],
      ln: [[0, 2, 'p2'], [0, 1, 'A'], [1, 3, 'p2'], [2, 3, 'd2']], ports: { '12u': [2, ''], '12l': [3, ''], L: [1, 'p2'] } },
    2: { name: 'Tempêtes arctiques', sp: [S(626, 278, 'fish', 'm1'), S(628, 156, 'bird,land', 'm1'), S(730, 370, 'mar', 'm2'), S(802, 276, 'fish', ''), S(814, 158, 'inv', 'f2')],
      ln: [[0, 1, 'f2'], [0, 3, 'p2'], [3, 4, 'A']], ports: { '12u': [1, 'f1'], '12l': [2, 'p2'], '23u': [3, 'p2'] } },
    3: { name: 'Marée noire', sp: [S(1004, 250, 'inv,fish,mar', 'm1'), S(1180, 340, 'land,bird,inv', 'p3', 'xf1', true)],
      ln: [], ports: { '23u': [0, ''], R: [0, ''] } }
  },
  bear: {
    1: { name: 'Cratère de méthane', sp: [S(230, 408, 'bird', 'p2'), S(344, 530, 'fish', 'f1'), S(384, 412, 'mar', '', 'xc1'), S(400, 248, 'land', 'f1'), S(510, 398, 'inv', 'm1')],
      ln: [[0, 2, 'p2'], [1, 2, 'p2'], [2, 3, 'p2'], [2, 4, 'p2']], ports: { '12u': [3, 'p2'], '12l': [4, ''], L: [1, ''] } },
    2: { name: 'Fonte du pergélisol', sp: [S(578, 214, 'bird', ''), S(616, 278, 'inv', 'p1'), S(698, 176, 'land', 'A'), S(782, 342, 'mar,fish', 'mv')],
      ln: [[0, 2, 'p3'], [1, 3, 'p1']], ports: { '12u': [0, ''], '12l': [3, 'w1'], '23l': [3, 'p3'] } },
    3: { name: 'Pollution plastique', sp: [S(1000, 300, 'land,mar', 'A+p1', 'xc1', true), S(1000, 420, 'inv', 'f1'), S(1180, 410, 'bird,fish', 'm2', 'xc1', true)],
      ln: [], ports: { '23l': [1, ''], R: [1, 'w2'] } }
  }
};
// Banquise : tuiles numérotées 1–6
const ICE_BONUS = { 1: 'p1', 2: 'w1', 3: 'd1', 4: 'd1', 5: 'w1', 6: 'six' };

// Roues d'action : quadrants [NE, SE, SW, NW] (sens horaire)
const ACTION_WHEELS = [
  ['wheels2', 'repro', 'flora', 'ability'],
  ['fauna', 'migration', 'colony', 'repro'],
  ['wheelmig', 'ability', 'discovery', 'fauna']
];
const ACTION_FR = { fauna: 'Faune', discovery: 'Découverte (2 cartes)', flora: 'Flore (2)', wheels2: 'Roues ×2', wheelmig: 'Roue + Migration', migration: 'Migration ×2', ability: 'Habileté', repro: 'Reproduction + 1 carte', colony: 'Colonisation' };
// Espaces d'action (index 0..5) : [roue, quadrant] ×2. Positions en pt dans l'image du plateau d'action (centre 385,385)
const ACTION_SPACES = [
  { pos: [385, 151], w: [[0, 0], [2, 3]] },   // haut
  { pos: [270, 268], w: [[0, 0], [1, 3]] },   // haut-gauche
  { pos: [500, 268], w: [[1, 0], [2, 3]] },   // haut-droite
  { pos: [270, 498], w: [[0, 1], [1, 2]] },   // bas-gauche
  { pos: [500, 498], w: [[1, 1], [2, 2]] },   // bas-droite
  { pos: [385, 616], w: [[0, 1], [2, 2]] }    // bas
];
const WHEEL_POS = [[153.5, 385], [385, 385], [616.4, 385]];

// Cartes Génération de base
const GEN = {
  L: { front: { ability: [{ t: 'flora', n: 1 }, { t: 'wheel', n: 1 }], rep: [{ t: 'wheel', n: 1 }] },
    back: { ability: [{ t: 'flora', n: 1 }, { t: 'wheel', n: 2 }, { t: 'bp', n: 2 }], rep: [{ t: 'wheel', n: 2 }] }, flipAt: 4 },
  S: { front: { ability: [{ t: 'draw', n: 1 }, { t: 'wheel', n: 1 }], rep: [{ t: 'wheel', n: 1 }] },
    back: { ability: [{ t: 'draw', n: 2 }, { t: 'wheel', n: 1 }, { t: 'bp', n: 2 }], rep: [{ t: 'wheel', n: 2 }] }, flipAt: 5 }
};
const END_ROUND = {
  1: { melt: 1, maj: [4, 1, 0], collapse: false, events: true },
  2: { melt: 2, maj: [5, 2, 1], collapse: true, events: true },
  3: { melt: 3, maj: [6, 2, 1], collapse: true, events: true },
  4: { melt: 0, maj: [7, 3, 1], collapse: false, events: false }
};
const START_BP = { 1: [0], 2: [0, 2], 3: [0, 2, 6], 4: [0, 2, 3, 4] };
const PLAYER_COLORS = [
  { name: 'Violet', css: '#9b5fa3', row: 0 }, { name: 'Rouge', css: '#c4404c', row: 1 },
  { name: 'Noir', css: '#3d3b26', row: 2 }, { name: 'Orange', css: '#d68500', row: 3 }];
const TOKEN_COL = { land: 0, mar: 1, inv: 2, fish: 3, bird: 4 };
// Cartes : sprites BGA (cellule 275.7 × 433.2)
const SHEETS = [
  { file: 'birds', cols: 7, w: 1930, h: 2599, from: 1, to: 37 },
  { file: 'invertebrates', cols: 6, w: 1655, h: 2599, from: 38, to: 69 },
  { file: 'fishes', cols: 6, w: 1655, h: 2599, from: 70, to: 101 },
  { file: 'landMammals', cols: 5, w: 1379, h: 2166, from: 102, to: 123 },
  { file: 'marineMammals', cols: 5, w: 1379, h: 2166, from: 124, to: 145 },
  { file: 'symbiotics', cols: 4, w: 1101, h: 1733, from: 146, to: 160 }];
const GEN_SPRITE = { 'S-front': ['birds', 37], 'S-back': ['birds', 38], 'L-front': ['invertebrates', 32], 'L-back': ['fishes', 32] };

// ---------- Booster Générations asymétriques (14 cartes : 1-7 courtes, 8-14 longues) ----------
const ASYM = (() => {
const fl = n => ({ t: 'flora', n }), wh = n => ({ t: 'wheel', n }), mg = n => ({ t: 'mig', n }), dr = n => ({ t: 'draw', n }), pb = n => ({ t: 'bp', n });
return {
  1: { col: 'S', front: { ability: [wh(2)], rep: [dr(1)] }, back: { ability: [wh(3), pb(2)], rep: [wh(1), pb(2)] }, cond: { t: 'badges', req: { fish: 2, bird: 1 } } },
  2: { col: 'S', front: { ability: [dr(1), { t: 'rep', col: 'L' }, wh(1)], rep: [{ t: 'payCards', n: 1 }, dr(2)] }, back: { ability: [mg(3), wh(1), pb(2)], rep: [dr(3)] }, cond: { t: 'mammals', n: 3 } },
  3: { col: 'S', front: { ability: [dr(1), mg(1), wh(1)], rep: [fl(2)] }, back: { ability: [fl(1), wh(1), dr(1), pb(3)], rep: [dr(3)] }, cond: { t: 'end', n: 3 } },
  4: { col: 'S', front: { ability: [{ t: 'payCards', n: 1 }, dr(3)], rep: [wh(2)] }, back: { ability: [wh(2), pb(4)], rep: [pb(3)] }, cond: { t: 'diff', n: 5 } },
  5: { col: 'S', front: { ability: [mg(2)], rep: [mg(1)] }, back: { ability: [fl(1), wh(2), pb(2)], rep: [wh(1), pb(2)] }, cond: { t: 'noRing' } },
  6: { col: 'S', front: { ability: [{ t: 'payFlora', n: 1 }, dr(3)], rep: [fl(1), wh(1)] }, back: { ability: [{ t: 'move', col: 'L' }, { t: 'move', col: 'L' }, wh(1), pb(2)], rep: [dr(3)] }, cond: { t: 'colL', n: 5 } },
  7: { col: 'S', front: { ability: [{ t: 'play', red: 0 }], rep: [dr(1)] }, back: { ability: [{ t: 'move', col: 'L' }, wh(2), pb(2)], rep: [dr(2)] }, cond: { t: 'total', n: 8 } },
  8: { col: 'L', front: { ability: [mg(1), wh(1)], rep: [fl(1)] }, back: { ability: [mg(3), wh(1), pb(2)], rep: [wh(2)] }, cond: { t: 'badges', req: { inv: 2, bird: 1 } } },
  9: { col: 'L', front: { ability: [dr(1), mg(1)], rep: [fl(1)] }, back: { ability: [dr(2), wh(1), pb(2)], rep: [fl(2), wh(1)] }, cond: { t: 'same', n: 3 } },
  10: { col: 'L', front: { ability: [{ t: 'rep', col: 'S' }, wh(1)], rep: [fl(1)] }, back: { ability: [{ t: 'move', col: 'S' }, { t: 'move', col: 'S' }, wh(1), pb(2)], rep: [mg(2), pb(2)] }, cond: { t: 'colo4' } },
  11: { col: 'L', front: { ability: [dr(1), fl(1), wh(1)], rep: [fl(2)] }, back: { ability: [fl(1), wh(1), dr(1), pb(3)], rep: [wh(1), pb(2)] }, cond: { t: 'end', n: 3 } },
  12: { col: 'L', front: { ability: [dr(1), wh(1)], rep: [fl(1)] }, back: { ability: [{ t: 'move', col: 'S' }, { t: 'move', col: 'S' }, wh(1), pb(2)], rep: [wh(1), pb(2)] }, cond: { t: 'colS', n: 6 } },
  13: { col: 'L', front: { ability: [fl(1), mg(1)], rep: [dr(1)] }, back: { ability: [pb(1), { t: 'play', red: 2 }], rep: [wh(1), pb(2)] }, cond: { t: 'collapse' } },
  14: { col: 'L', front: { ability: [{ t: 'play', red: 0 }], rep: [dr(1)] }, back: { ability: [{ t: 'move', col: 'L' }, wh(2), pb(2)], rep: [wh(2)] }, cond: { t: 'total', n: 7 } }
};
})();
function asymCondText(c) {
  switch (c.t) {
    case 'badges': return 'avoir ' + Object.entries(c.req).map(([g, n]) => `${n} badge${n > 1 ? 's' : ''} ${GROUP_FR[g]}`).join(' et ');
    case 'mammals': return `avoir ${c.n} badges Mammifère (terrestre ou marin)`;
    case 'end': return `avoir ${c.n} badges En danger`;
    case 'diff': return `avoir ${c.n} familles de Faune différentes`;
    case 'same': return `avoir ${c.n} badges identiques d’une même famille`;
    case 'noRing': return 'n’avoir plus aucun jeton Animal sur le cercle arctique';
    case 'colL': return `avoir ${c.n} cartes dans la colonne longue (carte Génération comprise)`;
    case 'colS': return `avoir ${c.n} cartes dans la colonne courte (carte Génération comprise)`;
    case 'total': return `avoir ${c.n} cartes au total dans vos 2 colonnes (cartes Génération comprises)`;
    case 'colo4': return 'faire une colonisation avec 4 jetons Animal ou plus';
    case 'collapse': return 'subir un effondrement de population';
  }
}

// 3×3 초보자 풀이법(층별 공략, LBL)으로 지금 큐브 상태에서 풀이 순서를 계산
// 모델: [{ p:[x,y,z], s:[{ n:[x,y,z], c }] }]  좌표는 -1..1, c는 색 번호
// 움직임은 게임과 같은 형식 { a: 축(0..2), l: 줄(0..2), q: +축 기준 90° 회전 수 }

export const W = 2, Y = 3; // 흰색, 노란색 (게임의 FACE_COLORS 순서)

export const STEPS = [
  { name: '흰색 십자', desc: '흰색 모서리 4개를 흰색 센터 둘레에 십자로 맞춰요. 옆면 색도 옆 센터와 같아야 해요.' },
  { name: '흰색 코너', desc: '흰색 코너 4개를 넣어 첫 층을 완성해요. 코너를 넣을 자리 위로 가져온 뒤 같은 동작을 반복해요.' },
  { name: '가운데 층', desc: '노란색이 없는 모서리 4개를 가운데 층에 넣어요. 위층에서 옆면 색을 센터와 맞춘 뒤 옆으로 내려보내요.' },
  { name: '노란 십자', desc: '노란 면에 노란색 십자를 만들어요. 점 → ㄱ자 → 일자 → 십자 순서로 바뀌어요.' },
  { name: '노란 모서리', desc: '노란 십자의 옆면 색을 각 센터와 맞춰요.' },
  { name: '노란 코너 자리', desc: '노란 코너 4개를 제자리로 옮겨요. 방향은 아직 틀려도 괜찮아요.' },
  { name: '노란 코너 돌리기', desc: '코너를 하나씩 돌려 노란 면을 완성해요. 중간에 아래층이 흐트러져도 끝나면 돌아와요.' },
];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const eq = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const add = (...vs) => vs.reduce((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
const neg = (a) => [-a[0], -a[1], -a[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function rotVec(v, a, q) {
  q = ((q % 4) + 4) % 4;
  let [x, y, z] = v;
  for (let i = 0; i < q; i++) {
    if (a === 0) [y, z] = [-z, y];
    else if (a === 1) [x, z] = [z, -x];
    else [x, y] = [-y, x];
  }
  return [x, y, z];
}

export function applyMove(model, m) {
  for (const pc of model) {
    if (pc.p[m.a] !== m.l - 1) continue;
    pc.p = rotVec(pc.p, m.a, m.q);
    for (const s of pc.s) s.n = rotVec(s.n, m.a, m.q);
  }
}

const clone = (model) => model.map((pc) => ({ p: [...pc.p], s: pc.s.map((s) => ({ n: [...s.n], c: s.c })) }));

// 면 방향 + 회전(1=시계, -1=반시계, 2=180°) → 게임 움직임
function faceMove(dir, turns) {
  const a = dir[0] ? 0 : dir[1] ? 1 : 2;
  const s = dir[a];
  return { a, l: s > 0 ? 2 : 0, q: turns === 2 ? 2 : -s * turns };
}

export function solve(input) {
  const cube = clone(input);
  const out = [];
  let step = 0;

  const centers = {};
  for (const pc of cube) if (pc.s.length === 1) centers[pc.s[0].c] = pc.p;
  if (Object.keys(centers).length !== 6) return null;
  const D = centers[W], U = centers[Y];
  const sides = [0, 1, 4, 5].map((c) => centers[c]).filter((v) => dot(v, U) === 0);
  if (sides.length !== 4) return null;

  const colorsOf = (pc) => pc.s.map((s) => s.c);
  const find = (cols) => cube.find((pc) => pc.s.length === cols.length && cols.every((c) => colorsOf(pc).includes(c)));
  const home = (pc) => add(...pc.s.map((s) => centers[s.c]));
  const solved = (pc) => eq(pc.p, home(pc)) && pc.s.every((s) => eq(s.n, centers[s.c]));
  const sticker = (pc, c) => pc.s.find((s) => s.c === c);
  const facing = (pc, dir) => pc.s.find((s) => eq(s.n, dir));

  const doMove = (m) => { applyMove(cube, m); out.push({ ...m, step }); };
  // 알고리즘 문자열을 정해진 틀(U 방향, F 방향)로 실행
  function alg(str, F) {
    const R = cross(U, F);
    const dirs = { U, D, F, B: neg(F), R, L: neg(R) };
    for (const t of str.split(' ')) {
      const turns = t.endsWith('2') ? 2 : t.endsWith("'") ? -1 : 1;
      doMove(faceMove(dirs[t[0]], turns));
    }
  }
  // F와 R 방향의 합이 목표가 되는 틀 고르기 (코너 FR 자리)
  function frameFor(target) {
    for (const F of sides) if (eq(add(F, cross(U, F)), target)) return F;
    return null;
  }
  // 위층 회전: 벡터 v(옆 방향)가 t가 될 때까지 U를 돌림
  function turnU(v, t) {
    const Um = faceMove(U, 1);
    let w = v;
    for (let k = 0; k < 4; k++) {
      if (eq(w, t)) { if (k) doMove({ ...Um, q: k === 2 ? 2 : k === 1 ? Um.q : -Um.q }); return; }
      w = rotVec(w, Um.a, Um.q);
    }
  }

  /* 1. 흰색 십자 */
  step = 0;
  const crossEdges = sides.map((d) => find([W, cube.find((pc) => pc.s.length === 1 && eq(pc.p, d)).s[0].c]));
  const done = [];
  for (const e of crossEdges) {
    if (!solved(e)) {
      if (dot(e.p, D) === 1) alg('F2', sub(e.p, D));
      else if (dot(e.p, U) === 0) {
        const F = sides.find((f) => eq(add(f, cross(U, f)), e.p));
        alg("R U R'", F);
      }
      // 위층에 있는 모서리를 짧은 탐색으로 넣기 (이미 맞춘 십자는 유지)
      const moves = [];
      for (const d of [U, ...sides]) for (const t of [1, -1, 2]) moves.push(faceMove(d, t));
      const goal = () => solved(e) && done.every(solved);
      let found = null;
      const path = [];
      const dfs = (depth, last) => {
        if (goal()) { found = [...path]; return true; }
        if (!depth) return false;
        for (const m of moves) {
          if (last && last.a === m.a && last.l === m.l) continue;
          applyMove(cube, m); path.push(m);
          const ok = dfs(depth - 1, m);
          path.pop(); applyMove(cube, { ...m, q: -m.q });
          if (ok) return true;
        }
        return false;
      };
      for (let d = 0; d <= 5 && !found; d++) dfs(d, null);
      if (!found) return null;
      for (const m of found) doMove(m);
    }
    done.push(e);
  }

  /* 2. 흰색 코너 */
  step = 1;
  for (let i = 0; i < 4; i++) {
    const s1 = sides[i], s2 = sides.find((s) => eq(cross(U, s1), s));
    const c1 = cube.find((pc) => pc.s.length === 1 && eq(pc.p, s1)).s[0].c;
    const c2 = cube.find((pc) => pc.s.length === 1 && eq(pc.p, s2)).s[0].c;
    const k = find([W, c1, c2]);
    if (solved(k)) continue;
    const target = add(D, s1, s2);
    if (dot(k.p, D) === 1) alg("R U R'", frameFor(sub(k.p, D)));
    turnU(sub(k.p, U), sub(target, D));
    const F = frameFor(sub(target, D));
    for (let n = 0; n < 6 && !solved(k); n++) alg("R U R' U'", F);
    if (!solved(k)) return null;
  }

  /* 3. 가운데 층 */
  step = 2;
  const midEdges = cube.filter((pc) => pc.s.length === 2 && !colorsOf(pc).includes(W) && !colorsOf(pc).includes(Y));
  for (let guard = 0; guard < 12; guard++) {
    const todo = midEdges.filter((e) => !solved(e));
    if (!todo.length) break;
    const up = todo.find((e) => dot(e.p, U) === 1);
    if (up) {
      const side = sub(up.p, U);
      const cs = facing(up, side).c, cu = facing(up, U).c;
      turnU(side, centers[cs]);
      const F = centers[cs];
      if (eq(centers[cu], cross(U, F))) alg("U R U' R' U' F' U F", F);
      else alg("U' L' U L U F U' F'", F);
    } else {
      alg("U R U' R' U' F' U F", frameFor(todo[0].p));
    }
  }
  if (midEdges.some((e) => !solved(e))) return null;

  /* 4. 노란 십자 */
  step = 3;
  const yEdges = cube.filter((pc) => pc.s.length === 2 && colorsOf(pc).includes(Y));
  const yUp = (pc) => eq(sticker(pc, Y).n, U);
  const edgeAt = (dir) => yEdges.find((e) => eq(e.p, add(U, dir)));
  for (let guard = 0; guard < 4; guard++) {
    if (yEdges.every(yUp)) break;
    let F = sides.find((f) => { const R = cross(U, f); return yUp(edgeAt(R)) && yUp(edgeAt(neg(R))); });
    if (!F) F = sides.find((f) => { const R = cross(U, f); return yUp(edgeAt(neg(f))) && yUp(edgeAt(neg(R))); });
    alg("F R U R' U' F'", F || sides[0]);
  }
  if (!yEdges.every(yUp)) return null;

  /* 5. 노란 모서리 맞추기 */
  step = 4;
  const matched = (e) => eq(sticker(e, colorsOf(e).find((c) => c !== Y)).n, centers[colorsOf(e).find((c) => c !== Y)]);
  const Um = faceMove(U, 1);
  const uTurn = (k) => ({ ...Um, q: k === 2 ? 2 : k === 1 ? Um.q : -Um.q });
  for (let guard = 0; guard < 6; guard++) {
    let full = -1, pair = null;
    for (let k = 0; k < 4 && full < 0; k++) {
      if (k) applyMove(cube, Um);
      if (yEdges.every(matched)) full = k;
      else if (!pair) {
        const F = sides.find((f) => { const R = cross(U, f); return matched(edgeAt(neg(f))) && matched(edgeAt(R)); });
        if (F) pair = { k, F };
      }
    }
    // 시험으로 돌린 만큼 되돌림
    const tried = full >= 0 ? full : 3;
    for (let k = 0; k < tried; k++) applyMove(cube, { ...Um, q: -Um.q });
    if (full >= 0) { if (full) doMove(uTurn(full)); break; }
    if (pair) { if (pair.k) doMove(uTurn(pair.k)); alg("R U R' U R U2 R' U", pair.F); } else alg("R U R' U R U2 R' U", sides[0]);
  }
  if (!yEdges.every(matched)) return null;

  /* 6. 노란 코너 자리 */
  step = 5;
  const yCorners = cube.filter((pc) => pc.s.length === 3);
  const topCorners = yCorners.filter((k) => colorsOf(k).includes(Y));
  const inPlace = (k) => eq(k.p, home(k));
  for (let guard = 0; guard < 6; guard++) {
    if (topCorners.every(inPlace)) break;
    const k = topCorners.find(inPlace);
    alg("U R U' L' U R' U' L", k ? frameFor(sub(k.p, U)) : sides[0]);
  }
  if (!topCorners.every(inPlace)) return null;

  /* 7. 노란 코너 돌리기 */
  step = 6;
  const F0 = sides[0];
  const slot = add(U, F0, cross(U, F0));
  for (let i = 0; i < 4; i++) {
    const k = topCorners.find((c) => eq(c.p, slot));
    for (let n = 0; n < 6 && !eq(sticker(k, Y).n, U); n++) alg("R' D' R D", F0);
    doMove(Um);
  }
  if (!cube.every(solved)) return null;

  return simplify(out);
}

// 같은 줄을 연달아 돌리는 수는 하나로 합침 (U U' 같은 헛수 제거)
function simplify(ms) {
  const r = [];
  for (const m of ms) {
    const last = r[r.length - 1];
    if (last && last.a === m.a && last.l === m.l) {
      const q = (((last.q + m.q) % 4) + 4) % 4;
      if (!q) r.pop(); else last.q = q === 3 ? -1 : q;
    } else r.push({ ...m });
  }
  return r;
}

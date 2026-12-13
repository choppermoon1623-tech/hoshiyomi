/* 星詠みの館：振り子ダウジング
   振り子は「手のわずかな動き」で揺れる物理計算。指で押さえた位置の動き、またはスマホの加速度センサーが手の役をする。
   揺れの向き（たて・よこ・ぐるぐる）を、最後の数秒の軌跡の主成分から読む。 */
(function () {
  'use strict';
  let H = null;
  const S = { mode: 'yesno', q: '', preset: 'dir', custom: '', heads: 16, uma: [], phase: 'idle', held: 0, last: null, sensor: 'off', yesAxis: 'v' };
  const NEED = 7; // 読み取りに必要な「持っている」秒数
  const PRESETS = {
    dir: { name: '今日のラッキー方位', items: ['西', '北西', '北', '北東', '東', '南東', '南', '南西'] },
    color: { name: '今日のラッキーカラー', items: ['赤', '橙', '黄', '緑', '青', '紫', '白', '黒'] },
    food: { name: '今日のごはん', items: ['和食', '洋食', '中華', 'めん類', 'カレー', 'おまかせ'] },
    custom: { name: '自分で書く', items: [] }
  };
  const LINES = {
    idle: ['振り子は、あなたの手の小さな動きを拾うにゃ。力を抜いて、心の中で質問をくり返してにゃ。', '答えを決めつけずに、ただ見ているのがコツにゃ。'],
    yes: ['振り子は「はい」と言っているにゃ。心のどこかで、もう決めていたのかもにゃ。', 'たてにまっすぐ。迷わず進んでいい合図にゃ。'],
    no: ['振り子は「いいえ」にゃ。今は立ち止まって、別の道も見てみるといいにゃ。', 'よこにゆれたにゃ。少し待つのも、立派な答えにゃ。'],
    mid: ['ななめにゆれたにゃ。はいでもいいえでもない、「条件しだい」ってことにゃ。'],
    circle: ['ぐるぐる回ったにゃ。まだ決めなくていい、もう少し気持ちを育ててからにゃ。'],
    quiet: ['振り子がほとんど動かなかったにゃ。今日は答えを急がない日かもにゃ。']
  };
  const pick = a => a[Math.floor(Math.random() * a.length)];

  /* ---------- 振り子の物理（盤の半径=1） ---------- */
  // x,y=振り子の位置、hx,hy=手（つり下げ点）の位置、tx,ty=指が動かした先。盤の半径=1
  const P = { x: 0, y: 0, vx: 0, vy: 0, hx: 0, hy: 0, tx: 0, ty: 0, th: Math.random() * 6.28, ax: 0, ay: 0, trail: [], samples: [], hold: false, kbd: false, org: null, raf: 0, t0: 0, cv: null, ctx: null, col: null };
  const W0 = 2 * Math.PI / 1.1, DAMP = .55, TREM = 17, TREM2 = 4;
  const gauss = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };
  function holding() { return S.sensor === 'on' || P.hold || P.kbd; }
  function step(dt) {
    const on = holding();
    if (!P.hold) { P.tx = 0; P.ty = 0; }
    const k = Math.min(1, dt * 25); P.hx += (P.tx - P.hx) * k; P.hy += (P.ty - P.hy) * k;
    // 手のふるえ：向きがゆっくり変わる小さな力（持っているときだけ）＋センサーの加速度
    let fx = P.ax, fy = P.ay; const d = Math.exp(-dt * 30); P.ax *= d; P.ay *= d;
    if (on) { P.th += gauss() * Math.sqrt(dt) * .8; const m = gauss() * TREM; fx += Math.cos(P.th) * m + gauss() * TREM2; fy += Math.sin(P.th) * m + gauss() * TREM2; }
    const damp = on ? DAMP : 2.4; // 手をはなすと、ゆっくり止まる
    P.vx += (-W0 * W0 * (P.x - P.hx) - damp * P.vx + fx) * dt;
    P.vy += (-W0 * W0 * (P.y - P.hy) - damp * P.vy + fy) * dt;
    P.x += P.vx * dt; P.y += P.vy * dt;
    const rx = P.x - P.hx, ry = P.y - P.hy, r = Math.hypot(rx, ry); if (r > .9) { P.x = P.hx + rx * .9 / r; P.y = P.hy + ry * .9 / r; P.vx *= .8; P.vy *= .8; }
  }
  const rel = () => [P.x - P.hx, P.y - P.hy];
  function onPtr(e) {
    const rc = P.cv.getBoundingClientRect(), R = rc.width / 2;
    const px = (e.clientX - rc.left - R) / R, py = (e.clientY - rc.top - R) / R;
    if (!P.org) P.org = [px, py];
    const cl = v => Math.max(-.3, Math.min(.3, v)); P.tx = cl(px - P.org[0]); P.ty = cl(py - P.org[1]);
  }
  let lpX = 0, lpY = 0;
  function onMotion(e) {
    let a = e.acceleration, x, y;
    if (a && a.x != null) { x = a.x; y = a.y; } else if (e.accelerationIncludingGravity && e.accelerationIncludingGravity.x != null) { const g = e.accelerationIncludingGravity; lpX += (g.x - lpX) * .1; lpY += (g.y - lpY) * .1; x = g.x - lpX; y = g.y - lpY; } else return;
    if (S.sensor !== 'on') { S.sensor = 'on'; status(); }
    P.ax += x * 2; P.ay += -y * 2;
  }

  /* ---------- 揺れの読み取り ---------- */
  function analyze(pts) {
    const n = pts.length; if (n < 20) return { kind: 'quiet', amp: 0 };
    let mx = 0, my = 0; pts.forEach(p => { mx += p[0]; my += p[1]; }); mx /= n; my /= n;
    let sxx = 0, syy = 0, sxy = 0; pts.forEach(p => { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
    sxx /= n; syy /= n; sxy /= n;
    const tr = sxx + syy, det = sxx * syy - sxy * sxy, d = Math.sqrt(Math.max(0, tr * tr / 4 - det));
    const l1 = tr / 2 + d, l2 = Math.max(0, tr / 2 - d), amp = Math.sqrt(2 * l1), ecc = Math.sqrt(l2 / (l1 || 1));
    let ang = -0.5 * Math.atan2(2 * sxy, sxx - syy) * 180 / Math.PI; // 画面の右=0°、上=90°
    ang = (ang + 360) % 180;
    return { amp, ecc, ang, kind: amp < .14 ? 'quiet' : ecc > .62 ? 'circle' : 'line' };
  }
  function items() {
    if (S.mode === 'uma') return Array.from({ length: S.heads }, (_, i) => i + 1).filter(n => !S.uma.includes(n)).map(String);
    if (S.mode === 'choice') return S.preset === 'custom' ? S.custom.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 8) : PRESETS[S.preset].items;
    return [];
  }
  const sectorOf = (ang, n) => Math.min(n - 1, Math.floor((180 - ang) / (180 / n)));

  /* ---------- 描画 ---------- */
  function colors() {
    const cs = getComputedStyle(document.documentElement), v = k => cs.getPropertyValue(k).trim();
    return { acc: v('--accent') || '#e6bc55', line: v('--line2') || '#4a558f', ink: v('--ink') || '#fff', sub: v('--sub') || '#aab', soft: v('--soft') || '#151b3f', card: v('--card') || '#1a2149' };
  }
  function draw() {
    const cv = P.cv, c = P.ctx, dpr = cv.width / cv.clientWidth || 1, Wd = cv.width, R = Wd / 2 * .9, cx = Wd / 2, cy = Wd / 2, C = P.col;
    c.clearRect(0, 0, Wd, Wd);
    const g = c.createRadialGradient(cx, cy, R * .1, cx, cy, R); g.addColorStop(0, C.card); g.addColorStop(1, C.soft);
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.fill();
    c.strokeStyle = C.line; c.lineWidth = 1.5 * dpr; c.stroke();
    [.33, .66].forEach(k => { c.beginPath(); c.arc(cx, cy, R * k, 0, Math.PI * 2); c.globalAlpha = .45; c.stroke(); c.globalAlpha = 1; });
    const res = S.phase === 'done' && S.last;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    if (S.mode === 'yesno') {
      const yesV = S.yesAxis === 'v', lab = [[0, -1, yesV ? 'はい' : 'いいえ'], [0, 1, yesV ? 'はい' : 'いいえ'], [-1, 0, yesV ? 'いいえ' : 'はい'], [1, 0, yesV ? 'いいえ' : 'はい']];
      c.setLineDash([4 * dpr, 6 * dpr]); c.strokeStyle = C.line;
      [[0, -1, 0, 1], [-1, 0, 1, 0], [-.7, -.7, .7, .7], [-.7, .7, .7, -.7]].forEach(([a, b, d, e], i) => { c.globalAlpha = i < 2 ? .9 : .35; c.beginPath(); c.moveTo(cx + a * R * .82, cy + b * R * .82); c.lineTo(cx + d * R * .82, cy + e * R * .82); c.stroke(); });
      c.setLineDash([]); c.globalAlpha = 1;
      c.font = `700 ${17 * dpr}px "BIZ UDPGothic",sans-serif`;
      lab.forEach(([a, b, t]) => { c.fillStyle = C.sub; c.fillText(t, cx + a * R * .9, cy + b * R * .9); });
    } else {
      const it = res && res.items ? res.items : items(), n = it.length || 1, fs = n > 12 ? 14 : n > 8 ? 15 : 17;
      for (let i = 0; i <= n; i++) { const a = Math.PI - i * Math.PI / n; c.strokeStyle = C.line; c.globalAlpha = .7; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * R, cy - Math.sin(a) * R); c.stroke(); c.globalAlpha = .2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx - Math.cos(a) * R, cy + Math.sin(a) * R); c.stroke(); }
      c.globalAlpha = 1;
      it.forEach((t, i) => {
        const a = Math.PI - (i + .5) * Math.PI / n, hit = res && res.kind !== 'quiet' && res.idx === i;
        if (hit) { c.fillStyle = C.acc; c.globalAlpha = .28; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, -Math.PI + i * Math.PI / n, -Math.PI + (i + 1) * Math.PI / n); c.closePath(); c.fill(); c.globalAlpha = 1; }
        c.font = `700 ${(hit ? fs + 3 : fs) * dpr}px "BIZ UDPGothic",sans-serif`; c.fillStyle = hit ? C.acc : C.ink;
        const rr = R * (n > 12 ? .86 : .8); c.fillText(t.length > 5 ? t.slice(0, 5) + '…' : t, cx + Math.cos(a) * rr, cy - Math.sin(a) * rr);
      });
    }
    // 結果の軸
    if (res && res.kind === 'line' || res && S.mode !== 'yesno' && res.kind !== 'quiet') {
      const a = res.ang * Math.PI / 180; c.strokeStyle = C.acc; c.lineWidth = 3 * dpr; c.globalAlpha = .8;
      c.beginPath(); c.moveTo(cx - Math.cos(a) * R, cy + Math.sin(a) * R); c.lineTo(cx + Math.cos(a) * R, cy - Math.sin(a) * R); c.stroke(); c.globalAlpha = 1; c.lineWidth = 1.5 * dpr;
    }
    // 軌跡
    const tr = P.trail; for (let i = 1; i < tr.length; i++) { c.strokeStyle = C.acc; c.globalAlpha = i / tr.length * .55; c.lineWidth = 2 * dpr; c.beginPath(); c.moveTo(cx + tr[i - 1][0] * R, cy + tr[i - 1][1] * R); c.lineTo(cx + tr[i][0] * R, cy + tr[i][1] * R); c.stroke(); }
    c.globalAlpha = 1;
    // くさりと振り子（真上から見た姿）
    const [qx, qy] = rel(), bx = cx + qx * R, by = cy + qy * R, hx = cx + P.hx * R * .25, hy = cy + P.hy * R * .25;
    c.strokeStyle = C.sub; c.lineWidth = 1.5 * dpr; c.beginPath(); c.moveTo(hx, hy); c.lineTo(bx, by); c.stroke();
    c.fillStyle = C.sub; c.beginPath(); c.arc(hx, hy, 4 * dpr, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(bx + 6 * dpr, by + 8 * dpr, 13 * dpr, 9 * dpr, 0, 0, Math.PI * 2); c.fill();
    const s = 14 * dpr, gg = c.createLinearGradient(bx - s, by - s, bx + s, by + s); gg.addColorStop(0, '#fff3c8'); gg.addColorStop(.5, C.acc); gg.addColorStop(1, '#8a6a1c');
    c.fillStyle = gg; c.beginPath(); c.moveTo(bx, by - s); c.lineTo(bx + s * .8, by); c.lineTo(bx, by + s); c.lineTo(bx - s * .8, by); c.closePath(); c.fill();
    c.strokeStyle = '#2a1d05'; c.lineWidth = 1 * dpr; c.stroke();
  }
  function loop(ts) {
    if (!P.cv || !P.cv.isConnected) return stop();
    const t = ts / 1000, dt = Math.min(.05, P.t0 ? t - P.t0 : .016); P.t0 = t;
    const n = Math.max(1, Math.round(dt / (1 / 240))); for (let i = 0; i < n; i++) step(dt / n);
    P.trail.push(rel()); if (P.trail.length > 70) P.trail.shift();
    if (S.phase === 'run' && holding()) {
      S.held += dt; P.samples.push([...rel(), S.held]);
      const bar = H.$('#dwBar'); if (bar) bar.style.width = Math.min(100, S.held / NEED * 100) + '%';
      if (Math.floor(S.held) !== Math.floor(S.held - dt)) status();
      if (S.held >= NEED) finish();
    }
    draw();
    P.raf = requestAnimationFrame(loop);
  }
  function stop() { cancelAnimationFrame(P.raf); P.raf = 0; removeEventListener('devicemotion', onMotion); }

  /* ---------- 進行 ---------- */
  function status() {
    const el = H.$('#dwStatus'); if (!el) return;
    const sensor = S.sensor === 'on';
    if (S.phase === 'run') el.textContent = holding() ? `ゆれを読んでいます…あと${Math.max(1, Math.ceil(NEED - S.held))}秒。心の中で質問をくり返して` : sensor ? 'スマホを手のひらにのせて、そのまま持っていてください' : 'ボードを指で押したまま（パソコンはクリックしたまま）待ってください。はなすと止まります';
    else el.textContent = sensor ? 'センサーで振り子を持っています。スマホをそっと手のひらにのせてください' : 'ボードを指で押しているあいだ、振り子を持ちます（パソコンはクリック、キーボードはスペースキー）';
  }
  function start() {
    if (S.mode === 'choice' && items().length < 2) { const m = H.$('#dwErr'); m.hidden = false; m.textContent = '⚠ 選択肢を2つ以上、1行に1つずつ書いてください（8つまで）'; H.$('#dwCustom').focus(); return; }
    S.phase = 'run'; S.held = 0; P.samples = []; S.last = null;
    H.$('#dwRes').innerHTML = ''; H.$('#dwRun').hidden = false; H.$('#dwGo').hidden = true; H.$('#dwBar').style.width = '0';
    status(); H.sfx('pick'); P.cv.focus({ preventScroll: true });
    P.cv.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  }
  function finish() {
    const pts = P.samples.filter(p => p[2] > NEED - 3.5), r = analyze(pts);
    const it = items(); r.items = it; if (S.mode !== 'yesno' && r.kind !== 'quiet') { r.idx = sectorOf(r.ang, it.length); r.label = it[r.idx]; }
    if (S.mode === 'yesno') {
      if (r.kind === 'line') { const vert = Math.abs(r.ang - 90) < 30, horiz = r.ang < 30 || r.ang > 150; r.ans = vert ? (S.yesAxis === 'v' ? 'yes' : 'no') : horiz ? (S.yesAxis === 'v' ? 'no' : 'yes') : 'mid'; }
      else r.ans = r.kind;
    }
    S.last = r; S.phase = 'done'; H.$('#dwRun').hidden = true;
    render();
  }
  const ANS = { yes: 'はい', no: 'いいえ', mid: 'どちらとも', circle: 'ぐるぐる', quiet: '静か' };
  const SHAPE = r => r.kind === 'quiet' ? 'ほとんど動かなかった' : r.kind === 'circle' ? '円をえがいた' : `${Math.round(r.ang)}°の向きに${r.amp > .5 ? '大きく' : ''}ゆれた`;
  function render() {
    const r = S.last, box = H.$('#dwRes'), go = H.$('#dwGo'); go.hidden = false;
    if (S.mode === 'uma' && r && r.label) { S.uma.push(+r.label); }
    const umaDone = S.mode === 'uma' && S.uma.length >= 3;
    go.textContent = S.mode === 'uma' ? (umaDone ? '最初からたずね直す' : `${S.uma.length + 1}着をたずねる`) : 'もう一度たずねる';
    if (!r) { box.innerHTML = ''; return; }
    let html;
    if (S.mode === 'yesno') {
      html = `<div class="card gold dw-res" aria-live="polite"><h2>振り子の答え <span class="hint">${S.q ? `「${H.esc(S.q)}」` : '心の中の質問'}</span></h2>
        <p class="dw-big">${ANS[r.ans]}</p><p class="sub" style="margin:0 0 var(--s3)">ゆれ方：${SHAPE(r)}</p>${H.teller(pick(LINES[r.ans]))}</div>`;
      H.addHistory({ type: 'dowse', title: `振り子：${ANS[r.ans]}`, sub: S.q || '心の中の質問' });
    } else if (r.kind === 'quiet') {
      html = `<div class="card dw-res" aria-live="polite"><h2>振り子が静かでした</h2>${H.teller(pick(LINES.quiet) + 'もう一度、ボードを押してゆらしてみてにゃ。')}</div>`;
    } else if (S.mode === 'choice') {
      const nm = S.preset === 'custom' ? (S.q || '自分で書いた選択肢') : PRESETS[S.preset].name;
      html = `<div class="card gold dw-res" aria-live="polite"><h2>${H.esc(nm)} <span class="hint">ゆれ方：${SHAPE(r)}</span></h2><p class="dw-big">${H.esc(r.label)}</p>
        ${H.teller(r.kind === 'circle' ? `少し迷いながら「${H.esc(r.label)}」を指したにゃ。ピンと来なければ、もう一度たずねてもいいにゃ。` : `振り子は「${H.esc(r.label)}」をまっすぐ指したにゃ。今日はこれを選んでみてにゃ。`)}</div>`;
      H.addHistory({ type: 'dowse', title: `振り子：${r.label}`, sub: nm });
    } else {
      const got = S.uma.map((n, i) => `<div class="reel"><span class="rank">${i + 1}着</span><span class="n num">${n}</span></div>`).join('<span class="arrow" aria-hidden="true">→</span>');
      html = `<div class="card gold dw-res" aria-live="polite"><h2>振り子の3連単 <span class="hint">${S.heads}頭立て・${S.uma.length}／3</span></h2><div class="reel-wrap">${got}</div>
        ${umaDone ? `${H.teller(`振り子の3連単は <b class="num">${S.uma.join(' → ')}</b> にゃ。星の3連単とも見くらべてにゃ。`)}<p class="sub" style="font-size:var(--fs-sm)">⚠ 遊びの数字で、レースの予想ではありません。馬券は20歳から。</p><div class="row end"><a class="btn" href="#keiba">星のラッキー3連単と見くらべる</a></div>` : `<p style="margin:var(--s2) 0 0">${S.uma.length}着は <b class="num">${S.uma[S.uma.length - 1]}番</b>。選んだ馬番はボードから外れます。続けて${S.uma.length + 1}着をたずねてください。</p>`}</div>`;
      if (umaDone) H.addHistory({ type: 'dowse', title: `振り子の3連単 ${S.uma.join('→')}`, sub: `${S.heads}頭立て` });
    }
    box.innerHTML = html; H.sfx(r.kind === 'quiet' ? 'tick' : 'chime');
    box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
  }

  /* ---------- 画面 ---------- */
  function view(sec, h) {
    H = h; stop(); S.phase = 'idle'; S.last = null; P.trail = []; P.x = P.y = P.vx = P.vy = P.hx = P.hy = P.tx = P.ty = 0;
    const st = H.state(); S.yesAxis = st.dowseYes || 'v'; if (S.mode === 'uma' && S.uma.length >= 3) S.uma = [];
    const canSensor = typeof DeviceMotionEvent !== 'undefined' && (navigator.maxTouchPoints > 0);
    sec.innerHTML = `<div class="page-h"><h1>振り子ダウジング</h1><p>心の中で質問をしながら振り子を持つと、ゆれ方で答えを教えてくれます。</p></div>
      ${H.teller(pick(LINES.idle))}
      <div class="seg" id="dwMode" role="group" aria-label="たずね方" style="margin-bottom:var(--s4)">${[['yesno', 'はい・いいえ'], ['choice', '選択肢から選ぶ'], ['uma', '3連単の馬番']].map(([k, l]) => `<button type="button" data-dm="${k}" aria-pressed="${S.mode === k}">${l}</button>`).join('')}</div>
      <div class="card" id="dwForm">${formHTML()}</div>
      <div class="card dw-board">
        <canvas id="dwCv" tabindex="0" aria-label="振り子のボード。押しているあいだ振り子を持ちます"></canvas>
        <p class="dw-status" id="dwStatus" aria-live="polite"></p>
        <div id="dwRun" hidden><div class="dw-prog"><span id="dwBar"></span></div></div>
        <div class="row end">${canSensor ? `<button class="btn" type="button" id="dwSensor">${S.sensor === 'on' ? 'センサーで持っています' : 'スマホのセンサーで持つ'}</button>` : ''}<button class="btn primary big" type="button" id="dwGo">${S.mode === 'uma' ? `${S.uma.length + 1}着をたずねる` : '振り子にたずねる'}</button></div>
      </div>
      <div id="dwRes"></div>
      <details class="card dw-why"><summary>振り子が動くのはなぜ？</summary>
        <p>振り子を動かしているのは、実は<b>あなたの手のとても小さな動き</b>です。心で思ったことに体が知らないうちに反応する「観念運動」と呼ばれる現象で、19世紀の科学者たちが確かめました。</p>
        <p>このアプリも、指の動きやスマホのセンサーが拾った手のふるえで振り子をゆらしています。だから答えは「あなたの心の声」。決めるのは、いつもあなた自身です。</p></details>`;
    const cv = H.$('#dwCv', sec), size = Math.min(440, sec.clientWidth - 40 || 340), dpr = Math.min(2, devicePixelRatio || 1);
    cv.style.width = cv.style.height = size + 'px'; cv.width = cv.height = Math.round(size * dpr);
    P.cv = cv; P.ctx = cv.getContext('2d'); P.col = colors(); P.t0 = 0;
    cv.addEventListener('pointerdown', e => { e.preventDefault(); P.hold = true; P.org = null; try { cv.setPointerCapture(e.pointerId); } catch (x) { } onPtr(e); status(); });
    cv.addEventListener('pointermove', e => { if (P.hold) onPtr(e); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(k => cv.addEventListener(k, () => { if (P.hold) { P.hold = false; P.org = null; status(); } }));
    cv.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!P.kbd) { P.kbd = true; status(); } } });
    cv.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') { P.kbd = false; status(); } });
    cv.addEventListener('blur', () => { P.kbd = false; });
    H.$$('[data-dm]', sec).forEach(b => b.addEventListener('click', () => { S.mode = b.dataset.dm; S.uma = []; H.route(); }));
    bindForm(sec);
    H.$('#dwGo', sec).addEventListener('click', () => { if (S.mode === 'uma' && S.uma.length >= 3) { S.uma = []; H.$('#dwRes').innerHTML = ''; } start(); });
    const sb = H.$('#dwSensor', sec);
    if (sb) sb.addEventListener('click', async () => {
      try { if (typeof DeviceMotionEvent.requestPermission === 'function') { const r = await DeviceMotionEvent.requestPermission(); if (r !== 'granted') { H.toast('センサーが許可されませんでした。指で押して持ってください'); return; } } } catch (e) { H.toast('センサーが使えませんでした。指で押して持ってください'); return; }
      addEventListener('devicemotion', onMotion);
      setTimeout(() => { if (S.sensor !== 'on') H.toast('センサーの値が届きません。指で押して持ってください'); else { sb.textContent = 'センサーで持っています'; sb.disabled = true; } }, 900);
    });
    if (S.sensor === 'on') addEventListener('devicemotion', onMotion);
    status(); P.raf = requestAnimationFrame(loop);
  }
  function formHTML() {
    if (S.mode === 'yesno') return `<div class="field"><label for="dwQ">質問 <small class="sub">（書かなくても、心の中で思うだけでよい）</small></label><input id="dwQ" type="text" maxlength="60" placeholder="例：明日の発表はうまくいく？" value="${H.esc(S.q)}"></div>
      <div class="field"><span class="lbl">「はい」のゆれ方</span><div class="seg" id="dwAxis" role="group" aria-label="はいのゆれ方">${[['v', 'たてゆれ＝はい'], ['h', 'よこゆれ＝はい']].map(([k, l]) => `<button type="button" data-ax="${k}" aria-pressed="${S.yesAxis === k}">${l}</button>`).join('')}</div><p class="help">ダウジングでは人によって向きがちがいます。ぐるぐる回ったら「まだ決めなくていい」の合図です。</p></div>`;
    if (S.mode === 'choice') return `<div class="field"><span class="lbl">何を選ぶ？</span><div class="seg" id="dwPreset" role="group" aria-label="選ぶもの">${Object.entries(PRESETS).map(([k, v]) => `<button type="button" data-pr="${k}" aria-pressed="${S.preset === k}">${v.name.replace('今日の', '')}</button>`).join('')}</div></div>
      ${S.preset === 'custom' ? `<div class="field"><label for="dwQ">何を決めたい？ <small class="sub">（なくてもよい）</small></label><input id="dwQ" type="text" maxlength="40" placeholder="例：週末に行く場所" value="${H.esc(S.q)}"></div>
      <div class="field"><label for="dwCustom">選択肢（1行に1つ・2〜8つ）</label><textarea id="dwCustom" rows="4" placeholder="海&#10;山&#10;図書館">${H.esc(S.custom)}</textarea><p class="msg err" id="dwErr" hidden></p></div>` : `<p class="help" style="margin:0">ボードの半円に並んだ中から、振り子がゆれた向きのものを選びます。</p>`}`;
    return `<div class="field"><label for="dwHeads">出走頭数</label><select id="dwHeads">${Array.from({ length: 14 }, (_, i) => i + 5).map(n => `<option value="${n}" ${n === S.heads ? 'selected' : ''}>${n}頭</option>`).join('')}</select><p class="help">1着→2着→3着の順に1頭ずつたずねます。⚠ 遊びの数字です。</p></div>`;
  }
  function bindForm(sec) {
    const q = H.$('#dwQ', sec); if (q) q.addEventListener('input', () => { S.q = q.value; });
    const cu = H.$('#dwCustom', sec); if (cu) cu.addEventListener('input', () => { S.custom = cu.value; H.$('#dwErr').hidden = true; });
    H.$$('[data-ax]', sec).forEach(b => b.addEventListener('click', () => { S.yesAxis = b.dataset.ax; H.state().dowseYes = S.yesAxis; H.save(); H.$$('[data-ax]', sec).forEach(x => x.setAttribute('aria-pressed', x === b)); }));
    H.$$('[data-pr]', sec).forEach(b => b.addEventListener('click', () => { S.preset = b.dataset.pr; S.last = null; S.phase = 'idle'; H.$('#dwForm').innerHTML = formHTML(); bindForm(sec); H.$('#dwRes').innerHTML = ''; H.$('#dwRun').hidden = true; H.$('#dwGo').hidden = false; H.$('#dwGo').textContent = '振り子にたずねる'; status(); }));
    const hd = H.$('#dwHeads', sec); if (hd) hd.addEventListener('change', () => { S.heads = +hd.value; S.uma = []; S.last = null; H.$('#dwRes').innerHTML = ''; H.$('#dwGo').textContent = '1着をたずねる'; });
  }
  window.DowseView = view;
  window.DowseStop = stop;
  window.DowseTest = { analyze, sectorOf, step, S, P };
})();

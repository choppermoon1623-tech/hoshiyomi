/* 星詠みの館：手相（写真＋指の位置の自動読み取り＋線をなぞる）
   指の位置は MediaPipe Hand Landmarker（Apache-2.0）をブラウザの中で動かして読む。写真は外へ送らない。 */
(function () {
  'use strict';
  const MP_VER = '1.4.0';
  const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  const LINES = [
    { k: 'life', name: '生命線', color: '#ff7a6b', hint: '親指と人差し指の間から始まり、親指のつけ根をぐるっと囲んで手首へ向かう線', optional: false },
    { k: 'head', name: '頭脳線', color: '#7fb0ff', hint: '生命線の始まりあたりから、手のひらを横切って小指側へ向かう線（知能線ともいう）', optional: false },
    { k: 'heart', name: '感情線', color: '#ff9bd2', hint: '小指の下の手のふちから、人差し指・中指のほうへ向かういちばん上の横線', optional: false },
    { k: 'fate', name: '運命線', color: '#f2cf7a', hint: '手首のあたりから中指に向かって、手のひらの真ん中をたてにのびる線（ない人も多い）', optional: true }
  ];
  let H = null; // app.js からもらう道具
  let landmarkerP = null;
  const P = { step: 'photo', hand: 'right', img: null, cv: null, lm: null, lines: {}, cur: 0, err: '', showDots: true, result: null };

  function loadLandmarker() {
    if (!landmarkerP) landmarkerP = (async () => {
      const vision = await import(`${MP_URL}/vision_bundle.mjs`);
      const fs = await vision.FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
      return vision.HandLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', numHands: 1 });
    })().catch(e => { landmarkerP = null; throw e; });
    return landmarkerP;
  }

  /* ---------- 幾何 ---------- */
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const pathLen = pts => pts.reduce((s, p, i) => i ? s + dist(p, pts[i - 1]) : 0, 0);
  function frame() { // 手の座標系：手首=原点、中指つけ根方向=上(along)、人差し指側=+side
    const W = P.cv.width, Hh = P.cv.height;
    if (P.lm) {
      const L = P.lm.map(p => [p.x * W, p.y * Hh]);
      const S = dist(L[0], L[9]);
      const u = [(L[9][0] - L[0][0]) / S, (L[9][1] - L[0][1]) / S];
      let r = [-u[1], u[0]];
      if ((L[5][0] - L[17][0]) * r[0] + (L[5][1] - L[17][1]) * r[1] < 0) r = [-r[0], -r[1]];
      const rel = p => { const v = [p[0] - L[0][0], p[1] - L[0][1]]; return { along: (v[0] * u[0] + v[1] * u[1]) / S, side: (v[0] * r[0] + v[1] * r[1]) / S }; };
      return { S, rel, L };
    }
    // 指の位置が読めないとき：なぞった線の広がりから大きさだけ決める
    const all = Object.values(P.lines).flat();
    const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
    const S = Math.max(40, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * .75);
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2, by = Math.max(...ys);
    const sgn = P.hand === 'right' ? 1 : -1; // 右手の手のひらを写すと親指は画面の右
    return { S, rel: p => ({ along: (by - p[1]) / S, side: sgn * (p[0] - cx) / S }), L: null };
  }
  function shape(L) {
    const palmLen = dist(L[0], L[9]), palmWid = dist(L[5], L[17]);
    const fl = (a, b, c, d) => dist(L[a], L[b]) + dist(L[b], L[c]) + dist(L[c], L[d]);
    const middle = fl(9, 10, 11, 12), index = fl(5, 6, 7, 8), ring = fl(13, 14, 15, 16), thumb = fl(1, 2, 3, 4);
    const rect = palmLen / palmWid > 1.12, longF = middle / palmLen > .86;
    const type = rect ? (longF ? 'water' : 'fire') : (longF ? 'air' : 'earth');
    return { type, ratio: palmLen / palmWid, fingerRatio: middle / palmLen, d2d4: index / ring, thumb: thumb / palmLen };
  }
  const HAND_TYPE = {
    earth: ['地の手', '四角い手のひらに短めの指', 'まじめで働き者。手を動かすことが得意で、コツコツ積み上げて信頼をつかむ人。'],
    air: ['風の手', '四角い手のひらに長い指', '頭の回転が速く、おしゃべりと情報収集の名人。好奇心で世界を広げる人。'],
    fire: ['火の手', '長い手のひらに短めの指', '情熱と行動力のかたまり。思い立ったらすぐ動き、まわりを引っぱる人。'],
    water: ['水の手', '長い手のひらに長い指', '感受性が豊かでやさしい人。芸術的なセンスと、人の気持ちを察する力がある。']
  };
  function measure(k, pts, F0) {
    if (!pts || pts.length < 4) return null;
    const len = pathLen(pts) / F0.S, chord = dist(pts[0], pts[pts.length - 1]) / F0.S;
    const a = F0.rel(pts[0]), b = F0.rel(pts[pts.length - 1]);
    // 始まりを決まった側にそろえる（なぞる向きが逆でもよいように）
    let s = a, e = b;
    if (k === 'life' && a.along < b.along) [s, e] = [b, a];
    if (k === 'head' && a.side < b.side) [s, e] = [b, a];
    if (k === 'heart' && a.side > b.side) [s, e] = [b, a];
    if (k === 'fate' && a.along > b.along) [s, e] = [b, a];
    return { len, curve: chord ? len / chord : 1, s, e, startPt: k === 'life' || k === 'head' ? (s === a ? pts[0] : pts[pts.length - 1]) : null };
  }
  function readLines() {
    const F0 = frame();
    const m = {}; LINES.forEach(l => m[l.k] = measure(l.k, P.lines[l.k], F0));
    const out = {}, score = { health: 60, work: 60, love: 60, luck: 60 };
    const L = m.life, Hd = m.head, Ht = m.heart, Ft = m.fate;
    if (L) {
      const lv = L.len >= 1.05 ? 2 : L.len >= .75 ? 1 : 0;
      const t = [['短め', '短い生命線は「寿命が短い」ではありません。集中して燃やす、太く短い瞬発力型。休むことも上手になると◎。'], ['ふつう', 'バランスのとれた体力の持ち主。無理をしすぎなければ、安定して力を出せます。'], ['長い', 'スタミナと回復力に恵まれた、粘り強い体質。長く続けることで花開きます。']][lv];
      const wide = L.curve > 1.18;
      out.life = { title: `${t[0]}・${wide ? '大きく張り出す' : 'すっきり'}`, text: t[1] + (wide ? '弧が大きく張り出しているのは、活力とエネルギーにあふれたしるし。行動範囲も広がります。' : '弧がすっきりしているのは、慎重で無理をしない堅実派のしるし。') + (L.e.side < -.05 ? 'さらに線の終わりが手のひらの中央に流れているので、旅や引っ越しなど「動くこと」で運が開けます。' : '') };
      score.health += lv * 10 + (wide ? 8 : 0);
    }
    if (Hd) {
      const drop = Hd.s.along - Hd.e.along;
      const style = drop > .32 ? ['下がっていく', '想像力と芸術的センスの人。ひらめきやアイデアで勝負できます。'] : drop < .12 ? ['まっすぐ', '現実的で論理的な人。数字や計画に強く、仕事で頼られます。'] : ['ゆるやかに下がる', '現実感覚と想像力のバランス型。どんな仕事も器用にこなせます。'];
      let joined = '';
      if (L && L.startPt && Hd.startPt) {
        const gap = dist(L.startPt, Hd.startPt) / frame().S;
        joined = gap < .13 ? '生命線と同じところから始まるのは、まわりをよく見て動く慎重派のしるし。' : '生命線と離れて始まるのは、思い切りがよく行動の早い大胆派のしるし。';
      }
      out.head = { title: `${Hd.len > .85 ? '長め' : 'ほどよい長さ'}・${style[0]}`, text: style[1] + (Hd.len > .85 ? '線が長いので、じっくり深く考えるのが得意。' : '線がほどよい長さなので、決断が早く切りかえ上手。') + joined };
      score.work += (Hd.len > .85 ? 8 : 4) + (drop < .12 ? 8 : 4);
    }
    if (Ht) {
      const e = Ht.e.side;
      const where = e > .3 ? ['人差し指の下まで', '理想が高く、愛する人にまっすぐ尽くすタイプ。面倒見もよく、頼られます。'] : e > .08 ? ['中指と人差し指の間まで', 'あたたかく、バランスのとれた愛情の持ち主。思いやりで信頼を集めます。'] : ['中指の下で止まる', '情熱的で、気持ちを素直に表す人。恋に落ちると一直線です。'];
      const curved = Ht.curve > 1.12;
      out.heart = { title: `${where[0]}・${curved ? 'カーブを描く' : 'まっすぐ'}`, text: where[1] + (curved ? '線がカーブしているので、感情表現が豊かでロマンチスト。' : '線がまっすぐなので、気持ちが落ち着いていて冷静に人とつきあえます。') };
      score.love += (curved ? 10 : 4) + (e > .08 ? 8 : 6);
    }
    if (Ft) {
      const from = Ft.s.along < .25 ? '手首の近くから' : Ft.s.along < .55 ? '手のひらの真ん中から' : '上のほうから';
      out.fate = { title: `${from}・${Ft.len > .6 ? 'しっかり' : '短め'}`, text: (Ft.s.along < .25 ? '若いうちから目標がはっきりしていて、自分の道を着実に進む人。' : Ft.s.along < .55 ? '30代ごろから運が強くなる、遅咲きの成功型。経験がそのまま力になります。' : '人生の後半に大きな実りが待っている大器晩成型。') + (Ft.len > .6 ? '線がしっかりしているので、仕事運・社会運が強め。' : '') };
      score.luck += Ft.len > .6 ? 18 : 10; score.work += 6;
    } else if (P.lines.fate === null) {
      out.fate = { title: '見当たらない', text: '運命線がないのは「運がない」ではなく、決められた道にしばられない自由人のしるし。自分で道を作るタイプです。' };
      score.luck += 6;
    }
    Object.keys(score).forEach(k => score[k] = Math.max(30, Math.min(99, Math.round(score[k] + (H.F.rng(JSON.stringify(P.lines).length + k)() * 10 - 5)))));
    return { out, score };
  }

  /* ---------- 描く ---------- */
  function draw(withLabels) {
    const cv = P.cv, ctx = cv.getContext('2d');
    ctx.drawImage(P.img, 0, 0, cv.width, cv.height);
    const lw = Math.max(3, cv.width / 160);
    if (P.lm && P.showDots) {
      const L = P.lm.map(p => [p.x * cv.width, p.y * cv.height]);
      ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = lw * .5;
      [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20], [5, 9, 13, 17]].forEach(ch => { ctx.beginPath(); ch.forEach((i, j) => j ? ctx.lineTo(...L[i]) : ctx.moveTo(...L[i])); ctx.stroke(); });
      ctx.fillStyle = '#e6bc55'; L.forEach(p => { ctx.beginPath(); ctx.arc(p[0], p[1], lw * .8, 0, 7); ctx.fill(); });
    }
    LINES.forEach(l => {
      const pts = P.lines[l.k]; if (!pts || pts.length < 2) return;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = '#000a'; ctx.lineWidth = lw + 3; ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); ctx.stroke();
      ctx.strokeStyle = l.color; ctx.lineWidth = lw; ctx.stroke();
      if (withLabels) {
        const p = pts[Math.floor(pts.length / 2)], fs = Math.max(16, cv.width / 32);
        ctx.font = `700 ${fs}px "BIZ UDPGothic",sans-serif`; ctx.textAlign = 'center';
        ctx.lineWidth = 5; ctx.strokeStyle = '#000c'; ctx.strokeText(l.name, p[0], p[1] - fs * .6); ctx.fillStyle = l.color; ctx.fillText(l.name, p[0], p[1] - fs * .6);
      }
    });
  }
  function guideSVG(k, hand) {
    const paths = {
      life: 'M190 134 C170 156 166 196 172 230 C176 248 180 258 182 266',
      head: 'M188 138 C166 150 132 160 100 182',
      heart: 'M94 138 C118 130 150 128 182 118',
      fate: 'M148 266 C150 220 152 170 154 122'
    };
    const flip = hand === 'left' ? 'transform="translate(300 0) scale(-1 1)"' : '';
    return `<svg viewBox="0 0 300 300" class="palm-guide" role="img" aria-label="${LINES.find(l => l.k === k).name}のだいたいの位置"><g ${flip}>
      <path d="M100 280 C92 236 88 180 92 120 L92 70 C92 56 114 56 114 70 L116 118 L116 40 C116 26 140 26 140 40 L142 116 L142 28 C142 12 166 12 166 28 L168 116 L168 44 C168 30 192 30 192 44 L194 128 C204 140 222 128 236 116 C246 108 258 116 252 130 C240 160 222 190 210 210 C206 236 202 262 200 280 Z" fill="#2a3266" stroke="#e6bc55" stroke-width="2"/>
      ${Object.entries(paths).map(([kk, d]) => `<path d="${d}" fill="none" stroke="${kk === k ? LINES.find(l => l.k === kk).color : '#ffffff33'}" stroke-width="${kk === k ? 6 : 3}" stroke-linecap="round"/>`).join('')}
    </g><text x="150" y="296" text-anchor="middle" font-size="13" fill="#c3bfd6">${hand === 'left' ? '左手' : '右手'}の手のひら（親指は${hand === 'left' ? '左' : '右'}）</text></svg>`;
  }

  /* ---------- 画面 ---------- */
  const STEPS = ['写真', '手の形', '線をなぞる', '結果'];
  function stepsHTML(n) { return `<ol class="steps">${STEPS.map((s, i) => `<li class="${i < n ? 'done' : i === n ? 'now' : ''}">${s}</li>`).join('')}</ol>`; }
  function view(sec) {
    if (P.step === 'photo' || !P.img) return viewPhoto(sec);
    if (P.step === 'shape') return viewShape(sec);
    if (P.step === 'trace') return viewTrace(sec);
    return viewResult(sec);
  }
  function viewPhoto(sec) {
    sec.innerHTML = `<div class="page-h"><h1>手相占い</h1><p>手のひらの写真から手の形を読み取り、なぞった線で運勢を占います。</p></div>
      ${stepsHTML(0)}
      ${H.teller('手のひらを見せてほしいにゃ。<b>明るい所で、指を軽く広げて</b>、手首まで入るように撮るにゃ。')}
      <div class="card">
        <div class="field"><span class="lbl">どちらの手？</span><div class="seg" id="handSeg"><button type="button" data-h="right" aria-pressed="${P.hand === 'right'}">右手</button><button type="button" data-h="left" aria-pressed="${P.hand === 'left'}">左手</button></div>
          <p class="help">利き手は「いまとこれから」、反対の手は「生まれ持った性質」をあらわすと言われます。</p></div>
        <div class="row">
          <label class="btn primary big" for="palmCam"><svg aria-hidden="true"><use href="#i-hand"/></svg>カメラで撮る</label>
          <input id="palmCam" class="sr" type="file" accept="image/*" capture="environment">
          <label class="btn big" for="palmFile">写真を選ぶ</label>
          <input id="palmFile" class="sr" type="file" accept="image/*">
          <button class="btn ghost" id="palmSample" type="button">見本の手で試す</button>
        </div>
        ${P.err ? `<div class="note warn" role="alert" style="margin-top:var(--s3)"><b>⚠</b><span>${P.err}</span></div>` : ''}
        <p class="sub" style="font-size:var(--fs-sm);margin:var(--s3) 0 0">写真はこの端末の中だけで使い、保存も送信もしません（手の形の読み取りもブラウザの中で行います）。</p>
      </div>`;
    H.$$('#handSeg button', sec).forEach(b => b.addEventListener('click', () => { P.hand = b.dataset.h; H.$$('#handSeg button', sec).forEach(x => x.setAttribute('aria-pressed', x === b)); }));
    const onFile = e => { const f = e.target.files[0]; if (f) loadPhoto(URL.createObjectURL(f), sec); };
    H.$('#palmCam', sec).addEventListener('change', onFile); H.$('#palmFile', sec).addEventListener('change', onFile);
    H.$('#palmSample', sec).addEventListener('click', () => { P.hand = 'right'; loadPhoto('img/sample-palm.jpg', sec); });
  }
  function loadPhoto(src, sec) {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1100 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      P.img = img; P.cv = cv; P.lm = null; P.lines = {}; P.cur = 0; P.err = ''; P.result = null; P.step = 'shape';
      H.route();
    };
    img.onerror = () => { P.err = '写真を開けませんでした。JPEG か PNG の写真を選んでください。'; H.route(); };
    img.src = src;
  }
  function canvasBox() { return `<div class="palm-stage" id="palmStage"></div>`; }
  function mountCanvas(sec) { const st = H.$('#palmStage', sec); st.appendChild(P.cv); P.cv.className = 'palm-cv'; draw(); }
  async function viewShape(sec) {
    sec.innerHTML = `<div class="page-h"><h1>手相占い</h1><p>まず手の形と指の長さを読み取ります。</p></div>${stepsHTML(1)}
      <div class="grid2"><div class="card">${canvasBox()}</div>
      <div class="card" id="shapeBox" aria-live="polite"><h2>手のひらを読み取り中…</h2><p class="sub">はじめての読み取りは、準備に10〜20秒ほどかかります。</p><div class="bars"><div class="bar-row"><span>読み取り</span><span class="track"><span class="fill loading"></span></span><span></span></div></div></div></div>`;
    mountCanvas(sec);
    const box = H.$('#shapeBox', sec);
    let sh = null;
    try {
      const lmk = await loadLandmarker();
      const res = lmk.detect(P.cv);
      if (res.landmarks && res.landmarks[0]) { P.lm = res.landmarks[0]; sh = shape(P.lm.map(p => [p.x * P.cv.width, p.y * P.cv.height])); }
    } catch (e) { console.warn(e); box.dataset.offline = /taint|Security/i.test(String(e)) ? '2' : '1'; }
    if (!H.$('#shapeBox')) return; // 別の画面へ移った
    draw();
    if (sh) {
      const t = HAND_TYPE[sh.type];
      P.shape = sh; H.sfx('chime');
      box.innerHTML = `<h2>${t[0]} <span class="hint">${t[1]}</span></h2><p>${t[2]}</p>
        <dl class="kv"><dt>手のひらの縦横</dt><dd>${sh.ratio > 1.12 ? '縦長（長方形）' : '正方形に近い'}<span class="sub num">（${sh.ratio.toFixed(2)}）</span></dd>
        <dt>指の長さ</dt><dd>${sh.fingerRatio > .86 ? '長め' : '短め'}<span class="sub num">（中指÷手のひら ${sh.fingerRatio.toFixed(2)}）</span></dd>
        <dt>人差し指と薬指</dt><dd>${sh.d2d4 < .96 ? '薬指が長い：勝負強く、冒険好き（3連単向き!?）' : sh.d2d4 > 1.0 ? '人差し指が長い：計画的なリーダー気質' : 'ほぼ同じ：バランス型'}</dd>
        <dt>親指</dt><dd>${sh.thumb > .78 ? '長め：意志が強く、決めたらやりぬく' : '標準：柔軟で人に合わせられる'}</dd></dl>
        <div class="row end" style="margin-top:var(--s4)"><button class="btn" id="redoPhoto" type="button">写真を撮り直す</button><button class="btn primary big" id="toTrace" type="button">線をなぞる</button></div>`;
    } else {
      P.shape = null;
      box.innerHTML = `<h2>手の形を読み取れませんでした</h2>
        <div class="note warn"><b>⚠</b><span>${box.dataset.offline === '2' ? 'ファイルを直接開いているため、見本の写真は読み取れません。Web版で開くか、自分の写真を選んでください。' : box.dataset.offline ? '読み取りの準備にネットへの接続が必要です。つながる場所で開き直すか、このまま線だけで占えます。' : '手のひら全体が写っていないか、暗いようです。指を広げて手首まで写すと読み取れます。'}</span></div>
        <div class="row end"><button class="btn" id="redoPhoto" type="button">写真を撮り直す</button><button class="btn primary big" id="toTrace" type="button">線だけで占う</button></div>`;
    }
    H.$('#redoPhoto', box).addEventListener('click', () => { P.step = 'photo'; H.route(); });
    H.$('#toTrace', box).addEventListener('click', () => { P.step = 'trace'; P.cur = 0; H.route(); });
  }
  function viewTrace(sec) {
    const l = LINES[P.cur];
    const done = k => P.lines[k] !== undefined;
    sec.innerHTML = `<div class="page-h"><h1>手相占い</h1><p>写真の上を指（マウス）でなぞってください。1本ずつ、全部で4本です。</p></div>${stepsHTML(2)}
      <div class="row" style="margin-bottom:var(--s3)" role="group" aria-label="なぞる線">${LINES.map((x, i) => `<button type="button" class="btn ${i === P.cur ? 'primary' : ''}" data-li="${i}" style="${i === P.cur ? '' : `border-color:${x.color}`}">${done(x.k) ? '✓ ' : ''}${x.name}</button>`).join('')}</div>
      <div class="grid2 palm-grid"><div class="card">${canvasBox()}
        <p class="sub" id="traceMsg" aria-live="polite" style="margin:var(--s2) 0 0;font-size:var(--fs-sm)">写真の上を、${l.name}にそってなぞってください。</p>
        <div class="row end" style="margin-top:var(--s2)"><button class="btn" id="clearLine" type="button">この線を消す</button>${l.optional ? '<button class="btn" id="noLine" type="button">見当たらない</button>' : ''}<button class="btn primary big" id="nextLine" type="button">${P.cur < LINES.length - 1 ? '次の線へ' : '結果を見る'}</button></div></div>
      <div class="card palm-ctrl">${guideSVG(l.k, P.hand)}<h2 style="color:${l.color}">${l.name}をなぞる</h2><p style="margin:0 0 var(--s2)">${l.hint}</p>
        <p class="sub" style="font-size:var(--fs-sm);margin:0">はっきり見えなくても、だいたいでかまいません。なぞり直すと上書きされます。</p>
        ${P.lm ? `<label class="check"><input type="checkbox" id="dotsChk" ${P.showDots ? 'checked' : ''}>指の点を表示</label>` : ''}<div style="clear:both"></div></div></div>`;
    mountCanvas(sec);
    const cv = P.cv;
    let drawing = null;
    const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
    cv.onpointerdown = e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); drawing = [pos(e)]; P.lines[l.k] = drawing; draw(); };
    cv.onpointermove = e => { if (!drawing) return; const p = pos(e); if (dist(p, drawing[drawing.length - 1]) > cv.width / 300) { drawing.push(p); draw(); } };
    cv.onpointerup = cv.onpointercancel = () => { if (!drawing) return; if (drawing.length < 4) { delete P.lines[l.k]; H.$('#traceMsg', sec).textContent = '短すぎました。線にそって長めになぞってください。'; } else { H.sfx('pick'); H.$('#traceMsg', sec).textContent = `${l.name}をなぞりました。`; } drawing = null; draw(); };
    H.$$('[data-li]', sec).forEach(b => b.addEventListener('click', () => { P.cur = +b.dataset.li; H.route(); }));
    H.$('#clearLine', sec).addEventListener('click', () => { delete P.lines[l.k]; draw(); });
    const nl = H.$('#noLine', sec); if (nl) nl.addEventListener('click', () => { P.lines[l.k] = null; next(); });
    const dc = H.$('#dotsChk', sec); if (dc) dc.addEventListener('change', () => { P.showDots = dc.checked; draw(); });
    const next = () => {
      if (P.lines[l.k] === undefined) { H.$('#traceMsg', sec).textContent = `⚠ ${l.name}をなぞってから進んでください${l.optional ? '（見つからなければ「見当たらない」）' : ''}。`; return; }
      const miss = LINES.findIndex(x => P.lines[x.k] === undefined);
      if (miss >= 0) { P.cur = miss; H.route(); return; }
      P.step = 'result'; H.route();
    };
    H.$('#nextLine', sec).addEventListener('click', next);
  }
  function viewResult(sec) {
    const { out, score } = readLines();
    const t = P.shape ? HAND_TYPE[P.shape.type] : null;
    const p = H.me();
    const total = Math.round((score.health + score.work + score.love + score.luck) / 4);
    const summary = `${t ? `<b>${t[0]}</b>の持ち主。` : ''}${out.head ? `頭脳線は<b>${out.head.title}</b>、` : ''}${out.heart ? `感情線は<b>${out.heart.title}</b>。` : ''}${total >= 80 ? 'とても力強い手相だにゃ！ 自信をもって進むにゃ。' : total >= 65 ? 'バランスのよい手相だにゃ。いまの調子で大丈夫にゃ。' : '線は毎日少しずつ変わるにゃ。これからの行動で、どんどん育つにゃ。'}`;
    sec.innerHTML = `<div class="page-h"><h1>手相の鑑定結果</h1><p>${P.hand === 'right' ? '右手' : '左手'}・${new Date().toLocaleDateString('ja-JP')}</p></div>${stepsHTML(3)}
      ${H.teller(summary)}
      <div class="grid2 palm-grid"><div class="card">${canvasBox()}</div>
        <div class="card gold"><h2>手相スコア <span class="hint">${total}点</span></h2>
          <div class="bars">${[['健康・体力', score.health], ['仕事・才能', score.work], ['恋愛・人間関係', score.love], ['運の強さ', score.luck]].map(([a, v]) => `<div class="bar-row" style="grid-template-columns:7.5em 1fr 3em"><span>${a}</span><span class="track"><span class="fill" data-w="${v}"></span></span><span class="v num">${v}</span></div>`).join('')}</div>
          ${t ? `<h3>${t[0]}（${t[1]}）</h3><p style="margin:0">${t[2]}</p>` : ''}</div></div>
      <div class="reading">${LINES.map(l => out[l.k] ? `<div class="read-item" style="grid-template-columns:auto 1fr"><span class="chip" style="border-color:${l.color};color:${l.color}">${l.name}</span><div><h3 style="margin:0 0 4px">${out[l.k].title}</h3><p style="margin:0">${out[l.k].text}</p></div></div>` : '').join('')}</div>
      <div class="card" style="margin-top:var(--s4)"><h2>AI にも見てもらう <span class="hint">おまけ</span></h2>
        <p style="margin:0 0 var(--s3)">Claude や Gemini などのアプリに<b>手のひらの写真を自分で添付</b>し、下の質問文を貼りつけると、写真から線を読んでもらえます。</p>
        <button class="btn" id="copyAI" type="button">質問文をコピー</button></div>
      <div class="row end" style="margin-top:var(--s4)">
        <button class="btn" id="palmRetrace" type="button">線をなぞり直す</button>
        <button class="btn" id="palmSave" type="button"><svg aria-hidden="true"><use href="#i-save"/></svg>画像で保存</button>
        <button class="btn primary" id="palmNew" type="button">別の写真で占う</button></div>`;
    mountCanvas(sec); draw(true); H.animateBars(sec);
    if (!P.result) {
      P.result = { at: Date.now(), hand: P.hand, type: t ? t[0] : null, total, lines: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.title])) };
      H.sfx('fanfare');
      if (p) { p.palm = P.result; H.save(); }
      H.addHistory({ key: `palm|${p ? p.id : 'guest'}|${P.hand}|${new Date().toDateString()}`, type: 'palm', title: `手相：${P.hand === 'right' ? '右手' : '左手'}${t ? '・' + t[0] : ''}`, sub: `手相スコア ${total}点`, data: {} });
    }
    const prompt = `添付した手のひらの写真で、エンターテインメントとしての手相占いをしてください。\n- ${P.hand === 'right' ? '右手' : '左手'}です。\n- 生命線・頭脳線・感情線・運命線・太陽線・結婚線について、写真から読み取れる長さ・形・始まりと終わりの位置を説明し、それぞれの意味を前向きな言葉で教えてください。\n- 手の形（地・風・火・水）と、指の長さの特徴も見てください。\n- 写真ではっきり見えない線は「見えにくい」と書き、想像で決めつけないでください。\n- 最後に、全体のまとめを3行で。`;
    H.$('#copyAI', sec).addEventListener('click', () => navigator.clipboard.writeText(prompt).then(() => H.toast('質問文をコピーしました'), () => H.toast('コピーできませんでした')));
    H.$('#palmRetrace', sec).addEventListener('click', () => { P.step = 'trace'; P.cur = 0; P.result = null; H.route(); });
    H.$('#palmNew', sec).addEventListener('click', () => { P.step = 'photo'; P.img = null; H.route(); });
    H.$('#palmSave', sec).addEventListener('click', () => H.downloadCanvas(P.cv, `手相_${new Date().toISOString().slice(0, 10)}.png`));
  }

  window.PalmView = (sec, helpers) => { H = helpers; view(sec); };
  window.PalmReset = () => { if (P.step === 'result') { P.step = 'photo'; P.img = null; } };
})();

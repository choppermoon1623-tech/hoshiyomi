/* 星詠みの館：画面と動き */
(function () {
  'use strict';
  const F = window.Fortune, D = window.DATA;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const main = $('#main');
  const KEY = 'hoshiyomi.v1';

  /* ---------- 保存 ---------- */
  let loaded = {}, brokenData = false;
  try { loaded = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; if (typeof loaded !== 'object' || Array.isArray(loaded)) throw 0; }
  catch (e) { brokenData = true; loaded = {}; try { localStorage.setItem(KEY + '.broken', localStorage.getItem(KEY) || ''); } catch (e2) { /* 退避できなくても続ける */ } }
  const state = Object.assign({ profiles: [], mainId: null, history: [], sound: true, kuji: {}, daily: {}, stamps: {}, met: {}, rests: {}, tickets: {}, diary: {}, back: 0, zukanDone: [], wishes: [], errand: {}, secrets: [], intu: {} }, loaded);
  ['profiles', 'history', 'zukanDone', 'wishes', 'secrets'].forEach(k => { if (!Array.isArray(state[k])) state[k] = []; });
  if (state.intu && ('last' in state.intu || 'n' in state.intu)) { const o = state.intu; state.intu = {}; if (state.mainId) state.intu[state.mainId] = { n: o.n || 0, hit: o.hit || 0, log: o.log || {} }; }
  ['kuji', 'daily', 'stamps', 'met', 'rests', 'tickets', 'diary', 'errand', 'intu'].forEach(k => { if (!state[k] || typeof state[k] !== 'object') state[k] = {}; });
  // 図鑑：これまでのタロットの履歴と今日のカードから、出会ったカードを数え直す
  if (!state.metInit) {
    state.history.forEach(h => { if (h.type === 'tarot' && h.data && h.data.picks) h.data.picks.forEach(o => { state.met[o.id] = (state.met[o.id] || 0) + 1; }); });
    Object.entries(state.daily).forEach(([pid, d]) => { if (!state.stamps[pid]) state.stamps[pid] = [d]; });
    state.metInit = 1;
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast('保存できませんでした（容量がいっぱいです）'); } };
  const uid = () => Math.random().toString(36).slice(2, 10);
  const me = () => state.profiles.find(p => p.id === state.mainId) || state.profiles[0] || null;
  const byId = id => state.profiles.find(p => p.id === id);
  const fullName = p => `${p.sei || ''}${p.sei && p.mei ? ' ' : ''}${p.mei || ''}`.trim() || '名前なし';

  /* ---------- 日付 ---------- */
  const now = () => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }; };
  const ymd = t => `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`;
  const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return { y, m, d }; };
  const WEEK = '日月火水木金土';
  const jpDate = t => `${t.y}年${t.m}月${t.d}日（${WEEK[new Date(t.y, t.m - 1, t.d).getDay()]}）`;

  /* ---------- 効果音（WebAudio で合成） ---------- */
  let ac = null;
  function sfx(kind) {
    if (!state.sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const t = ac.currentTime;
      const tone = (f, st, dur, type = 'sine', vol = .18, f2) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = type; o.frequency.setValueAtTime(f, t + st); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + st + dur);
        g.gain.setValueAtTime(0, t + st); g.gain.linearRampToValueAtTime(vol, t + st + .01); g.gain.exponentialRampToValueAtTime(.0005, t + st + dur);
        o.connect(g).connect(ac.destination); o.start(t + st); o.stop(t + st + dur + .05);
      };
      const noise = (st, dur, vol = .12) => {
        const b = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate), ch = b.getChannelData(0);
        for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length);
        const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
        f.type = 'bandpass'; f.frequency.value = 3000; s.buffer = b; g.gain.value = vol;
        s.connect(f).connect(g).connect(ac.destination); s.start(t + st);
      };
      if (kind === 'flip') { noise(0, .08, .08); tone(660, 0, .25, 'triangle', .12, 1320); }
      if (kind === 'pick') tone(880, 0, .15, 'sine', .12, 1100);
      if (kind === 'shuffle') for (let i = 0; i < 8; i++) noise(i * .13, .1, .1);
      if (kind === 'chime') [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, i * .09, 1.2, 'sine', .1));
      if (kind === 'tick') tone(1500, 0, .03, 'square', .04);
      if (kind === 'fanfare') { [523, 659, 784].forEach((f, i) => tone(f, i * .12, .3, 'triangle', .12)); [523, 659, 784, 1047].forEach(f => tone(f, .4, 1.4, 'triangle', .08)); }
      if (kind === 'bell') { tone(1318, 0, 1.6, 'sine', .14); tone(1976, 0, 1.2, 'sine', .06); }
    } catch (e) { /* 音が出せない環境は無視 */ }
  }

  /* ---------- 小物 ---------- */
  let toastTimer;
  function toast(msg) { const t = $('#toast'); t.style.pointerEvents = 'none'; t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400); }
  const pickLine = key => { const a = D.TELLER[key] || D.TELLER.home; return a[Math.floor(Math.random() * a.length)]; };
  const teller = (html) => `<div class="teller"><img src="img/teller.jpg" alt="案内役の黒猫ルナ"><div class="bubble">${html}</div></div>`;
  const fontsFor = txt => Promise.race([Promise.all(['900 40px "Zen Old Mincho"', '700 20px "Zen Old Mincho"', '400 20px "Zen Old Mincho"', '700 20px "BIZ UDPGothic"', '400 20px "BIZ UDPGothic"'].map(f => document.fonts.load(f, txt + '0123456789点画'))), new Promise(r => setTimeout(r, 3000))]).catch(() => {});
  function trapFocus(m) {
    const back = document.activeElement;
    m.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const f = $$('button:not([disabled]),input,select,textarea,a[href]', m); if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    return () => { if (back && back.focus) back.focus({ preventScroll: true }); };
  }
  function askText(title, msg, label, ph) {
    return new Promise(res => {
      const m = document.createElement('div'); m.className = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', title);
      m.innerHTML = `<form class="modal-in ask"><h2 style="margin:0 0 var(--s2)">${title}</h2><p style="margin:0 0 var(--s3)">${msg}</p><div class="field"><label for="askIn">${label}</label><input id="askIn" maxlength="10" placeholder="${ph}"></div><div class="row end"><button type="button" class="btn" data-v="cancel">やめる</button><button type="submit" class="btn primary">リンクをコピー</button></div></form>`;
      document.body.appendChild(m); const restore = trapFocus(m);
      const done = v => { m.remove(); restore(); res(v); };
      $('form', m).addEventListener('submit', e => { e.preventDefault(); done($('#askIn', m).value.trim()); });
      m.addEventListener('click', e => { if (e.target.closest('[data-v=cancel]') || e.target === m) done(null); });
      m.addEventListener('keydown', e => { if (e.key === 'Escape') done(null); });
      $('#askIn', m).focus();
    });
  }
  function askChoice(title, msg, opts) {
    return new Promise(res => {
      const m = document.createElement('div'); m.className = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', title);
      m.innerHTML = `<div class="modal-in ask"><h2 style="margin:0 0 var(--s2)">${title}</h2><p style="margin:0 0 var(--s4)">${msg}</p><div class="row end">${opts.map(([v, l, cls]) => `<button type="button" class="btn ${cls || ''}" data-v="${v}">${l}</button>`).join('')}</div></div>`;
      document.body.appendChild(m); const restore = trapFocus(m);
      const done = v => { m.remove(); document.removeEventListener('keydown', onKey); restore(); res(v); };
      const onKey = e => { if (e.key === 'Escape') done(null); };
      m.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v); else if (e.target === m) done(null); });
      document.addEventListener('keydown', onKey);
      $('.btn.primary', m)?.focus();
    });
  }
  // 新月・満月の日（月の明るさが前後の日より小さい／大きい日）
  const moonDay = t => F.moonEvent(t.y, t.m, t.d);
  const KOYOMI_FIX = { '1-1': ['元日', '新しい年の最初の日'], '3-3': ['ひな祭り', '健やかな成長を願う日'], '5-5': ['端午の節句', '元気と勇気を祈る日'], '7-7': ['七夕', '星に願いをかける夜'], '9-9': ['重陽の節句', '菊に長寿を願う日'], '12-31': ['大みそか', '1年をしめくくる日'] };
  const SEKKI = [[315, '立春', '暦の上で春が始まる日'], [0, '春分', '昼と夜の長さがほぼ同じになる日'], [90, '夏至', '1年でいちばん昼が長い日'], [180, '秋分', '昼と夜の長さがほぼ同じになる日'], [270, '冬至', '1年でいちばん夜が長い日']];
  function sekkiOn(t) {
    const a = F.sunLongitude(F.jdJST(t.y, t.m, t.d, 0)), b = F.sunLongitude(F.jdJST(t.y, t.m, t.d, 24)), md = v => ((v % 360) + 360) % 360;
    return SEKKI.find(([deg]) => md(a - deg) > 350 && md(b - deg) < 10);
  }
  function koyomiDay(t) {
    const s1 = sekkiOn(t); if (s1) return { name: s1[1], desc: s1[2] };
    const s2 = sekkiOn(addDays(t, 1)); if (s2 && s2[1] === '立春') return { name: '節分', desc: '季節を分ける日。鬼を払って福を呼ぶ日' };
    const f = KOYOMI_FIX[`${t.m}-${t.d}`]; return f ? { name: f[0], desc: f[1] } : null;
  }
  const starsOf = v => { const n = Math.max(1, Math.min(5, Math.round(v / 20))); return '★'.repeat(n) + '☆'.repeat(5 - n); };
  const barRow = (label, v, cls = '') => `<div class="bar-row ${cls}"><span>${label}</span><span class="track"><span class="fill" data-w="${v}"></span></span><span class="v num">${v}</span></div>`;
  const animateBars = (root = main) => requestAnimationFrame(() => $$('.fill[data-w]', root).forEach(f => f.style.width = f.dataset.w + '%'));
  const ELEM_NAMES = F.ELEMENTS;
  const STAR_SHORT = { 1: '水のような柔らかさ', 2: '大地のような面倒見のよさ', 3: '雷のような行動力', 4: 'そよ風のような人当たりのよさ', 5: '帝王のような強いエネルギー', 6: '天のような気高さと責任感', 7: '実りの秋のような明るさ', 8: '山のような粘り強さ', 9: '火のような華やかさ' };
  const KANSUJI = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

  function cardPositivity(card, rev) { const y = card.yes ?? .5; return rev ? -y * (card.major ? 1 : .8) : y; }
  function nameStrokes(p) {
    const mode = p.strokeMode === 'kyu' ? 'kyu' : 'shin';
    const ov = (mode === 'kyu' ? p.strokeOvK : p.strokeOv) || {};
    const fix = arr => arr.map(x => ({ ...x, auto: x.s, s: ov[x.ch] ?? x.s }));
    const sei = fix(F.strokesOf(p.sei || '', mode)), mei = fix(F.strokesOf(p.mei || '', mode));
    return { sei, mei, mode, kaku: F.seimei(sei, mei) };
  }

  /* ---------- カードの絵 ---------- */
  const COURT_ICON = ['i-scroll', 'i-helm', 'i-tiara', 'i-crown'];
  const PIP = { 1: [1, 1], 2: [1, 2], 3: [1, 3], 4: [2, 2], 5: [2, 3], 6: [2, 3], 7: [3, 3], 8: [3, 3], 9: [3, 3], 10: [2, 5] };
  function cardArt(c) {
    if (c.major) return `<span class="tc-art"><img src="${c.img}" alt="" loading="lazy"></span><span class="tc-num">${c.roman}</span><span class="tc-name">${esc(c.name)}</span>`;
    if (c.art) return `<span class="tc-art"><img src="${c.art}" alt="" loading="lazy"></span><span class="tc-num">${['PAGE', 'KNIGHT', 'QUEEN', 'KING'][c.rank - 10]}</span><span class="tc-name">${esc(c.name)}</span>`;
    const court = c.rank >= 10;
    const n = court ? 1 : c.num;
    const [cols, rows] = PIP[n];
    const imgs = Array.from({ length: n }, () => `<img src="${c.img}" alt="">`).join('');
    const label = ['A', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'PAGE', 'KNIGHT', 'QUEEN', 'KING'][c.rank];
    return `<span class="tc-art minor"><span class="pips ${n === 1 ? 'one' : ''}" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},minmax(0,1fr))${court ? ';bottom:30%' : ''}">${imgs}</span>${court ? `<svg class="court-badge" viewBox="0 0 48 32" aria-hidden="true"><use href="#${COURT_ICON[c.rank - 10]}"/></svg>` : ''}</span><span class="tc-num">${label}</span><span class="tc-name">${esc(c.name)}</span>`;
  }
  function cardHTML(id, { rev = false, flipped = true, attrs = '' } = {}) {
    const c = D.CARDS[id];
    return `<button type="button" class="tcard ${flipped ? 'flipped' : ''} ${rev ? 'rev' : ''}" data-card="${id}" data-rev="${rev ? 1 : 0}" aria-label="${flipped ? esc(c.name) + (rev ? '（逆位置）' : '') : '裏向きのカード'}" ${attrs}><span class="tc-inner"><span class="tc-face tc-back"></span><span class="tc-face tc-front">${cardArt(c)}</span></span></button>`;
  }
  // カードとのなかよし度（出会った回数で、ルナの小話と豆知識が開く）
  const MAJOR_TALK = ['愚者は崖の手前でも鼻歌まじり。ルナはいつもハラハラして見ているにゃ。', '魔術師の机の上の道具、ルナはこっそり猫じゃらしにして遊んだことがあるにゃ。', '女教皇のそばは静かで、昼寝にぴったりなのにゃ。', '女帝の庭の麦畑は、ルナのお散歩コースにゃ。', '皇帝はこわそうだけど、ルナにだけはこっそりおやつをくれるにゃ。', '教皇の話は長いけど、最後まで聞くといいことを教えてくれるにゃ。', '恋人たちのカードが出た日は、ルナもちょっとどきどきするにゃ。', '戦車に乗せてもらったら、速すぎてひげがぜんぶ後ろを向いたにゃ。', '力のカードの人は、ライオンも猫みたいになでちゃうにゃ。ルナもなでてほしいにゃ。', '隠者のランプの灯りは、迷った人にしか見えないらしいにゃ。', '運命の輪が回る音は、耳をすますと「からから」って聞こえるにゃ。', '正義の天秤に乗ったら、ルナはお魚1匹ぶんだったにゃ。', '吊るされた男は、さかさまの景色がいちばんきれいだって言うにゃ。', '死神のカードは、終わりと同じくらい「始まり」が好きなのにゃ。', '節制の天使は、ルナのミルクもちょうどいい温度にしてくれるにゃ。', '悪魔のカードの鎖は、本当はゆるいのにゃ。気づけばいつでも外せるにゃ。', '塔がくずれた後には、いつも新しい風が吹くにゃ。', '星のカードの人が注ぐ水は、ルナもときどき飲ませてもらうにゃ。冷たくておいしいにゃ。', '月の夜は、ルナの毛がちょっと銀色に光るにゃ。', '太陽のカードの日は、ルナも日なたでごろごろするにゃ。', '審判のラッパが鳴ると、寝ていたルナも飛び起きるにゃ。', '世界のカードの輪をくぐると、ひとまわり大きくなれる気がするにゃ。'];
  const SUIT_TALK = { wands: 'ワンドの杖は、ルナの爪とぎにちょうどいい太さなのにゃ（ないしょにゃ）。', cups: 'カップに入っているのは、気持ちという名前の水にゃ。ルナはたまにのぞきこむにゃ。', swords: 'ソードは言葉の刃。ルナは、やさしい言葉の剣がいちばん強いと思うにゃ。', pentacles: 'ペンタクルの金貨は、ころがすとよく転がるにゃ。追いかけるのが楽しいにゃ。' };
  const COURT_NOTE = { 10: 'ペイジは「学ぶ人・知らせを運ぶ人」。新しいことの入り口に立っている人をあらわすにゃ。', 11: 'ナイトは「動く人」。目的に向かって進む勢いをあらわすにゃ。', 12: 'クイーンは「受けとめて育てる人」。そのスートの力を内側で深めるにゃ。', 13: 'キングは「まとめて決める人」。そのスートの力を外に向けて使いこなすにゃ。' };
  const digitRoot = n => { while (n > 9) n = String(n).split('').reduce((a, b) => a + +b, 0); return n; };
  function nakayoshiHTML(c) {
    const nk = state.met[c.id] || 0, h = nk >= 7 ? 3 : nk >= 3 ? 2 : nk >= 1 ? 1 : 0;
    if (!nk) return '';
    const talk = c.major ? MAJOR_TALK[c.num] : SUIT_TALK[c.suit];
    const S = D.SUITS[c.suit] || {}, r = digitRoot(c.num);
    const tip = c.major ? (c.num === 0 ? '「愚者」の番号は0。どこにも属さない「始まりの前」の数で、デッキによっては最後に置かれることもあるにゃ。' : `「${c.name}」（${c.en}）は大アルカナの${c.num}番。数字を1けたにすると${r}で、数秘術では「${D.NUM_TEXT[r][0]}」の数にゃ。`)
      : c.rank >= 10 ? `${S.name}は${S.elem}のスートで「${S.theme}」をあらわすにゃ。${COURT_NOTE[c.rank]}` : `${S.name}は${S.elem}のスートで「${S.theme}」をあらわすにゃ。数の${c.num}は数秘術で「${D.NUM_TEXT[r][0]}」の数にゃ。`;
    return `<div class="naka"><p style="margin:0"><b>なかよし度</b> <span class="hearts" aria-label="3段階で${h}">${'♥'.repeat(h)}${'♡'.repeat(3 - h)}</span> <small class="sub">出会った回数 ${nk}回${nk < 3 ? `・あと${3 - nk}回でルナの小話` : nk < 7 ? `・あと${7 - nk}回で豆知識` : ''}</small></p>
      ${nk >= 3 ? `<p style="margin:var(--s2) 0 0"><b>ルナの小話</b>　${talk}</p>` : ''}${nk >= 7 ? `<p style="margin:var(--s2) 0 0"><b>豆知識</b>　${tip}</p>` : ''}</div>`;
  }
  // カードを拡大して意味を見る
  function openCard(id, rev) {
    const c = D.CARDS[id];
    const m = document.createElement('div');
    m.className = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', c.name);
    const suit = c.major ? '大アルカナ' : `小アルカナ・${D.SUITS[c.suit].name}（${D.SUITS[c.suit].elem}／${D.SUITS[c.suit].theme}）`;
    m.innerHTML = `<div class="modal-in" style="position:relative">${cardHTML(id, { rev })}<div>
      <p class="sub" style="margin:0">${suit}${c.en ? '｜' + c.en : ''}</p>
      <h2 style="font-size:var(--fs-h1);margin:0 0 var(--s3)">${esc(c.name)} ${rev ? '<span class="chip rev">↓ 逆位置</span>' : '<span class="chip ok">正位置</span>'}</h2>
      <h3 style="margin:0">正位置</h3><p class="sub" style="margin:0 0 4px;color:var(--accent-text);font-weight:700">${c.up}</p><p style="margin:0 0 var(--s3)">${c.msgUp}</p>
      <h3 style="margin:0">逆位置</h3><p style="margin:0 0 4px;color:var(--accent-text);font-weight:700">${c.rev}</p><p style="margin:0 0 var(--s4)">${c.msgRev}</p>
      ${nakayoshiHTML(c)}
      <button class="btn" type="button" data-close>閉じる</button></div></div>`;
    document.body.appendChild(m); const restore = trapFocus(m);
    const close = () => { m.remove(); document.removeEventListener('keydown', onKey); restore(); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', onKey);
    $('[data-close]', m).focus({ preventScroll: true }); $('.modal-in', m).scrollTop = 0; m.scrollTop = 0;
  }

  /* ---------- ホーム画面に置く ---------- */
  let installEvt = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; const r = $('#installRow'); if (r) r.hidden = false; });
  let offlineReady = localStorage.getItem('hoshiyomi.offline') === '1';
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').then(r => { if (!offlineReady) navigator.serviceWorker.ready.then(x => x.active && x.active.postMessage('fill')); }).catch(() => {}));
    navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'offline-ready' && !offlineReady) { offlineReady = true; localStorage.setItem('hoshiyomi.offline', '1'); const r = $('#offlineNote'); if (r) r.textContent = '準備ができました。電波がなくてもタロットが引けます（手相は電波が要ります）'; } });
  }
  const offlineText = () => offlineReady ? '電波がなくてもタロットが引けます（手相は電波が要ります）' : 'カードの絵を準備中です。準備ができると、電波がなくてもタロットが引けます';

  /* ---------- ナビ ---------- */
  const NAV = [['home', 'ホーム', 'i-home'], ['tarot', 'タロット', 'i-tarot'], ['palm', '手相', 'i-hand'], ['total', '総合鑑定', 'i-star'], ['aisho', '相性', 'i-heart'], ['keiba', '3連単', 'i-horse'], ['history', '履歴', 'i-book']];
  function renderNav(cur) {
    const html = NAV.map(([k, t, i]) => `<a href="#${k}" ${k === cur ? 'aria-current="page"' : ''}><svg aria-hidden="true"><use href="#${i}"/></svg>${t}</a>`).join('');
    $('#tabs').innerHTML = html; $('#bnav').innerHTML = NAV.filter(n => n[0] !== 'history').map(([k, t, i]) => `<a href="#${k}" ${k === cur ? 'aria-current="page"' : ''}><svg aria-hidden="true"><use href="#${i}"/></svg>${k === 'total' ? '鑑定' : t}</a>`).join('');
    const p = me(); $('#whoName').textContent = p ? fullName(p) : '登録する';
    const sb = $('#soundBtn'); sb.setAttribute('aria-pressed', state.sound); sb.innerHTML = `<svg aria-hidden="true"><use href="#${state.sound ? 'i-sound' : 'i-mute'}"/></svg>`; sb.title = state.sound ? '効果音：オン' : '効果音：オフ';
  }
  $('#soundBtn').addEventListener('click', () => { state.sound = !state.sound; save(); renderNav(currentView); toast(state.sound ? '効果音をオンにしました' : '効果音をオフにしました'); if (state.sound) sfx('chime'); });

  let currentView = 'home';
  function route() {
    const [v, arg] = (location.hash.slice(1) || 'home').split('/');
    currentView = VIEWS[v] ? v : 'home';
    if (currentView !== 'tarot' && T.phase !== 'setup') T.phase = 'setup';
    if (currentView !== 'palm' && window.PalmReset) window.PalmReset();
    if (currentView !== 'dowsing' && window.DowseStop) window.DowseStop();
    renderNav(['profile', 'omikuji', 'zukan', 'letter', 'pair', 'wishes', 'review', 'secrets', 'birthday', 'gift', 'banzuke', 'dowsing', 'report'].includes(currentView) ? '' : currentView);
    main.innerHTML = '';
    main.className = 'wrap';
    const sec = document.createElement('section'); sec.className = 'view'; main.appendChild(sec);
    if (typeof applyBack === 'function') applyBack();
    const keepY = route.last === location.hash ? window.scrollY : 0;
    route.last = location.hash;
    VIEWS[currentView](sec, arg);
    window.scrollTo(0, keepY);
  }
  window.addEventListener('hashchange', route);

  const needProfile = (sec, what) => {
    sec.innerHTML = `${teller(`${what}には、<b>生年月日と名前</b>が必要だにゃ。先にプロフィールを登録してほしいにゃ。`)}
    <div class="empty"><p>プロフィールは、この端末の中だけに保存されます。</p><a class="btn primary big" href="#profile">プロフィールを登録する</a></div>`;
  };

  /* =========================================================
     ホーム
     ========================================================= */
  function viewHome(sec) {
    const t = now(), p = me();
    const ph = F.moonPhase(t.y, t.m, t.d);
    const dp = F.pillarName(F.dayPillar(t.y, t.m, t.d));
    let today = '';
    if (p) {
      const dc = F.dailyCard(p.id, t.y, t.m, t.d), c = D.CARDS[dc.id];
      const sc = F.totalScore(p, t, { suit: c.suit, major: c.major, yes: c.yes, rev: dc.rev });
      const opened = state.daily[p.id] === ymd(t);
      const li = D.ELEM_INFO[sc.luckyElem];
      today = `<div class="card gold">
        <h2>今日の運勢 <span class="hint">${esc(fullName(p))} さん・${jpDate(t)}</span></h2>
        <div class="grid2">
          <div>
            <div class="today-top">
              <div><div class="bigscore num">${sc.scores[0]}<small>点</small></div><div class="stars" aria-label="5段階で${Math.round(sc.scores[0] / 20)}">${starsOf(sc.scores[0])}</div></div>
              <p style="margin:0;flex:1;min-width:200px">今日の星は<b style="color:var(--accent-text)">「${sc.ts}」</b><small class="sub">（生まれた日と今日の干支の関係・通変星）</small>。${D.TSUHEN_TEXT[sc.ts]}</p>
            </div>
            <div class="bars" style="margin-top:var(--s4)">${['恋愛運', '仕事運', '金運', '健康運', '対人運'].map((l, i) => barRow(l, sc.scores[i + 1])).join('')}</div>
          </div>
          <div style="display:flex;gap:var(--s4);align-items:flex-start;flex-wrap:wrap">
            <div style="display:grid;justify-items:center;gap:6px">
              ${cardHTML(dc.id, { rev: dc.rev, flipped: opened, attrs: 'id="dailyCard" style="--cw:118px"' })}
              <span class="sub" style="font-size:var(--fs-xs)" id="dailyHint">${opened ? (dc.rev ? '逆位置' : '正位置') + '・タップで意味' : 'タップしてめくる'}</span>
            </div>
            ${intuHTML(p, opened)}
            <div style="flex:1;min-width:180px" id="dailyMsg">${opened ? `<h3 style="margin:0 0 4px">今日のカード：${esc(c.name)}</h3><p style="margin:0">${dc.rev ? c.msgRev : c.msgUp}</p>${diaryHTML(p)}` : '<h3 style="margin:0 0 4px">今日のカード</h3><p class="sub" style="margin:0">1日1枚、あなただけのカードが待っています。</p>'}</div>
          </div>
        </div>
        <h3>今日のラッキー</h3>
        <div class="lucky">
          <div><span>ラッキーカラー</span><b><i class="swatch" style="background:${li.colorCode}"></i>${li.color}</b></div>
          <div><span>ラッキーナンバー</span><b class="num">${sc.pd}</b></div>
          <div><span>ラッキー方位</span><b>${sc.dir || '自宅で静かに'}</b></div>
          <div><span>ラッキータイム</span><b>${sc.hour}</b></div>
          <div><span>ラッキーアイテム</span><b>${li.item}</b></div>
          <div><span>開運フード</span><b>${li.food}</b></div>
        </div>
        <div class="row end" style="margin-top:var(--s4)"><button class="btn" id="shareToday" type="button"><svg aria-hidden="true"><use href="#i-save"/></svg>今日の運勢を画像で保存</button><a class="btn primary" href="#total">くわしい鑑定を見る</a></div>
      </div>`;
    }
    sec.innerHTML = `
      ${brokenData ? '<div class="note warn"><b>⚠ お知らせ</b><span>保存していたデータが読めなかったので、新しく始めました。読めなかったデータは、このブラウザの中に別名で残してあります。</span></div>' : ''}
      <div class="hero ${p ? 'compact' : ''}" style="background-image:url(img/hero.jpg)"><div class="hero-in"><div class="stagger">
        <h1>星詠みの館</h1>
        <p>タロット・四柱推命・九星気学・数秘術・星座・姓名判断。ぜんぶの星を重ねて、あなたの今日を読み解きます。</p>
        <p class="row" style="margin-top:var(--s3)"><span class="chip accent">${ph.icon} ${ph.name}（月齢${ph.age}）</span><span class="chip accent">今日の干支 ${dp}</span></p>
      </div></div></div>
      ${teller(p ? `${esc(p.mei || p.sei)}さん、${pickLine('home')}` : 'はじめましてにゃ。わたしは案内役のルナ。<b>まずは生年月日と名前</b>を教えてくれたら、星とカードで占うにゃ。')}
      ${p ? today : `<div class="empty" style="margin-bottom:var(--s4)"><p>生年月日と名前を登録すると、今日の運勢・総合鑑定・ラッキー3連単が使えます。</p><a class="btn primary big" href="#profile">プロフィールを登録する</a></div>`}
      ${p ? birthdayNoteHTML() : ''}
      ${p && koyomiDay(t) ? `<div class="note moon"><b>✦ 今日は${koyomiDay(t).name}</b><span>${koyomiDay(t).desc}。今日だけのタロット「暦の三枚」が引けます。</span><a class="btn" href="#tarot">暦の三枚を引く</a></div>` : ''}
      ${p && t.d <= 3 && (state.stamps[p.id] || []).some(k => k.startsWith(ymd(addDays(t, -t.d)).slice(0, 7))) ? `<div class="note info"><b>先月のふり返り</b><span>${addDays(t, -t.d).m}月の来館スタンプ・出会ったカードを1枚にまとめました。</span><a class="btn" href="#review/prev">先月のふり返りを見る</a></div>` : ''}
      ${p && moonDay(t) ? `<div class="note moon"><b>${moonDay(t) === 'new' ? '● 今日は新月' : '○ 今日は満月'}</b><span>今日だけのタロット「${moonDay(t) === 'new' ? '新月の願い' : '満月の手放し'}」が引けます。</span><a class="btn" href="#tarot">今日だけのタロットを引く</a></div>` : ''}
      ${p ? wishAskHTML() : ''}
      <h2 class="sec-h">占う</h2>
      <div class="menu">
        <a href="#tarot"><svg aria-hidden="true"><use href="#i-tarot"/></svg><span><b>タロットを引く</b><small>1枚引きからケルト十字まで5種類</small></span></a>
        <a href="#palm"><svg aria-hidden="true"><use href="#i-hand"/></svg><span><b>手相占い</b><small>写真から手の形と線を読む</small></span></a>
        <a href="#total"><svg aria-hidden="true"><use href="#i-star"/></svg><span><b>総合鑑定</b><small>6つの占術でじっくり読む</small></span></a>
        <a href="#report"><svg aria-hidden="true"><use href="#i-scroll2"/></svg><span><b>まとめ鑑定書</b><small>すべての占いを重ねて文章に・AIにも頼める</small></span></a>
        <a href="#aisho"><svg aria-hidden="true"><use href="#i-heart"/></svg><span><b>相性占い</b><small>ふたりの星の重なり・相性リンク</small></span></a>
        <a href="#keiba"><svg aria-hidden="true"><use href="#i-horse"/></svg><span><b>ラッキー3連単</b><small>今日の運勢から馬番を導く</small></span></a>
        <a href="#omikuji"><svg aria-hidden="true"><use href="#i-kuji"/></svg><span><b>おみくじ</b><small>1日1回、運だめし</small></span></a>
        <a href="#dowsing"><svg aria-hidden="true"><use href="#i-pend"/></svg><span><b>振り子ダウジング</b><small>はい・いいえ、選択肢、馬番を振り子で</small></span></a>
      </div>
      ${p ? errandHTML() + calendarHTML(p) : ''}
      <h2 class="sec-h">集める・ふり返る</h2>
      <div class="menu sm">
        <a href="#letter"><svg aria-hidden="true"><use href="#i-mail"/></svg><span><b>ルナの今週の手紙</b><small>これから7日の山と谷</small></span></a>
        <a href="#wishes"><svg aria-hidden="true"><use href="#i-moon"/></svg><span><b>月の願いごと帳</b><small>新月の願いと、満月の答え合わせ</small></span></a>
        <a href="#review"><svg aria-hidden="true"><use href="#i-star"/></svg><span><b>ふり返りカード</b><small>今月・今年の記録を1枚に</small></span></a>
        <a href="#secrets"><svg aria-hidden="true"><use href="#i-book"/></svg><span><b>ルナのひみつ手帳</b><small>おつかいで聞けた話 ${state.secrets.length}／${LUNA_SECRET.length}</small></span></a>
        <a href="#banzuke"><svg aria-hidden="true"><use href="#i-star"/></svg><span><b>わが家の運勢番付</b><small>登録した全員の今日の点</small></span></a>
        <a href="#zukan"><svg aria-hidden="true"><use href="#i-book"/></svg><span><b>カード図鑑</b><small id="zkCount">出会ったカード ${Object.keys(state.met).length}／78枚・${zukanTitle(Object.keys(state.met).length)}</small></span></a>
        <a href="#history"><svg aria-hidden="true"><use href="#i-clock"/></svg><span><b>占いの履歴</b><small>結果と3連単の的中</small></span></a>
        <a href="#profile"><svg aria-hidden="true"><use href="#i-user"/></svg><span><b>プロフィール</b><small>家族や友だちも登録できる</small></span></a>
      </div>
      ${standalone ? '' : isIOS ? `<div class="note info" style="margin-top:var(--s4)"><b>ホーム画面に置く</b><span>iPhone は、下の共有ボタン →「ホーム画面に追加」で置けます。ホーム画面のアプリは Safari とは別の保存場所になるので、先に<a href="#profile">プロフィール</a>の「データの引っ越し」で書き出して、アプリで読み込んでください。</span></div>` : `<div class="row" id="installRow" ${installEvt ? '' : 'hidden'} style="margin-top:var(--s4)"><button class="btn" id="installApp" type="button">ホーム画面に置く</button><small class="sub">アイコンから1タップで開けます</small></div>`}
      <p class="sub" id="offlineNote" style="font-size:var(--fs-sm);margin:var(--s2) 0 0">${'serviceWorker' in navigator && location.protocol.startsWith('http') ? offlineText() : ''}</p>`;
    const ia = $('#installApp'); if (ia) ia.addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch (e) { } installEvt = null; $('#installRow').hidden = true; });
    animateBars(sec);
    const dcEl = $('#dailyCard');
    if (dcEl) dcEl.addEventListener('click', () => {
      const t2 = now(), dc = F.dailyCard(p.id, t2.y, t2.m, t2.d), c = D.CARDS[dc.id];
      if (!dcEl.classList.contains('flipped')) {
        const ib = $('#intuBox'); if (ib && !intuOf(p.id).log[ymd(t2)]) ib.remove();
        dcEl.classList.add('flipped'); sfx('flip'); setTimeout(() => sfx('chime'), 400);
        dcEl.setAttribute('aria-label', c.name + (dc.rev ? '（逆位置）' : ''));
        state.daily[p.id] = ymd(t2); stamp(p.id, ymd(t2)); meet(dc.id); save();
        const st = streak(p.id); if (st >= 2) setTimeout(() => toast(`${st}日連続の来館！ スタンプを押したにゃ`), 900);
        const calBox = $('#calBox'); if (calBox) { calBox.outerHTML = calendarHTML(p); bindCalendar(p); }
        const zc = $('#zkCount'); if (zc) zc.textContent = `出会ったカード ${Object.keys(state.met).length}／78枚・${zukanTitle(Object.keys(state.met).length)}`;
        $('#dailyHint').textContent = (dc.rev ? '逆位置' : '正位置') + '・タップで意味';
        $('#dailyMsg').innerHTML = `<h3 style="margin:0 0 4px">今日のカード：${esc(c.name)}</h3><p style="margin:0">${dc.rev ? c.msgRev : c.msgUp}</p>${diaryHTML(p)}`; bindDiary(p);
      } else openCard(dc.id, dc.rev);
    });
    bindWishAsk(sec);
    $$('[data-intu]', sec).forEach(b => b.addEventListener('click', () => {
      const k2 = ymd(now()), I = intuOf(p.id); if (I.log[k2]) return;
      const ans = Math.floor(F.rng(`intu|${p.id}|${k2}`)() * 3), pick = +b.dataset.intu, hit = pick === ans;
      I.n++; if (hit) I.hit++; I.log[k2] = { pick, ans, hit }; save();
      $('#intuBox').outerHTML = intuHTML(p, false);
      sfx(hit ? 'fanfare' : 'pick'); setTimeout(() => { const d = $('#dailyCard'); if (d && !d.classList.contains('flipped')) d.click(); }, 1600);
    }));
    if (p) { bindCalendar(p); bindDiary(p); $('#shareToday').addEventListener('click', () => shareToday(p)); }
  }

  /* ---------- 直感だめし ---------- */
  function intuOf(pid) { const I = state.intu[pid] = state.intu[pid] || { n: 0, hit: 0, log: {} }; I.log = I.log || {}; return I; }
  function intuHTML(p, opened) {
    const I = intuOf(p.id), L = I.log[ymd(now())], bk = curBack();
    if (L && typeof L === 'object') return `<div class="intu" id="intuBox"><b>直感だめし</b><div class="intu-row">${[0, 1, 2].map(i => `<span class="intu-c ${i === L.ans ? 'ans' : ''} ${i === L.pick ? 'picked' : ''}" aria-hidden="true"><span class="bk" data-bk="${bk}"></span></span>`).join('')}</div>
      <p class="intu-res" role="status">${L.hit ? `<b>大当たり！</b> ${L.ans + 1}番目が今日のカードだったにゃ` : `おしい！ 選んだのは${L.pick + 1}番目、正解は<b>${L.ans + 1}番目</b>だったにゃ`}</p><small class="sub">これまで ${I.hit}／${I.n}回 当たり</small></div>`;
    if (opened) return '';
    return `<div class="intu" id="intuBox"><b>直感だめし</b><small class="sub">今日のカードはどれ？ 1枚選ぶと、めくれます</small><div class="intu-row">${[0, 1, 2].map(i => `<button type="button" class="intu-c" data-intu="${i}" aria-label="${i + 1}番目のカードを選ぶ"><span class="bk" data-bk="${bk}"></span></button>`).join('')}</div><small class="sub">これまで ${I.hit}／${I.n}回 当たり</small></div>`;
  }

  /* ---------- わが家の運勢番付 ---------- */
  const sumoRank = i => ['横綱', '大関', '関脇', '小結'][i] || `前頭${i - 3}枚目`;
  function banzukeData() {
    const t = now();
    return state.profiles.map(p => { const sc = dayScore(p, t), dc = F.dailyCard(p.id, t.y, t.m, t.d); return { p, s: sc.scores[0], ts: sc.ts, card: D.CARDS[dc.id], rev: dc.rev, opened: state.daily[p.id] === ymd(t) }; }).sort((a, b) => b.s - a.s);
  }
  function viewBanzuke(sec) {
    if (!me()) return needProfile(sec, 'わが家の運勢番付');
    const t = now(), list = banzukeData();
    sec.innerHTML = `<div class="page-h"><h1>わが家の運勢番付</h1><p>登録した人ぜんいんの、今日の運勢の点数を番付にします。毎日入れかわります。</p></div>
      ${teller(list.length < 2 ? 'ひとりだと、いつでも横綱にゃ。家族や友だちを登録すると、番付らしくなるにゃ。' : `今日の横綱は<b>${list.filter(x => x.s === list[0].s).map(x => esc(fullName(x.p))).join('</b>さんと<b>')}</b>さんにゃ！ 番付の下の人も、明日は上がるかもしれないにゃ。`)}
      <div class="card gold"><h2>${jpDate(t)}の番付</h2>
        <ol class="banzuke">${list.map((x, i) => `<li class="${x.s === list[0].s ? 'top' : ''}"><span class="bz-rank">${sumoRank(list.findIndex(y => y.s === x.s))}</span><span class="bz-name"><b>${esc(fullName(x.p))}</b><small class="sub">星「${x.ts}」・今日のカード ${x.opened ? esc(x.card.name) + (x.rev ? '（逆）' : '') : 'まだ裏向き'}</small></span><span class="bz-sc num">${x.s}<small>点</small></span></li>`).join('')}</ol></div>
      <div class="row end"><a class="btn" href="#profile/new">人を追加する</a><button class="btn primary" id="bzSave" type="button"><svg aria-hidden="true"><use href="#i-save"/></svg>番付を画像で保存</button></div>`;
    $('#bzSave', sec).addEventListener('click', async () => {
      await fontsFor(list.map(x => fullName(x.p) + x.ts).join('') + 'わが家の運勢番付横綱大関関脇小結前頭枚目点星年月日曜占いは楽しむためのもの｜星詠みの館0123456789（）');
      const W = 1080, H = Math.max(900, 330 + list.length * 110), cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
      frameCanvas(ctx, W, H); ctx.textAlign = 'center';
      ctx.fillStyle = '#f2cf7a'; ctx.font = '900 64px "Zen Old Mincho",serif'; ctx.fillText('わが家の運勢番付', W / 2, 130);
      ctx.fillStyle = '#f3eedf'; ctx.font = '700 30px "BIZ UDPGothic",sans-serif'; ctx.fillText(jpDate(t), W / 2, 185);
      list.forEach((x, i) => { const y = 250 + i * 110, ri = list.findIndex(z => z.s === x.s), top = ri === 0; ctx.fillStyle = top ? '#e6bc55' : '#1a2149'; ctx.fillRect(110, y, W - 220, 92);
        ctx.fillStyle = top ? '#1d1606' : '#f2cf7a'; ctx.textAlign = 'left'; ctx.font = '900 36px "Zen Old Mincho",serif'; ctx.fillText(sumoRank(ri), 140, y + 60);
        ctx.fillStyle = top ? '#1d1606' : '#f3eedf'; ctx.font = '700 36px "BIZ UDPGothic",sans-serif'; ctx.fillText(fullName(x.p), 360, y + 60);
        ctx.textAlign = 'right'; ctx.font = '900 48px "Zen Old Mincho",serif'; ctx.fillText(x.s + '点', W - 140, y + 64); ctx.textAlign = 'center'; });
      ctx.fillStyle = '#9592b3'; ctx.font = '22px "BIZ UDPGothic",sans-serif'; ctx.fillText('占いは楽しむためのもの　｜　星詠みの館', W / 2, H - 40);
      downloadCanvas(cv, `わが家の運勢番付_${ymd(t)}.png`);
    });
  }

  /* ---------- 誕生日の12枚 ---------- */
  function bdayNear(p) { // いちばん近い誕生日（過ぎた日は負）と、その年
    const t = now(), today = new Date(t.y, t.m - 1, t.d);
    return [-1, 0, 1].map(dy => ({ y: t.y + dy, d: Math.round((new Date(t.y + dy, p.birth.m - 1, p.birth.d) - today) / 864e5) })).reduce((a, b) => Math.abs(b.d) < Math.abs(a.d) ? b : a);
  }
  const bdayDiff = p => bdayNear(p).d;
  function birthdayNoteHTML() {
    const list = state.profiles.map(p => [p, bdayDiff(p)]).filter(([, d]) => d >= -3 && d <= 7).sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]));
    return list.map(([p, d]) => `<div class="note moon bday"><b>${d === 0 ? '🎂 今日は' : '誕生日'}</b><span>${p.id === (me() || {}).id ? 'あなた' : esc(fullName(p)) + 'さん'}の誕生日${d === 0 ? 'です。おめでとうございます！' : d > 0 ? `まであと${d}日。` : `から${-d}日。`}${Math.abs(d) <= 3 ? '「誕生日の12枚」が開いています。' : '前後3日になると「誕生日の12枚」が開きます。'}</span>${Math.abs(d) <= 3 ? `<a class="btn" href="#birthday/${p.id}">誕生日の12枚を見る</a>` : ''}</div>`).join('');
  }
  function bdayMonths(birth, y0) {
    const r = F.rng(`bday|${ymd(birth)}|${y0}`), used = new Set(), months = [];
    for (let i = 0; i < 12; i++) { let id; do { id = Math.floor(r() * 78); } while (used.has(id)); used.add(id); months.push({ mo: (birth.m - 1 + i) % 12 + 1, id, rev: r() < .2 }); }
    return months;
  }
  function viewGift(sec, arg) {
    const m = /^(\d{4})(\d{2})(\d{2})\.(\d{4})(?:-(.+))?$/.exec(arg || '');
    const ok = m && (() => { const y = +m[1], mo = +m[2], d = +m[3], x = new Date(y, mo - 1, d); return x.getFullYear() === y && x.getMonth() === mo - 1 && x.getDate() === d && y >= 1900 && +m[4] >= y && +m[4] <= now().y + 1 && `${m[1]}-${m[2]}-${m[3]}` <= ymd(now()); })();
    if (!ok) { sec.innerHTML = `<div class="page-h"><h1>誕生日の12枚</h1></div><div class="empty"><p>⚠ リンクが途中で切れているようです。送ってくれた人に、もう一度リンクをもらってください。</p><a class="btn primary big" href="#home">星詠みの館へ</a></div>`; return; }
    let nick = ''; try { nick = m[5] ? decodeURIComponent(m[5]).slice(0, 10) : ''; } catch (e) { nick = ''; }
    const birth = { y: +m[1], m: +m[2], d: +m[3] }, y0 = +m[4], months = bdayMonths(birth, y0), who = nick ? esc(nick) + 'さん' : 'だれか';
    sec.innerHTML = `<div class="page-h"><h1>${who}から「誕生日の12枚」が届きました</h1><p>${y0 - birth.y}歳からの1年を、月ごとに1枚ずつ読みます。カードをタップして、1枚ずつめくってください。</p></div>
      ${teller(`お誕生日おめでとうにゃ！ ${who}が、あなたのこれからの12か月を星に聞いてくれたにゃ。`)}
      <div class="bday-grid">${months.map((x, i) => `<div class="bday-m"><b class="num">${x.mo}月</b>${cardHTML(x.id, { rev: x.rev, flipped: false, attrs: `data-gopen="${i}" style="--cw:100%" aria-label="${x.mo}月のカード（裏向き・タップでめくる）"` })}<small data-gname="${i}">まだ裏向き</small><p data-gtxt="${i}"></p></div>`).join('')}</div>
      <div class="row end"><button class="btn" id="giftAll" type="button">ぜんぶめくる</button><a class="btn primary" href="${me() ? '#home' : '#profile'}">${me() ? 'ホームへ' : '自分も占ってみる'}</a></div>
      <div class="card" id="giftBack" hidden style="margin-top:var(--s4)"><h2>${who}にお返しをする</h2>${me() ? `<p style="margin:0 0 var(--s3)">あなたの生年月日で「相性リンク」を作って送ると、${who}があなたとの相性を占えます。</p><div class="row end"><button class="btn" id="giftBackCopy" type="button">お返しの相性リンクを送る</button></div>` : `<p style="margin:0">プロフィールを登録すると、お返しに「相性リンク」を送れます。</p>`}</div>`;
    const flip = i => { const el = $(`[data-gopen="${i}"]`, sec), x = months[i], c = D.CARDS[x.id]; if (el.classList.contains('flipped')) return openCard(x.id, x.rev); el.classList.add('flipped'); sfx('flip'); el.setAttribute('aria-label', `${x.mo}月：${c.name}${x.rev ? '（逆位置）' : ''}`); $(`[data-gname="${i}"]`, sec).textContent = c.name + (x.rev ? '（逆）' : ''); $(`[data-gtxt="${i}"]`, sec).textContent = x.rev ? c.rev : c.up; };
    $$('[data-gopen]', sec).forEach(b => b.addEventListener('click', () => flip(+b.dataset.gopen)));
    const checkDone = () => { if ($$('[data-gopen]', sec).every(x => x.classList.contains('flipped')) && $('#giftAll', sec)) { $('#giftAll', sec).remove(); $('#giftBack', sec).hidden = false; } };
    $$('[data-gopen]', sec).forEach(b => b.addEventListener('click', () => setTimeout(checkDone, 50)));
    $('#giftAll', sec).addEventListener('click', () => { months.forEach((x, i) => setTimeout(() => { if (!$(`[data-gopen="${i}"]`, sec).classList.contains('flipped')) flip(i); }, i * 120)); setTimeout(checkDone, 12 * 120 + 100); });
    const gb = $('#giftBackCopy', sec); if (gb) gb.addEventListener('click', () => { const url = pairLink(me(), ''); errand('pair'); if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title: '星詠みの館 相性占い', text: 'ありがとう！ お返しに、わたしとの相性も占ってみて', url }).catch(() => {}); else navigator.clipboard.writeText(url).then(() => toast('お返しの相性リンクをコピーしました'), () => toast('コピーできませんでした')); });
  }
  function viewBirthday(sec, arg) {
    const p = byId(arg) || me(); if (!p) return needProfile(sec, '誕生日の12枚');
    const d = bdayDiff(p), who = p.id === (me() || {}).id ? 'あなた' : esc(fullName(p)) + 'さん';
    if (Math.abs(d) > 3) { sec.innerHTML = `<div class="page-h"><h1>誕生日の12枚</h1></div><div class="empty"><p>${who}の「誕生日の12枚」は、誕生日の前後3日だけ開きます。${d > 0 ? `あと${d - 3}日で開きます。` : ''}</p><a class="btn primary big" href="#home">ホームへ</a></div>`; return; }
    const y0 = bdayNear(p).y;
    const months = bdayMonths(p.birth, y0);
    const age = y0 - p.birth.y;
    sec.innerHTML = `<div class="page-h"><h1>${who}の誕生日の12枚</h1><p>${age}歳からの1年を、月ごとに1枚ずつ読みます。誕生日の前後3日だけ開く特別な鑑定です。</p></div>
      ${teller(`${d === 0 ? 'お誕生日おめでとうにゃ！' : d > 0 ? `誕生日まであと${d}日にゃ。ひと足先に、` : `誕生日から${-d}日。おめでとうにゃ。`}これからの12か月、それぞれの月にカードを1枚ずつ引いたにゃ。`)}
      <div class="bday-grid">${months.map((x, i) => { const c = D.CARDS[x.id]; return `<div class="bday-m"><b class="num">${x.mo}月</b>${cardHTML(x.id, { rev: x.rev, attrs: `data-bopen="${i}" style="--cw:100%"` })}<small>${esc(c.name)}${x.rev ? '（逆）' : ''}</small><p>${x.rev ? c.rev : c.up}</p></div>`; }).join('')}</div>
      <div class="row end"><button class="btn primary" id="bdaySave" type="button"><svg aria-hidden="true"><use href="#i-save"/></svg>12枚を画像で保存（贈り物にも）</button></div>
      <div class="card" style="margin-top:var(--s4)"><h2>この12枚をリンクで贈る <span class="hint">開いた人が自分で1枚ずつめくる</span></h2>
        <p style="margin:0 0 var(--s3)">リンクに入るのは、${who}の生年月日と年だけです（名前は入りません）。</p>
        <div class="field" style="max-width:320px"><label for="gnick">贈る人の名前（入れなくてもよい・10文字まで）</label><input id="gnick" maxlength="10" placeholder="例：ママ"></div>
        <div class="row end"><button class="btn" id="giftCopy" type="button">贈るリンクをコピー</button></div>
        <p class="sub" id="giftOut" style="font-size:var(--fs-sm);margin:var(--s2) 0 0;word-break:break-all"></p></div>`;
    $('#giftCopy', sec).addEventListener('click', () => {
      const b = p.birth, url = location.href.split('#')[0] + `#gift/${b.y}${String(b.m).padStart(2, '0')}${String(b.d).padStart(2, '0')}.${y0}` + (() => { const n = $('#gnick', sec).value.trim(); return n ? '-' + encodeURIComponent(n.slice(0, 10)) : ''; })();
      $('#giftOut', sec).textContent = url;
      if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title: '誕生日の12枚', text: 'お誕生日おめでとう！ 12枚のカードをめくってみて', url }).catch(() => {});
      else navigator.clipboard.writeText(url).then(() => toast('贈るリンクをコピーしました。LINEなどに貼って送れます'), () => toast('コピーできませんでした。下のリンクを長押しでコピーしてください'));
    });
    $$('[data-bopen]', sec).forEach(b => b.addEventListener('click', () => { const x = months[+b.dataset.bopen]; openCard(x.id, x.rev); }));
    $('#bdaySave', sec).addEventListener('click', async () => {
      await fontsFor(fullName(p) + months.map(x => D.CARDS[x.id].name + (x.rev ? D.CARDS[x.id].rev : D.CARDS[x.id].up)).join('') + 'さんの誕生日の12枚月歳からの1年星詠みの館（逆）お誕生日おめでとう');
      const W = 1200, H = 1560, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
      frameCanvas(ctx, W, H); ctx.textAlign = 'center';
      ctx.fillStyle = '#f2cf7a'; ctx.font = '900 58px "Zen Old Mincho",serif'; ctx.fillText(`${p.id === (me() || {}).id ? (p.mei || p.sei) : fullName(p)}さんの誕生日の12枚`, W / 2, 110);
      ctx.fillStyle = '#f3eedf'; ctx.font = '700 32px "BIZ UDPGothic",sans-serif'; ctx.fillText(`${age}歳からの1年`, W / 2, 165);
      for (let i = 0; i < 12; i++) {
        const x = months[i], c = D.CARDS[x.id], col = i % 4, row = Math.floor(i / 4), cw = 190, chh = 285, cx = 90 + col * 260, cy = 220 + row * 432;
        await drawCardCv(ctx, c, x.rev, cx, cy, cw, chh);
        ctx.fillStyle = '#f2cf7a'; ctx.font = '900 30px "Zen Old Mincho",serif'; ctx.fillText(`${x.mo}月`, cx + cw / 2, cy - 12);
        ctx.fillStyle = '#f3eedf'; ctx.font = '700 22px "BIZ UDPGothic",sans-serif'; ctx.fillText(c.name + (x.rev ? '（逆）' : ''), cx + cw / 2, cy + chh + 32);
        ctx.fillStyle = '#c3bfd6'; ctx.font = '18px "BIZ UDPGothic",sans-serif';
        const kw = (x.rev ? c.rev : c.up).split('・'); let l1 = '', l2 = ''; kw.forEach(k => { const t2 = l1 ? l1 + '・' + k : k; if (!l2 && ctx.measureText(t2).width <= 240) l1 = t2; else l2 = l2 ? l2 + '・' + k : k; });
        ctx.fillText(l1, cx + cw / 2, cy + chh + 58); if (l2) ctx.fillText(l2, cx + cw / 2, cy + chh + 82);
      }
      ctx.fillStyle = '#9592b3'; ctx.font = '22px "BIZ UDPGothic",sans-serif'; ctx.fillText('占いは楽しむためのもの　｜　星詠みの館', W / 2, H - 40);
      downloadCanvas(cv, `誕生日の12枚_${y0}.png`);
    });
  }

  /* ---------- 月の願いごと帳 ---------- */
  const WISH_ST = { done: 'かなった', half: 'まだ途中', let: '手放す' };
  // 願った後に満月が来ていて、まだ答えていない願い
  function dueWish() {
    const t = now();
    return state.wishes.find(w => { if (w.st) return false; for (let i = 1; i <= 40; i++) { const x = addDays(parseYmd(w.d), i); if (ymd(x) > ymd(t)) return false; if (moonDay(x) === 'full') return true; } return false; });
  }
  function wishAskHTML() {
    const w = dueWish(); if (!w) return '';
    return `<div class="card wish-ask" id="wishAsk"><h2>新月の願い、どうなった？ <span class="hint">${w.d.replace(/-/g, '/')} の願い</span></h2>
      <p style="margin:0 0 var(--s3)">満月が来たにゃ。新月に願った<b>「${esc(w.q || '（言葉にしない願い）')}」</b>は、どうなったかにゃ？</p>
      <div class="row">${Object.entries(WISH_ST).map(([k, l]) => `<button class="btn ${k === 'done' ? 'primary' : ''}" type="button" data-wish="${k}" data-wid="${w.id}">${l}</button>`).join('')}</div></div>`;
  }
  function bindWishAsk(sec) {
    $$('[data-wish]', sec).forEach(b => b.addEventListener('click', () => {
      const w = state.wishes.find(x => x.id === b.dataset.wid); w.st = b.dataset.wish; w.ans = ymd(now()); save();
      sfx(w.st === 'done' ? 'fanfare' : 'chime');
      $('#wishAsk').innerHTML = `<h2>答えを書きました</h2><p style="margin:0">${{ done: 'おめでとうにゃ！ 願いをかなえたのは、あなた自身の力にゃ。', half: 'まだ途中でも大丈夫。次の新月で、続きを願おうにゃ。', let: '手放すのも勇気にゃ。空いた場所に、新しい願いが入ってくるにゃ。' }[w.st]}</p><a class="btn" href="#wishes" style="margin-top:var(--s3)">願いごと帳を見る</a>`;
    }));
  }
  function viewWishes(sec) {
    const ws = state.wishes, n = k => ws.filter(w => w.st === k).length;
    let next = null; for (let i = 0; i <= 40 && !next; i++) { const x = addDays(now(), i); const md = moonDay(x); if (md) next = [x, md, i]; }
    sec.innerHTML = `<div class="page-h"><h1>月の願いごと帳</h1><p>新月の日に「新月の願い」を引くと、質問が願いとしてここに残ります。次の満月の日に、ルナが答え合わせに来ます。</p></div>
      ${teller(ws.length ? `願いは${ws.length}こ。かなったのは<b>${n('done')}こ</b>にゃ。` : 'まだ願いがないにゃ。新月の日に、タロットの「新月の願い」で願ってみてにゃ。')}
      ${next ? `<div class="note info"><b>${next[2] === 0 ? '今日は' : '次の'}${next[1] === 'new' ? '新月' : '満月'}</b><span>${jpDate(next[0])}${next[1] === 'new' ? '。この日だけ「新月の願い」が引けます。' : '。この日に、願いの答え合わせができます。'}</span></div>` : ''}
      ${ws.length ? `<div class="card"><h2>願いの記録 <span class="hint">かなった ${n('done')}・途中 ${n('half')}・手放した ${n('let')}</span></h2><ul class="hist">${ws.map(w => `<li><span class="chip ${w.st === 'done' ? 'ok' : w.st ? '' : 'accent'}">${w.st ? WISH_ST[w.st] : '満月を待つ'}</span><div class="t"><b>${esc(w.q || '（言葉にしない願い）')}</b><small>${w.d.replace(/-/g, '/')} の新月・${w.cards.map(id => D.CARDS[id].name).join('・')}</small></div>
        ${w.st ? `<select class="wish-st" data-wst="${w.id}" aria-label="この願いの答えを直す">${Object.entries(WISH_ST).map(([k, l]) => `<option value="${k}" ${w.st === k ? 'selected' : ''}>${l}</option>`).join('')}<option value="">まだ答えない</option></select>` : ''}
        ${w.st === 'done' ? `<button class="btn" type="button" data-ema="${w.id}">絵馬にする</button>` : ''}
        <button class="btn ghost" type="button" data-wdel="${w.id}" aria-label="この願いを消す">消す</button></li>`).join('')}</ul></div>`
      : `<div class="empty"><p>新月の日にタロットを開くと「新月の願い」が選べます。</p><a class="btn primary big" href="#tarot">タロットへ</a></div>`}`;
    $$('[data-wst]', sec).forEach(x => x.addEventListener('change', () => { const w = state.wishes.find(y => y.id === x.dataset.wst); w.st = x.value || null; if (!w.st) delete w.ans; save(); route(); toast('願いの答えを直しました'); }));
    $$('[data-wdel]', sec).forEach(x => x.addEventListener('click', () => { const i = state.wishes.findIndex(y => y.id === x.dataset.wdel), [w] = state.wishes.splice(i, 1); save(); route(); toastUndo('願いを1つ消しました', () => { state.wishes.splice(i, 0, w); save(); route(); }); }));
    $$('[data-ema]', sec).forEach(x => x.addEventListener('click', () => saveEma(state.wishes.find(y => y.id === x.dataset.ema))));
  }
  // 願いの絵馬（かなった願いを絵馬の形の画像に）
  async function saveEma(w) {
    const q = w.q || '（言葉にしない願い）', names = w.cards.map(id => D.CARDS[id].name).join('・');
    await fontsFor(q + names + '奉納願い成就新月満月の日付星詠みの館かなったにゃ' + w.d + (w.ans || ''));
    const W = 1080, H = 900, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
    ctx.fillStyle = '#0e1330'; ctx.fillRect(0, 0, W, H);
    const shape = () => { ctx.beginPath(); ctx.moveTo(140, 260); ctx.lineTo(W / 2, 60); ctx.lineTo(W - 140, 260); ctx.lineTo(W - 140, 840); ctx.lineTo(140, 840); ctx.closePath(); };
    const g = ctx.createLinearGradient(0, 60, 0, 840); g.addColorStop(0, '#e8c48a'); g.addColorStop(1, '#c99a5b');
    shape(); ctx.fillStyle = g; ctx.fill(); ctx.lineWidth = 10; ctx.strokeStyle = '#7a4a1e'; ctx.stroke();
    ctx.strokeStyle = '#b3361f'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(W / 2 - 40, 140); ctx.quadraticCurveTo(W / 2, 100, W / 2 + 40, 140); ctx.stroke();
    ctx.fillStyle = '#7a4a1e'; ctx.beginPath(); ctx.arc(W / 2, 150, 14, 0, 7); ctx.fill();
    ctx.textAlign = 'center'; ctx.fillStyle = '#7a1f10'; ctx.font = '900 64px "Zen Old Mincho",serif'; ctx.fillText('願い成就', W / 2, 300);
    ctx.fillStyle = '#2a2010';
    const wrapLines = () => { const out = []; let cur = ''; for (const ch of q) { if (ctx.measureText(cur + ch).width > W - 360) { out.push(cur); cur = ch; } else cur += ch; } if (cur) out.push(cur); return out; };
    let fs = 44, lines = [], maxL = 4;
    for (fs of [44, 38, 32, 28, 24]) { ctx.font = `700 ${fs}px "Zen Old Mincho",serif`; lines = wrapLines(); maxL = Math.floor(270 / (fs * 1.4)); if (lines.length <= maxL) break; }
    if (lines.length > maxL) { lines = lines.slice(0, maxL); lines[maxL - 1] = lines[maxL - 1].slice(0, -1) + '…'; }
    let y = 380 + fs; lines.forEach(l => { ctx.fillText(l, W / 2, y); y += fs * 1.4; });
    ctx.font = '28px "Zen Old Mincho",serif'; ctx.fillText(`新月 ${w.d.replace(/-/g, '/')}　→　満月 ${(w.ans || ymd(now())).replace(/-/g, '/')}`, W / 2, 700);
    ctx.fillText(names, W / 2, 750); ctx.fillStyle = '#7a1f10'; ctx.font = '700 30px "Zen Old Mincho",serif'; ctx.fillText('星詠みの館', W / 2, 805);
    downloadCanvas(cv, `願いの絵馬_${w.d}.png`);
  }

  /* ---------- ふり返りカード ---------- */
  let reviewSpan = 'month';
  function reviewData(p, span) {
    const t = now(), pm = t.m === 1 ? { y: t.y - 1, m: 12 } : { y: t.y, m: t.m - 1 }, mm = x => String(x).padStart(2, '0');
    const [from, to, label] = span === 'month' ? [`${t.y}-${mm(t.m)}-01`, ymd(t), `${t.y}年${t.m}月`] : span === 'prev' ? [`${pm.y}-${mm(pm.m)}-01`, `${pm.y}-${mm(pm.m)}-31`, `${pm.y}年${pm.m}月`] : span === 'lastyear' ? [`${t.y - 1}-01-01`, `${t.y - 1}-12-31`, `${t.y - 1}年`] : [`${t.y}-01-01`, ymd(t), `${t.y}年`];
    const inSpan = k => k >= from && k <= to;
    const stamps = (state.stamps[p.id] || []).filter(inSpan).sort(), days = new Set([...stamps, ...(state.rests[p.id] || []).filter(inSpan)]);
    let best = 0, run = 0, prev = null; [...days].sort().forEach(k => { run = prev && ymd(addDays(parseYmd(prev), 1)) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; });
    const cnt = {}; stamps.forEach(k => { const d = parseYmd(k), dc = F.dailyCard(p.id, d.y, d.m, d.d); cnt[dc.id] = (cnt[dc.id] || 0) + 1; });
    const fromMs = new Date(from + 'T00:00:00').getTime(), toMs = new Date(to + 'T23:59:59').getTime(), inMs = h => h.at >= fromMs && h.at <= toMs;
    state.history.filter(h => h.type === 'tarot' && inMs(h)).forEach(h => h.data.picks.forEach(o => { cnt[o.id] = (cnt[o.id] || 0) + 1; }));
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    const dia = Object.entries(state.diary[p.id] || {}).filter(([k, d]) => inSpan(k) && d.r), hit = dia.filter(([, d]) => d.r === 'hit').length;
    const kinds = {}; state.history.filter(inMs).forEach(h => { kinds[h.type] = (kinds[h.type] || 0) + 1; });
    const wishes = state.wishes.filter(w => inSpan(w.d));
    const iv = Object.entries(intuOf(p.id).log).filter(([k]) => inSpan(k)), errDays = Object.entries(state.errand).filter(([k, e]) => inSpan(k) && e && e.secret !== undefined).length;
    return { label, errDays, intuN: iv.length, intuHit: iv.filter(([, v]) => v && (v === true || v.hit)).length, stamps: stamps.length, best, top, dia: dia.length, rate: dia.length ? Math.round(hit / dia.length * 100) : null, kinds, wishes: wishes.length, wishDone: wishes.filter(w => w.st === 'done').length, title: zukanTitle(Object.keys(state.met).length), met: Object.keys(state.met).length };
  }
  function viewReview(sec, arg) {
    if (!me()) return needProfile(sec, 'ふり返りカード');
    if (['month', 'prev', 'year', 'lastyear'].includes(arg)) reviewSpan = arg;
    const p = me(), r = reviewData(p, reviewSpan), tc = r.top ? D.CARDS[+r.top[0]] : null;
    const KN = { tarot: 'タロット', palm: '手相', aisho: '相性', keiba: '3連単', kuji: 'おみくじ' };
    sec.innerHTML = `<div class="page-h"><h1>ふり返りカード</h1><p>来館スタンプ・出会ったカード・日記・願いごとを、1枚にまとめます。</p></div>
      <div class="seg" id="rvSpan" style="margin-bottom:var(--s4);flex-wrap:wrap">${[['month', '今月'], ['prev', '先月'], ['year', '今年'], ['lastyear', '去年']].map(([k, l]) => `<button type="button" data-span="${k}" aria-pressed="${reviewSpan === k}">${l}</button>`).join('')}</div>
      <div class="card gold review"><h2>${r.label}のふり返り <span class="hint">この端末の記録・称号「${r.title}」</span></h2>
        <div class="rv-grid">
          <div><span>来館スタンプ</span><b class="num">${r.stamps}<small>日</small></b></div>
          <div><span>最長の連続</span><b class="num">${r.best}<small>日</small></b></div>
          <div><span>日記の「当たった」</span><b class="num">${r.rate === null ? '―' : r.rate + '<small>%</small>'}</b><small class="sub">${r.dia}日つけた</small></div>
          <div><span>かなった願い</span><b class="num">${r.wishDone}<small>／${r.wishes}</small></b></div>
          <div><span>出会ったカード（図鑑）</span><b class="num">${r.met}<small>／78</small></b></div>
          <div><span>直感だめし</span><b class="num">${r.intuHit}<small>／${r.intuN}回</small></b><small class="sub">今日のカードを当てた回数</small></div>
          <div><span>おつかい達成</span><b class="num">${r.errDays}<small>日</small></b><small class="sub">3つそろえた日</small></div>
          <div><span>占った回数</span><b class="num">${Object.values(r.kinds).reduce((a, b) => a + b, 0)}<small>回</small></b><small class="sub">${Object.entries(r.kinds).map(([k, v]) => `${KN[k] || k}${v}`).join('・') || 'まだなし'}</small></div>
        </div>
        ${tc ? `<div class="rv-card">${cardHTML(tc.id, { attrs: 'style="--cw:96px" data-rv-card'})}<p style="margin:0">いちばん出会ったカードは<b>「${esc(tc.name)}」</b>（${r.top[1]}回）。<br>${tc.up}が、${r.label}のあなたのテーマだったにゃ。</p></div>` : '<p class="sub">まだカードとの出会いがありません。ホームで今日のカードをめくってみて。</p>'}
      </div>
      <div class="row end"><button class="btn primary" id="rvSave" type="button"><svg aria-hidden="true"><use href="#i-save"/></svg>ふり返りカードを画像で保存</button></div>`;
    $$('[data-span]', sec).forEach(b => b.addEventListener('click', () => { reviewSpan = b.dataset.span; if (location.hash !== '#review') location.hash = '#review'; else route(); }));
    const rc = $('[data-rv-card]', sec); if (rc) rc.addEventListener('click', () => openCard(tc.id, false));
    $('#rvSave', sec).addEventListener('click', async () => {
      await fontsFor(r.label + (p.mei || p.sei) + r.title + (tc ? tc.name + tc.up : '') + 'おつかい達成直感だめしのさんふり返りカード来館スタンプ最長の連続日記の当たったかなった願い出会ったカード占った回数日回％／星詠みの館いちばん出会ったカード称号「」');
      const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
      frameCanvas(ctx, W, H); ctx.textAlign = 'center';
      ctx.fillStyle = '#f2cf7a'; ctx.font = '900 58px "Zen Old Mincho",serif'; ctx.fillText(`${r.label}のふり返りカード`, W / 2, 130);
      ctx.fillStyle = '#f3eedf'; ctx.font = '700 34px "BIZ UDPGothic",sans-serif'; ctx.fillText(`称号「${r.title}」`, W / 2, 190);
      const cells = [['直感だめし', `${r.intuHit}／${r.intuN}`], ['来館スタンプ', r.stamps + '日'], ['最長の連続', r.best + '日'], ['日記の当たった', r.rate === null ? '―' : r.rate + '%'], ['かなった願い', `${r.wishDone}／${r.wishes}`], ['出会ったカード', r.met + '／78'], ['占った回数', Object.values(r.kinds).reduce((a, b) => a + b, 0) + '回']];
      cells.push(['おつかい達成', r.errDays + '日']);
      cells.forEach(([l, v], i) => { const x = 150 + (i % 4) * 260, y = 300 + Math.floor(i / 4) * 210; ctx.strokeStyle = '#e6bc55'; ctx.lineWidth = 2; ctx.strokeRect(x - 120, y - 20, 240, 170);
        ctx.fillStyle = '#c3bfd6'; ctx.font = '700 24px "BIZ UDPGothic",sans-serif'; ctx.fillText(l, x, y + 30); ctx.fillStyle = '#f2cf7a'; ctx.font = '900 52px "Zen Old Mincho",serif'; ctx.fillText(v, x, y + 110); });
      if (tc) { const cw = 240, chh = 360, cx = 150, cy = 760; await drawCardCv(ctx, tc, false, cx, cy, cw, chh);
        ctx.textAlign = 'left'; ctx.fillStyle = '#f3eedf'; ctx.font = '700 34px "BIZ UDPGothic",sans-serif'; ctx.fillText('いちばん出会ったカード', 450, 850);
        ctx.fillStyle = '#f2cf7a'; ctx.font = '900 52px "Zen Old Mincho",serif'; ctx.fillText(tc.name, 450, 930); ctx.fillStyle = '#f3eedf'; ctx.font = '30px "BIZ UDPGothic",sans-serif'; ctx.fillText(`${r.top[1]}回・${tc.up}`, 450, 990); }
      ctx.textAlign = 'center'; ctx.fillStyle = '#9592b3'; ctx.font = '24px "BIZ UDPGothic",sans-serif'; ctx.fillText('占いは楽しむためのもの　｜　星詠みの館', W / 2, 1290);
      downloadCanvas(cv, `星詠み_ふり返り_${r.label}.png`);
    });
  }

  /* ---------- 来館スタンプと運勢カレンダー ---------- */
  const addDays = (t, n) => { const x = new Date(t.y, t.m - 1, t.d + n); return { y: x.getFullYear(), m: x.getMonth() + 1, d: x.getDate() }; };
  function stamp(pid, d) {
    const a = state.stamps[pid] = state.stamps[pid] || [];
    if (a.includes(d)) return;
    const t = parseYmd(d), y1 = ymd(addDays(t, -1)), y2 = ymd(addDays(t, -2)), rests = state.rests[pid] = state.rests[pid] || [];
    let before = streakAt(pid, y1);
    if (!a.includes(y1) && !rests.includes(y1) && (a.includes(y2) || rests.includes(y2)) && (state.tickets[pid] || 0) > 0) {
      before = streakAt(pid, y2); state.tickets[pid]--; rests.push(y1); setTimeout(() => toast('お休み券を1枚使って、連続をつなげたにゃ'), 1800);
    }
    a.push(d); if (a.length > 400) a.splice(0, a.length - 400);
    const run = streakAt(pid, d);
    if (Math.floor(run / 7) > Math.floor(before / 7) && (state.tickets[pid] || 0) < 3) { state.tickets[pid] = (state.tickets[pid] || 0) + 1; setTimeout(() => { sfx('fanfare'); toast(`${run}日連続！ お休み券を1枚もらったにゃ（1日休んでも連続が切れない）`); }, 2600); }
  }
  function streakAt(pid, key) {
    const a = new Set([...(state.stamps[pid] || []), ...(state.rests[pid] || [])]); let n = 0, t = parseYmd(key);
    while (a.has(ymd(t))) { n++; t = addDays(t, -1); }
    return n;
  }
  function streakInfo(pid) {
    const t = now(), a = state.stamps[pid] || [], r = state.rests[pid] || [], has = k => a.includes(k) || r.includes(k);
    if (a.includes(ymd(t))) return { n: streakAt(pid, ymd(t)) };
    const y1 = ymd(addDays(t, -1)), y2 = ymd(addDays(t, -2));
    if (has(y1)) return { n: streakAt(pid, y1), pending: true };
    if (has(y2) && (state.tickets[pid] || 0) > 0) return { n: streakAt(pid, y2) + 1, ticket: true };
    return { n: 0 };
  }
  function streak(pid) { return streakInfo(pid).n; }
  const STAMP = n => n >= 14 ? ['✺', '太陽'] : n >= 7 ? ['❖', '宝石'] : n >= 3 ? ['✿', '花'] : ['★', '星'];
  /* ---------- ひとこと日記 ---------- */
  function diaryHTML(p) {
    const k = ymd(now()), d = ((state.diary[p.id] || {})[k]) || {};
    return `<div class="diary" id="diaryBox"><div class="lbl">今日のカード、当たった？</div>
      <div class="seg" role="group" aria-label="今日のカードの当たり外れ">${[['hit', '当たった'], ['soso', 'ふつう'], ['miss', '外れた']].map(([v, l]) => `<button type="button" data-diary="${v}" aria-pressed="${d.r === v}">${l}</button>`).join('')}</div>
      <label class="sr" for="diaryMemo">ひとことメモ</label><input id="diaryMemo" maxlength="40" placeholder="ひとことメモ（40字まで・夜に書いても）" value="${esc(d.memo || '')}"></div>`;
  }
  function bindDiary(p) {
    const box = $('#diaryBox'); if (!box) return;
    const put = (patch) => { const t = now(), k = ymd(t), all = state.diary[p.id] = state.diary[p.id] || {}; all[k] = { ...(all[k] || {}), ...patch, ts: dayScore(p, t).ts }; save(); };
    $$('[data-diary]', box).forEach(b => b.addEventListener('click', () => {
      const k = ymd(now()), cur = ((state.diary[p.id] || {})[k] || {}).r;
      if (cur === b.dataset.diary) { put({ r: null }); b.setAttribute('aria-pressed', 'false'); toast('日記の当たり外れを消しました'); return; }
      $$('[data-diary]', box).forEach(x => x.setAttribute('aria-pressed', x === b)); put({ r: b.dataset.diary }); errand('diary'); toast('日記に書きました（もう一度押すと消えます）');
    }));
    $('#diaryMemo', box).addEventListener('change', e => { put({ memo: e.target.value.trim() }); toast('メモを保存しました'); });
  }
  const dayScore = (p, t) => { const dc = F.dailyCard(p.id, t.y, t.m, t.d), c = D.CARDS[dc.id]; return F.totalScore(p, t, { suit: c.suit, major: c.major, yes: c.yes, rev: dc.rev }); };
  let calYM = null;
  function calendarHTML(p) {
    const t = now(); if (!calYM) calYM = { y: t.y, m: t.m };
    const { y, m } = calYM, first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
    const dia = state.diary[p.id] || {}, rests = new Set(state.rests[p.id] || []), tk = state.tickets[p.id] || 0;
    const mi = (y - t.y) * 12 + (m - t.m);
    const sinfo = streakInfo(p.id);
    const st = new Set(state.stamps[p.id] || []), run = sinfo.n, monthN = [...st].filter(d => d.startsWith(`${y}-${String(m).padStart(2, '0')}`)).length;
    const cells = [];
    for (let i = 0; i < first; i++) cells.push('<span class="cal-d empty" aria-hidden="true"></span>');
    const mscore = Array.from({ length: days }, (_, i) => dayScore(p, { y, m, d: i + 1 }).scores[0]);
    const sorted = [...mscore].sort((a, b) => a - b), q = k => sorted[Math.min(days - 1, Math.floor(days * k))];
    const cut = [q(.2), q(.4), q(.6), q(.8)];
    for (let d = 1; d <= days; d++) {
      const day = { y, m, d }, sc = mscore[d - 1], lv = 1 + cut.filter(c => sc >= c).length, key = ymd(day);
      const md = moonDay(day), di = dia[key], rest = rests.has(key), shape = st.has(key) ? STAMP(streakAt(p.id, key)) : null;
      cells.push(`<button type="button" class="cal-d lv${lv} ${key === ymd(t) ? 'today' : ''}" data-day="${key}" aria-label="${m}月${d}日 運勢${sc}点${shape ? '・来館スタンプ（' + shape[1] + '）' : ''}${rest ? '・お休み券' : ''}${koyomiDay(day) ? '・' + koyomiDay(day).name : ''}${md ? (md === 'new' ? '・新月' : '・満月') : ''}${di ? '・日記あり' : ''}"><span class="dn num">${d}</span><span class="ds num">${sc}</span>${shape ? `<span class="stamp" aria-hidden="true">${shape[0]}</span>` : rest ? '<span class="stamp rest" aria-hidden="true">休</span>' : ''}${md ? `<span class="moon-mk" aria-hidden="true">${md === 'new' ? '●' : '○'}</span>` : koyomiDay(day) ? '<span class="moon-mk" aria-hidden="true">✦</span>' : ''}${di ? '<span class="dia-mk" aria-hidden="true"></span>' : ''}</button>`);
    }
    return `<div class="card" id="calBox"><h2>運勢カレンダー <span class="hint">金色が明るい日ほど、その月の中で運気が強い</span></h2>
      <div class="cal-head"><button class="btn" type="button" data-cal="-1" aria-label="前の月" ${mi <= -12 ? 'disabled' : ''}>‹</button><b class="num">${y}年${m}月</b><button class="btn" type="button" data-cal="1" aria-label="次の月" ${mi >= 12 ? 'disabled' : ''}>›</button>
        <span class="streak"><b class="num">${run}</b>日連続の来館<small>${sinfo.ticket ? '（今日めくるとお休み券でつながる）' : sinfo.pending ? '（今日めくると続く）' : ''}・今月 ${monthN}個・お休み券 ${tk}枚</small></span></div>
      <div class="cal" role="group" aria-label="${y}年${m}月の運勢">${'日月火水木金土'.split('').map(w => `<span class="cal-w">${w}</span>`).join('')}${cells.join('')}</div>
      <p class="sub" style="font-size:var(--fs-sm);margin:var(--s2) 0 0">今日のカードをめくるとスタンプ。連続3日で✿、7日で❖、14日で✺に育ち、7日ごとにお休み券（1日休んでも連続が続く）がもらえます。●新月　○満月　✦暦の日　・日記あり</p>
      ${hitTs(p)}
      <div id="calPick" aria-live="polite"></div></div>`;
  }
  function hitTs(p) {
    const all = Object.values(state.diary[p.id] || {}).filter(d => d.r);
    if (all.length < 5) return `<p class="sub" style="font-size:var(--fs-sm);margin:var(--s1) 0 0">今日のカードの「当たった・外れた」を5日つけると、当たりやすい星をルナが教えます（いま${all.length}日）。</p>`;
    const cnt = {}; all.forEach(d => { if (d.r === 'hit') cnt[d.ts] = (cnt[d.ts] || 0) + 1; });
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0], rate = Math.round(all.filter(d => d.r === 'hit').length / all.length * 100);
    return `<div class="note info" style="margin:var(--s3) 0 0"><b>ルナの発見</b><span>日記${all.length}日のうち「当たった」は${rate}%。${top ? `いちばん当たったのは星が<b>「${top[0]}」</b>の日（${top[1]}回）にゃ。` : 'まだ「当たった」日がないにゃ。'}</span></div>`;
  }
  function bindCalendar(p) {
    const box = $('#calBox'); if (!box) return;
    $$('[data-cal]', box).forEach(b => b.addEventListener('click', () => {
      if (b.disabled) return;
      let { y, m } = calYM; m += +b.dataset.cal; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } calYM = { y, m };
      box.outerHTML = calendarHTML(p); bindCalendar(p);
    }));
    $$('[data-day]', box).forEach(b => b.addEventListener('click', () => {
      $$('[data-day]', box).forEach(x => x.removeAttribute('aria-pressed')); b.setAttribute('aria-pressed', 'true');
      const day = parseYmd(b.dataset.day), sc = dayScore(p, day), li = D.ELEM_INFO[sc.luckyElem];
      const di = (state.diary[p.id] || {})[b.dataset.day], md = moonDay(day);
      $('#calPick', box).innerHTML = `<div class="cal-pick"><h3 style="margin:0">${jpDate(day)} <span class="num" style="color:var(--accent-text)">${sc.scores[0]}点</span> <span class="stars">${starsOf(sc.scores[0])}</span></h3>
        ${md ? `<p style="margin:4px 0 0">${md === 'new' ? '● 新月の日。タロット「新月の願い」が引けます。' : '○ 満月の日。タロット「満月の手放し」が引けます。'}</p>` : ''}
        ${di ? `<p style="margin:4px 0 0">日記：<b>${{ hit: '当たった', soso: 'ふつう', miss: '外れた' }[di.r] || '―'}</b>${di.memo ? '「' + esc(di.memo) + '」' : ''}</p>` : ''}
        <p style="margin:4px 0 0">星は「${sc.ts}」。${D.TSUHEN_TEXT[sc.ts]}</p>
        <p class="sub" style="margin:4px 0 0;font-size:var(--fs-sm)">ラッキーカラー ${li.color}・ナンバー ${sc.pd}・方位 ${sc.dir || '自宅で静かに'}</p></div>`;
    }));
  }

  /* ---------- 今日の運勢のシェア画像 ---------- */
  async function shareToday(p) {
    const ans = await askChoice('今日の運勢を画像で保存', '画像に名前を入れますか？ 人に見せるなら「名前なし」がおすすめです。', [['cancel', 'やめる'], ['name', '名前を入れる'], ['none', '名前なしで保存', 'primary']]);
    if (!ans || ans === 'cancel') return;
    const withName = ans === 'name';
    const t = now(), dc = F.dailyCard(p.id, t.y, t.m, t.d), c = D.CARDS[dc.id], sc = dayScore(p, t), li = D.ELEM_INFO[sc.luckyElem];
    const opened = state.daily[p.id] === ymd(t);
    await fontsFor(jpDate(t) + fullName(p) + c.name + li.color + li.item + sc.hour + (sc.dir || '') + '星詠みの館今日の運勢恋愛運仕事運金運健康運対人運今日のラッキーナンバー方位自宅占いは楽しむためのもの秘密（逆）さん　｜');
    const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
    frameCanvas(ctx, W, H); ctx.textAlign = 'center';
    ctx.fillStyle = '#f2cf7a'; ctx.font = '900 60px "Zen Old Mincho",serif'; ctx.fillText('星詠みの館　今日の運勢', W / 2, 120);
    ctx.fillStyle = '#f3eedf'; ctx.font = '700 34px "BIZ UDPGothic",sans-serif'; ctx.fillText(jpDate(t) + (withName ? `　${fullName(p)} さん` : ''), W / 2, 180);
    ctx.fillStyle = '#f2cf7a'; ctx.font = '900 200px "Zen Old Mincho",serif'; ctx.fillText(String(sc.scores[0]), W / 2 - 170, 420);
    ctx.font = '700 48px "BIZ UDPGothic",sans-serif'; ctx.fillText('点', W / 2 - 20, 420);
    ctx.fillStyle = '#ecc565'; ctx.font = '44px serif'; ctx.fillText(starsOf(sc.scores[0]), W / 2 - 130, 490);
    const cw = 260, chh = 390, cx = W / 2 + 90, cy = 230;
    if (opened) {
      const im = await loadImg(c.art || c.img);
      ctx.save(); ctx.translate(cx + cw / 2, cy + chh / 2); if (dc.rev) ctx.rotate(Math.PI); ctx.fillStyle = '#121838'; ctx.fillRect(-cw / 2, -chh / 2, cw, chh);
      if (im) { if (c.major || c.art) ctx.drawImage(im, -cw / 2, -chh / 2, cw, chh); else ctx.drawImage(im, -cw * .4, -cw * .4, cw * .8, cw * .8); }
      ctx.restore(); ctx.strokeStyle = '#e6bc55'; ctx.lineWidth = 4; ctx.strokeRect(cx, cy, cw, chh);
      ctx.fillStyle = '#f3eedf'; ctx.font = '700 30px "BIZ UDPGothic",sans-serif'; ctx.fillText(c.name + (dc.rev ? '（逆）' : ''), cx + cw / 2, cy + chh + 46);
    } else { const back = await loadImg('img/card-back.jpg'); if (back) ctx.drawImage(back, cx, cy, cw, chh); ctx.fillStyle = '#f3eedf'; ctx.font = '700 28px "BIZ UDPGothic",sans-serif'; ctx.fillText('今日のカードは秘密', cx + cw / 2, cy + chh + 46); }
    ctx.textAlign = 'left'; const labels = ['恋愛運', '仕事運', '金運', '健康運', '対人運'];
    labels.forEach((l, i) => { const y = 740 + i * 62; ctx.fillStyle = '#f3eedf'; ctx.font = '700 32px "BIZ UDPGothic",sans-serif'; ctx.fillText(l, 110, y);
      ctx.fillStyle = '#2e3870'; ctx.fillRect(280, y - 26, 560, 24); ctx.fillStyle = '#e6bc55'; ctx.fillRect(280, y - 26, 560 * sc.scores[i + 1] / 100, 24);
      ctx.fillStyle = '#f3eedf'; ctx.fillText(String(sc.scores[i + 1]), 870, y); });
    ctx.fillStyle = '#f2cf7a'; ctx.font = '900 40px "Zen Old Mincho",serif'; ctx.fillText('今日のラッキー', 110, 1100);
    ctx.fillStyle = li.colorCode; ctx.beginPath(); ctx.arc(130, 1160, 22, 0, 7); ctx.fill();
    ctx.fillStyle = '#f3eedf'; ctx.font = '700 32px "BIZ UDPGothic",sans-serif';
    ctx.fillText(`${li.color}　ナンバー ${sc.pd}　方位 ${sc.dir || '自宅'}`, 170, 1172);
    ctx.fillText(`${li.item}　${sc.hour}`, 110, 1228);
    ctx.textAlign = 'center'; ctx.fillStyle = '#9592b3'; ctx.font = '24px "BIZ UDPGothic",sans-serif'; ctx.fillText('占いは楽しむためのもの　｜　星詠みの館', W / 2, 1300);
    downloadCanvas(cv, `星詠み_今日の運勢_${ymd(t)}.png`);
  }

  /* =========================================================
     カード図鑑
     ========================================================= */
  let zukanTab = 'all';
  const TITLES = [[0, '見習い星詠み'], [10, '星の旅人'], [30, '月の読み手'], [50, '星詠みの賢者'], [78, '館の主']];
  const zukanTitle = n => TITLES.filter(x => n >= x[0]).pop()[1];
  const BACKS = [[0, '藍'], [10, '紅'], [20, '翠'], [30, '白銀'], [40, '古金'], [60, '夜桜']];
  let giftBack = null; // 相性リンクで贈られた柄（この回のあいだだけ）
  const curBack = () => giftBack ?? (state.back || 0);
  const applyBack = () => { document.documentElement.dataset.back = curBack(); };
  applyBack();
  function viewZukan(sec) {
    errand('zukan');
    const metN = Object.keys(state.met).length;
    const groups = [['all', 'すべて', () => true], ['major', '大アルカナ', c => c.major], ...Object.entries(D.SUITS).map(([k, v]) => [k, v.name, c => c.suit === k])];
    const done = groups.slice(1).filter(([, , f]) => D.CARDS.filter(f).every(c => state.met[c.id])).map(g => g[1]);
    const f = (groups.find(g => g[0] === zukanTab) || groups[0])[2];
    const list = D.CARDS.filter(f);
    const fresh = done.filter(d => !state.zukanDone.includes(d));
    if (fresh.length) { state.zukanDone.push(...fresh); save(); setTimeout(() => { sfx('fanfare'); toast(`${fresh.join('・')}をコンプリート！ ルナから拍手にゃ`); }, 300); }
    const line = fresh.length ? `すごいにゃ！ <b>${fresh.join('・')}</b>をぜんぶ集めたにゃ。カードたちがあなたを認めたしるしにゃ。` : metN >= 78 ? '78枚ぜんぶに出会ったにゃ！ あなたはもう立派な星詠みにゃ。' : metN >= 40 ? `あと${78 - metN}枚。カードたちがあなたを待ってるにゃ。` : metN ? `出会ったカードは${metN}枚。毎日のカードとタロットで、少しずつ集まるにゃ。` : 'まだ1枚も出会っていないにゃ。ホームで今日のカードをめくってみて。';
    sec.innerHTML = `<div class="page-h"><h1>カード図鑑</h1><p>タロット・今日のカード・相性・3連単で出会ったカードが集まります。</p></div>
      ${teller(line)}
      <div class="card"><h2>出会ったカード <span class="num" style="color:var(--accent-text)">${metN}</span><span class="hint">／78枚</span></h2>
        <p style="margin:0 0 var(--s2)">称号 <b class="big-label" style="font-size:var(--fs-h2)">${zukanTitle(metN)}</b>${TITLES.find(x => x[0] > metN) ? `<small class="sub">　あと${TITLES.find(x => x[0] > metN)[0] - metN}枚で「${TITLES.find(x => x[0] > metN)[1]}」</small>` : ''}</p>
        <div class="bar-row" style="grid-template-columns:1fr 60px"><span class="track"><span class="fill" data-w="${Math.round(metN / 78 * 100)}"></span></span><span class="v num">${Math.round(metN / 78 * 100)}%</span></div>
        <p style="margin:var(--s2) 0 0">${done.length ? `コンプリート：${done.map(d => `<span class="chip accent">✓ ${d}</span>`).join(' ')}` : '<span class="sub">大アルカナ22枚か、どれか1つのスートを集めると「コンプリート」の印がつきます。</span>'}</p>
        <div class="seg" id="zTab" style="margin-top:var(--s4);flex-wrap:wrap">${groups.map(([k, n, ff]) => `<button type="button" data-z="${k}" aria-pressed="${k === zukanTab}">${n} <small class="num">${D.CARDS.filter(ff).filter(c => state.met[c.id]).length}/${D.CARDS.filter(ff).length}</small></button>`).join('')}</div>
        <div class="zukan">${list.map(c => state.met[c.id] ? `<div class="zk">${cardHTML(c.id, { attrs: `data-z-open="${c.id}" style="--cw:100%"` })}<small>${esc(c.name)}<br><span class="sub num">${state.met[c.id]}回</span></small></div>` : `<div class="zk unmet">${cardHTML(c.id, { flipped: false, attrs: 'disabled aria-label="まだ出会っていないカード" style="--cw:100%"' })}<small class="sub">？？？</small></div>`).join('')}</div>
      </div>
      <div class="card"><h2>カードの裏の柄 <span class="hint">集めた枚数で増える</span></h2>
        <div class="backs">${BACKS.map(([n, l], i) => `<button type="button" class="back-pick" data-back="${i}" aria-pressed="${(state.back || 0) === i}" ${metN < n ? 'disabled' : ''}><span class="bk" data-bk="${i}"></span><span>${l}</span><small class="sub">${metN < n ? `🔒 ${n}枚で` : (state.back || 0) === i ? '使用中' : '選べる'}</small></button>`).join('')}</div></div>
      <div class="row end">${metN >= 78 ? '<a class="btn" href="#tarot">タロットを引く</a><a class="btn primary" href="#review">1年のふり返りカードを作る</a>' : '<a class="btn" href="#home">ホームで今日のカードをめくる</a><a class="btn primary" href="#tarot">タロットを引いて集める</a>'}</div>`;
    animateBars(sec);
    $$('[data-back]', sec).forEach(b => b.addEventListener('click', () => {
      state.back = +b.dataset.back; giftBack = null; save(); applyBack();
      $$('[data-back]', sec).forEach(x => { if (x.disabled) return; const on = x === b; x.setAttribute('aria-pressed', on); $('small', x).textContent = on ? '使用中' : '選べる'; });
      toast(`カードの裏を「${BACKS[state.back][1]}」にしました`);
    }));
    $$('[data-z]', sec).forEach(b => b.addEventListener('click', () => { zukanTab = b.dataset.z; route(); }));
    $$('[data-z-open]', sec).forEach(b => b.addEventListener('click', () => openCard(+b.dataset.zOpen, false)));
  }

  /* =========================================================
     ルナの今週の手紙
     ========================================================= */
  function viewLetter(sec) {
    if (!me()) return needProfile(sec, '今週の手紙');
    errand('letter');
    const p = me(), t0 = new Date(), days = [];
    for (let i = 0; i < 7; i++) { const d = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + i), t = { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }; days.push({ t, sc: dayScore(p, t) }); }
    const best = days.reduce((a, b) => b.sc.scores[0] > a.sc.scores[0] ? b : a), low = days.reduce((a, b) => b.sc.scores[0] < a.sc.scores[0] ? b : a);
    const area = ['恋愛', '仕事', '金運', '健康', '対人'], sums = area.map((_, i) => days.reduce((s, d) => s + d.sc.scores[i + 1], 0));
    const topArea = area[sums.indexOf(Math.max(...sums))], li = D.ELEM_INFO[best.sc.luckyElem];
    const wd = t => `${t.m}/${t.d}（${WEEK[new Date(t.y, t.m - 1, t.d).getDay()]}）`;
    const avg = Math.round(days.reduce((s, d) => s + d.sc.scores[0], 0) / 7);
    const W = 640, H = 220, xs = i => 46 + i * (W - 92) / 6, ys = v => H - 16 - (v - 30) / 70 * (H - 70);
    const chart = `<svg viewBox="0 0 ${W} ${H}" class="week-chart" role="img" aria-label="7日間の運勢の折れ線"><polyline points="${days.map((d, i) => `${xs(i)},${ys(d.sc.scores[0])}`).join(' ')}" style="fill:none;stroke:var(--accent);stroke-width:3"/>
      ${days.map((d, i) => `<circle cx="${xs(i)}" cy="${ys(d.sc.scores[0])}" r="${d === best ? 9 : 6}" style="fill:${d === best ? 'var(--accent)' : 'var(--card)'};stroke:var(--accent);stroke-width:2"/><text x="${xs(i)}" y="${ys(d.sc.scores[0]) - 18}" text-anchor="middle" font-size="28" font-weight="700" style="fill:var(--ink)">${d.sc.scores[0]}</text>`).join('')}</svg>`;
    const name = esc(p.mei || p.sei);
    const body = [`${name}さんへ`,
      `これから7日間の星を読んだにゃ。平均は<b>${avg}点</b>、${avg >= 75 ? 'ぐんぐん追い風の吹く一週間' : avg >= 62 ? 'おだやかに積み上げられる一週間' : '足もとを固めると後で花開く一週間'}になりそうにゃ。`,
      `いちばんの<b>開運日は${wd(best.t)}</b>。星は「${best.sc.ts}」で、${D.TSUHEN_TEXT[best.sc.ts]}大事な用事や、思い切った一歩はこの日に。`,
      `<b>${wd(low.t)}</b>はひと休みの日。${D.TSUHEN_TEXT[low.sc.ts]}予定を詰めすぎず、早めに寝るのがいちばんの開運にゃ。`,
      `今週いちばん伸びるのは<b>${topArea}運</b>。お守りカラーは<b>${li.color}</b>、持ち歩くなら<b>${li.item}</b>がおすすめ。${best.sc.dir ? `出かけるなら<b>${best.sc.dir}</b>の方へ。` : ''}`,
      'また来週も、星を読んで待ってるにゃ。'];
    sec.innerHTML = `<div class="page-h"><h1>ルナの今週の手紙</h1><p>${wd(days[0].t)}から7日間の運勢を、ルナが手紙にまとめました。毎日中身が少しずつ変わります。</p></div>
      <div class="letter"><img src="img/teller.jpg" alt="" class="letter-luna">${body.map((x, i) => `<p${i === 0 ? ' class="to"' : ''}>${x}</p>`).join('')}<p class="sign">星詠みの館　ルナより</p></div>
      <div class="card"><h2>7日間の運勢 <span class="hint">●が開運日</span></h2>${chart}
        <div class="week-list">${days.map(d => `<div class="${d === best ? 'best' : d === low ? 'low' : ''}"><b>${wd(d.t)}</b><span class="num">${d.sc.scores[0]}点</span><small>${d === best ? '開運日' : d === low ? 'ひと休み' : d.sc.ts}</small></div>`).join('')}</div></div>
      <div class="row end"><button class="btn" id="letterCopy" type="button">文章をコピー</button><button class="btn primary" id="letterSave" type="button"><svg aria-hidden="true"><use href="#i-save"/></svg>手紙を画像で保存</button></div>`;
    const plain = body.map(x => x.replace(/<[^>]+>/g, '')).join('\n') + '\n星詠みの館　ルナより';
    $('#letterCopy', sec).addEventListener('click', () => navigator.clipboard.writeText(plain).then(() => toast('コピーしました'), () => toast('コピーできませんでした')));
    $('#letterSave', sec).addEventListener('click', async () => {
      await fontsFor(body.join('').replace(/<[^>]+>/g, '') + 'ルナの今週の手紙星詠みの館　ルナより');
      const W2 = 1080, H2 = 1350, cv = document.createElement('canvas'); cv.width = W2; cv.height = H2; const ctx = cv.getContext('2d');
      ctx.fillStyle = '#f5efe0'; ctx.fillRect(0, 0, W2, H2); ctx.strokeStyle = '#b98a2a'; ctx.lineWidth = 6; ctx.strokeRect(30, 30, W2 - 60, H2 - 60);
      const luna = await loadImg('img/teller.jpg'); if (luna) { ctx.save(); ctx.beginPath(); ctx.arc(W2 - 170, 170, 90, 0, 7); ctx.clip(); ctx.drawImage(luna, W2 - 260, 80, 180, 180); ctx.restore(); }
      ctx.fillStyle = '#7a1f10'; ctx.font = '900 54px "Zen Old Mincho",serif'; ctx.fillText('ルナの今週の手紙', 90, 150);
      ctx.fillStyle = '#2a2010'; ctx.font = '30px "Zen Old Mincho",serif'; let y = 300;
      body.forEach(x => { y = wrapText(ctx, x.replace(/<[^>]+>/g, ''), 90, y, W2 - 180, 50) + 22; });
      ctx.textAlign = 'right'; ctx.font = '700 32px "Zen Old Mincho",serif'; ctx.fillText('星詠みの館　ルナより', W2 - 90, Math.min(H2 - 80, y + 40));
      downloadCanvas(cv, `ルナの手紙_${ymd(now())}.png`);
    });
  }

  /* =========================================================
     相性のおすそわけリンク
     ========================================================= */
  function pairLink(p, nick) {
    const b = p.birth, code = `${b.y}${String(b.m).padStart(2, '0')}${String(b.d).padStart(2, '0')}` + (nick ? '-' + encodeURIComponent(nick.slice(0, 10)).replace(/~/g, '%7E') : '') + (state.back ? '~' + state.back : '');
    return location.href.split('#')[0] + '#pair/' + code;
  }
  function viewPair(sec, arg) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:-([^~]+))?(?:~(\d))?$/.exec(arg || '');
    const gift = m && m[5] && BACKS[+m[5]] ? +m[5] : 0;
    if (gift) { giftBack = gift; applyBack(); }
    let nick = ''; try { nick = m && m[4] ? decodeURIComponent(m[4]).slice(0, 10) : ''; } catch (e) { nick = ''; }
    const okDate = m && (() => { const y = +m[1], mo = +m[2], d = +m[3], x = new Date(y, mo - 1, d); return x.getFullYear() === y && x.getMonth() === mo - 1 && x.getDate() === d && y >= 1900 && `${m[1]}-${m[2]}-${m[3]}` <= ymd(now()); })();
    if (!okDate) { sec.innerHTML = `<div class="page-h"><h1>相性リンク</h1></div><div class="empty"><p>⚠ リンクが途中で切れているようです。送ってくれた人に、もう一度リンクをもらってください。</p><a class="btn primary big" href="#home">ホームへ</a></div>`; return; }
    const from = { id: 'pairA:' + arg, sei: '', mei: nick || 'あの人', birth: { y: +m[1], m: +m[2], d: +m[3], h: null, mi: 0 } };
    const who = nick ? `${esc(nick)}さん` : 'だれか';
    const mine = me();
    sec.innerHTML = `<div class="page-h"><h1>${who}から相性占いが届きました</h1><p>あなたの生年月日を入れると、ふたりの相性を4つの占術で読みます。</p></div>
      ${teller(`${who}が、あなたとの相性を知りたがってるにゃ。生年月日だけで占えるにゃ。${gift ? `カードの裏は、${who}が集めて選んだ柄<b>「${BACKS[gift][1]}」</b>にゃ。` : ''}`)}
      <div class="pair-deck">${cardHTML(0, { flipped: false, attrs: 'id="pairCard" style="--cw:120px" tabindex="-1" aria-label="ふたりのカード（まだ裏向き）"' }).replace('<button', '<span').replace(/<\/button>$/, '</span>')}<p class="sub" style="margin:0">ふたりのカードは、相性を見るとめくれます${gift ? `<br>裏の柄は${who}から贈られた「${BACKS[gift][1]}」` : ''}</p></div>
      <form class="card" id="pairForm" novalidate>
        <div class="field" id="f-pb" style="max-width:320px"><label for="pairBirth">あなたの生年月日</label><input id="pairBirth" type="date" min="1900-01-01" max="${ymd(now())}" value="${mine ? ymd(mine.birth) : ''}"></div>
        <p class="sub" style="font-size:var(--fs-sm);margin:0 0 var(--s3)">入れた生年月日は保存しません。リンクに入っているのは、送った人の生年月日${nick ? 'とニックネーム' : ''}だけです。</p>
        <div class="row end"><button class="btn primary big" type="submit">相性を見る</button></div></form>
      <div id="aishoRes"></div>`;
    $('#pairForm', sec).addEventListener('submit', e => {
      e.preventDefault(); const v = $('#pairBirth', sec).value, f = $('#f-pb', sec); f.classList.remove('err'); const om = $('.msg', f); if (om) om.remove();
      if (!v || v > ymd(now()) || v < '1900-01-01') { f.classList.add('err'); f.insertAdjacentHTML('beforeend', `<span class="msg" role="alert">⚠ ${v ? '1900年から今日までの日付を入れてください。' : '生年月日を入れてください。例：1990年5月1日'}</span>`); $('#pairBirth', sec).focus(); return; }
      const you = { id: 'pairB:' + v, sei: '', mei: 'あなた', birth: { ...parseYmd(v), h: null, mi: 0 } };
      const r0 = aishoCalc(from, you), pc = $('#pairCard', sec);
      pc.outerHTML = cardHTML(r0.cardId, { rev: r0.rev, flipped: false, attrs: 'id="pairCard" style="--cw:120px"' });
      const pc2 = $('#pairCard', sec); sfx('flip'); requestAnimationFrame(() => requestAnimationFrame(() => pc2.classList.add('flipped')));
      pc2.addEventListener('click', () => openCard(r0.cardId, r0.rev));
      $('#pairForm button[type=submit]', sec).classList.remove('primary');
      setTimeout(() => { showAisho($('#aishoRes', sec), from, you, false); const pd = $('.pair-deck', sec); if (pd) pd.remove(); }, 900);
      setTimeout(() => $('#aishoRes', sec).insertAdjacentHTML('beforeend', `<div class="note info"><b>ほかにも</b><span>${me() ? 'ホームから、タロット・手相・総合鑑定も楽しめます。' : 'プロフィールを登録すると、今日の運勢やタロット・手相も楽しめます。'}</span></div><div class="row end"><a class="btn" href="${me() ? '#home' : '#profile'}">${me() ? 'ホームへ' : 'プロフィールを登録する'}</a></div>`), 720);
    });
  }

  /* =========================================================
     プロフィール
     ========================================================= */
  function viewProfile(sec, arg) {
    const editing = arg ? byId(arg) : (state.profiles.length ? null : {});
    const list = state.profiles.map(p => `<li><div class="t"><b>${esc(fullName(p))}</b> ${p.id === (me() || {}).id ? '<span class="chip accent">自分</span>' : ''}<br><small class="sub">${p.birth.y}年${p.birth.m}月${p.birth.d}日${p.birth.h !== null && p.birth.h !== '' ? ` ${p.birth.h}時${String(p.birth.mi || 0).padStart(2, '0')}分` : ''}生まれ</small></div>
      ${p.id !== (me() || {}).id ? `<button class="btn" data-main="${p.id}" type="button">自分にする</button>` : ''}
      <a class="btn" href="#profile/${p.id}">直す</a><button class="btn danger" data-del="${p.id}" type="button">消す</button></li>`).join('');
    const e = editing || {};
    const b = e.birth || {};
    sec.innerHTML = `<div class="page-h"><h1>プロフィール</h1><p>占いに使う生年月日と名前。家族や友だちも登録すると、相性占いができます。</p></div>
      <div class="note info"><b>保存先</b><span>この端末のブラウザの中だけに保存します。外へは送りません。</span></div>
      ${state.profiles.length ? `<div class="card"><h2>登録した人 <span class="hint">${state.profiles.length}人</span></h2><ul class="plist">${list}</ul>${editing === null ? '<a class="btn" href="#profile/new">人を追加する</a>' : ''}</div>` : ''}
      ${editing !== null || arg === 'new' ? `<form class="card" id="pform" novalidate>
        <h2>${e.id ? '直す：' + esc(fullName(e)) : '新しく登録する'}</h2>
        <div id="perr"></div>
        <div class="fields2">
          <div class="field" id="f-sei"><label for="sei">姓（漢字）</label><input id="sei" autocomplete="family-name" value="${esc(e.sei)}" placeholder="例：星野"></div>
          <div class="field" id="f-mei"><label for="mei">名（漢字）</label><input id="mei" autocomplete="given-name" value="${esc(e.mei)}" placeholder="例：ひかり"></div>
        </div>
        <p class="help sub" style="margin:-8px 0 var(--s4);font-size:var(--fs-sm)">姓名判断は、戸籍の漢字で入れるといちばん正確です（ひらがな・カタカナも使えます）。</p>
        <div class="fields2">
          <div class="field" id="f-birth"><label for="birth">生年月日</label><input id="birth" type="date" min="1900-01-01" max="${ymd(now())}" value="${b.y ? ymd(b) : ''}"></div>
          <div class="field"><label for="btime">生まれた時刻（わかれば）</label><input id="btime" type="time" value="${b.h !== undefined && b.h !== null && b.h !== '' ? String(b.h).padStart(2, '0') + ':' + String(b.mi || 0).padStart(2, '0') : ''}"><p class="help">四柱推命の「時柱」と、月星座が正確になります。</p></div>
        </div>
        <div class="row end">${state.profiles.length ? '<a class="btn" href="#profile">やめる</a>' : ''}<button class="btn primary big" type="submit">保存する</button></div>
      </form>` : ''}
      <div class="card" style="margin-top:var(--s4)"><h2>データの引っ越し <span class="hint">機種変更・ホーム画面のアプリへ</span></h2>
        <p style="margin:0 0 var(--s3)">プロフィール・スタンプ・図鑑・願いごとなどを1つのファイルに書き出し、別の端末やブラウザで読み込めます。ファイルには生年月日と名前が入るので、人に渡さないでください。</p>
        <div class="row end"><label class="btn" for="importFile">ファイルを読み込む</label><input type="file" id="importFile" accept=".json,application/json" hidden><button class="btn" id="exportData" type="button"><svg aria-hidden="true"><use href="#i-save"/></svg>ファイルに書き出す</button></div></div>`;
    $('#exportData', sec).addEventListener('click', () => { const blob = new Blob([JSON.stringify(state)], { type: 'application/json' }), a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `星詠みの館_データ_${ymd(now())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); toast('書き出しました。別の端末で「ファイルを読み込む」から入れてください'); });
    $('#importFile', sec).addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return; let d = null;
      try { d = JSON.parse(await f.text()); } catch (er) { d = null; }
      if (!d || !Array.isArray(d.profiles)) { toast('⚠ 星詠みの館のデータではないようです。書き出したファイルを選んでください'); e.target.value = ''; return; }
      const v = await askChoice('データを読み込みますか？', `いまのデータ（${state.profiles.length}人分）は、読み込むデータ（${d.profiles.length}人分）に置きかわります。`, [['cancel', 'やめる'], ['ok', '読み込む', 'primary']]);
      e.target.value = ''; if (v !== 'ok') return;
      localStorage.setItem('hoshiyomi.v1', JSON.stringify(d)); toast('読み込みました'); setTimeout(() => { location.hash = '#home'; location.reload(); }, 600);
    });
    $$('[data-main]', sec).forEach(x => x.addEventListener('click', () => { state.mainId = x.dataset.main; save(); toast('「自分」を切りかえました'); route(); }));
    $$('[data-del]', sec).forEach(x => x.addEventListener('click', () => {
      const p = byId(x.dataset.del), idx = state.profiles.indexOf(p), wasMain = state.mainId === p.id;
      state.profiles = state.profiles.filter(q => q.id !== p.id);
      if (wasMain) state.mainId = state.profiles[0] ? state.profiles[0].id : null;
      save(); route();
      toastUndo(`${esc(fullName(p))} さんを消しました`, () => { state.profiles.splice(idx, 0, p); if (wasMain) state.mainId = p.id; save(); route(); });
    }));
    const form = $('#pform');
    if (form) form.addEventListener('submit', ev => {
      ev.preventDefault();
      const sei = $('#sei').value.trim(), mei = $('#mei').value.trim(), bs = $('#birth').value, bt = $('#btime').value;
      const errs = [];
      $$('.field', form).forEach(f => { f.classList.remove('err'); const m = $('.msg', f); if (m) m.remove(); });
      const fieldErr = (id, msg) => { errs.push([id, msg]); const f = $('#f-' + id); f.classList.add('err'); f.insertAdjacentHTML('beforeend', `<span class="msg">⚠ ${msg}</span>`); };
      if (!sei && !mei) fieldErr('sei', '姓か名のどちらかを入れてください。姓名判断に使います。');
      if (!bs) fieldErr('birth', '生年月日を入れてください。例：1985年4月12日');
      else { const y = +bs.slice(0, 4); if (y < 1900) fieldErr('birth', '1900年より後の日付を入れてください。'); else if (bs > ymd(now())) fieldErr('birth', '生年月日が未来になっています。今日より前の日付を入れてください。'); }
      if (errs.length) {
        $('#perr').innerHTML = `<div class="err-summary" role="alert" tabindex="-1"><h3>入力を確かめてください</h3><ul>${errs.map(([id, m]) => `<li><a href="#" data-focus="${id === 'birth' ? 'birth' : 'sei'}">${m}</a></li>`).join('')}</ul></div>`;
        $('#perr .err-summary').focus();
        $$('[data-focus]', form).forEach(a => a.addEventListener('click', e2 => { e2.preventDefault(); $('#' + a.dataset.focus).focus(); }));
        return;
      }
      const birth = parseYmd(bs);
      if (bt) { birth.h = +bt.slice(0, 2); birth.mi = +bt.slice(3, 5); } else { birth.h = null; birth.mi = 0; }
      if (e.id) { Object.assign(e, { sei, mei, birth }); }
      else { const np = { id: uid(), sei, mei, birth, strokeOv: {} }; state.profiles.push(np); if (!state.mainId) state.mainId = np.id; }
      save(); sfx('chime'); toast('保存しました');
      location.hash = state.profiles.length === 1 ? '#home' : '#profile';
      if (location.hash === '#profile') route();
    });
  }

  /* =========================================================
     タロット
     ========================================================= */
  const T = { spread: 'three', q: '', allowRev: true, deck: 'full', phase: 'setup', order: [], picks: [], shown: 0 };
  function viewTarot(sec) {
    if (T.phase === 'setup') return tarotSetup(sec);
    if (T.phase === 'pick') return tarotPick(sec);
    if (T.phase === 'reveal') return tarotReveal(sec);
  }
  function tarotSetup(sec) {
    const md = moonDay(now());
    const kd = koyomiDay(now());
    if (D.SPREADS[T.spread].moon && D.SPREADS[T.spread].moon !== md) T.spread = 'three';
    if (D.SPREADS[T.spread].koyomi && !kd) T.spread = 'three';
    if (kd && !md && T.koyoPicked !== ymd(now())) { T.spread = 'koyomi'; T.koyoPicked = ymd(now()); }
    if (md && T.moonPicked !== ymd(now())) { T.spread = md === 'new' ? 'newmoon' : 'fullmoon'; T.moonPicked = ymd(now()); }
    sec.innerHTML = `<div class="page-h"><h1>タロット占い</h1><p>占い方を選び、心の中で質問を思い浮かべてからシャッフルします。</p></div>
      ${teller(pickLine('tarot'))}
      <div class="card"><h2>占い方を選ぶ</h2>
        <div class="spread-choose" role="group" aria-label="占い方">${Object.entries(D.SPREADS).filter(([, sp]) => (!sp.moon || sp.moon === md) && (!sp.koyomi || kd)).sort((a, b) => (b[1].moon || b[1].koyomi ? 1 : 0) - (a[1].moon || a[1].koyomi ? 1 : 0)).map(([k, s]) => `<button type="button" data-sp="${k}" aria-pressed="${k === T.spread}" class="${s.moon || s.koyomi ? 'moon' : ''}">${s.moon ? `<span class="chip accent">${s.moon === 'new' ? '● 今日だけ' : '○ 今日だけ'}</span>` : s.koyomi ? `<span class="chip accent">✦ ${kd.name}の今日だけ</span>` : ''}<b>${s.name}</b><small>${s.desc}（${s.pos.length}枚）</small></button>`).join('')}</div>
        <div class="field" style="margin-top:var(--s4)"><label for="q">質問（書かなくても占えます）</label><textarea id="q" placeholder="例：来月の発表会はうまくいく？">${esc(T.q)}</textarea><p class="help" id="qhelp"></p></div>
        <div class="row" style="gap:var(--s4)">
          <div><div class="lbl" style="font-weight:700;margin-bottom:4px">使うカード</div><div class="seg" data-g="deck"><button type="button" data-v="full" aria-pressed="${T.deck === 'full'}">78枚ぜんぶ</button><button type="button" data-v="major" aria-pressed="${T.deck === 'major'}">大アルカナ22枚</button></div></div>
          <div><div class="lbl" style="font-weight:700;margin-bottom:4px">逆位置</div><div class="seg" data-g="rev"><button type="button" data-v="1" aria-pressed="${T.allowRev}">あり</button><button type="button" data-v="0" aria-pressed="${!T.allowRev}">なし（やさしめ）</button></div></div>
        </div>
      </div>
      <div class="stage card"><div class="deck" id="deck">${Array.from({ length: 8 }, () => cardHTML(0, { flipped: false, attrs: 'tabindex="-1" aria-hidden="true"' })).join('')}</div>
        <button class="btn primary big" id="doShuffle" type="button" style="margin-top:var(--s5)"><svg aria-hidden="true"><use href="#i-redo"/></svg>シャッフルする</button></div>`;
    const qhelp = () => { const s = D.SPREADS[T.spread]; $('#qhelp', sec).textContent = T.spread === 'yesno' ? '「はい」か「いいえ」で答えられる質問にすると読みやすくなります。' : T.spread === 'choice' ? '「A：〇〇する／B：△△する」のように2つの道を書いておくと読みやすくなります。' : `${s.pos.join('・')}の順に読みます。`; };
    qhelp();
    $$('[data-sp]', sec).forEach(b => b.addEventListener('click', () => { T.spread = b.dataset.sp; $$('[data-sp]', sec).forEach(x => x.setAttribute('aria-pressed', x === b)); qhelp(); sfx('tick'); }));
    $$('.seg[data-g] button', sec).forEach(b => b.addEventListener('click', () => {
      const g = b.parentElement.dataset.g; $$('button', b.parentElement).forEach(x => x.setAttribute('aria-pressed', x === b));
      if (g === 'deck') T.deck = b.dataset.v; else T.allowRev = b.dataset.v === '1'; sfx('tick');
    }));
    $('#q', sec).addEventListener('input', e => T.q = e.target.value);
    $('#doShuffle', sec).addEventListener('click', () => {
      const btn = $('#doShuffle', sec); btn.disabled = true; btn.textContent = 'シャッフル中…';
      $('#deck', sec).classList.add('shuffling'); sfx('shuffle');
      const ids = T.deck === 'major' ? Array.from({ length: 22 }, (_, i) => i) : Array.from({ length: 78 }, (_, i) => i);
      const seed = crypto.getRandomValues(new Uint32Array(1))[0];
      const r = F.rng(seed);
      T.order = F.shuffle(ids, r).map(id => ({ id, rev: T.allowRev && r() < .4 }));
      T.picks = []; T.shown = 0;
      setTimeout(() => { T.phase = 'pick'; route(); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 50 : 1700);
    });
  }
  function tarotPick(sec) {
    const s = D.SPREADS[T.spread], need = s.pos.length;
    const shown = T.order.slice(0, T.deck === 'major' ? 22 : 24);
    sec.innerHTML = `<div class="page-h"><h1>${s.name}</h1><p>${T.q ? '質問：' + esc(T.q) : '心の中の質問を思い浮かべて。'}</p></div>
      ${teller('気になったカードを選ぶにゃ。直感がいちばんにゃ。')}
      <p class="pick-count" aria-live="polite">あと <b id="left" class="num">${need - T.picks.length}</b> 枚えらんでください</p>
      <div class="spread-pick" id="pickArea">${shown.map((o, i) => cardHTML(o.id, { flipped: false, attrs: `data-i="${i}" aria-label="${i + 1}番目のカード"` })).join('')}</div>
      <div class="row" style="justify-content:center;margin-top:var(--s5)"><button class="btn" id="reshuffle" type="button">最初からやり直す</button><button class="btn" id="auto" type="button">おまかせで選ぶ</button></div>`;
    const take = (el) => {
      if (T.picks.length >= need || el.classList.contains('taken')) return;
      el.classList.add('taken'); sfx('pick');
      T.picks.push(shown[+el.dataset.i]);
      $('#left', sec).textContent = need - T.picks.length;
      if (T.picks.length === need) setTimeout(() => { T.phase = 'reveal'; route(); }, 450);
    };
    $$('#pickArea .tcard', sec).forEach(el => el.addEventListener('click', () => take(el)));
    $('#reshuffle', sec).addEventListener('click', () => { T.phase = 'setup'; route(); });
    $('#auto', sec).addEventListener('click', () => { const rest = $$('#pickArea .tcard:not(.taken)', sec); F.shuffle(rest, Math.random).slice(0, need - T.picks.length).forEach((el, i) => setTimeout(() => take(el), i * 160)); });
  }
  function spreadLayout(spread, picks, shownCount, flippable) {
    const s = D.SPREADS[spread];
    const slots = picks.map((o, i) => `<div class="slot s${i + 1}">${cardHTML(o.id, { rev: o.rev, flipped: i < shownCount, attrs: `data-slot="${i}"` })}<span class="pos">${spread === 'celtic' && i === 0 ? '1. 現在 ／ 2. 障害（横）' : `${i + 1}. ${s.pos[i]}`}</span>${i < shownCount && o.rev ? '<span class="chip rev">↓ 逆位置</span>' : ''}</div>`).join('');
    return spread === 'celtic' ? `<div class="celtic">${slots}</div>` : `<div class="spread-cards">${slots}</div>`;
  }
  function tarotReveal(sec) {
    const s = D.SPREADS[T.spread];
    const all = T.shown >= T.picks.length;
    sec.innerHTML = `<div class="page-h"><h1>${s.name}</h1><p>${T.q ? '質問：' + esc(T.q) : '心の中の質問への答え'}</p></div>
      ${all ? '' : teller('カードをタップして、1枚ずつめくるにゃ。')}
      <div class="card" id="spreadBox">${spreadLayout(T.spread, T.picks, T.shown)}
        ${all ? '' : `<div class="row" style="justify-content:center"><button class="btn primary big" id="flipAll" type="button">ぜんぶめくる</button></div>`}</div>
      <div id="readingBox"></div>`;
    const flipOne = (i) => {
      if (i !== T.shown) { toast(`${T.shown + 1}番のカードからめくってください`); return; }
      const el = $(`[data-slot="${i}"]`, sec);
      el.classList.add('flipped'); sfx('flip');
      const o = T.picks[i];
      el.setAttribute('aria-label', D.CARDS[o.id].name + (o.rev ? '（逆位置）' : ''));
      if (o.rev) el.parentElement.insertAdjacentHTML('beforeend', '<span class="chip rev">↓ 逆位置</span>');
      T.shown++;
      if (T.shown >= T.picks.length) setTimeout(finishReading, 650);
    };
    $$('[data-slot]', sec).forEach(el => el.addEventListener('click', () => {
      const i = +el.dataset.slot;
      if (el.classList.contains('flipped')) openCard(T.picks[i].id, T.picks[i].rev); else flipOne(i);
    }));
    const fa = $('#flipAll', sec);
    if (fa) fa.addEventListener('click', () => { fa.disabled = true; for (let i = T.shown, k = 0; i < T.picks.length; i++, k++) setTimeout(() => flipOne(i), k * 260); });
    if (all) renderReading($('#readingBox', sec), T.spread, T.picks, T.q, false);
  }
  function finishReading() {
    const fa = $('#flipAll'); if (fa) fa.parentElement.remove();
    $('.teller', main)?.remove();
    sfx('chime');
    const box = $('#readingBox');
    renderReading(box, T.spread, T.picks, T.q, true);
    box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }
  function synthesize(spread, picks, q) {
    const cards = picks.map(o => ({ ...o, c: D.CARDS[o.id] }));
    const majors = cards.filter(x => x.c.major).length, revs = cards.filter(x => x.rev).length;
    const suits = {}; cards.forEach(x => { if (!x.c.major) suits[x.c.suit] = (suits[x.c.suit] || 0) + 1; });
    const topSuit = Object.entries(suits).sort((a, b) => b[1] - a[1])[0];
    const out = [];
    let answer = null;
    if (spread === 'yesno') {
      const v = cardPositivity(cards[0].c, cards[0].rev);
      answer = v > .3 ? ['YES', 'はい。追い風が吹いています。'] : v < -.3 ? ['NO', 'いまは見送るのが吉。時期や方法を変えると道が開けます。'] : ['MAYBE', 'どちらとも言えない…条件しだいで変わります。カードの言葉をヒントに。'];
      out.push(`カードの答えは<b>「${answer[0] === 'YES' ? 'はい' : answer[0] === 'NO' ? 'いいえ' : 'まだ決まっていない'}」</b>。${answer[1]}`);
    }
    if (spread === 'three') out.push(`<b>${cards[0].c.name}</b>だった過去から、いまは<b>${cards[1].c.name}</b>の状態。この先は<b>${cards[2].c.name}</b>${cards[2].rev ? '（逆位置）' : ''}が示すように、「${(cards[2].rev ? cards[2].c.rev : cards[2].c.up).split('・')[0]}」へ向かっていきます。`);
    if (spread === 'choice') {
      const a = cardPositivity(cards[1].c, cards[1].rev) + cardPositivity(cards[3].c, cards[3].rev) * 1.5;
      const b = cardPositivity(cards[2].c, cards[2].rev) + cardPositivity(cards[4].c, cards[4].rev) * 1.5;
      out.push(Math.abs(a - b) < .4 ? 'AとB、どちらを選んでも大きな差はなさそう。<b>あなたがわくわくするほう</b>を選んで大丈夫です。' : `カードは<b>${a > b ? 'A' : 'B'}</b>に、より明るい結果を示しています。ただし${a > b ? 'B' : 'A'}にも学びがあります。`);
    }
    if (spread === 'celtic') {
      out.push(`いまのあなたは<b>${cards[0].c.name}</b>の状態で、課題は<b>${cards[1].c.name}</b>${cards[1].rev ? '（逆位置）' : ''}。最終的には<b>${cards[9].c.name}</b>${cards[9].rev ? '（逆位置）' : ''}が示す結果へ。`);
      out.push(`本心をあらわす7枚目は<b>${cards[6].c.name}</b>。「${(cards[6].rev ? cards[6].c.rev : cards[6].c.up).split('・')[0]}」の気持ちが、行動の原動力になっています。`);
    }
    if (spread === 'one') out.push(`<b>${cards[0].c.name}</b>${cards[0].rev ? '（逆位置）' : ''}からのメッセージ。${cards[0].rev ? cards[0].c.msgRev : cards[0].c.msgUp}`);
    if (cards.length >= 3) {
      if (majors / cards.length >= .5) out.push('大アルカナが多く出ています。<b>人生の大きな流れ</b>が動いているサイン。小さな選択にも意味があります。');
      if (topSuit && topSuit[1] >= 2) { const S = D.SUITS[topSuit[0]]; out.push(`${S.name}（${S.elem}）が目立ちます。テーマは<b>${S.theme}</b>。`); }
      if (revs / cards.length >= .5) out.push('逆位置が多めです。急がず、<b>立ち止まって見直す</b>とうまくいく時期。');
      else if (revs === 0) out.push('すべて正位置。流れはまっすぐです。<b>自信をもって進んで</b>。');
    }
    const pos = cards.reduce((a, x) => a + cardPositivity(x.c, x.rev), 0) / cards.length;
    const luck = Math.round(Math.max(10, Math.min(99, 60 + pos * 38)));
    return { text: out, answer, luck };
  }
  function renderReading(box, spread, picks, q, fresh) {
    const s = D.SPREADS[spread];
    const syn = synthesize(spread, picks, q);
    box.innerHTML = `<div class="card gold">
      <h2>カードの読み解き <span class="hint">開運度 ${syn.luck}点</span></h2>
      ${syn.answer ? `<div class="answer"><div class="big">${{ YES: 'はい', NO: 'いいえ', MAYBE: 'いまは保留' }[syn.answer[0]]}</div><p class="sub" style="margin:0">カードの答え</p></div>` : ''}
      ${teller(syn.text.join('<br>'))}
      <div class="reading">${picks.map((o, i) => { const c = D.CARDS[o.id]; return `<div class="read-item">${cardHTML(o.id, { rev: o.rev, attrs: `data-open="${i}"` })}<div>
        <h3><span class="chip">${i + 1}. ${s.pos[i]}</span>${esc(c.name)} ${o.rev ? '<span class="chip rev">↓ 逆位置</span>' : '<span class="chip ok">正位置</span>'}</h3>
        <p class="kw">${o.rev ? c.rev : c.up}</p><p>${o.rev ? c.msgRev : c.msgUp}</p></div></div>`; }).join('')}</div>
      <div class="row end" style="margin-top:var(--s4)">
        <button class="btn" id="copyRead" type="button">文章をコピー</button>
        <button class="btn" id="saveImg" type="button"><svg aria-hidden="true"><use href="#i-save"/></svg>画像で保存</button>
        <button class="btn primary" id="again" type="button"><svg aria-hidden="true"><use href="#i-redo"/></svg>もう一度占う</button>
      </div></div>`;
    $$('[data-open]', box).forEach(el => el.addEventListener('click', () => { const o = picks[+el.dataset.open]; openCard(o.id, o.rev); }));
    const plain = `【星詠みの館｜${s.name}】${q ? '\n質問：' + q : ''}\n` + picks.map((o, i) => `${i + 1}. ${s.pos[i]}：${D.CARDS[o.id].name}${o.rev ? '（逆）' : ''}`).join('\n') + '\n' + syn.text.join('\n').replace(/<[^>]+>/g, '');
    $('#copyRead', box).addEventListener('click', () => navigator.clipboard.writeText(plain).then(() => toast('コピーしました'), () => toast('コピーできませんでした')));
    $('#saveImg', box).addEventListener('click', () => saveReadingImage(spread, picks, q, syn));
    $('#again', box).addEventListener('click', () => { T.phase = 'setup'; route(); });
    if (fresh) {
      picks.forEach(o => meet(o.id));
      if (spread === 'newmoon') { state.wishes = state.wishes.filter(w => w.d !== ymd(now())); state.wishes.unshift({ id: uid(), at: Date.now(), d: ymd(now()), q: q || '', cards: picks.map(o => o.id), st: null }); state.wishes = state.wishes.slice(0, 60); setTimeout(() => toast('願いを「月の願いごと帳」に書きました。満月の日にルナが聞きにくるにゃ'), 1600); }
      addHistory({ type: 'tarot', title: `${s.name}${q ? '「' + q.slice(0, 24) + '」' : ''}`, sub: picks.map(o => D.CARDS[o.id].name + (o.rev ? '（逆）' : '')).join('・'), data: { spread, picks, q } });
    }
  }
  async function drawCardCv(ctx, c, rev, x, y, w, h) {
    const im = await loadImg(c.art || c.img);
    ctx.save(); ctx.translate(x + w / 2, y + h / 2); if (rev) ctx.rotate(Math.PI);
    ctx.fillStyle = '#121838'; ctx.fillRect(-w / 2, -h / 2, w, h);
    if (im) {
      if (c.major || c.art) ctx.drawImage(im, -w / 2, -h / 2, w, h);
      else {
        const n = c.num, cols = n <= 3 ? 1 : 2, rows = Math.ceil(n / cols), cw = w * .76 / cols, rh = h * .74 / rows, d = n === 1 ? Math.min(w, h) * .62 : Math.min(cw, rh) * .88;
        for (let i = 0; i < n; i++) {
          const row = Math.floor(i / cols), lastOdd = cols === 2 && n % 2 && i === n - 1;
          const px = n === 1 || cols === 1 || lastOdd ? 0 : -w * .38 + cw * (i % cols + .5), py = n === 1 ? 0 : -h * .37 + rh * (row + .5);
          ctx.save(); ctx.beginPath(); ctx.arc(px, py, d / 2, 0, 7); ctx.clip(); ctx.drawImage(im, px - d / 2, py - d / 2, d, d); ctx.restore();
          ctx.strokeStyle = '#e6bc55'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(px, py, d / 2, 0, 7); ctx.stroke();
        }
      }
    }
    ctx.restore(); ctx.strokeStyle = '#e6bc55'; ctx.lineWidth = 3; ctx.strokeRect(x, y, w, h);
  }
  function loadImg(src) { return new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
  function wrapText(ctx, text, x, y, maxW, lh) {
    let line = '', yy = y;
    for (const ch of text) { if (ctx.measureText(line + ch).width > maxW) { ctx.fillText(line, x, yy); line = ch; yy += lh; } else line += ch; }
    if (line) ctx.fillText(line, x, yy);
    return yy + lh;
  }
  function frameCanvas(ctx, W, H) {
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1d2558'); g.addColorStop(1, '#0c1030');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff55'; const r = F.rng(7); for (let i = 0; i < 120; i++) { ctx.beginPath(); ctx.arc(r() * W, r() * H, r() * 1.6, 0, 7); ctx.fill(); }
    ctx.strokeStyle = '#e6bc55'; ctx.lineWidth = 3; ctx.strokeRect(14, 14, W - 28, H - 28); ctx.lineWidth = 1; ctx.strokeRect(22, 22, W - 44, H - 44);
  }
  function downloadCanvas(cv, name) {
    try { const a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = name; a.click(); toast('画像を保存しました'); }
    catch (e) { toast('この開き方では画像を保存できません（Webで開くと使えます）'); }
  }
  async function saveReadingImage(spread, picks, q, syn) {
    const s = D.SPREADS[spread];
    await fontsFor('星詠みの館' + s.name + s.pos.join('') + (q || '') + jpDate(now()) + picks.map(o => D.CARDS[o.id].name).join('') + syn.text.join('').replace(/<[^>]+>/g, '') + '質問：（逆）');
    const n = picks.length, cw = n > 5 ? 150 : 200, chh = cw * 1.5, cols = Math.min(n, 5), rows = Math.ceil(n / cols);
    const W = 1200, H = 260 + rows * (chh + 70) + 260;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
    frameCanvas(ctx, W, H);
    ctx.textAlign = 'center'; ctx.fillStyle = '#f2cf7a'; ctx.font = '900 54px "Zen Old Mincho",serif'; ctx.fillText('星詠みの館', W / 2, 100);
    ctx.fillStyle = '#f3eedf'; ctx.font = '700 30px "BIZ UDPGothic",sans-serif'; ctx.fillText(`${s.name}　${jpDate(now())}`, W / 2, 150);
    if (q) { ctx.font = '26px "BIZ UDPGothic",sans-serif'; ctx.fillStyle = '#c3bfd6'; ctx.fillText('質問：' + q.slice(0, 36), W / 2, 196); }
    const back = await loadImg('img/card-back.jpg');
    for (let i = 0; i < n; i++) {
      const c = D.CARDS[picks[i].id], row = Math.floor(i / cols), col = i % cols, inRow = Math.min(cols, n - row * cols);
      const x = W / 2 - (inRow * (cw + 24) - 24) / 2 + col * (cw + 24), y = 230 + row * (chh + 70);
      const im = await loadImg(c.art || c.img);
      ctx.save(); ctx.translate(x + cw / 2, y + chh / 2); if (picks[i].rev) ctx.rotate(Math.PI);
      ctx.fillStyle = '#121838'; ctx.fillRect(-cw / 2, -chh / 2, cw, chh);
      if (im) { if (c.major || c.art) ctx.drawImage(im, -cw / 2, -chh / 2, cw, chh); else ctx.drawImage(im, -cw * .4, -cw * .5, cw * .8, cw * .8); } else if (back) ctx.drawImage(back, -cw / 2, -chh / 2, cw, chh);
      ctx.restore();
      ctx.strokeStyle = '#e6bc55'; ctx.lineWidth = 2; ctx.strokeRect(x, y, cw, chh);
      ctx.fillStyle = '#f3eedf'; ctx.font = '700 22px "BIZ UDPGothic",sans-serif'; ctx.fillText(c.name + (picks[i].rev ? '（逆）' : ''), x + cw / 2, y + chh + 30);
      ctx.fillStyle = '#c3bfd6'; ctx.font = '18px "BIZ UDPGothic",sans-serif'; ctx.fillText(s.pos[i], x + cw / 2, y + chh + 56);
    }
    ctx.textAlign = 'left'; ctx.fillStyle = '#f3eedf'; ctx.font = '24px "BIZ UDPGothic",sans-serif';
    let y = 240 + rows * (chh + 70) + 10;
    syn.text.slice(0, 4).forEach(t => { y = wrapText(ctx, t.replace(/<[^>]+>/g, ''), 70, y, W - 140, 36); });
    downloadCanvas(cv, `星詠み_${s.name}_${ymd(now())}.png`);
  }

  /* =========================================================
     総合鑑定
     ========================================================= */
  function profilePicker(cur, id = 'pp') {
    if (state.profiles.length < 2) return '';
    return `<div class="field" style="max-width:320px"><label for="${id}">占う人</label><select id="${id}">${state.profiles.map(p => `<option value="${p.id}" ${p.id === cur ? 'selected' : ''}>${esc(fullName(p))}</option>`).join('')}</select></div>`;
  }
  function compassSVG(bd, title) {
    const cx = 150, cy = 150, R = 128, r0 = 42;
    const ang = [-90, -45, 0, 45, 90, 135, 180, 225];
    const pt = (a, r) => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)];
    const sectors = bd.dirs.map((d, i) => {
      const a0 = ang[i] - 22.5, a1 = ang[i] + 22.5;
      const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R), [x2, y2] = pt(a1, r0), [x3, y3] = pt(a0, r0);
      const fill = d.good ? 'var(--good-dir)' : d.bad.length ? 'var(--deep)' : 'var(--soft)';
      const [lx, ly] = pt(ang[i], 104), [sx, sy] = pt(ang[i], 74);
      return `<path d="M${x0},${y0} A${R},${R} 0 0 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 0 0 ${x3},${y3} Z" style="fill:${fill};stroke:var(--accent-line)"/>${d.bad.length ? `<text x="${pt(ang[i], 52)[0]}" y="${pt(ang[i], 52)[1] + 5}" text-anchor="middle" font-size="13" style="fill:var(--dim)">✕</text>` : ''}
        <text x="${lx}" y="${ly + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="#f3eedf">${d.name}</text>
        <text x="${sx}" y="${sy + 8}" text-anchor="middle" font-size="22" font-weight="900" style="fill:${d.good ? 'var(--good-dir-ink)' : d.bad.length ? 'var(--dim)' : 'var(--accent)'}" font-family="serif">${KANSUJI[d.star]}</text>`;
    }).join('');
    return `<svg class="compass" viewBox="0 0 300 300" role="img" aria-label="${title}"><circle cx="150" cy="150" r="140" fill="#0b0f26" stroke="#e6bc55"/>${sectors}<circle cx="150" cy="150" r="${r0 - 2}" fill="#151b3f" stroke="#e6bc55"/><text x="150" y="146" text-anchor="middle" font-size="12" fill="#c3bfd6">中宮</text><text x="150" y="168" text-anchor="middle" font-size="22" font-weight="900" fill="#e6bc55" font-family="serif">${KANSUJI[bd.center]}</text></svg>`;
  }
  function radarSVG(vals, labels) {
    const cx = 150, cy = 150, R = 105, n = vals.length;
    const pt = (i, r) => [cx + r * Math.sin(2 * Math.PI * i / n), cy - r * Math.cos(2 * Math.PI * i / n)];
    const grid = [.25, .5, .75, 1].map(k => `<polygon points="${vals.map((_, i) => pt(i, R * k).join(',')).join(' ')}" fill="none" stroke="#4a558f" stroke-width="1"/>`).join('');
    const poly = vals.map((v, i) => pt(i, R * v / 100).join(',')).join(' ');
    const lab = labels.map((l, i) => { const [x, y] = pt(i, R + 26); return `<text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="#f3eedf">${l}</text><text x="${x}" y="${y + 22}" text-anchor="middle" font-size="13" fill="#ecc565">${vals[i]}</text>`; }).join('');
    return `<svg class="radar" viewBox="-10 0 320 310" role="img" aria-label="運勢のレーダー図">${grid}<polygon points="${poly}" fill="#e6bc5555" stroke="#f2cf7a" stroke-width="2"/>${lab}</svg>`;
  }
  function bioSVG(b, t) {
    const W = 600, H = 160, days = 31, base = F.jdn(b.y, b.m, b.d), t0 = F.jdn(t.y, t.m, t.d) - 15;
    const line = (p, col) => `<polyline fill="none" stroke="${col}" stroke-width="2.5" points="${Array.from({ length: days }, (_, i) => `${i / (days - 1) * W},${H / 2 - Math.sin(2 * Math.PI * (t0 + i - base) / p) * (H / 2 - 10)}`).join(' ')}"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="前後15日のバイオリズム"><rect width="${W}" height="${H}" fill="#0b0f26" rx="8"/><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#4a558f"/><line x1="${W / 2}" x2="${W / 2}" y1="0" y2="${H}" stroke="#e6bc55" stroke-dasharray="4 4"/>${line(23, '#ff8a7a')}${line(28, '#7fb0ff')}${line(33, '#6fd18f')}</svg>
      <p class="row" style="font-size:var(--fs-sm);margin:6px 0 0"><span><b style="color:#ff8a7a">━</b> 身体 ${F.biorhythm(b, t.y, t.m, t.d).body}</span><span><b style="color:#7fb0ff">━</b> 感情 ${F.biorhythm(b, t.y, t.m, t.d).mind}</span><span><b style="color:#6fd18f">━</b> 知性 ${F.biorhythm(b, t.y, t.m, t.d).brain}</span><span class="sub">点線＝今日</span></p>`;
  }
  let totalPid = null;
  function viewTotal(sec) {
    if (!me()) return needProfile(sec, '総合鑑定');
    const p = byId(totalPid) || me(); totalPid = p.id; errand('total');
    const t = now();
    const dc = F.dailyCard(p.id, t.y, t.m, t.d), dcard = D.CARDS[dc.id];
    const sc = F.totalScore(p, t, { suit: dcard.suit, major: dcard.major, yes: dcard.yes, rev: dc.rev });
    const mk = sc.mk, ky = sc.ky, ld = sc.ld;
    const as = F.astro(p.birth);
    const lp = F.lifePath(p.birth.y, p.birth.m, p.birth.d);
    const ns = nameStrokes(p);
    const dm = D.DAY_MASTER[mk.dayMaster];
    const pal = D.PALACE_TEXT[ld.palace];
    const kk = ns.kaku;
    const kakuItems = [['天格', kk.ten, '家系・先祖'], ['人格', kk.jin, '性格・中心'], ['地格', kk.chi, '若いころ'], ['外格', kk.gai, '対人・社会'], ['総格', kk.sou, '一生・晩年']];
    const kakuGood = kakuItems.filter(k => F.kakuLuck(k[1]).rank.includes('吉')).length;
    const best = ld.best.length ? ld.best.join('・') : 'なし（今月は年と月の両方で吉の方位がありません）';
    const yearGood = ld.year.dirs.filter(d => d.good).map(d => d.name).join('・') || 'なし';
    const monthGood = ld.month.dirs.filter(d => d.good).map(d => d.name).join('・') || 'なし';
    const summary = `${esc(p.mei || p.sei)}さんは、<b>「${dm[0]}」</b>のような芯と、<b>${ky.name}</b>らしい<b>${STAR_SHORT[ky.honmei]}</b>をあわせもつ人。太陽は<b>${as.sunName}</b>、月は<b>${as.moonName}</b>、ライフパスは<b>${lp}（${D.NUM_TEXT[lp][0]}）</b>です。
      ${ld.sajuYear}年は<b>${pal[0]}</b>。${pal[2].split('。').slice(1).join('。')}名前の五格は5つのうち<b>${kakuGood}つが吉数</b>${kakuGood >= 4 ? 'で、名前があなたを力強く後押ししています' : kakuGood >= 2 ? '。よい数を生かして進みましょう' : '。足りない運は、行動と吉方位で補えます'}。足りない五行は<b>「${ELEM_NAMES[mk.weak]}」</b>なので、${D.ELEM_INFO[mk.weak].color}色や${D.ELEM_INFO[mk.weak].place}で運気を補って。`;
    sec.innerHTML = `<div class="page-h"><h1>総合鑑定</h1><p>6つの占術を重ねて、${esc(fullName(p))} さんを読み解きます。</p></div>
      ${profilePicker(p.id)}
      <nav class="toc" aria-label="この画面の中身">${[['t-today', '今日の運勢'], ['t-shichu', '四柱推命'], ['t-kyusei', '九星・吉方位'], ['t-num', '数秘・星座'], ['t-name', '姓名判断']].concat(p.palm ? [['t-palm', '手相']] : []).map(([id, n]) => `<button type="button" class="chip" data-toc="${id}">${n}</button>`).join('')}</nav>
      ${teller(summary)}
      <div class="note info"><b>ぜんぶまとめて読む</b><span>この画面の占いに、手相・タロット・今日の運勢も重ねて、ひとつの文章にします。AIへの頼み文も作れます。</span><a class="btn" href="#report">まとめ鑑定書を見る</a></div>
      <div class="grid2">
        <div class="card gold" id="t-today"><h2>今日の運勢 <span class="hint">${jpDate(t)}</span></h2>${radarSVG(sc.scores.slice(0, 6), ['総合', '恋愛', '仕事', '金運', '健康', '対人'])}
          <p style="margin:var(--s2) 0 0">今日の星<b style="color:var(--accent-text)">「${sc.ts}」</b>：${D.TSUHEN_TEXT[sc.ts]}</p>
          <p class="sub" style="margin:var(--s1) 0 0;font-size:var(--fs-sm)">数秘の今日：${D.DAY_NUM_TEXT[sc.pd]}／月：${sc.ph.icon}${sc.ph.name}</p></div>
        <div class="card"><h2>バイオリズム <span class="hint">前後15日</span></h2>${bioSVG(p.birth, t)}
          <p style="margin:var(--s3) 0 0">${sc.bio.body > 50 ? '体力は好調。思い切り動けます。' : sc.bio.body < -50 ? '体は休みたがっています。早寝を。' : '体力はふつう。ペース配分を。'}${sc.bio.mind > 50 ? '気分も上向き！' : sc.bio.mind < -50 ? '気持ちは沈みがち。好きなことで充電を。' : ''}${sc.bio.brain > 50 ? '頭がよく回る日です。' : ''}</p></div>
      </div>

      <div class="card" id="t-shichu"><h2>四柱推命 <span class="hint">生まれた年・月・日・時の干支</span></h2>
        <div class="grid2"><div>
          <table class="meishiki"><thead><tr>${mk.pillars.slice().reverse().map(x => `<th>${x.key}</th>`).join('')}</tr></thead><tbody>
            <tr>${mk.pillars.slice().reverse().map(x => x.unknown ? '<td><small>時刻</small>?</td>' : `<td class="${x.key === '日柱' ? 'day' : ''}"><span class="e${x.stemElem}">${F.STEMS[x.stem]}</span><small>${ELEM_NAMES[x.stemElem]}</small></td>`).join('')}</tr>
            <tr>${mk.pillars.slice().reverse().map(x => x.unknown ? '<td><small>不明</small>?</td>' : `<td><span class="e${x.branchElem}">${F.BRANCHES[x.branch]}</span><small>${ELEM_NAMES[x.branchElem]}</small></td>`).join('')}</tr>
            <tr>${mk.pillars.slice().reverse().map((x, i) => { const ts = mk.tsuhen[3 - i]; return `<td style="height:auto;font-size:var(--fs-xs);font-family:var(--f-body)">${x.key === '日柱' ? '<b style="color:var(--accent-text)">日主</b>' : ts || '-'}</td>`; }).join('')}</tr>
          </tbody></table>
          ${mk.hasTime ? '' : '<p class="sub" style="font-size:var(--fs-sm);text-align:center">生まれた時刻を登録すると、時柱も出ます。</p>'}
        </div><div>
          <p style="margin:0">あなたの日主（自分自身をあらわす星）は <b class="e${mk.dmElem}" style="font-size:var(--fs-h2)">${F.STEMS[mk.dayMaster]}（${F.STEM_YOMI[mk.dayMaster]}）</b></p>
          <p class="big-label" style="margin:var(--s2) 0">「${dm[0]}」の人</p>
          <p style="margin:0">${dm[1]}</p>
        </div></div>
        <h3>五行のバランス</h3>
        <div class="elems">${mk.count.map((v, i) => `<div class="bar-row e${i}"><span>${ELEM_NAMES[i]}</span><span class="track"><span class="fill" data-w="${Math.round(v / Math.max(...mk.count, 1) * 100)}"></span></span><span class="v num">${v}個</span></div>`).join('')}</div>
        <p style="margin:var(--s3) 0 0">いちばん多いのは<b>「${ELEM_NAMES[mk.strong]}」</b>、足りないのは<b>「${ELEM_NAMES[mk.weak]}」</b>。足りない五行のラッキーカラーは <i class="swatch" style="background:${D.ELEM_INFO[mk.weak].colorCode}"></i><b>${D.ELEM_INFO[mk.weak].color}</b>、開運の場所は<b>${D.ELEM_INFO[mk.weak].place}</b>です。</p>
      </div>

      <div class="card" id="t-kyusei"><h2>九星気学・風水 <span class="hint">本命星と吉方位</span></h2>
        <div class="grid2"><div>
          <dl class="kv"><dt>本命星</dt><dd class="big-label" style="font-size:var(--fs-h2)">${ky.name}</dd><dt>月命星</dt><dd>${ky.getsumeiName}</dd><dt>${ld.sajuYear}年</dt><dd>${ld.palace}に入る「${pal[0]}」 <span class="stars">${'★'.repeat(pal[1])}${'☆'.repeat(5 - pal[1])}</span></dd></dl>
          <p>${D.STAR_TEXT[ky.honmei]}</p>
          <p>${pal[2]}</p>
          <dl class="kv"><dt>今年の吉方位</dt><dd>${yearGood}</dd><dt>今月の吉方位</dt><dd>${monthGood}</dd><dt>最大吉方</dt><dd style="color:var(--accent-text)">${best}</dd></dl>
        </div><div>
          <div class="seg" id="boardSeg" style="margin-bottom:var(--s2)"><button type="button" aria-pressed="true" data-b="month">今月の方位盤</button><button type="button" aria-pressed="false" data-b="year">今年の方位盤</button></div>
          <div id="boardBox">${compassSVG(ld.month, '今月の方位盤')}</div>
          <p class="sub" style="font-size:var(--fs-sm);margin:var(--s2) 0 0"><span style="color:var(--good-dir-ink)">■</span> 吉方位　<span style="color:var(--dim)">✕</span> 凶方位（五黄殺・暗剣殺・本命殺・本命的殺・破）　上が北</p>
          <p class="sub" style="font-size:var(--fs-sm);margin:0" id="badList"></p>
          <p class="sub" style="font-size:var(--fs-sm);margin:var(--s1) 0 0">五黄殺・暗剣殺＝だれにとっても凶の方位／本命殺・本命的殺＝自分の星がある方位とその反対側／破＝その年・月の十二支の反対側。</p>
        </div></div>
      </div>

      <div class="grid2">
        <div class="card" id="t-num"><h2>数秘術</h2>
          <p class="big-label">ライフパス ${lp}</p><p style="margin:0 0 var(--s2)"><b>${D.NUM_TEXT[lp][0]}</b>：${D.NUM_TEXT[lp][1]}</p>
          <p class="sub" style="margin:0">生年月日の数字をすべて足して1けたにした数（11・22・33はそのまま）。</p>
          <h3>今日のパーソナルデー ${sc.pd}</h3><p style="margin:0">${D.DAY_NUM_TEXT[sc.pd]}</p></div>
        <div class="card"><h2>西洋占星術</h2>
          <dl class="kv"><dt>太陽星座</dt><dd class="big-label" style="font-size:var(--fs-h2)">${as.sunName}<span class="chip" style="margin-left:8px">${as.sunElem}</span></dd><dt>月星座</dt><dd class="big-label" style="font-size:var(--fs-h2)">${as.moonName}<span class="chip" style="margin-left:8px">${as.moonElem}</span></dd></dl>
          <p style="margin:var(--s2) 0">${D.SIGN_TEXT[as.sun]}</p>
          <p style="margin:0">月星座は心のくせ。あなたは<b>${D.MOON_TEXT[as.moon]}</b>タイプ。</p>
          ${as.moonAlt ? `<p class="sub" style="font-size:var(--fs-sm);margin:var(--s2) 0 0">※生まれた時刻によっては、月星座が<b>${as.moonAlt}</b>の可能性もあります（時刻を登録すると確定）。</p>` : ''}</div>
      </div>

      <div class="card" id="t-name"><h2>姓名判断 <span class="hint">五格と画数</span></h2>
        <div class="row" style="margin-bottom:var(--s2)"><span class="lbl" style="font-weight:700">画数の数え方</span><div class="seg" id="modeSeg"><button type="button" data-m="shin" aria-pressed="${ns.mode === 'shin'}">新字体（いまの字）</button><button type="button" data-m="kyu" aria-pressed="${ns.mode === 'kyu'}">旧字体（熊崎式）</button></div></div>
        <p class="sub" style="font-size:var(--fs-sm);margin:0 0 var(--s2)">${ns.mode === 'kyu' ? '旧字体に直し、部首を元の字で数えています（氵＝水4画・扌＝手4画・忄＝心4画・艹＝艸6画・阝＝阜8画／邑7画・辶＝7画・礻＝示5画・王へん＝玉5画・月（にくづき）＝肉6画）。漢数字は数の値（四＝4、九＝9）で数えます。' : 'いまの字（新字体）の画数で数えています。'}</p>
        ${p.sei || p.mei ? `<div class="strokes" id="strokeEdit">${ns.sei.map((x, i) => `<label><span>${esc(x.old || x.ch)}</span>${x.old && x.old !== x.ch ? `<small class="sub">${esc(x.ch)}</small>` : ''}<input type="number" min="1" max="40" inputmode="numeric" value="${x.s}" data-ch="${esc(x.ch)}" aria-label="${esc(x.ch)}の画数"></label>`).join('')}<span class="gap"></span>${ns.mei.map(x => `<label><span>${esc(x.old || x.ch)}</span>${x.old && x.old !== x.ch ? `<small class="sub">${esc(x.ch)}</small>` : ''}<input type="number" min="1" max="40" inputmode="numeric" value="${x.s}" data-ch="${esc(x.ch)}" aria-label="${esc(x.ch)}の画数"></label>`).join('')}</div>
        <p class="sub" style="font-size:var(--fs-sm);margin:0 0 var(--s3)">総画 <b class="num" style="color:var(--accent-text)">${kk.sou}画</b>。流派によって数え方が違うので、違うと思った字は数字を直すと、すぐ計算し直します（直した数は${ns.mode === 'kyu' ? '旧字体' : '新字体'}の数え方に保存）。${[...ns.sei, ...ns.mei].some(x => x.s !== x.auto) ? '<button type="button" class="btn ghost" id="ovReset" style="min-height:36px">直した画数を元に戻す</button>' : ''}${[...ns.sei, ...ns.mei].some(x => !x.s) ? '<b style="color:var(--warn)">⚠ 画数がわからない文字があります。数字を入れてください。</b>' : ''}</p>
        <div class="kaku">${kakuItems.map(([k, v, m]) => { const l = F.kakuLuck(v); return `<div><span>${k}（${m}）</span><b class="num">${v}</b> <span class="chip ${l.rank.includes('吉') ? 'ok' : 'rev'}" style="display:inline-flex">${l.rank}</span><small>${D.KAKU_WORD[l.n]}</small></div>`; }).join('')}</div>` : '<p>名前が登録されていません。</p>'}
      </div>
      ${p.palm ? `<div class="card" id="t-palm"><h2>手相 <span class="hint">${new Date(p.palm.at).toLocaleDateString('ja-JP')}・${p.palm.hand === 'right' ? '右手' : '左手'}</span></h2><p style="margin:0">${p.palm.type ? `<b>${p.palm.type}</b>。` : ''}${Object.entries(p.palm.lines).map(([k, v]) => `${{ life: '生命線', head: '頭脳線', heart: '感情線', fate: '運命線' }[k]}は<b>${esc(v)}</b>`).join('、')}。手相スコア <b class="num">${p.palm.total}点</b>。</p></div>` : `<div class="card"><h2>手相</h2><p style="margin:0 0 var(--s3)">手のひらの写真から、手の形と線を読み取れます。</p><a class="btn" href="#palm">手相を見てもらう</a></div>`}
      <div class="row end"><a class="btn" href="#keiba">この運勢で3連単を占う</a><a class="btn primary" href="#tarot">タロットで深掘りする</a></div>`;
    animateBars(sec);
    const pp = $('#pp', sec); if (pp) pp.addEventListener('change', () => { totalPid = pp.value; route(); });
    $$('[data-toc]', sec).forEach(b => b.addEventListener('click', () => { const el = $('#' + b.dataset.toc, sec); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); }));
    const showBad = (bd) => { $('#badList', sec).textContent = bd.dirs.filter(d => d.bad.length).map(d => `${d.name}：${d.bad.join('・')}`).join('／'); };
    showBad(ld.month);
    $$('#boardSeg button', sec).forEach(b => b.addEventListener('click', () => {
      $$('#boardSeg button', sec).forEach(x => x.setAttribute('aria-pressed', x === b));
      const bd = b.dataset.b === 'year' ? ld.year : ld.month;
      $('#boardBox', sec).innerHTML = compassSVG(bd, b.dataset.b === 'year' ? '今年の方位盤' : '今月の方位盤'); showBad(bd);
    }));
    $$('#modeSeg button', sec).forEach(b => b.addEventListener('click', () => { p.strokeMode = b.dataset.m; save(); route(); toast(b.dataset.m === 'kyu' ? '旧字体（熊崎式）で数えます。3連単の「名前の総画」にも反映します' : '新字体で数えます'); }));
    const orb = $('#ovReset', sec); if (orb) orb.addEventListener('click', () => { delete p[p.strokeMode === 'kyu' ? 'strokeOvK' : 'strokeOv']; save(); route(); toast('自動の画数に戻しました'); });
    $$('#strokeEdit input', sec).forEach(inp => inp.addEventListener('change', () => {
      const v = Math.max(1, Math.min(40, +inp.value || 1));
      const key = p.strokeMode === 'kyu' ? 'strokeOvK' : 'strokeOv';
      const all = $$('#strokeEdit input', sec), at = all.indexOf(inp);
      p[key] = p[key] || {}; p[key][inp.dataset.ch] = v; save(); route();
      const nx = $$('#strokeEdit input')[at + 1]; if (nx) nx.focus({ preventScroll: true });
      toast(`「${inp.dataset.ch}」を${v}画にしました`);
    }));
  }

  /* =========================================================
     相性
     ========================================================= */
  const KANGO = [[0, 5], [1, 6], [2, 7], [3, 8], [4, 9]];
  const RIKUGO = [[0, 1], [2, 11], [3, 10], [4, 9], [5, 8], [6, 7]];
  function aishoCalc(a, b) {
    const ma = F.meishiki(a.birth), mb = F.meishiki(b.birth), ka = F.kyusei(a.birth), kb = F.kyusei(b.birth), sa = F.astro(a.birth), sb = F.astro(b.birth);
    const la = F.lifePath(a.birth.y, a.birth.m, a.birth.d), lb = F.lifePath(b.birth.y, b.birth.m, b.birth.d);
    const relScore = { 比和: 78, 生じる: 88, 生じられる: 90, 剋す: 58, 剋される: 55 };
    const items = [];
    const kyRel = F.elemRelation(F.STAR_ELEM[ka.honmei], F.STAR_ELEM[kb.honmei]);
    items.push(['九星気学', relScore[kyRel], `${ka.name} と ${kb.name}：${{ 比和: '同じ五行の「比和」。気持ちが通じやすい仲間どうし', 生じる: 'あなたが相手を育てる「相生」。尽くすほど絆が深まる', 生じられる: '相手があなたを育てる「相生」。甘えられる安心感', 剋す: 'あなたがリードしがちな「相剋」。思いやりを忘れずに', 剋される: '相手に押されがちな「相剋」。自分の気持ちも言葉に' }[kyRel]}。`]);
    const ds = [ma.dayMaster, mb.dayMaster].sort((x, y) => x - y), db = [ma.pillars[2].branch, mb.pillars[2].branch].sort((x, y) => x - y);
    let sj = relScore[F.elemRelation(ma.dmElem, mb.dmElem)], sjt = `日主は「${D.DAY_MASTER[ma.dayMaster][0]}」と「${D.DAY_MASTER[mb.dayMaster][0]}」。`;
    if (KANGO.some(k => k[0] === ds[0] && k[1] === ds[1])) { sj = 98; sjt += '日干が<b>干合</b>！ 磁石のように引き合う、運命的な組み合わせ。'; }
    else sjt += { 比和: '似たもの同士で、気楽につきあえます。', 生じる: 'あなたが相手を支える関係。', 生じられる: '相手があなたを支えてくれる関係。', 剋す: '刺激し合える関係。ぶつかったら一歩引いて。', 剋される: '学びの多い関係。相手の良さを認めると好転。' }[F.elemRelation(ma.dmElem, mb.dmElem)];
    if (RIKUGO.some(k => k[0] === db[0] && k[1] === db[1])) { sj = Math.min(99, sj + 8); sjt += '日支が<b>支合</b>で、暮らしのリズムもぴったり。'; }
    if (Math.abs(ma.pillars[2].branch - mb.pillars[2].branch) === 6) { sj -= 10; sjt += '日支が<b>冲</b>の関係。正反対だからこそ補い合えます。'; }
    items.push(['四柱推命', Math.max(30, sj), sjt]);
    const eA = sa.sun % 4, eB = sb.sun % 4;
    let st = eA === eB ? 92 : (eA + eB === 2 || eA + eB === 4) && eA % 2 === eB % 2 ? 85 : 64;
    let stt = `${sa.sunName}（${sa.sunElem}）と${sb.sunName}（${sb.sunElem}）。${st >= 90 ? '同じエレメントで、価値観がよく似ています。' : st >= 85 ? '相性のよいエレメントどうし。自然と助け合えます。' : '違うエレメント。違いを楽しめれば最強のコンビに。'}`;
    if (Math.abs(sa.sun - sb.sun) === 6) { st = 84; stt += '正反対の星座は、強く引かれ合う関係です。'; }
    items.push(['西洋占星術', st, stt]);
    const r = F.rng(`numaisho|${[la, lb].sort().join('-')}`);
    const nm = la === lb ? 90 : Math.round(62 + r() * 32);
    items.push(['数秘術', nm, `ライフパス ${la}（${D.NUM_TEXT[la][0]}）と ${lb}（${D.NUM_TEXT[lb][0]}）。${la === lb ? '同じ数どうし、わかり合える二人。' : nm > 80 ? '足りないところを補い合える組み合わせ。' : 'ペースの違いを認め合うと、ぐっと近づきます。'}`]);
    const total = Math.round(items.reduce((s, x) => s + x[1], 0) / items.length);
    const cr = F.rng(`aishocard|${[a.id, b.id].sort().join('|')}|${ymd(now())}`);
    const cardId = Math.floor(cr() * 22), rev = cr() < .25;
    const love = Math.round(Math.min(99, total + (items[2][1] - 75) / 3)), friend = Math.round(Math.min(99, total + (items[0][1] - 75) / 3)), work = Math.round(Math.min(99, total + (items[1][1] - 75) / 3));
    return { items, total, love, friend, work, cardId, rev };
  }
  function showAisho(box, A, B, scroll) {
    const da = document.getElementById('doAisho'); if (da) da.classList.remove('primary');
    const r = aishoCalc(A, B), c = D.CARDS[r.cardId];
      sfx('fanfare');
      box.innerHTML = `<div class="card gold">
        <h2>${esc(fullName(A))} × ${esc(fullName(B))}</h2>
        <div class="grid2"><div style="text-align:center"><div class="bigscore num" id="aishoNum">0<small>%</small></div><div class="stars">${starsOf(r.total)}</div>
          <div class="bars" style="margin-top:var(--s4);text-align:left">${barRow('恋愛', r.love)}${barRow('友情', r.friend)}${barRow('仕事', r.work)}</div></div>
          <div style="display:flex;gap:var(--s3);align-items:flex-start">${cardHTML(r.cardId, { rev: r.rev, attrs: 'id="aishoCard" style="--cw:110px"' })}<div><h3 style="margin:0 0 4px">ふたりのカード：${esc(c.name)}${r.rev ? '（逆位置）' : ''}</h3><p style="margin:0">${r.rev ? c.msgRev : c.msgUp}</p></div></div></div>
        <div class="reading" style="margin-top:var(--s4)">${r.items.map(([k, v, txt]) => `<div class="read-item" style="grid-template-columns:110px 1fr"><div><b>${k}</b><div class="bigscore num" style="font-size:var(--fs-h1)">${v}</div></div><p style="margin:0">${txt}</p></div>`).join('')}</div>
      </div>`;
      animateBars(box);
      $('#aishoCard', box).addEventListener('click', () => openCard(r.cardId, r.rev));
      box.querySelector('.card.gold').insertAdjacentHTML('beforeend', `<div class="row end" style="margin-top:var(--s4)">${B.id.startsWith('pairB') ? '<button class="btn" id="pairBack" type="button">わたしのリンクを作って送り返す</button>' : ''}<button class="btn primary" id="aishoSave" type="button"><svg aria-hidden="true"><use href="#i-save"/></svg>相性を画像で保存</button></div>`);
      $('#aishoSave', box).addEventListener('click', () => saveAishoImage(A, B, r));
      const pb = $('#pairBack', box); if (pb) pb.addEventListener('click', async () => {
        const nick = await askText('あなたの相性リンクを作る', 'リンクに入るのは、さっき入れたあなたの生年月日だけです。', 'ニックネーム（入れなくてもよい・10文字まで）', '例：みどり');
        if (nick === null) return;
        const url = pairLink({ birth: B.birth }, nick);
        if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title: '星詠みの館 相性占い', text: 'わたしとの相性も占ってみて！', url }).catch(() => {});
        else navigator.clipboard.writeText(url).then(() => toast('あなたの相性リンクをコピーしました'), () => toast('コピーできませんでした'));
      });
      const el = $('#aishoNum', box); let k = 0; const step = () => { k = Math.min(r.total, k + 3); el.innerHTML = `${k}<small>%</small>`; if (k < r.total) requestAnimationFrame(step); }; step();
    if (!scroll) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return r;
  }
  async function saveAishoImage(A, B, r) {
    const c = D.CARDS[r.cardId], nA = A.id.startsWith('pairA') ? A.mei : fullName(A), nB = B.id.startsWith('pairB') ? 'あなた' : fullName(B);
    await fontsFor(nA + nB + c.name + '星詠みの館ふたりの相性恋愛友情仕事九星気学四柱推命西洋占星術数秘術占いは楽しむためのもの（逆）×％');
    const W = 1080, H = 1140, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
    frameCanvas(ctx, W, H); ctx.textAlign = 'center';
    ctx.fillStyle = '#f2cf7a'; ctx.font = '900 56px "Zen Old Mincho",serif'; ctx.fillText('星詠みの館　ふたりの相性', W / 2, 120);
    ctx.fillStyle = '#f3eedf'; ctx.font = '700 40px "Zen Old Mincho",serif'; ctx.fillText(`${nA}　×　${nB}`, W / 2, 200);
    ctx.fillStyle = '#f2cf7a'; ctx.font = '900 190px "Zen Old Mincho",serif'; ctx.fillText(String(r.total), W / 2 - 200, 430);
    ctx.font = '700 60px "BIZ UDPGothic",sans-serif'; ctx.fillText('%', W / 2 - 30, 430);
    const im = await loadImg(c.art || c.img), cw = 230, chh = 345, cx = W / 2 + 90, cy = 240;
    ctx.save(); ctx.translate(cx + cw / 2, cy + chh / 2); if (r.rev) ctx.rotate(Math.PI); ctx.fillStyle = '#121838'; ctx.fillRect(-cw / 2, -chh / 2, cw, chh);
    if (im) { if (c.major || c.art) ctx.drawImage(im, -cw / 2, -chh / 2, cw, chh); else ctx.drawImage(im, -cw * .4, -cw * .4, cw * .8, cw * .8); }
    ctx.restore(); ctx.strokeStyle = '#e6bc55'; ctx.lineWidth = 4; ctx.strokeRect(cx, cy, cw, chh);
    ctx.fillStyle = '#f3eedf'; ctx.font = '700 28px "BIZ UDPGothic",sans-serif'; ctx.fillText(c.name + (r.rev ? '（逆）' : ''), cx + cw / 2, cy + chh + 40);
    ctx.textAlign = 'left';
    [['恋愛', r.love], ['友情', r.friend], ['仕事', r.work]].concat(r.items.map(x => [x[0], x[1]])).forEach(([l, v], i) => {
      const y = 690 + i * 50; ctx.fillStyle = '#f3eedf'; ctx.font = '700 28px "BIZ UDPGothic",sans-serif'; ctx.fillText(l, 130, y);
      ctx.fillStyle = '#2e3870'; ctx.fillRect(360, y - 22, 480, 20); ctx.fillStyle = '#e6bc55'; ctx.fillRect(360, y - 22, 480 * v / 100, 20);
      ctx.fillStyle = '#f3eedf'; ctx.fillText(String(v), 870, y);
    });
    ctx.textAlign = 'center'; ctx.fillStyle = '#9592b3'; ctx.font = '24px "BIZ UDPGothic",sans-serif'; ctx.fillText('占いは楽しむためのもの　｜　星詠みの館', W / 2, 1090);
    downloadCanvas(cv, `星詠み_ふたりの相性_${ymd(now())}.png`);
  }
  // ふたりの月めくり：2人とも運気が高い日に印
  function twoMonth(A, B, box) {
    const t = now(), days = new Date(t.y, t.m, 0).getDate(), first = new Date(t.y, t.m - 1, 1).getDay();
    const rows = Array.from({ length: days }, (_, i) => { const d = { y: t.y, m: t.m, d: i + 1 }, a = dayScore(A, d).scores[0], b = dayScore(B, d).scores[0]; return { d, a, b, sum: a + b, low: Math.min(a, b) }; });
    const top = [...rows].filter(x => x.d.d >= t.d).sort((x, y) => y.low - x.low || y.sum - x.sum).slice(0, 3), topSet = new Set(top.map(x => x.d.d));
    box.innerHTML = `<h3>${t.y}年${t.m}月のおでかけ日和 <span class="hint">★＝ふたりとも星が明るい日</span></h3>
      <div class="cal two-cal">${'日月火水木金土'.split('').map(w => `<span class="cal-w">${w}</span>`).join('')}${Array.from({ length: first }, () => '<span class="cal-d empty" aria-hidden="true"></span>').join('')}${rows.map(x => `<span class="cal-d ${topSet.has(x.d.d) ? 'lv5' : x.low >= 70 ? 'lv2' : 'lv1'} ${x.d.d === t.d ? 'today' : ''}" aria-label="${t.m}月${x.d.d}日 ${x.a}点と${x.b}点${topSet.has(x.d.d) ? '・おでかけ日和' : ''}"><span class="dn num">${x.d.d}</span>${topSet.has(x.d.d) ? '<span class="stamp" aria-hidden="true">★</span>' : ''}</span>`).join('')}</div>
      <p style="margin:var(--s3) 0 0">これからのおすすめ：${top.map(x => `<b>${jpDate(x.d)}</b>（${x.a}点・${x.b}点）`).join('、') || '今月はもう残りがありません。来月にまた見てにゃ。'}</p>
      <div class="row end" style="margin-top:var(--s2)"><button class="btn" type="button" id="twoSave"><svg aria-hidden="true"><use href="#i-save"/></svg>おでかけ日和を画像で保存</button></div>`;
    $('#twoSave', box).addEventListener('click', async () => {
      const nA = fullName(A), nB = fullName(B);
      await fontsFor(nA + nB + top.map(x => jpDate(x.d)).join('') + 'ふたりのおでかけ日和星詠みの館年月点・×日月火水木金土占いは楽しむためのもの｜');
      const W = 1080, H = 1080, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
      frameCanvas(ctx, W, H); ctx.textAlign = 'center';
      ctx.fillStyle = '#f2cf7a'; ctx.font = '900 54px "Zen Old Mincho",serif'; ctx.fillText(`${t.m}月のふたりのおでかけ日和`, W / 2, 120);
      ctx.fillStyle = '#f3eedf'; ctx.font = '700 32px "BIZ UDPGothic",sans-serif'; ctx.fillText(`${nA} × ${nB}`, W / 2, 180);
      const cw = 120, gx = (W - cw * 7) / 2; '日月火水木金土'.split('').forEach((w, i) => { ctx.fillStyle = '#c3bfd6'; ctx.font = '24px "BIZ UDPGothic",sans-serif'; ctx.fillText(w, gx + i * cw + cw / 2, 250); });
      rows.forEach((x, i) => { const k = i + first, cx = gx + (k % 7) * cw, cy = 270 + Math.floor(k / 7) * 100, on = topSet.has(x.d.d);
        ctx.fillStyle = on ? '#e6bc55' : x.low >= 70 ? '#3b3f6e' : '#151b3f'; ctx.fillRect(cx + 4, cy + 4, cw - 8, 92);
        ctx.fillStyle = on ? '#1d1606' : '#f3eedf'; ctx.font = '700 34px "BIZ UDPGothic",sans-serif'; ctx.fillText(String(x.d.d), cx + cw / 2, cy + 62); });
      ctx.fillStyle = '#f3eedf'; ctx.font = '700 30px "BIZ UDPGothic",sans-serif'; ctx.fillText(top.map(x => `${x.d.m}/${x.d.d}`).join('・') + ' がおすすめ', W / 2, 960);
      ctx.fillStyle = '#9592b3'; ctx.font = '22px "BIZ UDPGothic",sans-serif'; ctx.fillText('占いは楽しむためのもの　｜　星詠みの館', W / 2, 1030);
      downloadCanvas(cv, `ふたりのおでかけ日和_${t.y}-${t.m}.png`);
    });
  }
  function pairCardHTML() {
    return `<div class="card"><h2>相性リンクを送る <span class="hint">相手が登録していなくても占える</span></h2>
        <p style="margin:0 0 var(--s3)">リンクを開いた人が自分の生年月日を入れると、あなたとの相性が出ます。リンクに入るのは<b>あなたの生年月日だけ</b>（名前は入りません）。${state.back ? `いま使っているカードの裏の柄「${BACKS[state.back][1]}」も贈られます。` : ''}</p>
        <div class="field" style="max-width:320px"><label for="nick">ニックネーム（入れなくてもよい・10文字まで）</label><input id="nick" maxlength="10" placeholder="例：ひかり"></div>
        <div class="row end"><button class="btn" id="pairCopy" type="button">リンクをコピー</button></div>
        <p class="sub" id="pairOut" style="font-size:var(--fs-sm);margin:var(--s2) 0 0;word-break:break-all"></p></div>`;
  }
  function bindPairCard(sec, a) {
    $('#pairCopy', sec).addEventListener('click', () => {
      const url = pairLink(a, $('#nick', sec).value.trim()); errand('pair');
      $('#pairOut', sec).textContent = url;
      const done = () => toast('相性リンクをコピーしました。LINEなどに貼って送れます');
      if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title: '星詠みの館 相性占い', text: 'わたしとの相性を占ってみて！', url }).catch(() => {});
      else navigator.clipboard.writeText(url).then(done, () => toast('コピーできませんでした。下のリンクを長押しでコピーしてください'));
    });
  }
  function viewAisho(sec) {
    if (!me()) return needProfile(sec, '相性占い');
    if (state.profiles.length < 2) {
      sec.innerHTML = `<div class="page-h"><h1>相性占い</h1><p>ふたりの星の重なりを、4つの占術で読みます。</p></div>${teller(pickLine('aisho'))}
        <div class="empty" style="margin-bottom:var(--s4)"><p>相性を見るには、もう1人の生年月日と名前が必要です。相手が登録していなくても、下の「相性リンク」を送れば占えます。</p><a class="btn primary big" href="#profile/new">相手を登録する</a></div>
        ${pairCardHTML()}`;
      bindPairCard(sec, me());
      return;
    }
    const a = me(), others = state.profiles.filter(p => p.id !== a.id);
    sec.innerHTML = `<div class="page-h"><h1>相性占い</h1><p>ふたりの星の重なりを、4つの占術で読みます。</p></div>${teller(pickLine('aisho'))}
      <div class="card"><div class="fields2">
        <div class="field"><label for="aA">ひとりめ</label><select id="aA">${state.profiles.map(p => `<option value="${p.id}" ${p.id === a.id ? 'selected' : ''}>${esc(fullName(p))}</option>`).join('')}</select></div>
        <div class="field"><label for="aB">ふたりめ</label><select id="aB">${state.profiles.map(p => `<option value="${p.id}" ${p.id === others[0].id ? 'selected' : ''}>${esc(fullName(p))}</option>`).join('')}</select></div>
      </div><div class="row end"><a class="btn" href="#profile/new">人を追加する</a><button class="btn primary big" id="doAisho" type="button">相性を占う</button></div></div>
      <div id="todayTwo"></div>
      <div id="aishoRes"></div>
      ${pairCardHTML()}`;
    const two = () => {
      const A = byId($('#aA', sec).value), B = byId($('#aB', sec).value), box = $('#todayTwo', sec);
      if (A.id === B.id) { box.innerHTML = ''; return; }
      const t = now(), sa = dayScore(A, t), sb = dayScore(B, t), avg = Math.round((sa.scores[0] + sb.scores[0]) / 2), diff = Math.abs(sa.scores[0] - sb.scores[0]);
      const up = sa.scores[0] >= sb.scores[0] ? A : B, li = D.ELEM_INFO[(sa.luckyElem + sb.luckyElem) % 5];
      const msg = avg >= 78 ? 'ふたりとも星が明るい日。いっしょに新しいことを始めると、思い出に残る一日に。' : diff >= 15 ? `今日は<b>${esc(fullName(up))}</b>さんの星が強め。調子のよいほうが、そっと引っぱってあげて。` : avg >= 65 ? 'おだやかな日。ゆっくり話したり、おいしいものを食べたりがおすすめ。' : 'ふたりとも少しお疲れぎみ。今日は無理に予定を入れず、のんびり過ごすのが吉。';
      box.innerHTML = `<div class="card two"><h2>ふたりの今日 <span class="hint">${jpDate(t)}・毎日かわる</span></h2>
        <div class="two-row"><div><span>${esc(fullName(A))}</span><b class="num">${sa.scores[0]}<small>点</small></b><small class="sub">星「${sa.ts}」</small></div><div class="amp" aria-hidden="true">＆</div><div><span>${esc(fullName(B))}</span><b class="num">${sb.scores[0]}<small>点</small></b><small class="sub">星「${sb.ts}」</small></div></div>
        <p style="margin:var(--s3) 0 0">${msg}ふたりのラッキーカラーは<b>${li.color}</b>。</p>
        <div class="row end" style="margin-top:var(--s3)"><button class="btn" type="button" id="twoMonth">今月のおでかけ日和を見る</button></div><div id="twoCal"></div></div>`;
      $('#twoMonth', box).addEventListener('click', e => { twoMonth(A, B, $('#twoCal', box)); e.currentTarget.parentElement.remove(); });
    };
    two(); $('#aA', sec).addEventListener('change', two); $('#aB', sec).addEventListener('change', two);
    bindPairCard(sec, a);
    $('#doAisho', sec).addEventListener('click', () => {
      const A = byId($('#aA', sec).value), B = byId($('#aB', sec).value);
      const fb = $('#aB', sec).closest('.field'); fb.classList.remove('err'); const om = $('.msg', fb); if (om) om.remove();
      if (A.id === B.id) { fb.classList.add('err'); fb.insertAdjacentHTML('beforeend', '<span class="msg" role="alert">⚠ ひとりめと同じ人です。ふたりめに別の人を選んでください。</span>'); $('#aB', sec).focus(); return; }
      const aKey = `aisho|${[A.id, B.id].sort().join('|')}|${ymd(now())}`;
      const r = showAisho($('#aishoRes', sec), A, B, true);
      if (isNewKey(aKey)) { meet(r.cardId); save(); }
      addHistory({ key: `aisho|${[A.id, B.id].sort().join('|')}|${ymd(now())}`, type: 'aisho', title: `相性：${fullName(A)} × ${fullName(B)}`, sub: `相性 ${r.total}%`, data: {} });
    });
  }

  /* =========================================================
     ラッキー3連単
     ========================================================= */

  /* =========================================================
     まとめ鑑定書（すべての占いを重ねて文章にする）
     ========================================================= */
  const TH = [
    { name: 'のびる力', desc: '新しいことを始めて、まっすぐ伸びていく', tip: '新しい場所へ出かけたり、朝の時間に小さなことを始めたりする' },
    { name: 'かがやく力', desc: '気持ちを表に出して、まわりを明るくする', tip: '好きなことを言葉や形にして人に見せたり、明るい色を身につけたりする' },
    { name: 'ささえる力', desc: 'こつこつ積み上げて、人や場を支える', tip: '部屋を整えたり、毎日同じ時間に同じことを続けたりする' },
    { name: '見きわめる力', desc: 'よく考えて筋を通し、迷いを断ち切る', tip: 'やめることを1つ決めたり、決める期限を自分で決めたりする' },
    { name: '感じとる力', desc: '人の気持ちをくみとり、しなやかに流れる', tip: '音楽や水辺でゆっくりしたり、人の話を最後まで聞いたりする' }];
  const TH_PAIR = { '0-1': '思いついたらすぐ動き、その姿でまわりを引っぱる人', '0-2': '新しい芽を育て、根気よく実らせることができる人', '0-3': '思い切りのよさと冷静な判断をあわせ持ち、道を切りひらく人', '0-4': '柔らかな感性で流れを読み、のびのびと育っていく人', '1-2': '明るさと面倒見のよさで、人が自然と集まってくる人', '1-3': '情熱と理性を行き来できる、表現力のある人', '1-4': '豊かな感受性を、表現の力に変えられる人', '2-3': '堅実さと決断力をそなえた、頼れるまとめ役', '2-4': '人の気持ちをくみ、じっくり支えることができる人', '3-4': '鋭い観察眼と深い思いやりを持つ、静かな知恵の人' };
  const PY_TEXT = ['', ['始まりの年', '新しいことの種をまく', 1], ['協力の年', '人と手を組み、待つことを覚える', 0], ['表現の年', '楽しみながら自分を表に出す', 1], ['土台の年', '足もとを固め、地道に積み上げる', 0], ['変化の年', '思い切って動き、新しい風を入れる', 1], ['愛と責任の年', '家族や身近な人を大切にする', 0], ['学びの年', '立ち止まって内側を深める', 0], ['実りの年', 'これまでの努力が形になる', 1], ['しめくくりの年', '区切りをつけ、次の準備をする', 0]];
  const reduce9 = n => { while (n > 9) n = String(n).split('').reduce((a, b) => a + +b, 0); return n; };
  const SIGN_TH = { 火: 1, 地: 2, 風: 3, 水: 4 }, LP_TH = { 1: 0, 2: 4, 3: 1, 4: 2, 5: 0, 6: 2, 7: 3, 8: 3, 9: 4, 11: 4, 22: 2, 33: 4 }, KAKU_TH = [4, 0, 0, 1, 1, 2, 2, 3, 3, 4], PALM_TH = { 地の手: 2, 風の手: 3, 火の手: 1, 水の手: 4 }, SUIT_TH = { wands: 1, cups: 4, swords: 3, pentacles: 2 };
  function reportData(p) {
    const t = now(), dc = F.dailyCard(p.id, t.y, t.m, t.d), dcard = D.CARDS[dc.id];
    const sc = F.totalScore(p, t, { suit: dcard.suit, major: dcard.major, yes: dcard.yes, rev: dc.rev });
    const mk = sc.mk, ky = sc.ky, ld = sc.ld, as = F.astro(p.birth), lp = F.lifePath(p.birth.y, p.birth.m, p.birth.d), ns = nameStrokes(p), dm = D.DAY_MASTER[mk.dayMaster], pal = D.PALACE_TEXT[ld.palace];
    const jin = ns.kaku.jin, sou = ns.kaku.sou;
    // 性格を指す占い（それぞれを5つの力のどれかに置きかえる）
    const src = [['四柱推命の日主', `${F.STEMS[mk.dayMaster]}（${dm[0]}）`, mk.dmElem], ['四柱推命の五行', `${ELEM_NAMES[mk.strong]}がいちばん多い`, mk.strong], ['九星気学', ky.name, F.STAR_ELEM[ky.honmei]], ['太陽星座', as.sunName, SIGN_TH[as.sunElem]], ['月星座', as.moonName, SIGN_TH[as.moonElem]], ['数秘術', `ライフパス${lp}（${D.NUM_TEXT[lp][0]}）`, LP_TH[lp]], ['姓名判断の人格', `${jin}画`, KAKU_TH[jin % 10]]];
    if (p.palm && PALM_TH[p.palm.type] !== undefined) src.push(['手相', p.palm.type, PALM_TH[p.palm.type]]);
    const cnt = [0, 0, 0, 0, 0]; src.forEach(s => cnt[s[2]]++);
    const order = [0, 1, 2, 3, 4].sort((a, b) => cnt[b] - cnt[a] || a - b), top = order[0], sec2 = order[1];
    const missing = [0, 1, 2, 3, 4].filter(i => !cnt[i]);
    const py = reduce9(reduce9(p.birth.m) + reduce9(p.birth.d) + reduce9(t.y));
    const k = ymd(t), opened = state.daily[p.id] === k, kuji = state.kuji[`${p.id}|${k}`];
    const mine = p.id === state.mainId, dow = mine && state.history.find(h => h.type === 'dowse' && new Date(h.at).toDateString() === new Date().toDateString());
    const tar = mine && state.history.find(h => h.type === 'tarot' && h.data && h.data.picks && Date.now() - h.at < 30 * 864e5);
    return { t, p, dc, dcard, sc, mk, ky, ld, as, lp, ns, dm, pal, jin, sou, src, cnt, top, sec2, missing, py, opened, kuji, dow, tar };
  }
  function reportText(R, useName) {
    const { t, p, dc, dcard, sc, mk, ky, ld, as, lp, dm, pal, sou, src, cnt, top, sec2, missing, py, opened, kuji, dow, tar } = R;
    const who = useName ? `${p.mei || p.sei}さん` : 'あなた', ch = [];
    const names = i => src.filter(s => s[2] === i).map(s => s[0]);
    // 1. あなたという人
    let a = `${src.length}つの占いを「5つの力」に置きかえて重ねると、いちばん多くの占いが指したのは<b>「${TH[top].name}」</b>でした（${names(top).join('・')}の${cnt[top]}つ）。${TH[top].desc}力です。`;
    if (cnt[sec2] >= 2 && cnt[top] - cnt[sec2] <= 1) { const key = [top, sec2].sort().join('-'); a += `次に多い<b>「${TH[sec2].name}」</b>（${cnt[sec2]}つ）とあわせると、${who}は<b>${TH_PAIR[key]}</b>です。`; }
    else if (cnt[top] >= 4) a += `半分ちかくの占いが同じ力を指すのは、とてもはっきりした個性のしるしです。`;
    a += `<br>四柱推命では、${who}の芯は「${dm[0]}」。${dm[1]}九星は${ky.name}で${STAR_SHORT[ky.honmei]}を持ち、太陽は${as.sunName}、心のくせをあらわす月は${as.moonName}（${D.MOON_TEXT[as.moon]}タイプ）。数秘のライフパス${lp}は「${D.NUM_TEXT[lp][0]}」です。`;
    if (missing.length) { const m = missing[0]; a += `<br>反対に<b>「${TH[m].name}」</b>を指した占いはありませんでした。${mk.weak === m ? `四柱推命の五行でも足りないのは「${ELEM_NAMES[m]}」で、ふたつの見方の答えがそろっています。` : ''}この力は、${TH[m].tip}ことで少しずつ育ちます。`; }
    ch.push(['あなたという人', a]);
    // 2. 今年の流れ
    const P = PY_TEXT[py], kyAtk = pal[1] >= 4, kyDef = pal[1] <= 2;
    let b = `九星気学では、${ld.sajuYear}年は${ld.palace}に入る<b>「${pal[0]}」</b>（${'★'.repeat(pal[1])}${'☆'.repeat(5 - pal[1])}）。${pal[2]}<br>数秘術の個人年は<b>${py}「${P[0]}」</b>で、${P[1]}年です。`;
    b += kyAtk && P[2] ? '2つの占いがそろって「攻めの年」と言っています。やりたかったことに手をつけるなら今です。' : kyDef && !P[2] ? '2つの占いがそろって「守りの年」と言っています。広げるより、足もとを整えるほど後で大きく実ります。' : P[2] ? '九星は落ち着いた年、数秘は動く年と、答えが分かれました。大きな勝負は吉方位の月を選び、ふだんは小さく試すのがよさそうです。' : '九星は追い風、数秘は内を固める年と、答えが分かれました。追い風を「準備」に使うと、来年に大きくつながります。';
    const best = ld.best.length ? ld.best.join('・') : '';
    b += best ? `今月の最大吉方は<b>${best}</b>。そちらへの外出が運を後押しします。` : '今月は年と月の両方がそろう吉方位がないので、遠出より身近な場所で運を育てる月です。';
    ch.push([`${t.y}年の流れ`, b]);
    // 3. 今日
    const areas = ['恋愛運', '仕事運', '金運', '健康運', '対人運'], s5 = sc.scores.slice(1, 6), hi = s5.indexOf(Math.max(...s5)), lo = s5.indexOf(Math.min(...s5));
    let c = `今日（${t.m}月${t.d}日）の総合は<b>${sc.scores[0]}点</b>。いちばん高いのは${areas[hi]}（${s5[hi]}点）、気をつけたいのは${areas[lo]}（${s5[lo]}点）です。四柱推命の今日の星は「${sc.ts}」。${D.TSUHEN_TEXT[sc.ts]}数秘では${D.DAY_NUM_TEXT[sc.pd]}。月は${sc.ph.name}です。`;
    c += opened ? `<br>今日のカードは<b>「${dcard.name}」${dc.rev ? '（逆位置）' : ''}</b>。${dc.rev ? dcard.msgRev : dcard.msgUp}` + (SUIT_TH[dcard.suit] === top ? `このカードの力は、${who}のいちばんの持ち味「${TH[top].name}」と同じ向きです。今日は得意なやり方で進んでよい日です。` : SUIT_TH[dcard.suit] !== undefined ? `カードが求めているのは「${TH[SUIT_TH[dcard.suit]].name}」。ふだんの${who}とは少しちがう力を使うと、流れが開けます。` : '大アルカナが出た日は、小さな出来事が大きな意味を持ちやすい日です。') : '<br>今日のカードはまだめくっていません。ホームでめくると、この鑑定書にも入ります。';
    if (kuji) c += `おみくじは<b>${kuji.rank}</b>。`;
    if (dow) c += `振り子にたずねた答えは「${esc(dow.title.replace('振り子：', ''))}」${dow.sub && dow.sub !== '心の中の質問' ? `（${esc(dow.sub)}）` : ''}でした。`;
    const bio = sc.bio; c += bio.body < -50 || bio.mind < -50 ? 'バイオリズムは低めなので、今日は無理をせず早めに休むのが開運です。' : bio.body > 50 && bio.mind > 50 ? 'バイオリズムは体も心も好調。動いた分だけ運がついてきます。' : '';
    ch.push(['今日のあなた', c]);
    // 4. 最近のタロット
    if (tar) {
      const sp = D.SPREADS[tar.data.spread] || { name: 'タロット', pos: [] }, pk = tar.data.picks, maj = pk.filter(o => D.CARDS[o.id].major).length, rev = pk.filter(o => o.rev).length;
      const st = [0, 0, 0, 0, 0]; pk.forEach(o => { const v = SUIT_TH[D.CARDS[o.id].suit]; if (v !== undefined) st[v]++; }); const sm = st.indexOf(Math.max(...st));
      let d = `${new Date(tar.at).getMonth() + 1}月${new Date(tar.at).getDate()}日の${sp.name}${tar.data.q ? `「${esc(tar.data.q)}」` : ''}では、${pk.map((o, i) => `${sp.pos[i] ? `「${sp.pos[i]}」に` : ''}${D.CARDS[o.id].name}${o.rev ? '（逆）' : ''}（${o.rev ? D.CARDS[o.id].rev : D.CARDS[o.id].up}）`).join('、')}が出ました。`;
      const lastC = D.CARDS[pk[pk.length - 1].id], lastR = pk[pk.length - 1].rev;
      if (pk.length >= 2) d += `${sp.pos[pk.length - 1] ? `しめくくりの「${sp.pos[pk.length - 1]}」` : '最後のカード'}は${lastC.name}。${lastR ? lastC.msgRev : lastC.msgUp}`;
      if (pk.length >= 3) d += maj / pk.length >= .5 ? '大アルカナが多く、いまは人生の節目にいることを示しています。' : maj ? '' : '小アルカナだけの展開で、日々の工夫で動かせる問題だと読めます。';
      if (pk.length >= 3 && rev / pk.length >= .5) d += '逆位置が多いのは、力が内にこもっているしるし。いったん立ち止まると流れが変わります。';
      if (Math.max(...st) >= 2) d += sm === top ? `スートが指す力は「${TH[sm].name}」で、${who}の持ち味と同じ。得意なやり方で乗りこえられる問題です。` : `スートが指す力は「${TH[sm].name}」。ふだんの${who}があまり使わない力が求められています。${TH[sm].tip}ことが、答えへの近道になりそうです。`;
      ch.push(['最近のタロットが語ること', d]);
    }
    // 5. 手相
    if (p.palm) ch.push(['手のひらが語ること', `${p.palm.type ? `手の形は<b>${p.palm.type}</b>${PALM_TH[p.palm.type] === top ? `。ほかの占いと同じく「${TH[top].name}」を指しています` : ''}。` : ''}${Object.entries(p.palm.lines).map(([k, v]) => `${{ life: '生命線', head: '頭脳線', heart: '感情線', fate: '運命線' }[k]}は${esc(v)}`).join('、')}。手相スコアは${p.palm.total}点です。`]);
    // 6. 開運
    const ei = D.ELEM_INFO[mk.weak], kl = F.kakuLuck(sou).rank;
    ch.push(['ルナからの開運アドバイス', `<ul><li><b>色と場所</b>：足りない五行「${ELEM_NAMES[mk.weak]}」を補う<b>${ei.color}</b>のものを身につけ、<b>${ei.place}</b>で過ごす時間を少し増やす。</li><li><b>方位</b>：${best ? `今月は<b>${best}</b>へ出かける` : `今年の吉方位（${ld.year.dirs.filter(d => d.good).map(d => d.name).join('・') || 'なし'}）を覚えておき、月がそろったときに出かける`}。</li><li><b>持ち味を使う</b>：「${TH[top].name}」が${who}の強み。迷ったら${TH[top].desc}方を選ぶ。</li><li><b>名前の力</b>：総格${sou}画は「${kl}」。${kl.includes('吉') ? '名前が長い目で見て後押ししてくれます。' : '名前に頼らず、行動と吉方位で運を育てる人です。'}</li></ul>`]);
    ch.push(['むすび', `いくつもの占いが、ちがう道すじから同じ「${TH[top].name}」にたどり着きました。占いは地図のようなもの。どの道を歩くかを決めるのは、いつも${who}自身にゃ。`]);
    return ch;
  }
  const stripTags = h => h.replace(/<li>/g, '・').replace(/<br>|<\/li>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{2,}/g, '\n').trim();
  function aiPrompt(R, useName) {
    const { t, p, sc, mk, ky, ld, as, lp, dm, pal, jin, sou, src, py, opened, dcard, dc, kuji, dow, tar } = R;
    const L = [];
    L.push(`相談者：${useName ? `${p.mei || p.sei}さん` : '（名前は伏せます）'}／鑑定日：${t.y}年${t.m}月${t.d}日`);
    L.push(`四柱推命：日主 ${F.STEMS[mk.dayMaster]}（${dm[0]}）。五行は${mk.count.map((v, i) => ELEM_NAMES[i] + v).join('・')}、最多「${ELEM_NAMES[mk.strong]}」、不足「${ELEM_NAMES[mk.weak]}」。今日の通変星「${sc.ts}」`);
    L.push(`九星気学：本命星 ${ky.name}・月命星 ${ky.getsumeiName}。${ld.sajuYear}年は${ld.palace}で「${pal[0]}」（5段階で${pal[1]}）。今月の最大吉方：${ld.best.join('・') || 'なし'}`);
    L.push(`西洋占星術：太陽 ${as.sunName}（${as.sunElem}）・月 ${as.moonName}（${as.moonElem}）`);
    L.push(`数秘術：ライフパス ${lp}（${D.NUM_TEXT[lp][0]}）・個人年 ${py}・今日のパーソナルデー ${sc.pd}`);
    L.push(`姓名判断：人格 ${jin}画（${F.kakuLuck(jin).rank}）・総格 ${sou}画（${F.kakuLuck(sou).rank}）`);
    if (p.palm) L.push(`手相：${p.palm.type || '形は不明'}。${Object.entries(p.palm.lines).map(([k, v]) => `${{ life: '生命線', head: '頭脳線', heart: '感情線', fate: '運命線' }[k]}「${v}」`).join('・')}`);
    L.push(`今日の運勢：総合${sc.scores[0]}・恋愛${sc.scores[1]}・仕事${sc.scores[2]}・金運${sc.scores[3]}・健康${sc.scores[4]}・対人${sc.scores[5]}（100点満点）。月相 ${sc.ph.name}`);
    if (opened) L.push(`今日のカード：${dcard.name}${dc.rev ? '（逆位置）' : '（正位置）'}`);
    if (kuji) L.push(`今日のおみくじ：${kuji.rank}`);
    if (dow) L.push(`今日の振り子ダウジング：${dow.sub}→${dow.title.replace('振り子：', '')}`);
    if (tar) { const sp = D.SPREADS[tar.data.spread] || { name: 'タロット', pos: [] }; L.push(`最近のタロット（${sp.name}${tar.data.q ? `・質問「${tar.data.q}」` : ''}）：${tar.data.picks.map((o, i) => `${sp.pos[i] || ''}=${D.CARDS[o.id].name}${o.rev ? '（逆）' : ''}`).join('、')}`); }
    L.push(`このアプリでの読み：性格を指す占いを5つの力に置きかえると、${src.map(s => `${s[0]}→${TH[s[2]].name}`).join('、')}`);
    return `あなたは、やさしく前向きな占い師です。次の占いの結果「だけ」をもとに、相談者への総合鑑定文を日本語で書いてください。

# 書き方
- 見出しは「あなたという人」「今年の流れ」「今日のあなた」「開運のヒント」の4つ（タロットや手相があれば、関係する見出しの中で触れる）
- 全体で800〜1200字。です・ます調で、中学生にも読める言葉で
- いくつかの占いが同じことを指しているところは「重なり」として強調し、食いちがうところは「両面」として前向きに読む
- 結果にないこと（生年月日・家族・仕事の中身など）は想像で足さない
- 病気・お金・進路などの大事な判断を、占いで決めつけない

# 占いの結果
${L.map(x => '- ' + x).join('\n')}`;
  }
  let reportName = false;
  function viewReport(sec) {
    if (!me()) return needProfile(sec, 'まとめ鑑定書');
    const p = byId(totalPid) || me(); totalPid = p.id;
    const R = reportData(p), ch = reportText(R, true), saved = (state.reports || {})[p.id];
    const plain = `星詠みの館 まとめ鑑定書（${fullName(p)} さん・${jpDate(R.t)}）\n\n` + ch.map(([h, b]) => `■${h}\n${stripTags(b)}`).join('\n\n');
    const hasLocal = 'LanguageModel' in window;
    sec.innerHTML = `<div class="page-h"><h1>まとめ鑑定書</h1><p>四柱推命・九星・星座・数秘・姓名判断・手相・タロット・今日の運勢を重ねて、ひとつの文章にまとめます。</p></div>
      ${profilePicker(p.id)}
      ${teller(`${R.src.length}つの占いを重ねて読んだにゃ。いちばん多くの占いが指したのは「${TH[R.top].name}」だったにゃ。`)}
      <div class="card gold report"><h2>${esc(fullName(p))} さんの鑑定書 <span class="hint">${jpDate(R.t)}</span></h2>
        <div class="th-bars" aria-label="5つの力に置きかえた占いの数">${TH.map((x, i) => `<div class="bar-row"><span>${x.name}</span><span class="track"><span class="fill" data-w="${Math.round(R.cnt[i] / R.src.length * 100)}"></span></span><span class="v num">${R.cnt[i]}つ</span></div>`).join('')}</div>
        ${ch.map(([h, b]) => `<h3>${h}</h3><p>${b}</p>`).join('').replace(/<p>(<ul>[\s\S]*?<\/ul>)<\/p>/g, '$1')}
        <details class="th-how"><summary>「5つの力」の読み方</summary><p class="sub">占いどうしは言葉がちがうので、それぞれの結果を五行の考え方で5つの力に置きかえて数えています。木＝のびる、火＝かがやく、土＝ささえる、金＝見きわめる、水＝感じとる。星座の火・地・風・水、数秘のライフパス、姓名判断の人格の画数（下1けた）、手の形も同じように置きかえます。</p>
        <ul class="sub">${R.src.map(s => `<li>${s[0]}：${esc(s[1])} → ${TH[s[2]].name}</li>`).join('')}</ul></details>
        <div class="row end"><button class="btn" type="button" id="repCopy">鑑定書の文をコピー</button></div></div>
      ${saved ? `<div class="card" id="aiSaved"><h2>AIが書いた鑑定文 <span class="hint">${new Date(saved.at).toLocaleDateString('ja-JP')}に保存</span></h2><div class="ai-text">${esc(saved.text).replace(/\n/g, '<br>')}</div><div class="row end"><button class="btn ghost" type="button" id="aiDel">消す</button></div></div>` : ''}
      <div class="card"><h2>AIにもっと自然な文章にしてもらう</h2>
        <p>上の結果を、AIへの頼み文にまとめました。コピーして、ふだん使っているAI（ChatGPT・Claude・Gemini など）に貼ってください。<b>生年月日は入れず、占いの結果だけ</b>を渡します。</p>
        <label class="check"><input type="checkbox" id="aiName" ${reportName ? 'checked' : ''}>名前（下の名前）も入れる</label>
        <details><summary>頼み文の中身を見る</summary><pre class="ai-prompt" id="aiPrompt">${esc(aiPrompt(R, reportName))}</pre></details>
        <div class="row end" style="flex-wrap:wrap"><a class="btn" href="https://chatgpt.com/" target="_blank" rel="noopener">ChatGPT を開く</a><a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener">Claude を開く</a><a class="btn" href="https://gemini.google.com/app" target="_blank" rel="noopener">Gemini を開く</a><button class="btn primary" type="button" id="aiCopy">頼み文をコピー</button></div>
        ${hasLocal ? `<div class="note info" id="aiLocalRow" hidden style="margin-top:var(--s3)"><b>この端末のAIでも書けます</b><span>ブラウザに入っているAIを使います。外へは何も送りません（初回はAIの準備に時間がかかります）。</span><button class="btn" type="button" id="aiLocal">この端末のAIで書く</button></div><div id="aiLocalOut" class="ai-text" aria-live="polite"></div>` : ''}
        <h3>AIの返事を保存する</h3>
        <div class="field"><label for="aiPaste">AIが書いた文章を貼りつけ</label><textarea id="aiPaste" rows="5" placeholder="ここに貼ると、この鑑定書と一緒に保存できます"></textarea><p class="msg" id="aiErr" hidden></p></div>
        <div class="row end"><button class="btn" type="button" id="aiSave">貼った文章を保存</button></div></div>`;
    animateBars(sec);
    const pp = $('#pp', sec); if (pp) pp.addEventListener('change', () => { totalPid = pp.value; route(); });
    $('#repCopy', sec).addEventListener('click', () => navigator.clipboard.writeText(plain).then(() => toast('鑑定書の文をコピーしました'), () => toast('コピーできませんでした')));
    $('#aiName', sec).addEventListener('change', e => { reportName = e.target.checked; $('#aiPrompt', sec).textContent = aiPrompt(R, reportName); });
    $('#aiCopy', sec).addEventListener('click', () => navigator.clipboard.writeText(aiPrompt(R, reportName)).then(() => toast('頼み文をコピーしました。AIの入力欄に貼ってください'), () => toast('コピーできませんでした。「頼み文の中身を見る」から選んでコピーしてください')));
    const keep = (text, src) => { state.reports = state.reports || {}; const old = state.reports[p.id]; state.reports[p.id] = { at: Date.now(), text: text.trim().slice(0, 6000), src }; save(); addHistory({ type: 'report', title: 'まとめ鑑定書（AIの文章）', sub: fullName(p) }); route(); if (old) toastUndo('AIの文章を保存しました（前の文章と入れかえ）', () => { state.reports[p.id] = old; save(); route(); }); else toast('AIの文章を保存しました'); };
    $('#aiSave', sec).addEventListener('click', () => { const v = $('#aiPaste', sec).value; if (v.trim().length < 20) { const m = $('#aiErr', sec); m.hidden = false; m.textContent = '⚠ AIの返事を貼りつけてから保存してください（20字以上）'; $('#aiPaste', sec).focus(); return; } keep(v, 'paste'); });
    const ad = $('#aiDel', sec); if (ad) ad.addEventListener('click', () => { const old = state.reports[p.id]; delete state.reports[p.id]; save(); route(); toastUndo('AIの文章を消しました', () => { state.reports[p.id] = old; save(); route(); }); });
    const al = $('#aiLocal', sec);
    if (al) LanguageModel.availability({ expectedInputs: [{ type: 'text', languages: ['ja'] }], expectedOutputs: [{ type: 'text', languages: ['ja'] }] }).then(a => { if (a !== 'unavailable') $('#aiLocalRow', sec).hidden = false; }, () => {});
    if (al) al.addEventListener('click', async () => {
      const out = $('#aiLocalOut', sec), opt = { expectedInputs: [{ type: 'text', languages: ['ja'] }], expectedOutputs: [{ type: 'text', languages: ['ja'] }] };
      al.disabled = true; out.textContent = 'AIを準備しています…';
      try {
        if ((await LanguageModel.availability(opt)) === 'unavailable') throw new Error('この端末では使えません');
        const s = await LanguageModel.create({ ...opt, monitor(m) { m.addEventListener('downloadprogress', e => { out.textContent = `AIを準備しています… ${Math.round(e.loaded * 100)}%`; }); } });
        let txt = ''; out.textContent = '';
        for await (const c of s.promptStreaming(aiPrompt(R, reportName))) { txt += c; out.textContent = txt; }
        s.destroy && s.destroy();
        out.insertAdjacentHTML('afterend', '<div class="row end" id="aiLocalKeep"><button class="btn" type="button">この文章を保存</button></div>');
        $('#aiLocalKeep button', sec).addEventListener('click', () => keep(txt, 'local'));
      } catch (e) { out.textContent = `この端末のAIは使えませんでした（${e.message || e}）。頼み文をコピーして、ふだんのAIに貼ってください。`; }
      al.disabled = false;
    });
  }
  const VENUES = { 中央競馬: ['札幌', '函館', '福島', '新潟', '東京', '中山', '中京', '京都', '阪神', '小倉'], 地方競馬: ['帯広（ばんえい）', '門別', '盛岡', '水沢', '浦和', '船橋', '大井', '川崎', '金沢', '笠松', '名古屋', '園田', '姫路', '高知', '佐賀'] };
  const K = { date: null, venue: '東京', race: 11, heads: 16, pid: null, useCard: true, shake: 0 };
  function viewKeiba(sec) {
    if (!me()) return needProfile(sec, 'ラッキー3連単');
    const t = now(); K.date = K.date || ymd(t); const p = byId(K.pid) || me(); K.pid = p.id;
    sec.innerHTML = `<div class="page-h"><h1>ラッキー3連単</h1><p>今日の運勢・生年月日・名前の数から、ラッキーな馬番を3つ導きます。</p></div>
      ${teller(pickLine('keiba'))}
      <div class="note warn"><b>⚠ 遊びです</b><span>占いで出した数字で、レースの予想ではありません。馬券は20歳から。買うときは無理のない金額で楽しんでください。</span></div>
      <form class="card" id="kform">
        <div class="fields3">
          <div class="field"><label for="kdate">開催日</label><input id="kdate" type="date" value="${K.date}"></div>
          <div class="field"><label for="kvenue">競馬場</label><select id="kvenue">${Object.entries(VENUES).map(([g, vs]) => `<optgroup label="${g}">${vs.map(v => `<option ${v === K.venue ? 'selected' : ''}>${v}</option>`).join('')}</optgroup>`).join('')}</select></div>
          <div class="field"><label for="krace">レース</label><select id="krace">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === K.race ? 'selected' : ''}>${i + 1}R</option>`).join('')}</select></div>
          <div class="field"><label for="kheads">出走頭数</label><select id="kheads">${Array.from({ length: 14 }, (_, i) => i + 5).map(n => `<option value="${n}" ${n === K.heads ? 'selected' : ''}>${n}頭</option>`).join('')}</select><p class="help">出馬表で確かめて合わせてください。</p></div>
          <div class="field"><label for="kwho">だれの運で占う？</label><select id="kwho">${state.profiles.map(q => `<option value="${q.id}" ${q.id === p.id ? 'selected' : ''}>${esc(fullName(q))}</option>`).join('')}</select></div>
          <div class="field"><span class="lbl">タロットの後押し</span><label class="check"><input type="checkbox" id="kcard" ${K.useCard ? 'checked' : ''}>カードを1枚引いて運を足す</label></div>
        </div>
        <div class="row end"><button class="btn primary big" type="submit"><svg aria-hidden="true"><use href="#i-horse"/></svg>ラッキー3連単を出す</button></div>
      </form>
      <div id="kres"></div>`;
    $('#kform', sec).addEventListener('submit', e => {
      e.preventDefault();
      K.date = $('#kdate', sec).value || ymd(t); K.venue = $('#kvenue', sec).value; K.race = +$('#krace', sec).value; K.heads = +$('#kheads', sec).value; K.pid = $('#kwho', sec).value; K.useCard = $('#kcard', sec).checked; K.shake = 0;
      runKeiba(sec);
    });
  }
  function runKeiba(sec) {
    const p = byId(K.pid), date = parseYmd(K.date);
    const ns = nameStrokes(p);
    let cardId, rev = false;
    if (K.useCard) { const r = F.rng(`umacard|${p.id}|${K.date}|${K.venue}|${K.race}|${K.shake}`); cardId = Math.floor(r() * 78); rev = r() < .3; }
    const res = F.luckyTrifecta({ profile: { id: p.id, birth: p.birth, nameStrokes: ns.kaku.sou }, date, venue: K.venue, race: K.race, heads: K.heads, cardId, extraSeed: K.shake || '' });
    const box = $('#kres', sec);
    const w = n => `<span class="waku w${F.wakuOf(n, K.heads)}">${n}</span>`;
    box.innerHTML = `<div class="card gold" aria-live="polite">
      <h2>${jpDate(date)} ${esc(K.venue)} ${K.race}R <span class="hint">${esc(fullName(p))} さんの運・${K.heads}頭立て</span></h2>
      <div class="reel-wrap">${['1着', '2着', '3着'].map((l, i) => `${i ? '<span class="arrow" aria-hidden="true">→</span>' : ''}<div class="reel spin" id="reel${i}"><span class="rank">${l}</span><span class="n num">?</span></div>`).join('')}</div>
      <div id="kdetail" hidden>
        <p style="text-align:center;margin:0 0 var(--s4)">ラッキー3連単 <b style="font-size:var(--fs-h2);color:var(--accent-text)" class="num">${res.first} → ${res.second} → ${res.third}</b>　星の後押し <b class="num">${res.luck}%</b></p>
        <div class="grid2">
          <div><h3>この数字になった理由</h3><ol class="why" style="padding-left:1.2em;margin:0">${res.picks.map((x, i) => `<li><b>${['1着', '2着', '3着'][i]} ${w(x.n)}</b>（${x.waku}枠）…${x.why.join('、')}</li>`).join('')}</ol>
            ${K.useCard ? `<div style="display:flex;gap:var(--s3);align-items:center;margin-top:var(--s3)">${cardHTML(cardId, { rev, attrs: 'id="kcardEl" style="--cw:72px"' })}<p style="margin:0;font-size:var(--fs-sm)">後押しのカード：<b>${esc(D.CARDS[cardId].name)}${rev ? '（逆位置）' : ''}</b><br>${rev ? D.CARDS[cardId].rev : D.CARDS[cardId].up}</p></div>` : ''}
          </div>
          <div><h3>もう少し広げるなら</h3>
            <div class="formation"><span class="sub">1着</span><span class="ws">${res.form.a.map(w).join('')}</span><span class="sub">2着</span><span class="ws">${res.form.b.map(w).join('')}</span><span class="sub">3着</span><span class="ws">${res.form.c.map(w).join('')}</span></div>
            <p style="margin:var(--s2) 0">フォーメーション <b class="num">${res.formPts}点</b>／ボックス ${res.box.map(w).join(' ')} <b class="num">${res.box.length * (res.box.length - 1) * (res.box.length - 2)}点</b></p>
          </div>
        </div>
        <h3>馬番ごとの星の力</h3>
        <div class="powers">${res.weights.map(x => `<div class="bar-row"><span>${w(x.n)}</span><span class="track"><span class="fill" data-w="${x.power}"></span></span><span class="v num">${x.power}</span></div>`).join('')}</div>
        <canvas id="ticket" width="900" height="440" class="ticket-preview" aria-label="ラッキー3連単の画像"></canvas>
        <div class="row end" style="margin-top:var(--s3)">
          <button class="btn" id="kshake" type="button"><svg aria-hidden="true"><use href="#i-redo"/></svg>運命を揺らす（引き直し）</button>
          <button class="btn primary" id="ksave" type="button"><svg aria-hidden="true"><use href="#i-save"/></svg>画像で保存</button>
        </div>
      </div></div>`;
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const finals = [res.first, res.second, res.third];
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    finals.forEach((n, i) => {
      const reel = $('#reel' + i, box), num = $('.n', reel);
      const iv = setInterval(() => { num.textContent = 1 + Math.floor(Math.random() * K.heads); sfx('tick'); }, 70);
      setTimeout(() => {
        clearInterval(iv); reel.classList.remove('spin'); num.textContent = n;
        reel.style.borderColor = `var(--w${F.wakuOf(n, K.heads)})`; sfx('pick');
        if (i === 2) { sfx('fanfare'); $('#kdetail', box).hidden = false; animateBars(box); drawTicket($('#ticket', box), p, date, res); }
      }, reduce ? 10 : 900 + i * 650);
    });
    $('#kshake', box).addEventListener('click', () => { K.shake++; runKeiba(sec); });
    $('#ksave', box).addEventListener('click', () => downloadCanvas($('#ticket', box), `ラッキー3連単_${K.date}_${K.venue}${K.race}R.png`));
    const kc = $('#kcardEl', box); if (kc) kc.addEventListener('click', () => openCard(cardId, rev));
    if (K.useCard && isNewKey(`keiba|${p.id}|${K.date}|${K.venue}|${K.race}`)) { meet(cardId); save(); }
    addHistory({ key: `keiba|${p.id}|${K.date}|${K.venue}|${K.race}`, type: 'keiba', title: `ラッキー3連単 ${K.venue}${K.race}R`, sub: `${res.first}→${res.second}→${res.third}（${date.m}/${date.d}・${fullName(p)}）`, data: { date: K.date, venue: K.venue, race: K.race, combo: [res.first, res.second, res.third] } });
  }
  async function drawTicket(cv, p, date, res) {
    await fontsFor(jpDate(date) + K.venue + '星詠みラッキー3連単着星の後押し｜ボックス・占いによる遊びの数字です（馬券ではありません）R%→');
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    frameCanvas(ctx, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f2cf7a'; ctx.font = '900 40px "Zen Old Mincho",serif'; ctx.fillText('星詠み ラッキー3連単', W / 2, 78);
    ctx.fillStyle = '#f3eedf'; ctx.font = '700 26px "BIZ UDPGothic",sans-serif'; ctx.fillText(`${jpDate(date)}　${K.venue} ${K.race}R`, W / 2, 124);
    const cols = { 1: ['#f4f4f0', '#111'], 2: ['#1b1b1b', '#fff'], 3: ['#d23c32', '#fff'], 4: ['#2f62c9', '#fff'], 5: ['#f2cf2e', '#111'], 6: ['#2e9b52', '#fff'], 7: ['#f08a24', '#111'], 8: ['#f29bb8', '#111'] };
    [res.first, res.second, res.third].forEach((n, i) => {
      const x = W / 2 - 300 + i * 300, y = 170, [bg, fg] = cols[F.wakuOf(n, K.heads)];
      ctx.fillStyle = bg; ctx.strokeStyle = '#e6bc55'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - 80, y, 160, 150, 18) : ctx.rect(x - 80, y, 160, 150); ctx.fill(); ctx.stroke();
      ctx.fillStyle = fg; ctx.font = '900 96px "Zen Old Mincho",serif'; ctx.fillText(String(n), x, y + 112);
      ctx.fillStyle = '#c3bfd6'; ctx.font = '700 22px "BIZ UDPGothic",sans-serif'; ctx.fillText(['1着', '2着', '3着'][i], x, y - 10);
      if (i < 2) { ctx.fillStyle = '#e6bc55'; ctx.font = '900 46px sans-serif'; ctx.fillText('→', x + 150, y + 92); }
    });
    ctx.fillStyle = '#f3eedf'; ctx.font = '22px "BIZ UDPGothic",sans-serif';
    ctx.fillText(`星の後押し ${res.luck}%　｜　ボックス ${res.box.join('・')}`, W / 2, 372);
    ctx.fillStyle = '#9592b3'; ctx.font = '18px "BIZ UDPGothic",sans-serif';
    ctx.fillText('占いによる遊びの数字です（馬券ではありません）', W / 2, 408);
  }

  /* =========================================================
     おみくじ
     ========================================================= */
  const KUJI_RANK = [['大吉', 16], ['中吉', 20], ['小吉', 20], ['吉', 20], ['末吉', 14], ['凶', 10]];
  const KUJI_ITEMS = {
    願い事: ['思いのままにかなう', '時間はかかるがかなう', '人の助けでかなう', '欲を出さなければかなう', '焦らず待てばかなう', 'いまは時期でない、準備を'],
    待ち人: ['すぐ来る、うれしい便りあり', '来る、連絡を待て', '遅れて来る', '思わぬ所から来る', '来ないが別の縁あり', '自分から会いに行け'],
    失せ物: ['すぐ見つかる', '低い所にある', '人に聞け', '出てくるが時間がかかる', '見つけにくい、整理せよ', 'あきらめた頃に出る'],
    恋愛: ['想いが通じる', '素直になれば実る', '友だちの縁から', '焦らず育てよ', '言葉を選べ', 'いまは自分みがきの時'],
    学問: ['努力が実る', '基本に返れば伸びる', '仲間と学べ', '集中すればよし', '油断するな', '計画を立て直せ'],
    商売: ['大いに利あり', '堅実にすれば利あり', '人の縁で利あり', '小さく始めよ', '急ぐと損', '守りに徹せよ'],
    旅行: ['東へ行くとよし', '近場でよし', '友と行けば吉', '日帰りが吉', '忘れ物に注意', '予定は余裕をもて'],
    健康: ['すこぶる良好', '早寝早起きで吉', '軽い運動が吉', '食べすぎ注意', '無理をするな', '休むことが薬']
  };
  let kujiJust = false;
  function viewOmikuji(sec) {
    const p = me(), t = now(), key = `${p ? p.id : 'guest'}|${ymd(t)}`;
    const drawn = state.kuji[key];
    const justDrew = kujiJust; kujiJust = false;
    sec.innerHTML = `<div class="page-h"><h1>おみくじ</h1><p>1日1回の運だめし。日付が変わると、また引けます。</p></div>
      ${teller(drawn ? (justDrew ? `今日は<b>${drawn.rank}</b>だにゃ！ ${['大吉', '中吉'].includes(drawn.rank) ? 'すばらしい一日になるにゃ。' : drawn.rank === '凶' ? '凶は「これから上がるだけ」のしるしにゃ。' : '小さな幸せを見つける日にゃ。'}` : '今日のおみくじはもう引いたにゃ。また明日にゃ。') : pickLine('omikuji'))}
      <div class="card" style="text-align:center">
        ${drawn ? kujiHTML(drawn) : `<button class="omikuji-box" id="kujiBox" type="button" aria-label="おみくじを振る"><svg viewBox="0 0 120 200" width="120" height="200" aria-hidden="true"><defs><linearGradient id="kg" x1="0" x2="1"><stop offset="0" stop-color="#8e2a1c"/><stop offset=".5" stop-color="#c8432e"/><stop offset="1" stop-color="#8e2a1c"/></linearGradient></defs><rect x="58" y="4" width="6" height="30" fill="#e8d6a8"/><path d="M20 30 L100 30 L108 190 L12 190 Z" fill="url(#kg)" stroke="#e6bc55" stroke-width="3"/><rect x="38" y="70" width="44" height="90" rx="4" fill="#f5efe0"/><text x="60" y="104" font-size="26" text-anchor="middle" font-family="serif" font-weight="900" fill="#8e2a1c">御</text><text x="60" y="140" font-size="26" text-anchor="middle" font-family="serif" font-weight="900" fill="#8e2a1c">籤</text></svg></button>
        <button class="btn primary big" id="kujiGo" type="button">おみくじを引く</button>`}
      </div>`;
    const go = () => {
      const r = F.rng(`kuji|${key}`);
      let x = r() * 100, rank = '吉';
      for (const [k, w] of KUJI_RANK) { x -= w; if (x <= 0) { rank = k; break; } }
      const tier = KUJI_RANK.findIndex(k => k[0] === rank);
      const items = Object.fromEntries(Object.entries(KUJI_ITEMS).map(([k, arr]) => [k, arr[Math.min(5, Math.max(0, tier + Math.floor(r() * 3) - 1))]]));
      const no = 1 + Math.floor(r() * 99);
      const res = { rank, items, no };
      const btn = $('#kujiGo', sec); btn.disabled = true;
      $('#kujiBox', sec).classList.add('shake'); for (let i = 0; i < 6; i++) setTimeout(() => sfx('tick'), i * 250);
      setTimeout(() => { state.kuji[key] = res; save(); sfx(tier <= 1 ? 'fanfare' : 'bell'); addHistory({ type: 'kuji', title: `おみくじ：${rank}`, sub: `第${no}番`, data: {} }); kujiJust = true; route(); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 10 : 1600);
    };
    const g = $('#kujiGo', sec); if (g) { g.addEventListener('click', go); $('#kujiBox', sec).addEventListener('click', go); }
  }
  function kujiHTML(k) {
    return `<div class="kuji"><p style="margin:0;font-weight:700">第${k.no}番</p><div class="rank">${k.rank}</div><dl>${Object.entries(k.items).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></div>`;
  }

  /* =========================================================
     履歴
     ========================================================= */
  function addHistory(h) {
    if (h.key) { const i = state.history.findIndex(x => x.key === h.key); if (i >= 0) { const old = state.history.splice(i, 1)[0]; h = { ...h, hit: old.hit }; } }
    state.history.unshift({ id: uid(), at: Date.now(), ...h }); state.history = state.history.slice(0, 120); save();
    errand(h.type);
  }
  function meet(id) { state.met[id] = (state.met[id] || 0) + 1; }
  /* ---------- ルナのおつかい（1日3つ） ---------- */
  const ERRANDS = { tarot: ['タロットを1回引く', '#tarot'], palm: ['手相を見てもらう', '#palm'], aisho: ['だれかとの相性を見る', '#aisho'], keiba: ['ラッキー3連単を出す', '#keiba'], kuji: ['おみくじを引く', '#omikuji'], diary: ['今日のカードの日記をつける', '#home'], letter: ['ルナの手紙を読む', '#letter'], zukan: ['カード図鑑をながめる', '#zukan'], total: ['総合鑑定を見る', '#total'], pair: ['相性リンクを作る', '#aisho'], dowse: ['振り子にたずねる', '#dowsing'] };
  const LUNA_SECRET = ['実はね、ルナは月の満ち欠けで毛の色が少し変わるにゃ。', 'カードは、あなたが迷ったときほど本当のことを言うにゃ。', '今日いちばんの開運は「ありがとう」を3回言うことにゃ。', 'ルナのお気に入りのカードは「星」。見るとしっぽがふくらむにゃ。', 'よい運は、半分くらい人に分けるとふえるにゃ。', '占いの館の地下には、まだ誰も見たことのないカードが眠っているらしいにゃ…。', '今夜は窓から空を見て。星がひとつ、あなたに手をふってるにゃ。',
    'ルナが館に来たのは、流れ星が7つ続けて落ちた夜だったにゃ。', '水晶玉は、のぞく人の気分で色が変わるにゃ。今日は何色に見える？', '「塔」のカードは怖がられるけど、本当は古い殻をこわしてくれる友だちにゃ。', 'ルナは占いの前に、かならず前足をなめて身を清めるにゃ。', '館の時計は、満月の夜だけ1分おくれるにゃ。だれも理由を知らないにゃ。', '迷ったら、右の道。…というのは、ルナの気分にゃ。', '9番の「隠者」のランプには、ルナのひげが1本入っているらしいにゃ。',
    'カードを切るときに鼻歌を歌うと、カードのごきげんがよくなるにゃ。', '「愚者」の犬とルナは、昔ちょっとだけけんかしたことがあるにゃ。', 'よく当たる日は、たいてい朝ごはんをちゃんと食べた日にゃ。', 'ルナのしっぽの先の白い毛は、願いを1つかなえた数だけ増えるらしいにゃ。', '星座は、遠い昔の人がつくった「空の絵本」にゃ。', '金運を上げたいなら、まずお財布のレシートを出すことにゃ。',
    '館のカーテンは、新月の日にだけ洗うにゃ。', '「世界」のカードを引いた日は、ルナもこっそりお祝いのかつおぶしを食べるにゃ。', '同じカードが何度も出るのは、そのカードが言いたいことがある合図にゃ。', 'ルナの好きな方位は北東。理由は、そっちにおいしい魚屋さんがあるからにゃ。', '占いは地図みたいなもの。どの道を歩くかは、あなたが決めるにゃ。', 'ルナは雷が苦手。でも「雷」の三碧木星の人は大好きにゃ。',
    '館の床下には、昔の占い師が残した78枚目の…あれ、77枚だったかにゃ？', '眠れない夜は、羊じゃなくて星を数えるとよく眠れるにゃ。', 'この手帳をここまで読んだあなたに、ルナからの本当のひみつ。「あなたは、思っているよりずっと運がいい」にゃ。', 'ぜんぶ聞いてくれてありがとうにゃ。また明日も、館で待ってるにゃ。'];
  function errandsToday() {
    const k = ymd(now()), r = F.rng('errand|' + k), w = { palm: .4, keiba: .7 }, keys = Object.keys(ERRANDS), pick = [];
    while (pick.length < 3) { const tot = keys.filter(x => !pick.includes(x)).reduce((a, x) => a + (w[x] || 1), 0); let v = r() * tot; for (const x of keys) { if (pick.includes(x)) continue; v -= w[x] || 1; if (v <= 0) { pick.push(x); break; } } }
    return pick;
  }
  function errand(kind) {
    const k = ymd(now()), list = errandsToday(); if (!list.includes(kind)) return;
    const e = state.errand[k] = state.errand[k] || { done: [] }; if (e.done.includes(kind)) return;
    e.done.push(kind); Object.keys(state.errand).filter(x => x < ymd(addDays(now(), -14))).forEach(x => delete state.errand[x]); save();
    const all = list.every(x => e.done.includes(x));
    if (all) unlockSecret();
    const ec = $('#errandBox'); if (ec) ec.outerHTML = errandHTML();
    setTimeout(() => { if (all) { sfx('fanfare'); toast('おつかい3つ達成！ ホームでルナのひみつの話が聞けるにゃ'); } else toast(`おつかい「${ERRANDS[kind][0]}」達成（${e.done.length}／3）`); }, 1400);
  }
  function errandHTML() {
    const k = ymd(now()), list = errandsToday(), done = (state.errand[k] || {}).done || [], all = list.every(x => done.includes(x));
    return `<div class="card errand" id="errandBox"><h2>ルナのおつかい <span class="hint">今日の3つ・${done.filter(x => list.includes(x)).length}／3</span></h2>
      <ul class="errand-list">${list.map(x => `<li class="${done.includes(x) ? 'done' : ''}"><span class="ck" aria-hidden="true">${done.includes(x) ? '✓' : ''}</span>${done.includes(x) ? `<span>${ERRANDS[x][0]}</span><small class="sub">達成</small>` : x === 'diary' ? `<button type="button" class="linkish" data-go-daily>${ERRANDS[x][0]}</button>` : `<a href="${ERRANDS[x][1]}">${ERRANDS[x][0]}</a>`}</li>`).join('')}</ul>
      ${all ? `<div class="secret"><b>ルナのひみつの話 その${secretToday() + 1}</b><p>${LUNA_SECRET[secretToday()]}</p><a class="btn" href="#secrets">ひみつ手帳を見る（${state.secrets.length}／${LUNA_SECRET.length}）</a></div>` : `<p class="sub" style="font-size:var(--fs-sm);margin:var(--s2) 0 0">3つそろうと、ルナのひみつの話が1つ聞けて<a href="#secrets">ひみつ手帳</a>にたまります（${state.secrets.length}／${LUNA_SECRET.length}）。</p>`}</div>`;
  }
  // まだ聞いていない話から、日付で1つ
  function secretToday() {
    const k = ymd(now()), e = state.errand[k] || {}; if (e.secret !== undefined) return e.secret;
    const L = LUNA_SECRET.length, all = LUNA_SECRET.map((_, i) => i), left = all.filter(i => !state.secrets.includes(i)), early = left.filter(i => i < L - 2);
    const pool = early.length ? early : left.length ? [Math.min(...left)] : all.slice(0, L - 2);
    return pool[Math.floor(F.rng('secret|' + k)() * pool.length)];
  }
  function unlockSecret() {
    const k = ymd(now()), e = state.errand[k] = state.errand[k] || { done: [] }; if (e.secret !== undefined) return;
    e.secret = secretToday(); if (!state.secrets.includes(e.secret)) state.secrets.push(e.secret); save();
  }
  function viewSecrets(sec) {
    const n = state.secrets.length;
    sec.innerHTML = `<div class="page-h"><h1>ルナのひみつ手帳</h1><p>ホームの「ルナのおつかい」を3つそろえるたびに、ルナのひみつの話が1つ聞けます。</p></div>
      ${teller(n >= LUNA_SECRET.length ? 'ぜんぶ話しちゃったにゃ…。あなたはもう、ルナのいちばんの友だちにゃ。' : n ? `${n}この話を聞いてくれたにゃ。あと${LUNA_SECRET.length - n}こ、まだ話していないことがあるにゃ。` : 'まだ何も話していないにゃ。おつかいを3つそろえたら、とっておきの話をするにゃ。')}
      <div class="card"><h2>聞いた話 <span class="num" style="color:var(--accent-text)">${n}</span><span class="hint">／${LUNA_SECRET.length}</span></h2>
      <ol class="secrets">${state.secrets.slice().sort((x, y) => x - y).map(i => `<li><b class="num">その${i + 1}</b><span>${LUNA_SECRET[i]}</span></li>`).join('')}${n < LUNA_SECRET.length ? `<li class="locked"><b class="num">？？？</b><span class="sub">まだ聞いていない話が、あと${LUNA_SECRET.length - n}こ</span></li>` : ''}</ol></div>
      <div class="row end"><a class="btn primary" href="#home">今日のおつかいを見る</a></div>`;
  }
  const isNewKey = key => !state.history.some(x => x.key === key);
  const TYPE_NAME = { tarot: 'タロット', keiba: '3連単', aisho: '相性', kuji: 'おみくじ', palm: '手相', dowse: '振り子', report: '鑑定書' };
  // 日記のおつかい：今日のカードへ
  document.addEventListener('click', e => { const b = e.target.closest('[data-go-daily]'); if (!b) return; const d = $('#dailyCard'); if (d) { d.scrollIntoView({ behavior: 'smooth', block: 'center' }); d.focus({ preventScroll: true }); toast(d.classList.contains('flipped') ? 'カードの下の「当たった？」から日記をつけてにゃ' : 'まず今日のカードをめくってにゃ'); } });
  function viewHistory(sec, arg) {
    if (arg) {
      const h = state.history.find(x => x.id === arg);
      if (h && h.type === 'tarot') {
        sec.innerHTML = `<div class="page-h"><h1>${esc(h.title)}</h1><p>${new Date(h.at).toLocaleString('ja-JP')}</p></div><div class="card">${spreadLayout(h.data.spread, h.data.picks, 99)}</div><div id="rb"></div><a class="btn" href="#history">履歴へもどる</a>`;
        renderReading($('#rb', sec), h.data.spread, h.data.picks, h.data.q, false);
        $$('[data-slot]', sec).forEach(el => el.addEventListener('click', () => { const o = h.data.picks[+el.dataset.slot]; openCard(o.id, o.rev); }));
        return;
      }
    }
    const hits = state.history.filter(h => h.type === 'keiba' && h.hit).length, keibaN = state.history.filter(h => h.type === 'keiba').length;
    sec.innerHTML = `<div class="page-h"><h1>占いの履歴</h1><p>この端末に保存した、これまでの占いです（最新120件）。同じレースの引き直しは1件にまとめます。</p></div>
      ${state.history.length ? `<div class="card"><h2>${state.history.length}件 <span class="hint">新しい順${keibaN ? `・3連単の的中 ${hits}／${keibaN}回` : ''}</span></h2>
      <ul class="hist">${state.history.map(h => `<li><span class="chip accent">${TYPE_NAME[h.type] || h.type}</span><div class="t"><b>${esc(h.title)}</b><small>${new Date(h.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}・${esc(h.sub || '')}</small></div>
        ${h.type === 'tarot' ? `<a class="btn" href="#history/${h.id}">見る</a>` : ''}
        ${h.type === 'keiba' ? `<label class="check"><input type="checkbox" data-hit="${h.id}" ${h.hit ? 'checked' : ''}>的中</label>` : ''}
        <button class="btn ghost" data-hdel="${h.id}" type="button" aria-label="この履歴を消す">消す</button></li>`).join('')}</ul>
      <div class="row end" style="margin-top:var(--s4)"><button class="btn danger" id="hclear" type="button">履歴をぜんぶ消す</button></div></div>`
      : `<div class="empty"><p>まだ占いの履歴がありません。</p><a class="btn primary big" href="#tarot">タロットを引いてみる</a></div>`}`;
    $$('[data-hit]', sec).forEach(c => c.addEventListener('change', () => { const h = state.history.find(x => x.id === c.dataset.hit); h.hit = c.checked; save(); if (c.checked) { sfx('fanfare'); toast('おめでとう！ 的中を記録しました'); } }));
    $$('[data-hdel]', sec).forEach(b => b.addEventListener('click', () => {
      const i = state.history.findIndex(x => x.id === b.dataset.hdel), [h] = state.history.splice(i, 1); save(); route();
      toastUndo('1件消しました', () => { state.history.splice(i, 0, h); save(); route(); });
    }));
    const hc = $('#hclear', sec); if (hc) hc.addEventListener('click', () => { if (confirm('履歴をぜんぶ消しますか？ 元に戻せません。')) { state.history = []; save(); route(); } });
  }
  function toastUndo(msg, undo) {
    const t = $('#toast'); t.innerHTML = `${msg} <button type="button" class="btn ghost undo">元に戻す</button>`;
    t.style.pointerEvents = 'auto'; t.classList.add('show');
    $('button', t).onclick = () => { undo(); t.classList.remove('show'); t.style.pointerEvents = 'none'; };
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.classList.remove('show'); t.style.pointerEvents = 'none'; }, 5000);
  }

  const helpers = () => ({ F, $, $$, esc, teller, sfx, toast, route, me, save, addHistory, animateBars, downloadCanvas, state: () => state });
  const viewPalm = sec => window.PalmView(sec, helpers());
  const viewDowse = sec => window.DowseView(sec, helpers());
  const VIEWS = { report: viewReport, dowsing: viewDowse, palm: viewPalm, home: viewHome, profile: viewProfile, tarot: viewTarot, total: viewTotal, aisho: viewAisho, keiba: viewKeiba, history: viewHistory, omikuji: viewOmikuji, zukan: viewZukan, letter: viewLetter, pair: viewPair, wishes: viewWishes, review: viewReview, secrets: viewSecrets, birthday: viewBirthday, gift: viewGift, banzuke: viewBanzuke };
  // タロットのタブを押し直したら最初から
  document.addEventListener('click', e => { const a = e.target.closest('a[href="#tarot"]'); if (a && currentView === 'tarot' && T.phase !== 'setup') { T.phase = 'setup'; route(); } });
  route();
})();

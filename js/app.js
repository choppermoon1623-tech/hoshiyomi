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
  const state = Object.assign({ profiles: [], mainId: null, history: [], sound: true, kuji: {}, daily: {} }, JSON.parse(localStorage.getItem(KEY) || '{}'));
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
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400); }
  const pickLine = key => { const a = D.TELLER[key] || D.TELLER.home; return a[Math.floor(Math.random() * a.length)]; };
  const teller = (html) => `<div class="teller"><img src="img/teller.jpg" alt="案内役の黒猫ルナ"><div class="bubble">${html}</div></div>`;
  const starsOf = v => { const n = Math.max(1, Math.min(5, Math.round(v / 20))); return '★'.repeat(n) + '☆'.repeat(5 - n); };
  const barRow = (label, v, cls = '') => `<div class="bar-row ${cls}"><span>${label}</span><span class="track"><span class="fill" data-w="${v}"></span></span><span class="v num">${v}</span></div>`;
  const animateBars = (root = main) => requestAnimationFrame(() => $$('.fill[data-w]', root).forEach(f => f.style.width = f.dataset.w + '%'));
  const ELEM_NAMES = F.ELEMENTS;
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
  // カードを拡大して意味を見る
  function openCard(id, rev) {
    const c = D.CARDS[id];
    const m = document.createElement('div');
    m.className = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', c.name);
    const suit = c.major ? '大アルカナ' : `小アルカナ・${D.SUITS[c.suit].name}（${D.SUITS[c.suit].elem}／${D.SUITS[c.suit].theme}）`;
    m.innerHTML = `<div class="modal-in" style="position:relative">${cardHTML(id, { rev })}<div>
      <p class="sub" style="margin:0">${suit}${c.en ? '｜' + c.en : ''}</p>
      <h2 style="font-size:var(--fs-h1);margin:0 0 var(--s3)">${esc(c.name)} ${rev ? '<span class="chip ng">逆位置</span>' : '<span class="chip ok">正位置</span>'}</h2>
      <h3 style="margin:0">正位置</h3><p class="sub" style="margin:0 0 4px;color:var(--accent-text);font-weight:700">${c.up}</p><p style="margin:0 0 var(--s3)">${c.msgUp}</p>
      <h3 style="margin:0">逆位置</h3><p style="margin:0 0 4px;color:var(--accent-text);font-weight:700">${c.rev}</p><p style="margin:0 0 var(--s4)">${c.msgRev}</p>
      <button class="btn" type="button" data-close>閉じる</button></div></div>`;
    document.body.appendChild(m);
    const close = () => { m.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', onKey);
    $('[data-close]', m).focus();
  }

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
    renderNav(['profile', 'omikuji'].includes(currentView) ? '' : currentView);
    main.innerHTML = '';
    main.className = 'wrap';
    const sec = document.createElement('section'); sec.className = 'view'; main.appendChild(sec);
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
              <p style="margin:0;flex:1;min-width:200px">今日の星は<b style="color:var(--accent-text)">「${sc.ts}」</b>。${D.TSUHEN_TEXT[sc.ts]}</p>
            </div>
            <div class="bars" style="margin-top:var(--s4)">${['恋愛運', '仕事運', '金運', '健康運', '対人運'].map((l, i) => barRow(l, sc.scores[i + 1])).join('')}</div>
          </div>
          <div style="display:flex;gap:var(--s4);align-items:flex-start;flex-wrap:wrap">
            <div style="display:grid;justify-items:center;gap:6px">
              ${cardHTML(dc.id, { rev: dc.rev, flipped: opened, attrs: 'id="dailyCard" style="--cw:118px"' })}
              <span class="sub" style="font-size:var(--fs-xs)" id="dailyHint">${opened ? (dc.rev ? '逆位置' : '正位置') + '・タップで意味' : 'タップしてめくる'}</span>
            </div>
            <div style="flex:1;min-width:180px" id="dailyMsg">${opened ? `<h3 style="margin:0 0 4px">今日のカード：${esc(c.name)}</h3><p style="margin:0">${dc.rev ? c.msgRev : c.msgUp}</p>` : '<h3 style="margin:0 0 4px">今日のカード</h3><p class="sub" style="margin:0">1日1枚、あなただけのカードが待っています。</p>'}</div>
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
        <div class="row end" style="margin-top:var(--s4)"><a class="btn" href="#total">くわしい鑑定を見る</a></div>
      </div>`;
    }
    sec.innerHTML = `
      <div class="hero" style="background-image:url(img/hero.jpg)"><div class="hero-in"><div class="stagger">
        <h1>星詠みの館</h1>
        <p>タロット・四柱推命・九星気学・数秘術・星座・姓名判断。ぜんぶの星を重ねて、あなたの今日を読み解きます。</p>
        <p class="row" style="margin-top:var(--s3)"><span class="chip accent">${ph.icon} ${ph.name}（月齢${ph.age}）</span><span class="chip accent">今日の干支 ${dp}</span></p>
      </div></div></div>
      ${teller(p ? `${esc(p.mei || p.sei)}さん、${pickLine('home')}` : 'はじめましてにゃ。わたしは案内役のルナ。<b>まずは生年月日と名前</b>を教えてくれたら、星とカードで占うにゃ。')}
      ${p ? today : `<div class="empty" style="margin-bottom:var(--s4)"><p>生年月日と名前を登録すると、今日の運勢・総合鑑定・ラッキー3連単が使えます。</p><a class="btn primary big" href="#profile">プロフィールを登録する</a></div>`}
      <div class="menu">
        <a href="#tarot"><svg aria-hidden="true"><use href="#i-tarot"/></svg><span><b>タロットを引く</b><small>1枚引きからケルト十字まで5種類</small></span></a>
        <a href="#total"><svg aria-hidden="true"><use href="#i-star"/></svg><span><b>総合鑑定</b><small>6つの占術でじっくり読む</small></span></a>
        <a href="#aisho"><svg aria-hidden="true"><use href="#i-heart"/></svg><span><b>相性占い</b><small>ふたりの星の重なりを見る</small></span></a>
        <a href="#keiba"><svg aria-hidden="true"><use href="#i-horse"/></svg><span><b>ラッキー3連単</b><small>今日の運勢から馬番を導く</small></span></a>
        <a href="#palm"><svg aria-hidden="true"><use href="#i-hand"/></svg><span><b>手相占い</b><small>写真から手の形と線を読む</small></span></a>
        <a href="#omikuji"><svg aria-hidden="true"><use href="#i-kuji"/></svg><span><b>おみくじ</b><small>1日1回、運だめし</small></span></a>
        <a href="#profile"><svg aria-hidden="true"><use href="#i-user"/></svg><span><b>プロフィール</b><small>家族や友だちも登録できる</small></span></a>
        <a href="#history"><svg aria-hidden="true"><use href="#i-book"/></svg><span><b>占いの履歴</b><small>これまでの結果と3連単の的中</small></span></a>
      </div>`;
    animateBars(sec);
    const dcEl = $('#dailyCard');
    if (dcEl) dcEl.addEventListener('click', () => {
      const t2 = now(), dc = F.dailyCard(p.id, t2.y, t2.m, t2.d), c = D.CARDS[dc.id];
      if (!dcEl.classList.contains('flipped')) {
        dcEl.classList.add('flipped'); sfx('flip'); setTimeout(() => sfx('chime'), 400);
        dcEl.setAttribute('aria-label', c.name + (dc.rev ? '（逆位置）' : ''));
        state.daily[p.id] = ymd(t2); save();
        $('#dailyHint').textContent = (dc.rev ? '逆位置' : '正位置') + '・タップで意味';
        $('#dailyMsg').innerHTML = `<h3 style="margin:0 0 4px">今日のカード：${esc(c.name)}</h3><p style="margin:0">${dc.rev ? c.msgRev : c.msgUp}</p>`;
      } else openCard(dc.id, dc.rev);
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
          <div class="field" id="f-birth"><label for="birth">生年月日</label><input id="birth" type="date" min="1900-01-01" max="2099-12-31" value="${b.y ? ymd(b) : ''}"></div>
          <div class="field"><label for="btime">生まれた時刻（わかれば）</label><input id="btime" type="time" value="${b.h !== undefined && b.h !== null && b.h !== '' ? String(b.h).padStart(2, '0') + ':' + String(b.mi || 0).padStart(2, '0') : ''}"><p class="help">四柱推命の「時柱」と、月星座が正確になります。</p></div>
        </div>
        <div class="row end">${state.profiles.length ? '<a class="btn" href="#profile">やめる</a>' : ''}<button class="btn primary big" type="submit">保存する</button></div>
      </form>` : ''}`;
    $$('[data-main]', sec).forEach(x => x.addEventListener('click', () => { state.mainId = x.dataset.main; save(); toast('「自分」を切りかえました'); route(); }));
    $$('[data-del]', sec).forEach(x => x.addEventListener('click', () => {
      const p = byId(x.dataset.del);
      if (!confirm(`${fullName(p)} さんを消しますか？（履歴は残ります）`)) return;
      state.profiles = state.profiles.filter(q => q.id !== p.id);
      if (state.mainId === p.id) state.mainId = state.profiles[0] ? state.profiles[0].id : null;
      save(); toast('消しました'); route();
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
      else { const y = +bs.slice(0, 4); if (y < 1900 || y > 2099) fieldErr('birth', '1900年から2099年までの日付を入れてください。'); }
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
    sec.innerHTML = `<div class="page-h"><h1>タロット占い</h1><p>占い方を選び、心の中で質問を思い浮かべてからシャッフルします。</p></div>
      ${teller(pickLine('tarot'))}
      <div class="card"><h2>占い方を選ぶ</h2>
        <div class="spread-choose" role="group" aria-label="占い方">${Object.entries(D.SPREADS).map(([k, s]) => `<button type="button" data-sp="${k}" aria-pressed="${k === T.spread}"><b>${s.name}</b><small>${s.desc}（${s.pos.length}枚）</small></button>`).join('')}</div>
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
    const slots = picks.map((o, i) => `<div class="slot s${i + 1}">${cardHTML(o.id, { rev: o.rev, flipped: i < shownCount, attrs: `data-slot="${i}"` })}<span class="pos">${spread === 'celtic' && i === 0 ? '1. 現在 ／ 2. 障害（横）' : `${i + 1}. ${s.pos[i]}`}</span>${i < shownCount && o.rev ? '<span class="chip ng">逆位置</span>' : ''}</div>`).join('');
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
      if (o.rev) el.parentElement.insertAdjacentHTML('beforeend', '<span class="chip ng">逆位置</span>');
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
      ${syn.answer ? `<div class="answer"><div class="big">${syn.answer[0]}</div></div>` : ''}
      ${teller(syn.text.join('<br>'))}
      <div class="reading">${picks.map((o, i) => { const c = D.CARDS[o.id]; return `<div class="read-item">${cardHTML(o.id, { rev: o.rev, attrs: `data-open="${i}"` })}<div>
        <h3><span class="chip">${i + 1}. ${s.pos[i]}</span>${esc(c.name)} ${o.rev ? '<span class="chip ng">逆位置</span>' : '<span class="chip ok">正位置</span>'}</h3>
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
      addHistory({ type: 'tarot', title: `${s.name}${q ? '「' + q.slice(0, 24) + '」' : ''}`, sub: picks.map(o => D.CARDS[o.id].name + (o.rev ? '（逆）' : '')).join('・'), data: { spread, picks, q } });
    }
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
      const im = await loadImg(c.major ? c.img : c.img);
      ctx.save(); ctx.translate(x + cw / 2, y + chh / 2); if (picks[i].rev) ctx.rotate(Math.PI);
      ctx.fillStyle = '#121838'; ctx.fillRect(-cw / 2, -chh / 2, cw, chh);
      if (im) { if (c.major) ctx.drawImage(im, -cw / 2, -chh / 2, cw, chh); else ctx.drawImage(im, -cw * .4, -cw * .5, cw * .8, cw * .8); } else if (back) ctx.drawImage(back, -cw / 2, -chh / 2, cw, chh);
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
      const fill = d.good ? '#2f6b4a' : d.bad.length ? '#5a2430' : '#1f2756';
      const [lx, ly] = pt(ang[i], 104), [sx, sy] = pt(ang[i], 74);
      return `<path d="M${x0},${y0} A${R},${R} 0 0 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 0 0 ${x3},${y3} Z" fill="${fill}" stroke="#e6bc5588"/>
        <text x="${lx}" y="${ly + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="#f3eedf">${d.name}</text>
        <text x="${sx}" y="${sy + 8}" text-anchor="middle" font-size="22" font-weight="900" fill="${d.good ? '#9ff0bf' : d.bad.length ? '#ffb3a8' : '#e6bc55'}" font-family="serif">${KANSUJI[d.star]}</text>`;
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
    const p = byId(totalPid) || me(); totalPid = p.id;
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
    const summary = `${esc(p.mei || p.sei)}さんは、<b>「${dm[0]}」</b>のような芯と、<b>${ky.name}</b>の${D.STAR_TEXT[ky.honmei].split('。')[0].replace(/人$/, '')}な一面をあわせもつ人。太陽は<b>${as.sunName}</b>、月は<b>${as.moonName}</b>、ライフパスは<b>${lp}（${D.NUM_TEXT[lp][0]}）</b>です。
      ${ld.sajuYear}年は<b>${pal[0]}</b>。${pal[2]}名前の五格は5つのうち<b>${kakuGood}つが吉数</b>${kakuGood >= 4 ? 'で、名前があなたを力強く後押ししています' : kakuGood >= 2 ? '。よい数を生かして進みましょう' : '。足りない運は、行動と吉方位で補えます'}。足りない五行は<b>「${ELEM_NAMES[mk.weak]}」</b>なので、${D.ELEM_INFO[mk.weak].color}色や${D.ELEM_INFO[mk.weak].place}で運気を補って。`;
    sec.innerHTML = `<div class="page-h"><h1>総合鑑定</h1><p>6つの占術を重ねて、${esc(fullName(p))} さんを読み解きます。</p></div>
      ${profilePicker(p.id)}
      ${teller(summary)}
      <div class="grid2">
        <div class="card gold"><h2>今日の運勢 <span class="hint">${jpDate(t)}</span></h2>${radarSVG(sc.scores.slice(0, 6), ['総合', '恋愛', '仕事', '金運', '健康', '対人'])}
          <p style="margin:var(--s2) 0 0">今日の星<b style="color:var(--accent-text)">「${sc.ts}」</b>：${D.TSUHEN_TEXT[sc.ts]}</p>
          <p class="sub" style="margin:var(--s1) 0 0;font-size:var(--fs-sm)">数秘の今日：${D.DAY_NUM_TEXT[sc.pd]}／月：${sc.ph.icon}${sc.ph.name}</p></div>
        <div class="card"><h2>バイオリズム <span class="hint">前後15日</span></h2>${bioSVG(p.birth, t)}
          <p style="margin:var(--s3) 0 0">${sc.bio.body > 50 ? '体力は好調。思い切り動けます。' : sc.bio.body < -50 ? '体は休みたがっています。早寝を。' : '体力はふつう。ペース配分を。'}${sc.bio.mind > 50 ? '気分も上向き！' : sc.bio.mind < -50 ? '気持ちは沈みがち。好きなことで充電を。' : ''}${sc.bio.brain > 50 ? '頭がよく回る日です。' : ''}</p></div>
      </div>

      <div class="card"><h2>四柱推命 <span class="hint">生まれた年・月・日・時の干支</span></h2>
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

      <div class="card"><h2>九星気学・風水 <span class="hint">本命星と吉方位</span></h2>
        <div class="grid2"><div>
          <dl class="kv"><dt>本命星</dt><dd class="big-label" style="font-size:var(--fs-h2)">${ky.name}</dd><dt>月命星</dt><dd>${ky.getsumeiName}</dd><dt>${ld.sajuYear}年</dt><dd>${ld.palace}に入る「${pal[0]}」 <span class="stars">${'★'.repeat(pal[1])}${'☆'.repeat(5 - pal[1])}</span></dd></dl>
          <p>${D.STAR_TEXT[ky.honmei]}</p>
          <p>${pal[2]}</p>
          <dl class="kv"><dt>今年の吉方位</dt><dd>${yearGood}</dd><dt>今月の吉方位</dt><dd>${monthGood}</dd><dt>最大吉方</dt><dd style="color:var(--accent-text)">${best}</dd></dl>
        </div><div>
          <div class="seg" id="boardSeg" style="margin-bottom:var(--s2)"><button type="button" aria-pressed="true" data-b="month">今月の方位盤</button><button type="button" aria-pressed="false" data-b="year">今年の方位盤</button></div>
          <div id="boardBox">${compassSVG(ld.month, '今月の方位盤')}</div>
          <p class="sub" style="font-size:var(--fs-sm);margin:var(--s2) 0 0"><span style="color:#9ff0bf">■</span> 吉方位　<span style="color:#ffb3a8">■</span> 凶方位（五黄殺・暗剣殺・本命殺・本命的殺・破）　上が北</p>
          <p class="sub" style="font-size:var(--fs-sm);margin:0" id="badList"></p>
        </div></div>
      </div>

      <div class="grid2">
        <div class="card"><h2>数秘術</h2>
          <p class="big-label">ライフパス ${lp}</p><p style="margin:0 0 var(--s2)"><b>${D.NUM_TEXT[lp][0]}</b>：${D.NUM_TEXT[lp][1]}</p>
          <p class="sub" style="margin:0">生年月日の数字をすべて足して1けたにした数（11・22・33はそのまま）。</p>
          <h3>今日のパーソナルデー ${sc.pd}</h3><p style="margin:0">${D.DAY_NUM_TEXT[sc.pd]}</p></div>
        <div class="card"><h2>西洋占星術</h2>
          <dl class="kv"><dt>太陽星座</dt><dd class="big-label" style="font-size:var(--fs-h2)">${as.sunName}<span class="chip" style="margin-left:8px">${as.sunElem}</span></dd><dt>月星座</dt><dd class="big-label" style="font-size:var(--fs-h2)">${as.moonName}<span class="chip" style="margin-left:8px">${as.moonElem}</span></dd></dl>
          <p style="margin:var(--s2) 0">${D.SIGN_TEXT[as.sun]}</p>
          <p style="margin:0">月星座は心のくせ。あなたは<b>${D.MOON_TEXT[as.moon]}</b>タイプ。</p>
          ${as.moonAlt ? `<p class="sub" style="font-size:var(--fs-sm);margin:var(--s2) 0 0">※生まれた時刻によっては、月星座が<b>${as.moonAlt}</b>の可能性もあります（時刻を登録すると確定）。</p>` : ''}</div>
      </div>

      <div class="card"><h2>姓名判断 <span class="hint">五格と画数</span></h2>
        <div class="row" style="margin-bottom:var(--s2)"><span class="lbl" style="font-weight:700">画数の数え方</span><div class="seg" id="modeSeg"><button type="button" data-m="shin" aria-pressed="${ns.mode === 'shin'}">新字体（いまの字）</button><button type="button" data-m="kyu" aria-pressed="${ns.mode === 'kyu'}">旧字体（熊崎式）</button></div></div>
        <p class="sub" style="font-size:var(--fs-sm);margin:0 0 var(--s2)">${ns.mode === 'kyu' ? '旧字体に直し、部首を元の字で数えています（氵＝水4画・扌＝手4画・忄＝心4画・艹＝艸6画・阝＝阜8画／邑7画・辶＝7画・礻＝示5画・王へん＝玉5画・月（にくづき）＝肉6画）。漢数字は数の値（四＝4、九＝9）で数えます。' : 'いまの字（新字体）の画数で数えています。'}</p>
        ${p.sei || p.mei ? `<div class="strokes" id="strokeEdit">${ns.sei.map((x, i) => `<label><span>${esc(x.old || x.ch)}</span>${x.old && x.old !== x.ch ? `<small class="sub">${esc(x.ch)}</small>` : ''}<input type="number" min="1" max="40" inputmode="numeric" value="${x.s}" data-ch="${esc(x.ch)}" aria-label="${esc(x.ch)}の画数"></label>`).join('')}<span class="gap"></span>${ns.mei.map(x => `<label><span>${esc(x.old || x.ch)}</span>${x.old && x.old !== x.ch ? `<small class="sub">${esc(x.ch)}</small>` : ''}<input type="number" min="1" max="40" inputmode="numeric" value="${x.s}" data-ch="${esc(x.ch)}" aria-label="${esc(x.ch)}の画数"></label>`).join('')}</div>
        <p class="sub" style="font-size:var(--fs-sm);margin:0 0 var(--s3)">総画 <b class="num" style="color:var(--accent-text)">${kk.sou}画</b>。流派によって数え方が違うので、違うと思った字は数字を直すと、すぐ計算し直します（直した数は${ns.mode === 'kyu' ? '旧字体' : '新字体'}の数え方に保存）。${[...ns.sei, ...ns.mei].some(x => x.s !== x.auto) ? '<button type="button" class="btn ghost" id="ovReset" style="min-height:36px">直した画数を元に戻す</button>' : ''}${[...ns.sei, ...ns.mei].some(x => !x.s) ? '<b style="color:var(--warn)">⚠ 画数がわからない文字があります。数字を入れてください。</b>' : ''}</p>
        <div class="kaku">${kakuItems.map(([k, v, m]) => { const l = F.kakuLuck(v); return `<div><span>${k}（${m}）</span><b class="num">${v}</b> <span class="chip ${l.rank.includes('吉') ? 'ok' : 'ng'}" style="display:inline-flex">${l.rank}</span><small>${D.KAKU_WORD[l.n]}</small></div>`; }).join('')}</div>` : '<p>名前が登録されていません。</p>'}
      </div>
      ${p.palm ? `<div class="card"><h2>手相 <span class="hint">${new Date(p.palm.at).toLocaleDateString('ja-JP')}・${p.palm.hand === 'right' ? '右手' : '左手'}</span></h2><p style="margin:0">${p.palm.type ? `<b>${p.palm.type}</b>。` : ''}${Object.entries(p.palm.lines).map(([k, v]) => `${{ life: '生命線', head: '頭脳線', heart: '感情線', fate: '運命線' }[k]}は<b>${esc(v)}</b>`).join('、')}。手相スコア <b class="num">${p.palm.total}点</b>。</p></div>` : `<div class="card"><h2>手相</h2><p style="margin:0 0 var(--s3)">手のひらの写真から、手の形と線を読み取れます。</p><a class="btn" href="#palm">手相を見てもらう</a></div>`}
      <div class="row end"><a class="btn" href="#keiba">この運勢で3連単を占う</a><a class="btn primary" href="#tarot">タロットで深掘りする</a></div>`;
    animateBars(sec);
    const pp = $('#pp', sec); if (pp) pp.addEventListener('change', () => { totalPid = pp.value; route(); });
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
      p[key] = p[key] || {}; p[key][inp.dataset.ch] = v; save(); route();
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
  function viewAisho(sec) {
    if (!me()) return needProfile(sec, '相性占い');
    if (state.profiles.length < 2) {
      sec.innerHTML = `<div class="page-h"><h1>相性占い</h1><p>ふたりの星の重なりを、4つの占術で読みます。</p></div>${teller(pickLine('aisho'))}
        <div class="empty"><p>相性を見るには、もう1人の生年月日と名前が必要です。</p><a class="btn primary big" href="#profile/new">相手を登録する</a></div>`;
      return;
    }
    const a = me(), others = state.profiles.filter(p => p.id !== a.id);
    sec.innerHTML = `<div class="page-h"><h1>相性占い</h1><p>ふたりの星の重なりを、4つの占術で読みます。</p></div>${teller(pickLine('aisho'))}
      <div class="card"><div class="fields2">
        <div class="field"><label for="aA">ひとりめ</label><select id="aA">${state.profiles.map(p => `<option value="${p.id}" ${p.id === a.id ? 'selected' : ''}>${esc(fullName(p))}</option>`).join('')}</select></div>
        <div class="field"><label for="aB">ふたりめ</label><select id="aB">${state.profiles.map(p => `<option value="${p.id}" ${p.id === others[0].id ? 'selected' : ''}>${esc(fullName(p))}</option>`).join('')}</select></div>
      </div><div class="row end"><a class="btn" href="#profile/new">人を追加する</a><button class="btn primary big" id="doAisho" type="button">相性を占う</button></div></div>
      <div id="aishoRes"></div>`;
    $('#doAisho', sec).addEventListener('click', () => {
      const A = byId($('#aA', sec).value), B = byId($('#aB', sec).value);
      if (A.id === B.id) { toast('ちがう2人を選んでください'); return; }
      const r = aishoCalc(A, B), c = D.CARDS[r.cardId];
      sfx('fanfare');
      $('#aishoRes', sec).innerHTML = `<div class="card gold">
        <h2>${esc(fullName(A))} × ${esc(fullName(B))}</h2>
        <div class="grid2"><div style="text-align:center"><div class="bigscore num" id="aishoNum">0<small>%</small></div><div class="stars">${starsOf(r.total)}</div>
          <div class="bars" style="margin-top:var(--s4);text-align:left">${barRow('恋愛', r.love)}${barRow('友情', r.friend)}${barRow('仕事', r.work)}</div></div>
          <div style="display:flex;gap:var(--s3);align-items:flex-start">${cardHTML(r.cardId, { rev: r.rev, attrs: 'id="aishoCard" style="--cw:110px"' })}<div><h3 style="margin:0 0 4px">ふたりのカード：${esc(c.name)}${r.rev ? '（逆位置）' : ''}</h3><p style="margin:0">${r.rev ? c.msgRev : c.msgUp}</p></div></div></div>
        <div class="reading" style="margin-top:var(--s4)">${r.items.map(([k, v, txt]) => `<div class="read-item" style="grid-template-columns:110px 1fr"><div><b>${k}</b><div class="bigscore num" style="font-size:var(--fs-h1)">${v}</div></div><p style="margin:0">${txt}</p></div>`).join('')}</div>
      </div>`;
      animateBars(sec);
      $('#aishoCard', sec).addEventListener('click', () => openCard(r.cardId, r.rev));
      const el = $('#aishoNum', sec); let k = 0; const step = () => { k = Math.min(r.total, k + 3); el.innerHTML = `${k}<small>%</small>`; if (k < r.total) requestAnimationFrame(step); }; step();
      addHistory({ type: 'aisho', title: `相性：${fullName(A)} × ${fullName(B)}`, sub: `相性 ${r.total}%`, data: {} });
    });
  }

  /* =========================================================
     ラッキー3連単
     ========================================================= */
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
            <p style="margin:var(--s2) 0">フォーメーション <b class="num">${res.formPts}点</b>／ボックス ${res.box.map(w).join(' ')} <b class="num">${res.boxPts}点</b></p>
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
    addHistory({ type: 'keiba', title: `ラッキー3連単 ${K.venue}${K.race}R`, sub: `${res.first}→${res.second}→${res.third}（${date.m}/${date.d}・${fullName(p)}）`, data: { date: K.date, venue: K.venue, race: K.race, combo: [res.first, res.second, res.third] } });
  }
  function drawTicket(cv, p, date, res) {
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
  function addHistory(h) { state.history.unshift({ id: uid(), at: Date.now(), ...h }); state.history = state.history.slice(0, 120); save(); }
  const TYPE_NAME = { tarot: 'タロット', keiba: '3連単', aisho: '相性', kuji: 'おみくじ', palm: '手相' };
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
    sec.innerHTML = `<div class="page-h"><h1>占いの履歴</h1><p>この端末に保存した、これまでの占いです（最新120件）。</p></div>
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
    const t = $('#toast'); t.innerHTML = `${msg} <button type="button" class="btn ghost" style="min-height:32px;color:var(--bg);text-decoration:underline">元に戻す</button>`;
    t.style.pointerEvents = 'auto'; t.classList.add('show');
    $('button', t).onclick = () => { undo(); t.classList.remove('show'); };
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.classList.remove('show'); t.style.pointerEvents = 'none'; }, 5000);
  }

  const helpers = () => ({ F, $, $$, esc, teller, sfx, toast, route, me, save, addHistory, animateBars, downloadCanvas });
  const viewPalm = sec => window.PalmView(sec, helpers());
  const VIEWS = { palm: viewPalm, home: viewHome, profile: viewProfile, tarot: viewTarot, total: viewTotal, aisho: viewAisho, keiba: viewKeiba, history: viewHistory, omikuji: viewOmikuji };
  // タロットのタブを押し直したら最初から
  document.addEventListener('click', e => { const a = e.target.closest('a[href="#tarot"]'); if (a && currentView === 'tarot' && T.phase !== 'setup') { T.phase = 'setup'; route(); } });
  route();
})();

/* 星詠みの館：占いの計算エンジン（画面を持たない純粋な関数だけ）
   四柱推命・九星気学・数秘術・西洋占星術（太陽と月）・姓名判断・バイオリズム・総合スコア・ラッキー3連単
   天文計算は Meeus の簡易式（太陽 ±0.01°、月 ±0.3° 程度）。娯楽用の精度。 */
(function (root) {
  'use strict';
  const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  const STEM_YOMI = ['きのえ', 'きのと', 'ひのえ', 'ひのと', 'つちのえ', 'つちのと', 'かのえ', 'かのと', 'みずのえ', 'みずのと'];
  const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  const BRANCH_ANIMAL = ['ねずみ', 'うし', 'とら', 'うさぎ', 'たつ', 'へび', 'うま', 'ひつじ', 'さる', 'とり', 'いぬ', 'いのしし'];
  const ELEMENTS = ['木', '火', '土', '金', '水'];
  const BRANCH_ELEM = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4];
  const STAR_NAMES = ['', '一白水星', '二黒土星', '三碧木星', '四緑木星', '五黄土星', '六白金星', '七赤金星', '八白土星', '九紫火星'];
  const STAR_ELEM = [0, 4, 2, 0, 0, 2, 3, 3, 2, 1];
  const DIRS = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
  // 定位盤の飛ぶ順：中宮→北西→西→北東→南→北→南西→東→南東
  const FLY_ORDER = [7, 6, 1, 4, 0, 5, 2, 3]; // DIRS の番号
  const BRANCH_DIR = [0, 1, 1, 2, 3, 3, 4, 5, 5, 6, 7, 7];
  const SIGNS = ['牡羊座', '牡牛座', '双子座', '蟹座', '獅子座', '乙女座', '天秤座', '蠍座', '射手座', '山羊座', '水瓶座', '魚座'];
  const SIGN_ELEM = ['火', '地', '風', '水'];
  const TSUHEN = ['比肩', '劫財', '食神', '傷官', '偏財', '正財', '偏官', '正官', '偏印', '印綬'];

  const mod = (a, n) => ((a % n) + n) % n;
  const rad = d => d * Math.PI / 180;

  /* ---------- 暦 ---------- */
  function jdn(y, m, d) { // グレゴリオ暦の日付 → ユリウス通日（正午）
    const a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
    return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  }
  // 日本時間の日時 → ユリウス日（世界時）
  function jdJST(y, m, d, h = 12, mi = 0) { return jdn(y, m, d) - 0.5 + (h - 9 + mi / 60) / 24; }

  function sunLongitude(jd) {
    const T = (jd - 2451545) / 36525;
    const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
    const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
    const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(rad(M)) + (0.019993 - 0.000101 * T) * Math.sin(rad(2 * M)) + 0.000289 * Math.sin(rad(3 * M));
    const om = 125.04 - 1934.136 * T;
    return mod(L0 + C - 0.00569 - 0.00478 * Math.sin(rad(om)), 360);
  }
  function moonLongitude(jd) {
    const T = (jd - 2451545) / 36525;
    const L = 218.3164477 + 481267.88123421 * T;
    const D = 297.8501921 + 445267.1114034 * T;
    const M = 357.5291092 + 35999.0502909 * T;
    const Mp = 134.9633964 + 477198.8675055 * T;
    const F = 93.272095 + 483202.0175233 * T;
    const s = x => Math.sin(rad(x));
    return mod(L + 6.289 * s(Mp) + 1.274 * s(2 * D - Mp) + 0.658 * s(2 * D) + 0.214 * s(2 * Mp) - 0.186 * s(M) - 0.114 * s(2 * F)
      + 0.059 * s(2 * D - 2 * Mp) + 0.057 * s(2 * D - M - Mp) + 0.053 * s(2 * D + Mp) + 0.046 * s(2 * D - M) - 0.041 * s(M - Mp)
      - 0.035 * s(D) - 0.031 * s(M + Mp), 360);
  }
  // その日（日本時間0時〜24時）に新月・満月の瞬間があるか
  function moonEvent(y, m, d) {
    const el = h => mod(moonLongitude(jdJST(y, m, d, h)) - sunLongitude(jdJST(y, m, d, h)), 360);
    const e0 = el(0), e1 = el(24);
    if (e0 > 300 && e1 < 60) return 'new';
    if (e0 < 180 && e1 >= 180) return 'full';
    return null;
  }
  function moonPhase(y, m, d) {
    const jd = jdJST(y, m, d, 21);
    const e = mod(moonLongitude(jd) - sunLongitude(jd), 360);
    const age = e / 360 * 29.53;
    const names = [[1.5, '新月', '🌑'], [5.5, '三日月', '🌒'], [9, '上弦の月', '🌓'], [13.5, '十三夜', '🌔'], [16, '満月', '🌕'], [21, '十八夜', '🌖'], [24.5, '下弦の月', '🌗'], [28, '有明の月', '🌘'], [30, '新月', '🌑']];
    const n = names.find(x => age < x[0]);
    return { age: Math.round(age * 10) / 10, name: n[1], icon: n[2], waxing: e < 180, lit: (1 - Math.cos(rad(e))) / 2 };
  }

  /* ---------- 四柱推命 ---------- */
  function nextDay(y, m, d) { const t = new Date(Date.UTC(y, m - 1, d + 1)); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; }
  function pillarName(i) { return STEMS[i % 10] + BRANCHES[i % 12]; }
  function pillarIndex(s, b) { for (let i = 0; i < 60; i++) if (i % 10 === s && i % 12 === b) return i; return 0; }
  function dayPillar(y, m, d) { return mod(jdn(y, m, d) + 49, 60); } // 2000-01-01 = 戊午(54)

  // 節入りでの月（寅=0 … 丑=11）と、立春で区切った年
  function solarMonth(y, m, d, h = 12, mi = 0) {
    const lam = sunLongitude(jdJST(y, m, d, h, mi));
    const idx = Math.floor(mod(lam - 315, 360) / 30);
    let sy = y;
    if (m === 1 || (m === 2 && idx === 11)) sy = y - 1;
    if (m === 12 && idx === 11) sy = y; // 12月の小寒前後は同じ年
    return { idx, sajuYear: sy, lam };
  }

  function meishiki(b) { // b = {y,m,d,h(null可),mi}
    const hasTime = b.h !== null && b.h !== undefined && b.h !== '';
    const h = hasTime ? +b.h : 12, mi = hasTime ? +(b.mi || 0) : 0;
    const sm = solarMonth(b.y, b.m, b.d, h, mi);
    const yi = mod(sm.sajuYear - 4, 60);
    const ys = yi % 10;
    const ms = mod((ys % 5) * 2 + 2 + sm.idx, 10), mb = mod(sm.idx + 2, 12);
    const mIdx = pillarIndex(ms, mb);
    const di = dayPillar(b.y, b.m, b.d), ds = di % 10;
    let hIdx = null;
    if (hasTime) {
      const hb = Math.floor((h + 1) / 2) % 12;
      const dsH = h >= 23 ? dayPillar(...nextDay(b.y, b.m, b.d)) % 10 : ds; // 23時台は翌日の子の刻
      const hs = mod((dsH % 5) * 2 + hb, 10);
      hIdx = pillarIndex(hs, hb);
    }
    const pillars = [
      { key: '年柱', i: yi }, { key: '月柱', i: mIdx }, { key: '日柱', i: di }, { key: '時柱', i: hIdx }
    ].map(p => p.i === null ? { key: p.key, unknown: true } : ({
      key: p.key, i: p.i, name: pillarName(p.i), stem: p.i % 10, branch: p.i % 12,
      stemElem: Math.floor((p.i % 10) / 2), branchElem: BRANCH_ELEM[p.i % 12]
    }));
    const count = [0, 0, 0, 0, 0];
    pillars.forEach(p => { if (!p.unknown) { count[p.stemElem]++; count[p.branchElem]++; } });
    const dayMaster = ds;
    const dmElem = Math.floor(ds / 2);
    const tsuhen = pillars.map(p => p.unknown || p.key === '日柱' ? null : TSUHEN[tsuhenIndex(dayMaster, p.stem)]);
    const weak = count.indexOf(Math.min(...count));
    const strong = count.indexOf(Math.max(...count));
    return { pillars, count, dayMaster, dmElem, tsuhen, weak, strong, hasTime, sajuYear: sm.sajuYear, monthIdx: sm.idx };
  }
  function tsuhenIndex(dayStem, otherStem) {
    const d = Math.floor(dayStem / 2), o = Math.floor(otherStem / 2);
    const same = (dayStem % 2) === (otherStem % 2);
    const rel = mod(o - d, 5); // 0同じ 1我が生む 2我が剋す 3我を剋す 4我を生む
    return rel * 2 + (same ? 0 : 1);
  }
  // 五行の関係：a から見た b
  function elemRelation(a, b) {
    const r = mod(b - a, 5);
    return ['比和', '生じる', '剋す', '剋される', '生じられる'][r];
  }

  /* ---------- 九星気学 ---------- */
  function yearStar(sajuYear) { const r = mod(11 - mod(sajuYear, 9), 9); return r === 0 ? 9 : r; }
  function monthStar(yStar, monthIdx) {
    const start = [1, 4, 7].includes(yStar) ? 8 : [3, 6, 9].includes(yStar) ? 2 : 5;
    return mod(start - 1 - monthIdx, 9) + 1;
  }
  function board(center) { // 方位ごとの星
    const b = new Array(8);
    FLY_ORDER.forEach((dir, k) => { b[dir] = mod(center + k, 9) + 1; });
    return b;
  }
  function kyusei(b) {
    const hasTime = b.h !== null && b.h !== undefined && b.h !== '';
    const sm = solarMonth(b.y, b.m, b.d, hasTime ? +b.h : 12, hasTime ? +(b.mi || 0) : 0);
    const honmei = yearStar(sm.sajuYear);
    const getsumei = monthStar(honmei, sm.idx);
    return { honmei, getsumei, name: STAR_NAMES[honmei], getsumeiName: STAR_NAMES[getsumei] };
  }
  // ある時点の年盤・月盤と、その人の吉方位
  function luckyDirections(honmei, y, m, d) {
    const sm = solarMonth(y, m, d, 12);
    const yc = yearStar(sm.sajuYear), mc = monthStar(yc, sm.idx);
    const yb = mod(sm.sajuYear - 4, 12), mb = mod(sm.idx + 2, 12);
    const one = (center, branch) => {
      const bd = board(center);
      const res = DIRS.map((name, i) => ({ name, star: bd[i], good: false, bad: [] }));
      const five = bd.indexOf(5);
      if (five >= 0) { res[five].bad.push('五黄殺'); res[(five + 4) % 8].bad.push('暗剣殺'); }
      const me = bd.indexOf(honmei);
      if (me >= 0) { res[me].bad.push('本命殺'); res[(me + 4) % 8].bad.push('本命的殺'); }
      res[(BRANCH_DIR[branch] + 4) % 8].bad.push('破');
      res.forEach(r => {
        if (r.star === 5 || r.star === honmei) return;
        const rel = elemRelation(STAR_ELEM[honmei], STAR_ELEM[r.star]);
        if ((rel === '比和' || rel === '生じる' || rel === '生じられる') && r.bad.length === 0) r.good = true;
      });
      return { center, dirs: res };
    };
    const yr = one(yc, yb), mo = one(mc, mb);
    const best = DIRS.filter((_, i) => yr.dirs[i].good && mo.dirs[i].good);
    // 本命星が年盤のどこにいるか（その年の運気）
    const ybd = board(yc);
    const pos = yc === honmei ? '中宮' : ['坎宮', '艮宮', '震宮', '巽宮', '離宮', '坤宮', '兌宮', '乾宮'][ybd.indexOf(honmei)];
    return { year: yr, month: mo, best, palace: pos, yearCenter: yc, monthCenter: mc, sajuYear: sm.sajuYear };
  }

  /* ---------- 数秘術 ---------- */
  function reduceNum(n, keepMaster = true) {
    while (n > 9 && !(keepMaster && (n === 11 || n === 22 || n === 33))) n = String(n).split('').reduce((a, c) => a + +c, 0);
    return n;
  }
  function digitsSum(s) { return String(s).split('').reduce((a, c) => a + (+c || 0), 0); }
  function lifePath(y, m, d) { return reduceNum(digitsSum(`${y}${m}${d}`)); }
  function personalDay(b, y, m, d) {
    const py = reduceNum(digitsSum(`${b.m}${b.d}${y}`), false);
    return reduceNum(py + digitsSum(m) + digitsSum(d), false);
  }

  /* ---------- 西洋占星術 ---------- */
  function astro(b) {
    const hasTime = b.h !== null && b.h !== undefined && b.h !== '';
    const jd = jdJST(b.y, b.m, b.d, hasTime ? +b.h : 12, hasTime ? +(b.mi || 0) : 0);
    const sl = sunLongitude(jd), ml = moonLongitude(jd);
    const sun = Math.floor(sl / 30), moon = Math.floor(ml / 30);
    let moonAlt = null;
    if (!hasTime) { // 時刻不明なら ±12時間で月が別の星座に入るか
      const lo = Math.floor(moonLongitude(jd - 0.5) / 30), hi = Math.floor(moonLongitude(jd + 0.5) / 30);
      if (lo !== moon) moonAlt = lo; else if (hi !== moon) moonAlt = hi;
    }
    return { sun, moon, sunName: SIGNS[sun], moonName: SIGNS[moon], moonAlt: moonAlt === null ? null : SIGNS[moonAlt], sunElem: SIGN_ELEM[sun % 4], moonElem: SIGN_ELEM[moon % 4], sl, ml };
  }

  /* ---------- 姓名判断 ---------- */
  const KANA = {};
  ('あ3い2う2え2お3か3き4く1け3こ2さ3し1す2せ3そ2た4ち2つ1て1と2な4に3ぬ2ね2の1は3ひ1ふ4へ1ほ4ま3み2む3め2も3や3ゆ2よ2ら2り2る1れ2ろ1わ2ゐ2ゑ3を3ん1' +
    'ア2イ2ウ3エ3オ3カ2キ3ク2ケ3コ2サ3シ3ス2セ2ソ2タ3チ3ツ3テ3ト2ナ2ニ2ヌ2ネ4ノ1ハ2ヒ2フ1ヘ1ホ4マ2ミ3ム2メ2モ3ヤ2ユ2ヨ3ラ2リ2ル2レ1ロ3ワ2ヰ4ヱ3ヲ3ン2ー1')
    .replace(/(\D)(\d+)/g, (_, c, n) => { KANA[c] = +n; return ''; });
  const DAKU = { が: 'か', ぎ: 'き', ぐ: 'く', げ: 'け', ご: 'こ', ざ: 'さ', じ: 'し', ず: 'す', ぜ: 'せ', ぞ: 'そ', だ: 'た', ぢ: 'ち', づ: 'つ', で: 'て', ど: 'と', ば: 'は', び: 'ひ', ぶ: 'ふ', べ: 'へ', ぼ: 'ほ' };
  const HANDAKU = { ぱ: 'は', ぴ: 'ひ', ぷ: 'ふ', ぺ: 'へ', ぽ: 'ほ' };
  const SMALL = { ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ' };
  const EXTRA = { 髙: 10, 﨑: 11, 𠮷: 6, 曻: 8, 德: 15, 塚: 12, 琢: 12 };
  let strokeMap = null;
  function buildStrokeMap() {
    strokeMap = {};
    const raw = (typeof STROKES_RAW !== 'undefined') ? STROKES_RAW : (root.STROKES_RAW || {});
    Object.keys(raw).forEach(k => { for (const ch of raw[k]) strokeMap[ch] = +k; });
    Object.assign(strokeMap, EXTRA);
  }
  function kanaToHira(c) { const code = c.charCodeAt(0); return (code >= 0x30a1 && code <= 0x30f6) ? String.fromCharCode(code - 0x60) : c; }
  // 英字の画数（姓名判断でよく使われる数え方）
  const LATIN = { A: 3, B: 3, C: 1, D: 2, E: 4, F: 3, G: 3, H: 3, I: 1, J: 2, K: 3, L: 2, M: 4, N: 3, O: 1, P: 2, Q: 2, R: 3, S: 1, T: 2, U: 1, V: 2, W: 4, X: 2, Y: 3, Z: 3 };
  const DIGIT = { 0: 1, 1: 1, 2: 1, 3: 1, 4: 2, 5: 2, 6: 1, 7: 1, 8: 1, 9: 1 };
  function strokeOf(ch, prev) {
    if (!strokeMap) buildStrokeMap();
    if (ch === '々' || ch === 'ゝ' || ch === 'ヽ' || ch === 'ゞ' || ch === 'ヾ') return prev || 3;
    if (ch === 'ヶ' || ch === 'ヵ') return ch === 'ヶ' ? 3 : 2;
    if (ch === '〆') return 2;
    if (LATIN[ch.toUpperCase()]) return LATIN[ch.toUpperCase()];
    if (DIGIT[ch] !== undefined) return DIGIT[ch];
    if (strokeMap[ch]) return strokeMap[ch];
    if (KANA[ch]) return KANA[ch];
    const h = kanaToHira(ch), kata = h !== ch;
    const back = c => kata ? String.fromCharCode(c.charCodeAt(0) + 0x60) : c; // ひらがな→元の文字の種類
    if (DAKU[h]) return (KANA[back(DAKU[h])] || 0) + 2;
    if (HANDAKU[h]) return (KANA[back(HANDAKU[h])] || 0) + 1;
    if (SMALL[h]) return KANA[back(SMALL[h])] || 0;
    if (ch === 'ヴ') return 5;
    return 0; // 不明
  }
  // 旧字体（熊崎式）：旧字に置きかえ、氵→水4・艹→艸6・阝→阜8/邑7・辶→7 などの元の形で数え、漢数字は数の値で数える
  let kyuMap = null, kyuDelta = null, kyuExtra = null, kyuNoFull = '';
  // 互換漢字などで表からずれる定番の字（熊崎式の通説）
  const KFIX = { 郎: 14, 郞: 14, 辺: 22, 邊: 22, 寛: 15, 寬: 15, 遥: 17, 遙: 17, 海: 11, 梅: 11, 敏: 11, 繁: 17, 都: 16, 渚: 13, 諸: 16, 著: 15, 暑: 13, 者: 9, 署: 14, 隆: 17, 歩: 7, 朗: 11, 祐: 10, 福: 14, 神: 10, 祥: 11, 禎: 14, 薫: 20, 薰: 20,
    狩: 10, 猛: 12, 獅: 14, 独: 17, 獨: 17, 狐: 9, 猫: 12, 拝: 9, 拜: 9, 瀬: 20, 瀨: 20, 温: 14, 溫: 14, 潜: 16, 潛: 16, 亀: 16, 龜: 16,
    蔵: 20, 藏: 20, 状: 8, 狀: 8, 才: 3, 郷: 17, 鄕: 17, 黄: 12, 黃: 12, 毎: 7, 每: 7, 視: 12, 巌: 23, 巖: 23, 芽: 10, 雅: 12,
    華: 14, 蘭: 23, 観: 25, 觀: 25, 権: 22, 權: 22, 歓: 22, 歡: 22, 狛: 9, 猿: 14, 狼: 11, 狭: 11, 狹: 11, 嘱: 24, 囑: 24, 犯: 6, 狂: 8, 狙: 9, 狗: 9, 狸: 11, 猶: 13, 獄: 15, 獲: 18, 猟: 19, 獵: 19, 猪: 13, 豬: 16, 狐: 9, 猫: 12, 独: 17, 狢: 10, 狡: 10, 猥: 13, 猾: 14, 獏: 15, 猩: 13, 狽: 11, 猜: 12, 獺: 20 };
  const NUMERAL = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function buildKyu() {
    const raw = (typeof KYUJI_RAW !== 'undefined') ? KYUJI_RAW : (root.KYUJI_RAW || { delta: {}, map: '' });
    kyuMap = {}; kyuDelta = {}; kyuExtra = {}; kyuNoFull = raw.nofull || '';
    const m = [...raw.map]; for (let i = 0; i < m.length; i += 2) kyuMap[m[i]] = m[i + 1];
    Object.keys(raw.delta).forEach(k => { for (const ch of raw.delta[k]) kyuDelta[ch] = +k; });
    Object.keys(raw.extra || {}).forEach(k => { for (const ch of raw.extra[k]) kyuExtra[ch] = +k; });
  }
  function kyuOf(ch) { if (!kyuMap) buildKyu(); return kyuMap[ch] || ch; }
  function strokeOfKyu(ch, prev) {
    if (!kyuMap) buildKyu();
    if (NUMERAL[ch]) return NUMERAL[ch];
    if (KFIX[ch]) return KFIX[ch];
    if (ch === '々' || ch === 'ゝ' || ch === 'ヽ') return prev || 3;
    if (!strokeMap) buildStrokeMap();
    const o = kyuMap[ch];
    if (!o) return strokeMap[ch] ? strokeMap[ch] + (kyuDelta[ch] || 0) + (kyuExtra[ch] || 0) : strokeOf(ch, prev);
    // 旧字に置きかえた字：旧字の字形はもう元の形なので、部首（示・衣以外）だけ足す
    const src = kyuDelta[o] !== undefined ? o : ch;
    const d = kyuNoFull.includes(src) ? 0 : (kyuDelta[src] || 0);
    return (strokeMap[o] || strokeMap[ch] || 0) + d;
  }
  function strokesOf(str, mode) {
    str = String(str).replace(/[\uFF01-\uFF9F]+/g, m => m.normalize('NFKC')); // 半角カナ・全角英数をそろえる
    const out = []; let prev = 0;
    for (const ch of str) { const s = mode === 'kyu' ? strokeOfKyu(ch, prev) : strokeOf(ch, prev); out.push({ ch, s, old: mode === 'kyu' ? kyuOf(ch) : ch }); prev = s; }
    return out;
  }
  function seimei(sei, mei) { // sei, mei は [{ch,s}]
    const S = sei.reduce((a, x) => a + x.s, 0), M = mei.reduce((a, x) => a + x.s, 0);
    const ten = S + (sei.length === 1 ? 1 : 0);
    const chi = M + (mei.length === 1 ? 1 : 0);
    const jin = (sei.length ? sei[sei.length - 1].s : 0) + (mei.length ? mei[0].s : 0);
    const sou = S + M;
    const gai = Math.max(1, ten + chi - jin);
    return { ten, jin, chi, gai, sou };
  }
  const KAKU_LUCK = ('大凶大凶大大吉吉凶凶大凶大凶大大吉吉凶凶大凶大大吉凶凶凶吉半大大大凶吉凶大半大凶大凶凶凶大凶大大凶凶半吉凶凶凶凶吉半凶凶吉凶大凶大凶大大凶凶半凶半凶吉凶半半凶凶大').split('');
  function kakuLuck(n) { const k = n > 81 ? mod(n - 1, 80) + 1 : n; const c = KAKU_LUCK[k - 1] || '吉'; return { n: k, rank: c === '大' ? '大吉' : c === '半' ? '半吉' : c }; }

  /* ---------- バイオリズム ---------- */
  function biorhythm(b, y, m, d) {
    const days = jdn(y, m, d) - jdn(b.y, b.m, b.d);
    const f = p => Math.round(Math.sin(2 * Math.PI * days / p) * 100);
    return { body: f(23), mind: f(28), brain: f(33), days };
  }

  /* ---------- 乱数（同じ人・同じ日なら同じ結果） ---------- */
  function hashStr(str) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return (h ^= h >>> 16) >>> 0; }
  function rng(seed) { let a = typeof seed === 'number' ? seed : hashStr(String(seed)); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function shuffle(arr, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  /* ---------- 今日のカード（1日1枚・人ごとに固定） ---------- */
  function dailyCard(seedKey, y, m, d) {
    const r = rng(`daily|${seedKey}|${y}-${m}-${d}`);
    return { id: Math.floor(r() * 78), rev: r() < 0.3 };
  }

  /* ---------- 総合スコア ---------- */
  // 通変星ごとの運気の傾き [総合, 恋愛, 仕事, 金運, 健康, 対人]
  const TSUHEN_FX = [
    [6, 0, 6, -2, 6, 4], [2, 4, 2, -8, 2, 6], [10, 6, 2, 4, 8, 8], [2, 4, 8, -2, -4, -4],
    [8, 8, 4, 10, 2, 6], [8, 4, 6, 12, 4, 2], [-2, 2, 8, -2, -6, -2], [6, 2, 10, 4, 2, 4],
    [0, -4, 6, -2, 0, -4], [8, 2, 6, 2, 8, 4]
  ];
  function totalScore(p, today, cardInfo) {
    const { y, m, d } = today;
    const mk = meishiki(p.birth);
    const todayStem = dayPillar(y, m, d) % 10;
    const ts = tsuhenIndex(mk.dayMaster, todayStem);
    const ky = kyusei(p.birth);
    const ld = luckyDirections(ky.honmei, y, m, d);
    const monthRel = elemRelation(STAR_ELEM[ky.honmei], STAR_ELEM[ld.monthCenter]);
    const bio = biorhythm(p.birth, y, m, d);
    const pd = personalDay(p.birth, y, m, d);
    const ph = moonPhase(y, m, d);
    const r = rng(`score|${p.id}|${y}-${m}-${d}`);
    const base = [62, 60, 60, 58, 62, 60];
    const fx = TSUHEN_FX[ts];
    const relFx = { 比和: 4, 生じられる: 8, 生じる: 2, 剋す: -2, 剋される: -6 }[monthRel] || 0;
    const card = cardInfo; // {suit, major, yes, rev}
    const cardFx = [0, 0, 0, 0, 0, 0];
    const sign = card.rev ? -1 : 1;
    cardFx[0] += card.major ? 8 * sign * (card.yes >= 0 ? 1 : 0.5) : 3 * sign;
    const suitIdx = { wands: 2, cups: 1, swords: 5, pentacles: 3 }[card.suit];
    if (suitIdx) cardFx[suitIdx] += 9 * sign;
    const pdFx = { 1: [4, 0, 6, 0, 2, 0], 2: [0, 6, 0, 0, 0, 6], 3: [4, 4, 0, 0, 2, 6], 4: [2, 0, 6, 4, 2, 0], 5: [4, 4, 2, 2, 0, 2], 6: [2, 8, 0, 2, 2, 6], 7: [0, -2, 4, 0, 4, -2], 8: [4, 0, 4, 8, 0, 0], 9: [2, 2, 0, -2, 0, 4] }[pd] || [0, 0, 0, 0, 0, 0];
    const bioFx = [(bio.body + bio.mind + bio.brain) / 30, bio.mind / 12, bio.brain / 12, 0, bio.body / 10, bio.mind / 15];
    const moonFx = ph.name === '満月' ? [3, 5, 0, 2, 0, 3] : ph.name === '新月' ? [3, 0, 4, 2, 0, 0] : [0, 0, 0, 0, 0, 0];
    const scores = base.map((b, i) => {
      let v = b + fx[i] + relFx + cardFx[i] + pdFx[i] + bioFx[i] + moonFx[i] + (r() * 16 - 8);
      return Math.max(18, Math.min(99, Math.round(v)));
    });
    scores[0] = Math.round(scores[0] * 0.4 + (scores[1] + scores[2] + scores[3] + scores[4] + scores[5]) / 5 * 0.6);
    // ラッキー
    const luckyElem = mk.weak; // 足りない五行で補う
    const HOURS = ['子（23〜1時）', '丑（1〜3時）', '寅（3〜5時）', '卯（5〜7時）', '辰（7〜9時）', '巳（9〜11時）', '午（11〜13時）', '未（13〜15時）', '申（15〜17時）', '酉（17〜19時）', '戌（19〜21時）', '亥（21〜23時）'];
    const genElem = mod(mk.dmElem - 1, 5); // 日主を生む五行
    const hourCands = [5, 6, 7, 8, 9, 10, 3, 4].filter(i => BRANCH_ELEM[i] === genElem || BRANCH_ELEM[i] === mk.dmElem);
    const hour = HOURS[hourCands.length ? hourCands[Math.floor(r() * hourCands.length)] : 6];
    const dirs = ld.best.length ? ld.best : DIRS.filter((_, i) => ld.month.dirs[i].good);
    const dir = dirs.length ? dirs[Math.floor(r() * dirs.length)] : null;
    return { scores, ts: TSUHEN[ts], tsIndex: ts, mk, ky, ld, monthRel, bio, pd, ph, luckyElem, hour, dir, r: r() };
  }

  /* ---------- ラッキー3連単 ---------- */
  // 枠番：頭数が8を超えたら、外枠から2頭ずつ入る（中央競馬・多くの地方競馬と同じ割り方）
  function wakuOf(num, heads) {
    if (heads <= 8) return num;
    const base = Math.floor(heads / 8), extra = heads % 8;
    let n = 0;
    for (let w = 1; w <= 8; w++) { n += base + (w > 8 - extra ? 1 : 0); if (num <= n) return w; }
    return 8;
  }
  const HOTO = [[3, 8], [2, 7], [5, 10], [4, 9], [1, 6]]; // 河図の数（木火土金水）
  function luckyTrifecta(opt) {
    // opt: {profile, date:{y,m,d}, venue, race, heads, cardId, extraSeed}
    const { profile: p, date, venue, race, heads } = opt;
    const b = p.birth;
    const fold = n => mod(n - 1, heads) + 1;
    const mk = meishiki(b), ky = kyusei(b);
    const lp = lifePath(b.y, b.m, b.d), pd = personalDay(b, date.y, date.m, date.d);
    const todayStem = dayPillar(date.y, date.m, date.d) % 10;
    const todayElem = Math.floor(todayStem / 2);
    const nameSou = p.nameStrokes || 0;
    const w = Array.from({ length: heads + 1 }, () => 0.8);
    const why = Array.from({ length: heads + 1 }, () => []);
    const add = (n, v, t) => { if (n >= 1 && n <= heads) { w[n] += v; if (!why[n].includes(t)) why[n].push(t); } };
    add(fold(lp), 4, `ライフパスナンバー${lp}`);
    add(fold(pd), 4, `今日のパーソナルデー${pd}`);
    add(fold(ky.honmei), 3, `本命星の数${ky.honmei}`);
    if (opt.cardId !== undefined) add(fold(opt.cardId < 22 ? (opt.cardId || 22) : (opt.cardId - 22) % 14 + 1), 4, `引いたカード`);
    HOTO[mk.weak].forEach(n => { add(n, 2, `補いたい「${ELEMENTS[mk.weak]}」の数`); add(n + 10, 2, `補いたい「${ELEMENTS[mk.weak]}」の数`); });
    HOTO[todayElem].forEach(n => { add(n, 1, `今日の日干「${STEMS[todayStem]}」の数`); add(n + 10, 1, `今日の日干「${STEMS[todayStem]}」の数`); });
    if (nameSou) add(fold(nameSou), 2, `名前の総画${nameSou}`);
    add(fold(b.d), 2, `誕生日の${b.d}日`);
    add(fold(race), 1, `${race}レースの数`);
    // ラッキーカラーの枠
    const WAKU_ELEM = [null, 3, 4, 1, 4, 2, 0, 1, 1]; // 白金・黒水・赤火・青水・黄土・緑木・橙火・桃火
    for (let n = 1; n <= heads; n++) if (WAKU_ELEM[wakuOf(n, heads)] === mk.weak) add(n, 1, `ラッキーカラーの枠`);
    const r = rng(`umaken|${p.id}|${date.y}-${date.m}-${date.d}|${venue}|${race}|${heads}|${opt.extraSeed || ''}`);
    const pick = (exclude) => {
      const cands = []; let tot = 0;
      for (let n = 1; n <= heads; n++) if (!exclude.includes(n)) { cands.push(n); tot += w[n] ** 3; }
      let x = r() * tot;
      for (const n of cands) { x -= w[n] ** 3; if (x <= 0) return n; }
      return cands[cands.length - 1];
    };
    const first = pick([]), second = pick([first]), third = pick([first, second]);
    const ranked = Array.from({ length: heads }, (_, i) => i + 1).sort((a, c) => w[c] - w[a] || a - c);
    const top = [first, second, third];
    ranked.forEach(n => { if (top.length < 5 && !top.includes(n)) top.push(n); });
    const box = top.slice(0, 4).sort((a, c) => a - c);
    const form = { a: [first, top[3]], b: [first, second, top[3]], c: [first, second, third, top[4]].filter(Boolean) };
    let pts = 0;
    form.a.forEach(x => form.b.forEach(y => form.c.forEach(z => { if (x !== y && y !== z && x !== z) pts++; })));
    const weightNorm = n => Math.round(w[n] / Math.max(...w.slice(1)) * 100);
    return {
      first, second, third, box, form, formPts: pts, boxPts: 24,
      picks: [first, second, third].map(n => ({ n, waku: wakuOf(n, heads), why: why[n].length ? why[n] : ['星のめぐり（直感）'], power: weightNorm(n) })),
      weights: w.slice(1).map((v, i) => ({ n: i + 1, waku: wakuOf(i + 1, heads), power: weightNorm(i + 1) })),
      luck: Math.round(55 + r() * 44)
    };
  }

  const api = {
    STEMS, STEM_YOMI, BRANCHES, BRANCH_ANIMAL, ELEMENTS, BRANCH_ELEM, STAR_NAMES, STAR_ELEM, DIRS, SIGNS, TSUHEN,
    jdn, jdJST, sunLongitude, moonLongitude, moonPhase, moonEvent, dayPillar, pillarName, solarMonth, meishiki, tsuhenIndex, elemRelation,
    yearStar, monthStar, board, kyusei, luckyDirections, reduceNum, lifePath, personalDay, astro,
    strokeOf, strokeOfKyu, kyuOf, strokesOf, seimei, kakuLuck, biorhythm, hashStr, rng, shuffle, dailyCard, totalScore, wakuOf, luckyTrifecta
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Fortune = api;
})(typeof window !== 'undefined' ? window : globalThis);

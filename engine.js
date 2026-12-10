/* 歌い手人生シミュレーター：ゲームの仕組み（画面とは別）
   画面（index.html）とバランス確認（sim.html）の両方がこれを使う。
   データは data.js（入力シートから自動生成）。 */
(function (root) {
  'use strict';
  const STATS = ['歌', '顔', 'トーク', 'メンタル', '運', 'ゲーム'];
  const GROW = ['歌', 'トーク', 'ゲーム'];          // 毎年少しずつ伸びる
  const RAR = ['N', 'R', 'SR', 'SSR', 'UR'];

  // 結果画面の「同い年の歌い手 N 人中 X 位」用。sim.html で 2万回まわした最高登録者の分布（%点ごと）
  const POOL = 100000;
  // 2%刻み（下位0%〜上位0%）の最高登録者。数値を変えたら sim.html の最後の行で作り直す
  let RANK_TABLE = [160,1704,2281,2651,2945,4842,7285,9367,11425,13320,15189,16673,18091,19393,20857,22535,24017,25447,27766,30152,32702,34791,37208,39604,42265,45151,48185,51577,57363,62281,67601,72649,78537,85979,96159,104811,115328,127660,143082,161592,186636,225988,263886,306779,369577,447556,562119,717859,916149,1294533,4905342];

  const rnd = Math.random;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const num = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function create(D, opts = {}) {
    const S = D.settings;
    let s = null;

    /* ---------- 条件 ---------- */
    function val(k) {
      if (k === '年齢') return s.age;
      if (k === '資金') return s.money;
      if (k === '登録者') return s.subs;
      if (k === 'バズ') return s.buzz;            // BUZZ TIME の連チャン数（バズ中だけ1以上）
      if (k in s.st) return s.st[k];
      return null;
    }
    function check(cond) {
      if (!cond) return true;
      return cond.split(/[,、，]/).map(x => x.trim()).filter(Boolean).every(c => {
        let neg = false;
        if (c.startsWith('!') || c.startsWith('！')) { neg = true; c = c.slice(1).trim(); }
        if (c.startsWith('フラグ:') || c.startsWith('フラグ：')) {
          const has = s.flags.has(c.slice(4).trim());
          return neg ? !has : has;
        }
        const m = c.match(/^(.+?)\s*(>=|<=|>|<|=)\s*(-?[\d.]+)$/);
        if (!m) return true;
        const v = val(m[1].trim());
        if (v === null) return true;                 // 同接など使わない値の条件は無視
        const n = +m[3];
        const r = { '>=': v >= n, '<=': v <= n, '>': v > n, '<': v < n, '=': v === n }[m[2]];
        return neg ? !r : r;
      });
    }
    const inAge = o => (o.min == null || s.age >= o.min) && (o.max == null || s.age <= o.max);

    /* ---------- 増減 ---------- */
    function parseFx(t) {
      const o = {};
      (t || '').split(/[,、，]/).forEach(p => {
        const m = p.trim().match(/^(.+?)\s*([+-]\d+)$/);
        if (m) o[m[1].trim().replace('(円)', '')] = +m[2];
      });
      return o;
    }
    function apply(fx) {
      const d = {};
      for (const [k, v0] of Object.entries(fx || {})) {
        if (!v0) continue;
        let v = v0;
        if (k === '資金') s.money += v;
        else if (k === '登録者') { const b = s.subs; s.subs = Math.max(0, s.subs + v); v = s.subs - b; }
        else if (k in s.st) { const b = s.st[k]; s.st[k] = clamp(s.st[k] + skillGain(k, b, v), 0, 100); v = s.st[k] - b; }
        else continue;
        if (v) d[k] = (d[k] || 0) + v;
      }
      s.peakSubs = Math.max(s.peakSubs, s.subs);
      return d;
    }
    // 歌・顔・トーク・ゲームは、高くなるほど上がりにくい（メンタル・運はそのまま）
    function skillGain(k, cur, v) {
      if (v <= 0 || k === 'メンタル' || k === '運') return v;
      let m = 1;
      for (const [at, mul] of S.skillSlow) if (cur >= at) m = mul;
      const x = v * m, base = Math.floor(x);
      return base + (rnd() < x - base ? 1 : 0);
    }
    // フラグ：「-炎上」で外す。「バズタイム」「活動休止」「大量離脱」は合図（保存しない）
    const SIGNALS = { 'バズタイム': 'buzz', '活動休止': 'pause', '大量離脱': 'purge', 'デスウタ': 'death' };
    function addFlags(list) {
      const sig = {};
      for (const f of list || []) {
        if (f.startsWith('-')) s.flags.delete(f.slice(1));
        else if (SIGNALS[f]) sig[SIGNALS[f]] = true;
        else { s.flags.add(f); if (f === 'グループ' && !s.group) makeGroup(); }
      }
      return sig;
    }
    // グループに入ったとき：グループ名・人数・メンバーカラーをランダムで決める
    function makeGroup() {
      const G = D.groupNames || { a: ['ネオン'], b: ['パレット'] };
      s.group = { name: pick(G.a) + pick(G.b), size: num(4, 6), color: D.colors && D.colors.length ? pick(D.colors) : ['ピンク', '#ff6fae'] };
    }
    // 大量離脱：今の登録者の○%が一気に離れる
    function purge(d) {
      const lose = Math.round(s.subs * S.purgePct / 100);
      s.subs -= lose; d.登録者 = (d.登録者 || 0) - lose;
    }
    // 合図の後始末（活動休止・バズ突入）
    async function signals(sig, why) {
      if (sig.pause) {
        s.pauseNext = true;
        if (s.buzz) await endBuzz('pause');
        await emit('pauseStart', {});
      } else if (sig.buzz) await enterBuzz(why);
    }

    /* ---------- 本文の差し込み：{曲} {ボカロ} {JPOP} {ゲーム} {色} {名前} {伏字} ---------- */
    function fill(t) {
      if (!t || t.indexOf('{') < 0) return t;
      return t.replace(/\{(.+?)\}/g, (all, k) => {
        if (k === '名前') return s.name;
        if (k === '伏字') return mask(s.name);
        if (k === '色') return s.group ? s.group.color[0] : 'ピンク';
        if (k === 'グループ') return s.group ? s.group.name : 'グループ';
        if (k === '人数') return s.group ? s.group.size : 4;
        const a = D.pool && D.pool[k];
        return a && a.length ? pick(a) : all;
      });
    }
    // 1文字おきに○（2文字目から）
    const mask = n => [...n].map((c, i) => (i % 2 ? '○' : c)).join('');
    const filled = e => ({ ...e, title: fill(e.title), body: fill(e.body) });

    /* ---------- 抽選 ---------- */
    const isVenue = e => e.cat === '会場';
    const venueNeed = e => +((e.cond.match(/登録者\s*>=\s*(\d+)/) || [])[1] || 0);
    function eventPool(exclude) {
      return D.events.filter(e => !isVenue(e) && inAge(e) && check(e.cond) &&
        !(e.once && s.usedE.has(e.id)) && !s.recent.includes(e.id) && !exclude.has(e.id));
    }
    function eventWeight(e) {
      const L = s.st.運;
      let w = 1;
      if (e.kind === '悪い') {
        w = L < 50 ? 1 + (50 - L) / S.luckBadDiv : Math.max(0.5, 1 - (L - 50) / 100);
        if (/運\s*</.test(e.cond)) w *= S.luckAccidentMul;   // 運が低いときだけ起きる事故は出やすく
        if (s.buzz) w *= 0.5;
      } else if (e.kind === '良い' && s.buzz) w *= 2;
      return w;
    }
    function pickEvent(exclude) {
      const pool = eventPool(exclude);
      if (!pool.length) return null;
      const w = { ...S.rarity };
      if (s.buzz) { w.N *= 0.3; w.SR *= 2; w.SSR *= 3; w.UR *= 4; }
      const has = RAR.filter(r => pool.some(e => e.rar === r));
      let tot = has.reduce((a, r) => a + w[r], 0), x = rnd() * tot, rar = has[has.length - 1];
      for (const r of has) { x -= w[r]; if (x < 0) { rar = r; break; } }
      const cand = pool.filter(e => e.rar === rar);
      const ws = cand.map(eventWeight);
      let t = ws.reduce((a, b) => a + b, 0), y = rnd() * t;
      for (let i = 0; i < cand.length; i++) { y -= ws[i]; if (y < 0) return cand[i]; }
      return cand[cand.length - 1];
    }
    function pickChoice() {
      const ok = D.choices.filter(c => c.mode !== '固定' && inAge(c) && check(c.cond) &&
        !(c.once && s.usedC.has(c.id)) && !s.recentC.includes(c.id));
      return ok.length ? pick(ok) : null;
    }
    function nextVenue() {
      // 開ける中で一番大きい会場。一度立った会場より小さい所には戻らない
      const ok = D.events.filter(e => isVenue(e) && inAge(e) && check(e.cond) && !s.usedE.has(e.id) && venueNeed(e) > s.venueMax);
      return ok.length ? ok.reduce((a, b) => (venueNeed(b) > venueNeed(a) ? b : a)) : null;
    }

    /* ---------- 1年 ---------- */
    async function emit(type, p) { if (opts.emit) await opts.emit(type, p, s); }

    function start(name) {
      const st = {};
      for (const k of ['歌', '顔', 'トーク', 'ゲーム']) st[k] = num(...S.init[k]);
      st.メンタル = S.mental; st.運 = S.luck + num(-S.luckJitter, S.luckJitter);
      // 隠し設定（星回り）：見えない倍率。結果画面で明かす
      const F = S.fate, tw = F.weights.reduce((a, b) => a + b, 0);
      let x = rnd() * tw, fate = 0;
      for (let i = 0; i < F.weights.length; i++) { x -= F.weights[i]; if (x < 0) { fate = i; break; } }
      s = {
        name: name || (pick(D.names.a) + pick(D.names.b)), age: S.startAge, st,
        money: S.money, subs: S.subs, peakSubs: S.subs, flags: new Set(),
        usedE: new Set(), usedC: new Set(), miles: new Set(), recent: [], recentC: [],
        fate: { name: F.names[fate], mul: F.muls[fate], rank: fate },
        group: null,   // グループに入ると { name, size, color }
        buzz: 0, buzzTotal: 0, buzzGain: 0, buzzCount: 0, buzzBest: 0, super: false, superCount: 0, pauseNext: false, pauses: 0,
        venues: [], venueMax: -1, history: [], picks: [], end: null,
      };
      return s;
    }

    async function runEvent(e, kind) {
      s.usedE.add(e.id);
      if (!isVenue(e)) s.recent = [...s.recent.slice(-7), e.id];
      const sig = addFlags(e.flags);
      let fx = e.fx;
      if (!isVenue(e) && fx.登録者 > 0) {   // 小さいチャンネルが出来事1つで急に大きくなりすぎないように
        fx = { ...fx, 登録者: Math.round(s.fate.mul * Math.min(fx.登録者, s.subs * S.evCapMul + S.evCapAdd)) };
      }
      const d = apply(fx);
      if (sig.purge) purge(d);
      if (isVenue(e)) { s.venues.push({ age: s.age, title: e.title }); s.venueMax = Math.max(s.venueMax, venueNeed(e)); }
      await emit(kind || 'event', { e: filled(e), d, purge: !!sig.purge, pause: !!sig.pause, death: !!sig.death });
      await signals(sig, 'event');
    }

    // 今の継続率。SUPER 中は連チャンするほど下がる
    function contRate() {
      if (!s.super) return S.buzzCont;
      return Math.max(S.superMin, S.superCont - S.superDecay * (s.buzz - S.superAt));
    }
    async function enterBuzz(why) {
      if (!S.buzzOn || s.buzz || s.pauseNext) return;
      s.buzz = 1; s.buzzCount++; s.buzzGain = 0; s.super = false;
      await emit('buzzStart', { why, rate: S.buzzCont });
    }
    async function endBuzz(reason) {
      const years = s.buzz, wasSuper = s.super, rate = contRate();
      s.buzz = 0; s.super = false;
      await emit('buzzEnd', { years, gain: s.buzzGain, reason, rate, wasSuper });
    }

    async function choose(c) {
      s.usedC.add(c.id);
      s.recentC = [...s.recentC.slice(-2), c.id];
      const i = await opts.choose(c, s);
      const o = c.opts[i];
      const ok = o.rate == null || rnd() * 100 < o.rate;
      let d, sig = {};
      if (ok) { d = apply(o.fx); sig = addFlags(o.flags); if (sig.purge) purge(d); }
      else d = apply(parseFx(o.failFx));
      s.picks.push({ age: s.age, id: c.id, opt: o.text, ok });
      const text = fill(ok ? o.result : o.failText);
      s.picks[s.picks.length - 1].text = text;
      await emit('choiceResult', { c, o, ok, d, text });
      await signals(sig, 'choice');
    }

    function growth() {
      const d = {};
      const add = (k, v) => { if (v) d[k] = (d[k] || 0) + v; };
      if (S.growOn) {
        for (const k of GROW) { const b = s.st[k]; s.st[k] = clamp(b + skillGain(k, b, S.skillGrow), 0, 100); add(k, s.st[k] - b); }
      }
      luckDrift(add);
      { // 休んで戻る分 − 活動の疲れ（登録者が多いほど、バズ中ほど疲れる）
        const tired = S.tiredBase + S.tiredPerDigit * Math.log10(s.subs + 1) + (s.buzz ? S.tiredBuzz : 0);
        const b = s.st.メンタル; s.st.メンタル = clamp(Math.round(b + S.mentalHeal - tired), 0, 100); add('メンタル', s.st.メンタル - b); }
      // 登録者の伸び
      const best = Math.max(...GROW.map(k => s.st[k]));
      let rate = S.gBase + S.gSkill * Math.max(0, best - S.gSkillCut) + S.gLuck * s.st.運;
      rate *= s.fate.mul;
      rate *= 1 + (rnd() * 2 - 1) * S.gJitter / 100;
      rate *= Math.pow(S.gCap / (s.subs + S.gCap), S.gCapPow);   // 大きくなるほど伸び率は落ちる
      if (s.flags.has('グループ') && !s.flags.has('脱退')) rate *= S.groupMul;
      // 小さいうちも、スキルに応じて最低これだけは増える
      let g = Math.max(Math.round(S.gFloor * best / 50 * s.fate.mul), Math.round((s.subs + 100) * rate));
      // バズタイム中は「今の登録者の○〜○%」（大きいチャンネルほど割合は下がる）か最低人数の多い方が上乗せされる
      if (s.buzz) {
        const pct = (S.buzzPctMin + rnd() * (S.buzzPctMax - S.buzzPctMin)) / 100 * Math.min(1, Math.sqrt(S.buzzCap / Math.max(1, s.subs)));
        g += Math.round(Math.max(S.buzzFloor * s.fate.mul, s.subs * pct) * (s.super ? S.superMul : 1));
      }
      s.subs += g; s.peakSubs = Math.max(s.peakSubs, s.subs); add('登録者', g);
      if (s.buzz) s.buzzGain += g;
      // 収入
      if (s.flags.has('収益化')) { const inc = Math.round(S.incomeBase + s.subs * S.incomePer); s.money += inc; add('資金', inc); }
      return d;
    }
    // 運は毎年少しずつ 50 に戻る（下がりっぱなし・上がりっぱなしを防ぐ）
    function luckDrift(add) {
      const b = s.st.運, step = Math.min(S.luckHeal, Math.abs(50 - b));
      s.st.運 = b + (b < 50 ? step : -step); add('運', s.st.運 - b);
    }

    async function milestones() {
      for (const m of D.milestones) {
        if (s.miles.has(m.id) || s.subs < m.at) continue;
        s.miles.add(m.id);
        const sig = addFlags(m.flags);
        const d = apply(m.fx);
        await emit('milestone', { m, d });
        await signals(sig, 'milestone');
      }
    }

    async function finish(end) {
      s.end = end;
      s.rank = rankOf(s.peakSubs);
      await emit('end', end);
      return end;
    }

    // 活動休止の1年：出来事・選択・ライブ・伸びはなし。登録者が減り、メンタルが戻る
    async function pauseYear() {
      s.pauseNext = false; s.pauses++;
      const d = {};
      const add = (k, v) => { if (v) d[k] = (d[k] || 0) + v; };
      const lose = Math.round(s.subs * S.pauseLossPct / 100);
      s.subs -= lose; add('登録者', -lose);
      const b = s.st.メンタル; s.st.メンタル = clamp(b + S.pauseMental, 0, 100); add('メンタル', s.st.メンタル - b);
      luckDrift(add);
      await emit('pauseYear', { d });
    }

    async function yearEnd(yearStart) {
      s.history.push({ age: s.age, subs: s.subs, gain: s.subs - yearStart });
      // 途中で終わる
      for (const x of D.earlyEnds) {
        if (inAge(x) && check(x.cond) && rnd() * 100 < x.rate) {
          return finish({ kind: 'early', key: x.name, title: x.title || x.name, name: x.name, body: x.body, line: x.line, type: '' });
        }
      }
      s.age++;
      if (s.age >= S.endAge) {
        const e = D.endings.find(x => check(x.cond)) || D.endings[D.endings.length - 1];
        return finish({ kind: 'end', key: e.title, title: e.title, name: e.title, body: e.body, line: e.line, type: e.type });
      }
      return null;
    }

    async function year() {
      if (s.end) return s.end;
      const yearStart = s.subs;
      await emit('year', { age: s.age });

      if (s.pauseNext) { await pauseYear(); return yearEnd(yearStart); }

      // バズタイム：突入の抽選（運が高いほど入りやすい）
      if (S.buzzOn && !s.buzz && rnd() * 100 < S.buzzRate + (s.st.運 - 50) * 0.06) await enterBuzz('year');

      // 固定の選択（休止で飛ばした年齢のものは、次の年に出る）
      for (const c of D.choices.filter(c => c.mode === '固定' && c.min <= s.age && !s.usedC.has(c.id) && check(c.cond))) {
        await emit('choice', { c, fixed: true });
        await choose(c);
      }
      // ときどき出る選択
      for (let i = 0; i < (S.choicePerYear || 1) && !s.pauseNext; i++) {
        if (rnd() * 100 >= S.choiceRate) continue;
        const c = pickChoice();
        if (c) { await emit('choice', { c, fixed: false }); await choose(c); }
      }
      // ライブ
      if (!s.pauseNext && rnd() * 100 < S.liveRate) { const v = nextVenue(); if (v) await runEvent(v, 'live'); }
      // ランダムな出来事（活動休止が決まったら、その年の残りはなし）
      const seen = new Set();
      const count = s.buzz ? S.buzzEvents : S.randomPerYear;
      for (let i = 0; i < count && !s.pauseNext; i++) {
        const e = pickEvent(seen);
        if (!e) break;
        seen.add(e.id);
        await runEvent(e);
      }
      // 1年の積み重ね
      const g = growth();
      await emit('growth', { d: g });
      await milestones();

      // バズタイムの継続抽選（スロットの確変のように、当たるかぎり続く）
      if (s.buzz) {
        s.buzzTotal++;
        s.buzzBest = Math.max(s.buzzBest, s.buzz);
        const rate = contRate();
        if (s.buzz < S.buzzMax && rnd() * 100 < rate) {
          s.buzz++; s.buzzBest = Math.max(s.buzzBest, s.buzz);
          await emit('buzzCont', { n: s.buzz, rate, gain: s.buzzGain, super: s.super });
          // ○連チャンに届いたら SUPER BUZZ TIME に昇格
          if (!s.super && S.superAt && s.buzz >= S.superAt) {
            s.super = true; s.superCount++; s.flags.add('スーパーバズ');
            await emit('superStart', { n: s.buzz, rate: contRate() });
          }
        } else await endBuzz(s.buzz >= S.buzzMax ? 'max' : 'miss');
      }
      return yearEnd(yearStart);
    }

    return { start, year, get state() { return s; }, check, contRate };
  }

  function rankOf(peak) {
    let p; // 上位何%か（0〜1）
    if (RANK_TABLE) {
      const T = RANK_TABLE; // 昇順
      let i = 0; while (i < T.length - 1 && T[i + 1] <= peak) i++;
      const lo = T[i], hi = T[Math.min(i + 1, T.length - 1)];
      const f = hi > lo ? clamp((peak - lo) / (hi - lo), 0, 1) : 0;
      const pct = (i + f) / (T.length - 1);    // 下から何割
      p = 1 - pct;
    } else {
      p = clamp(1 - Math.log10(1 + peak) / 6.5, 0, 1);
    }
    p = p * (0.97 + Math.random() * 0.06);
    return clamp(Math.ceil(POOL * p), 1, POOL);
  }

  root.UtaiteEngine = { create, STATS, POOL, rankOf, setRankTable: t => { RANK_TABLE = t; } };
})(typeof window !== 'undefined' ? window : globalThis);

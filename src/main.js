import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { html, noteRoute, setThemeBlack, goBack, leaveWatch, nav } from './util.js';
import { takeKeyFromUrl, inbox } from './api.js';
import { useStore, load, getState, setState, refreshFeed, toast } from './store.js';
import { PlayerShell, setMode, getPs, close as closePlayer, STANDALONE, queueAdd } from './player.js';
import { TopBar, BottomNav, Home, Subs, Channels, AddChannel, ChannelPage, Search, Watch, Me, Settings, HistoryPage, LaterPage, KeyGate, Sheet, ShortsPage, PlaylistPage, BringPage, LinkSheet, openLink } from './views.js';
import { parseYouTube } from './link.js';

window.TZ_VERSION = '1.9.0';
takeKeyFromUrl();

// ------------------------------------------------------------------ よそから届いたリンク
// ?open=<YouTube のリンク>(ショートカット・ブックマーク・リンクの前に足す形。後ろはそのまま全部を1つのリンクとして読む)
// ?url= / ?text= / ?title=(共有メニュー: Android の Chrome など) / ?v=&t= / ?q=(検索)
const INCOMING = 'tz:incoming';
function takeIncoming() {
  const search = location.search;
  if (!search || search.length < 2) return;
  let raw = '';
  const i = search.indexOf('open=');
  if (i >= 0) {
    raw = search.slice(i + 5);
    try { raw = decodeURIComponent(raw); } catch (_) { /* そのまま */ }
    // 「?open=」の後ろに ? を付けずに貼った形(…?open=https://youtu.be/xx?si=..)も、エンコードされた形も同じに読める
  } else {
    const sp = new URLSearchParams(search);
    const v = sp.get('v');
    if (v) raw = `https://youtu.be/${v}${sp.get('t') ? '?t=' + sp.get('t') : ''}`;
    else raw = [sp.get('url'), sp.get('text'), sp.get('title')].filter(Boolean).join(' ');
    if (!raw && sp.get('q')) raw = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(sp.get('q'));
  }
  // 見た目のアドレスからは消す(開き直したときに、また同じ動画へ飛ばないように)
  history.replaceState(null, '', location.pathname + location.hash);
  if (!raw.trim()) return;
  try { sessionStorage.setItem(INCOMING, raw); } catch (_) { window.__tzIncoming = raw; }
}
takeIncoming();
function popIncoming() {
  let raw = '';
  try {
    raw = sessionStorage.getItem(INCOMING) || '';
    sessionStorage.removeItem(INCOMING);
  } catch (_) { /* 保存できない環境 */ }
  raw = raw || window.__tzIncoming || '';
  window.__tzIncoming = '';
  return raw;
}

function dec(x) {
  try {
    return decodeURIComponent(x);
  } catch (_) {
    return x; // 壊れた % があっても画面が真っ白にならないように
  }
}
function parse(hash) {
  const h = (hash || '').replace(/^#/, '') || '/';
  const seg = h.split('/').filter(Boolean).map(dec);
  const [a, b] = seg;
  if (!a) return { name: 'home', tab: 'home' };
  if (a === 'w' && b) return { name: 'watch', id: b };
  if (a === 'shorts') return { name: 'shorts', tab: 'shorts', id: b || '' };
  if (a === 'settings') return { name: 'settings', tab: 'me', title: '設定' };
  if (a === 'subs') return { name: 'subs', tab: 'subs', chId: b || '' };
  if (a === 'channels') return { name: 'channels', tab: 'subs', title: '登録チャンネル' };
  if (a === 'add') return { name: 'add', tab: 'subs', title: 'チャンネルを追加' };
  if (a === 'c' && b) return { name: 'channel', tab: 'subs', id: b };
  if (a === 's') return { name: 'search', q: seg.slice(1).join('/') };
  if (a === 'me') return { name: 'me', tab: 'me' };
  if (a === 'history') return { name: 'history', tab: 'me', title: '履歴' };
  if (a === 'later') return { name: 'later', tab: 'me', title: 'あとで見る' };
  if (a === 'pl' && b) return { name: 'playlist', tab: 'me', list: b };
  if (a === 'bring') return { name: 'bring', tab: 'me', title: 'YouTube から持ってくる' };
  return { name: 'home', tab: 'home' };
}

function useRoute() {
  const [r, setR] = useState(() => parse(location.hash));
  useEffect(() => {
    noteRoute(location.hash || '#/', location.hash.startsWith('#/w/'));
    const on = () => {
      noteRoute(location.hash || '#/', location.hash.startsWith('#/w/'));
      setR(parse(location.hash));
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return r;
}

// 一番上で下に引っぱると新着を取り込む(YouTube アプリと同じ)
function PullRefresh() {
  const refreshing = useStore((s) => s.refreshing);
  const [pull, setPull] = useState(0);
  useEffect(() => {
    let y0 = null;
    let d = 0;
    const down = (e) => {
      y0 = scrollY <= 0 && !e.target.closest('.shelf-row, .chips, .ch-strip, .ph, .sheet') ? e.touches[0].clientY : null;
      d = 0;
    };
    const move = (e) => {
      if (y0 == null) return;
      d = e.touches[0].clientY - y0;
      if (d > 0 && scrollY <= 0) setPull(Math.min(110, d * 0.5));
      else setPull(0);
    };
    const up = () => {
      if (y0 != null && d * 0.5 >= 64) refreshFeed();
      y0 = null;
      setPull(0);
    };
    addEventListener('touchstart', down, { passive: true });
    addEventListener('touchmove', move, { passive: true });
    addEventListener('touchend', up);
    addEventListener('touchcancel', up);
    return () => {
      removeEventListener('touchstart', down);
      removeEventListener('touchmove', move);
      removeEventListener('touchend', up);
      removeEventListener('touchcancel', up);
    };
  }, []);
  if (!pull && !refreshing) return null;
  const y = refreshing ? 64 : pull;
  return html`<div class="ptr" style=${{ transform: `translate(-50%, ${y}px)`, opacity: refreshing ? 1 : Math.min(1, pull / 64) }}>
    <span class=${refreshing ? 'spinner' : 'ptr-arrow'} style=${refreshing ? null : { transform: `rotate(${pull * 3}deg)` }}></span>
  </div>`;
}

// 一覧のスクロール位置を、画面ごとに覚えておく(動画から戻ったとき、同じところから)
const scrollPos = {};
try { history.scrollRestoration = 'manual'; } catch (_) { /* 何もしない */ }
const LIST_ROUTES = ['home', 'subs', 'channels', 'channel', 'search', 'me', 'history', 'later', 'playlist'];
// 画面を移る瞬間(まだ前の画面のまま)に、前の画面の位置を覚える
addEventListener('hashchange', (e) => {
  try {
    const old = new URL(e.oldURL).hash || '#/';
    if (LIST_ROUTES.includes(document.body.dataset.route)) scrollPos[old] = scrollY;
  } catch (_) { /* 何もしない */ }
});
// 下へスクロールすると上のバーが隠れ、上へ戻すと出てくる(YouTube アプリと同じ)
let lastY = 0;
let restoring = false; // 一覧の位置を戻している最中(上のバーを隠さない)
addEventListener('scroll', () => {
  const y = scrollY;
  if (restoring) {
    lastY = y;
    return;
  }
  const r = document.body.dataset.route;
  if (r === 'watch' || r === 'shorts' || r === 'search') return;
  if (y > lastY + 6 && y > 120) document.body.classList.add('hide-top');
  else if (y < lastY - 6 || y < 60) document.body.classList.remove('hide-top');
  lastY = y;
}, { passive: true });

// ホーム画面のアイコンで開いているとき: 画面の左端から右へなぞると「戻る」(ブラウザの戻る動きの代わり)
function EdgeBack() {
  useEffect(() => {
    if (!STANDALONE) return;
    let s = null;
    const main = () => document.querySelector('.main');
    const down = (e) => {
      const t = e.touches[0];
      if (t.clientX > 18 || e.target.closest('.ph, .sheet-bg, .panel, .shorts, .tabs, input')) return;
      if (document.querySelector('.panel, .sheet-bg')) return; // 説明・キュー・メニューを開いている間はしない
      // 横に流せる列(棚・チップ)を動かしている途中なら、そちらを優先する
      for (let el = e.target; el && el !== document.body; el = el.parentElement) {
        if (el.scrollLeft > 0 && el.scrollWidth > el.clientWidth) return;
      }
      const r = document.body.dataset.route;
      if (r === 'gate' || r === 'shorts' || (r === 'home' && nav.stack.length <= 1)) return;
      s = { x: t.clientX, y: t.clientY, t: performance.now(), on: false, dx: 0 };
    };
    const move = (e) => {
      if (!s) return;
      const t = e.touches[0];
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (!s.on) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > dx) { s = null; return; }
        if (dx > 12) s.on = true;
      }
      if (s.on) {
        s.dx = Math.max(0, dx);
        const m = main();
        if (m) { m.style.transition = 'none'; m.style.transform = `translateX(${s.dx}px)`; }
        document.body.classList.add('edgeback');
      }
    };
    const up = () => {
      if (!s) return;
      const go = s.on && (s.dx > 90 || (s.dx > 40 && s.dx / Math.max(1, performance.now() - s.t) > 0.5));
      const m = main();
      if (m) { m.style.transition = 'transform 0.2s ease-out'; m.style.transform = ''; }
      document.body.classList.remove('edgeback');
      s = null;
      if (go) (document.body.dataset.route === 'watch' ? leaveWatch() : goBack());
    };
    addEventListener('touchstart', down, { passive: true });
    addEventListener('touchmove', move, { passive: true });
    addEventListener('touchend', up);
    addEventListener('touchcancel', up);
    return () => {
      removeEventListener('touchstart', down);
      removeEventListener('touchmove', move);
      removeEventListener('touchend', up);
      removeEventListener('touchcancel', up);
    };
  }, []);
  return null;
}

function Toast() {
  const t = useStore((s) => s.toast);
  if (!t) return null;
  return html`<div class="toast" key=${t.id}>${t.msg}</div>`;
}

function App() {
  const route = useRoute();
  const needKey = useStore((s) => s.needKey);
  const booted = useStore((s) => s.booted);
  const routeTitle = useStore((s) => s.routeTitle);
  const offline = useStore((s) => s.offline);

  // 再生画面を離れたら、プレーヤーは小さい窓になる。ショートは画面を離れたら止める
  useEffect(() => {
    const ps = getPs();
    if (ps.id && ps.mode === 'short' && route.name !== 'shorts') closePlayer();
    else if (route.name !== 'watch' && ps.id && ps.mode === 'full') setMode('mini');
    document.body.dataset.route = needKey ? 'gate' : route.name;
    document.body.classList.remove('hide-top');
    // 一覧に戻ったら、前に見ていた位置へ(描き終わるのを少し待つ)。記録が無ければ上から
    let tm = 0;
    let tEnd = 0;
    if (LIST_ROUTES.includes(route.name)) {
      const y = scrollPos[location.hash || '#/'] || 0;
      restoring = true;
      lastY = y;
      if (y > 0) {
        let n = 0;
        const go = () => {
          lastY = y;
          scrollTo(0, y);
          if (Math.abs(scrollY - y) > 4 && ++n < 12) tm = setTimeout(go, 50);
        };
        tm = setTimeout(go, 0);
      } else scrollTo(0, 0);
      tEnd = setTimeout(() => { restoring = false; }, 700);
    } else if (route.name !== 'watch' && route.name !== 'shorts') scrollTo(0, 0);
    setThemeBlack(!needKey && (route.name === 'watch' || route.name === 'shorts' || getPs().fs));
    return () => {
      clearTimeout(tm);
      clearTimeout(tEnd);
      restoring = false;
    };
  }, [route, needKey]);
  // 合言葉の画面に入るときは、流していた動画を止める(プレーヤーの箱は外さない)
  useEffect(() => {
    if (needKey && getPs().id) closePlayer();
  }, [needKey]);

  let page;
  switch (needKey ? 'gate' : route.name) {
    case 'gate': page = html`<${KeyGate} />`; break;
    case 'watch': page = html`<${Watch} id=${route.id} />`; break;
    case 'subs': page = html`<${Subs} chId=${route.chId} />`; break;
    case 'channels': page = html`<${Channels} />`; break;
    case 'add': page = html`<${AddChannel} />`; break;
    case 'channel': page = html`<${ChannelPage} key=${route.id} id=${route.id} />`; break;
    case 'search': page = html`<${Search} key=${route.q || ''} q=${route.q} />`; break;
    case 'me': page = html`<${Me} />`; break;
    case 'settings': page = html`<${Settings} />`; break;
    case 'shorts': page = html`<${ShortsPage} key=${'shorts'} id=${route.id} />`; break;
    case 'history': page = html`<${HistoryPage} />`; break;
    case 'later': page = html`<${LaterPage} />`; break;
    case 'playlist': page = html`<${PlaylistPage} key=${route.list} list=${route.list} />`; break;
    case 'bring': page = html`<${BringPage} />`; break;
    default: page = html`<${Home} />`;
  }
  const title = route.name === 'channel' ? routeTitle || 'チャンネル' : route.name === 'playlist' ? routeTitle || '再生リスト' : route.title;
  // 届いたリンクは、合言葉が入っていればすぐ開く(入っていなければ、入れたあとで)
  useEffect(() => {
    if (needKey) return;
    const raw = popIncoming();
    if (raw) openLink(raw);
    else takeInbox();
  }, [needKey]);
  return html`<div class="app">
    ${!needKey && html`<${TopBar} route=${{ ...route, title }} />`}
    ${offline && !needKey && html`<div class="offline">オフラインです。前回の内容を表示しています</div>`}
    ${!needKey && (route.name === 'home' || route.name === 'subs') && html`<${PullRefresh} />`}
    <main class="main">${!needKey && !booted && !getState().channels.length ? html`<div class="loading"><span class="spinner"></span></div>` : page}</main>
    <${PlayerShell} />
    ${!needKey && html`<${BottomNav} route=${route} />`}
    <${Sheet} />
    ${!needKey && html`<${LinkSheet} />`}
    <${Toast} />
    <${EdgeBack} />
  </div>`;
}

// パソコン: 入力欄の外で貼り付け(Ctrl+V)したら、YouTube のリンクを開く。リンクをこの画面へドラッグしても開く
const typingIn = (t) => {
  const tag = (t?.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable;
};
addEventListener('paste', (e) => {
  if (typingIn(e.target) || getState().needKey) return;
  const t = e.clipboardData?.getData('text') || '';
  if (t && parseYouTube(t)) {
    e.preventDefault();
    openLink(t);
  }
});
addEventListener('dragover', (e) => {
  if ([...(e.dataTransfer?.types || [])].some((x) => x === 'text/uri-list' || x === 'text/plain')) e.preventDefault();
});
addEventListener('drop', (e) => {
  const t = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '';
  if (!t || getState().needKey) return;
  e.preventDefault();
  openLink(t);
});
// 「/」で検索(YouTube と同じ)
addEventListener('keydown', (e) => {
  if (e.key !== '/' || typingIn(e.target) || e.ctrlKey || e.metaKey || e.altKey || getState().needKey) return;
  e.preventDefault();
  location.hash = '#/s/';
});

createRoot(document.getElementById('root')).render(html`<${App} />`);

// ------------------------------------------------------------------ ブラウザから「送った」動画を受け取る(ホーム画面のアイコンで開いているときだけ)
// Brave・Chrome・YouTube アプリの「共有 → つづきへ送る」で受け取り箱へ入った動画を、開いた(前に出た)ときに取り出して流す。
// 2本以上なら、最初の1本を流して残りはキューへ。ブラウザのタブでは取り出さない(ホーム画面のほうの分を横取りしないように)
let takingInbox = false;
let lastTake = 0;
async function takeInbox() {
  if (!STANDALONE || getState().needKey || takingInbox || navigator.onLine === false) return;
  if (Date.now() - lastTake < 4000) return;
  takingInbox = true;
  lastTake = Date.now();
  try {
    const d = await inbox('take');
    const items = (d && d.items) || [];
    if (!items.length) return;
    const [first, ...rest] = items;
    const ok = await openLink(first.url, { quiet: true });
    if (ok) toast('送られた動画を開きます', 1800);
    const ids = rest.map((r) => parseYouTube(r.url)).filter((r) => r && (r.kind === 'video' || r.kind === 'short')).map((r) => r.id);
    if (ids.length) {
      setTimeout(() => {
        ids.forEach((id) => queueAdd(id));
        toast(`送られた残りの ${ids.length} 本をキューに入れました`);
      }, 1500);
    }
  } catch (_) {
    // 電波がないなど: 箱に残っているので、次に開いたときに取り出す
    lastTake = 0;
  } finally {
    takingInbox = false;
  }
}
window.addEventListener('focus', () => setTimeout(takeInbox, 300));
window.addEventListener('pageshow', () => setTimeout(takeInbox, 300));
window.addEventListener('online', () => setTimeout(takeInbox, 500));

load();
// しばらく閉じていたら、開き直したときに読み込み直す
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') setTimeout(takeInbox, 300);
  if (document.visibilityState === 'hidden') hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 10 * 60e3) {
    // 読み込み直している間に動画を開くと、ほかの端末で見た位置より古い位置から流してしまうので、その間だけ待ってもらう
    setState({ resyncing: true });
    load({ quiet: true, after: true }).finally(() => setState({ resyncing: false }));
  }
});

if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

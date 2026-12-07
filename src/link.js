// YouTube のリンク(Chrome・Brave・YouTube アプリから持ってきたもの)を読み取って、このアプリの中で開く。
// 受け取れる形: 動画(watch?v= / youtu.be / shorts / live / embed / m. / music.)、時刻(t= / start=)、
// チャンネル(@ハンドル / channel/UC… / c/ / user/)、再生リスト(list=)、検索(results?search_query=)、11文字の動画ID。
// 共有のときに付く「題名 + リンク」のような文章からも、中のリンクを拾う。

// 「1h2m3s」「123」「1:02:03」→ 秒
export function parseT(t) {
  if (!t) return 0;
  const s = String(t).trim();
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d+(:\d{1,2}){1,2}$/.test(s)) return s.split(':').map(Number).reduce((a, x) => a * 60 + x, 0);
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
  if (!m) return 0;
  return (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
}

const ID = /^[\w-]{11}$/;
const YT_HOST = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i;

// 文章の中から、最初の YouTube らしいリンクを取り出す
function pickUrl(text) {
  const s = String(text || '').trim();
  const all = s.match(/(?:https?:\/\/|www\.|m\.youtube|youtube\.com|youtu\.be)[^\s<>"'「」()（）]+/gi) || [];
  for (const u of all) {
    try {
      const url = new URL(/^https?:/i.test(u) ? u : 'https://' + u);
      if (YT_HOST.test(url.hostname)) return url;
      // Google 検索などの「リンクを経由させる」形(…?url=https://youtube…)
      for (const k of ['url', 'q', 'u']) {
        const inner = url.searchParams.get(k);
        if (inner && /youtu/.test(inner)) {
          const r = pickUrl(inner);
          if (r) return r;
        }
      }
    } catch (_) { /* 次 */ }
  }
  return null;
}

// → { kind: 'video', id, t } | { kind: 'short', id } | { kind: 'channel', id?, handle? } | { kind: 'playlist', list, v?, t } | { kind: 'search', q } | null
export function parseYouTube(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  if (ID.test(s) && /[0-9_-]/.test(s) && /[A-Za-z]/.test(s)) return { kind: 'video', id: s, t: 0, bare: true };
  if (/^@[\w.\-ぁ-んァ-ヶ一-龠ー]{2,}$/.test(s)) return { kind: 'channel', handle: s };
  if (/^UC[\w-]{22}$/.test(s)) return { kind: 'channel', id: s };
  const url = pickUrl(s);
  if (!url) return null;
  const q = url.searchParams;
  const path = url.pathname.replace(/\/+$/, '');
  const t = parseT(q.get('t') || q.get('start') || (url.hash.match(/t=([^&]+)/) || [])[1] || '');
  const list = q.get('list') || '';
  let id = '';
  if (/youtu\.be$/i.test(url.hostname)) id = path.split('/')[1] || '';
  else if (q.get('v')) id = q.get('v');
  else {
    const m = path.match(/^\/(?:shorts|live|embed|v|e)\/([\w-]{11})/);
    if (m) id = m[1];
    if (/^\/shorts\//.test(path) && ID.test(id)) return { kind: 'short', id };
  }
  if (list && !/^(WL|LL|LM)$/.test(list) && (!id || q.get('index') || q.get('start_radio') || path === '/playlist')) {
    return { kind: 'playlist', list, v: ID.test(id) ? id : '', t };
  }
  if (ID.test(id)) return { kind: 'video', id, t };
  if (path === '/results') return q.get('search_query') ? { kind: 'search', q: q.get('search_query') } : null;
  const ch = path.match(/^\/channel\/(UC[\w-]{22})/);
  if (ch) return { kind: 'channel', id: ch[1] };
  const h = path.match(/^\/(@[^/]+)/);
  if (h) return { kind: 'channel', handle: decodeURIComponent(h[1]) };
  if (/^\/(c|user)\/[^/]+/.test(path)) return { kind: 'channel', url: url.href };
  return null;
}

// リンク・IDらしいか(検索欄で、検索ではなく開くかどうか)
// 11文字のIDだけのときは「開く?」の候補にとどめる(ふつうの言葉の検索とまちがえないように)
export function looksLikeLink(s) {
  const r = parseYouTube(s);
  return !!r && !r.bare && /youtu|^@|^UC[\w-]{22}$/i.test(String(s).trim());
}

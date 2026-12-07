// つづきから「送る」窓口: ブラウザ(Brave・Chrome・Safari)で見ていた YouTube のリンクを受け取り箱(tsuzuki_inbox)へ入れる。
// ホーム画面のつづきからが開いたとき(前に出たとき)に箱から取り出して、その場で再生する。
// GET  ?s=送る用の鍵&u=リンク  … iPhone のショートカット・ブックマークレットから(送る用の鍵は入れることしかできない)
// POST {action:'take'|'token'|'put'} + x-tz-key(本人の合言葉) … アプリから
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-tz-key, authorization, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function isUser(req: Request) {
  const key = req.headers.get('x-tz-key');
  if (!key || key.length < 4) return false;
  const { data } = await db.from('jibun_access').select('token_hash').eq('token_hash', await sha256(key)).maybeSingle();
  return !!data;
}

async function sendToken() {
  const { data } = await db.from('tsuzuki_secret').select('v').eq('k', 'send_token').maybeSingle();
  return (data?.v as string) || '';
}

// YouTube のリンク(か動画ID・@ハンドル)らしいものだけ受け付ける
function clean(raw: string) {
  let u = (raw || '').trim();
  if (/^https?%3A/i.test(u) || /%2F/i.test(u.slice(0, 40))) {
    try { u = decodeURIComponent(u); } catch { /* そのまま */ }
  }
  u = u.replace(/\s+/g, ' ').trim();
  if (!u || u.length > 2000) return '';
  if (/(youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(u)) return u;
  if (/^[\w-]{11}$/.test(u) || /^@[\w.-]{2,}$/.test(u)) return u;
  return '';
}

async function put(url: string) {
  // 同じリンクが続けて届いたら(二度押し)1件にまとめる
  const since = new Date(Date.now() - 60_000).toISOString();
  const { data: dup } = await db.from('tsuzuki_inbox').select('id').eq('url', url).is('taken_at', null).gte('created_at', since).limit(1);
  if (!dup?.length) {
    const { error } = await db.from('tsuzuki_inbox').insert({ url });
    if (error) throw error;
  }
  // 箱は小さく保つ(7日より前のものは消す)
  await db.from('tsuzuki_inbox').delete().lt('created_at', new Date(Date.now() - 7 * 864e5).toISOString());
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (req.method === 'GET') {
      // u= の後ろは「残り全部」をリンクとして扱う(ショートカットがリンクを符号化しなくても & で切れないように)
      const raw = new URL(req.url).search.replace(/^\?/, '');
      const ui = raw.search(/(^|&)u=/);
      const head = ui >= 0 ? raw.slice(0, ui) : raw;
      const rest = ui >= 0 ? raw.slice(ui).replace(/^&?u=/, '') : '';
      const s = (head.match(/(?:^|&)s=([^&]*)/) || [])[1] || '';
      const tok = await sendToken();
      if (!tok || decodeURIComponent(s) !== tok) return text('送る用のアドレスがちがいます。つづきからの「持ってくる」画面からコピーし直してください。', 403);
      const url = clean(rest);
      if (!url) return text('YouTube のリンクが見つかりませんでした。YouTube の動画の画面から送ってください。', 400);
      await put(url);
      return text('送りました。ホーム画面の「つづきから」を開くと、そこから流れます。\n(この画面は閉じて大丈夫です)');
    }

    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    let body: Record<string, unknown> = {};
    try { body = await req.json(); } catch { /* 空 */ }
    if (!(await isUser(req))) return json({ error: 'bad key' }, 401);

    switch (body.action) {
      case 'token':
        return json({ token: await sendToken() });
      case 'put': {
        const url = clean(String(body.url || ''));
        if (!url) return json({ error: 'YouTube のリンクではありません' }, 400);
        await put(url);
        return json({ ok: true });
      }
      case 'take': {
        // まだ取り出していない、6時間以内のものを古い順に
        const since = new Date(Date.now() - 6 * 3600e3).toISOString();
        const { data, error } = await db.from('tsuzuki_inbox').select('id,url,created_at')
          .is('taken_at', null).gte('created_at', since).order('created_at', { ascending: true }).limit(30);
        if (error) throw error;
        const items = data || [];
        if (items.length) {
          await db.from('tsuzuki_inbox').update({ taken_at: new Date().toISOString() }).in('id', items.map((r) => r.id));
        }
        return json({ items: items.map((r) => ({ url: r.url, at: r.created_at })) });
      }
      default:
        return json({ error: 'unknown action' }, 400);
    }
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});

// 運営者専用の管理画面。Supabase にログインした運営者（operators 表に登録した人）だけが編集できる。
// コードを変えずに、攻略・パッチ情報・お知らせ・アイテム・地点を追加・編集・公開・非公開にできる。
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const root = document.querySelector('#root');
const cfg = typeof APP_CONFIG !== 'undefined' ? APP_CONFIG : {};   // config.js の const は window には載らないので名前で参照する
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toast = t => { const d = document.createElement('div'); d.textContent = t; document.querySelector('#toast').append(d); setTimeout(() => d.remove(), 2600); };

if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
  root.innerHTML = `<div class="login"><h1>管理画面</h1><p>まだクラウドに接続していません。README の「クラウドの準備」に沿って Supabase のプロジェクトを作り、<code>config.js</code> に URL と anon キーを入れてください。</p></div>`;
  throw new Error('not configured');
}
const db = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

const KINDS = { guide: '攻略ルート', group: '攻略ページ', update: '最新情報・パッチ', items: 'アイテム情報', place: '地点', notice: 'お知らせ', config: '表示設定' };
const STATUS = { draft: '下書き', review: '確認待ち', published: '公開中', hidden: '非公開' };
const TEMPLATES = {
  guide: { id: 'new-route', title: '', summary: '', route: [], requirements: [], steps: [{ t: '', img: '' }], rewards: [], cautions: [], media: [], evidence: [], verification: { review: '', reviewedOn: '', liveTest: null, game: null, version: null, compatibility: null, fixedIn: null, recheck: null } },
  group: { id: 'new-page', title: '', section: 'guide', shelves: [], place: '', cover: '', summary: '', methods: [{ id: 'new-route', label: '' }] },
  update: { genre: 'official', trust: 'official', date: new Date().toISOString().slice(0, 10), version: null, title: '', body: '', impact: '', sources: [['出典名', 'https://']] },
  items: [{ kind: 'car', name: '', stats: {}, prices: [], facts: [], note: '' }],
  place: { name: '', guide: '', lat: null, lng: null, mapRevision: '', note: '' },
  notice: { title: '', body: '', href: '#news', level: 'info', until: '' },
  config: []
};

let view = 'content', kind = 'guide', statusFilter = '', query = '', rows = [], sel = null, user = null;

/* ========== ログイン ========== */
async function start() {
  const { data } = await db.auth.getSession();
  user = data.session?.user ?? null;
  if (!user) return loginView();
  const { data: op } = await db.from('operators').select('name').eq('user_id', user.id).maybeSingle();
  if (!op) { root.innerHTML = `<div class="login"><h1>権限がありません</h1><p>${esc(user.email)} は運営者として登録されていません。</p><button class="btn" id="out">ログアウト</button></div>`; root.querySelector('#out').onclick = () => db.auth.signOut().then(start); return; }
  user.opName = op.name;
  render();
}
function loginView() {
  root.innerHTML = `<form class="login"><h1>管理画面ログイン</h1><label>メールアドレス<input name="email" type="email" required autocomplete="username"></label>
    <label>パスワード<input name="password" type="password" required autocomplete="current-password"></label><p class="err"></p><button class="btn p">ログイン</button></form>`;
  root.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const { error } = await db.auth.signInWithPassword({ email: f.get('email'), password: f.get('password') });
    if (error) root.querySelector('.err').textContent = 'ログインできませんでした：' + error.message; else start();
  };
}

/* ========== 画面の骨組み ========== */
function render() {
  const nav = [['content', 'コンテンツ'], ['posts', '動画リンク'], ['candidates', '更新候補'], ['sources', '情報収集先'], ['push', 'プッシュ通知'], ['media', '画像・動画'], ['seed', '初期データ登録']];
  root.innerHTML = `<div class="layout"><nav><strong>GJVI 管理画面</strong>${nav.map(([k, l]) => `<button data-view="${k}" ${view === k ? 'aria-current="page"' : ''}>${l}</button>`).join('')}
    <div class="who">${esc(user.opName)}<br>${esc(user.email)}<br><a href="#" id="logout">ログアウト</a></div></nav><main id="main"></main></div>`;
  root.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { view = b.dataset.view; sel = null; render(); });
  root.querySelector('#logout').onclick = e => { e.preventDefault(); db.auth.signOut().then(start); };
  ({ content: contentView, posts: postsView, candidates: candidatesView, sources: sourcesView, push: pushView, media: mediaView, seed: seedView })[view]();
}
const main = () => document.querySelector('#main');

/* ========== コンテンツ ========== */
async function loadRows() {
  let q = db.from('entries').select('kind,id,data,status,sort,important,note,updated_at,published_at').eq('kind', kind).order('sort');
  if (statusFilter) q = q.eq('status', statusFilter);
  const { data, error } = await q;
  if (error) { toast('読み込みに失敗：' + error.message); rows = []; } else rows = data;
}
const label = r => r.data?.title ?? r.data?.name ?? (Array.isArray(r.data) ? r.data.map(x => x.name ?? x[1]).filter(Boolean).slice(0, 2).join('、') : '') ?? '';
async function contentView() {
  await loadRows();
  const list = rows.filter(r => !query || (r.id + ' ' + JSON.stringify(r.data)).toLowerCase().includes(query.toLowerCase()));
  main().innerHTML = `<h2>コンテンツ</h2><p class="lead">公開中のものだけが利用者のアプリに表示されます。保存すると数分以内（アプリを開き直すとすぐ）に反映されます。</p>
    <div class="bar"><select id="kind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select id="st"><option value="">すべての状態</option>${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${k === statusFilter ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <input id="q" placeholder="検索" value="${esc(query)}"><button class="btn p" id="new">新規作成</button></div>
    <div class="split"><div class="list-scroll"><table><thead><tr><th>ID</th><th>内容</th><th>状態</th><th>更新</th></tr></thead><tbody>
      ${list.map(r => `<tr data-id="${esc(r.id)}" class="${sel?.id === r.id ? 'sel' : ''}"><td>${esc(r.id)}</td><td>${esc(label(r))}${r.important ? ' <span class="tag review">通知対象</span>' : ''}</td><td><span class="tag ${r.status}">${STATUS[r.status]}</span></td><td>${new Date(r.updated_at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td></tr>`).join('') || '<tr><td colspan="4">まだありません。「初期データ登録」から同梱の内容を登録できます。</td></tr>'}
    </tbody></table></div><div id="editor">${editorHtml()}</div></div>`;
  const m = main();
  m.querySelector('#kind').onchange = e => { kind = e.target.value; sel = null; contentView(); };
  m.querySelector('#st').onchange = e => { statusFilter = e.target.value; contentView(); };
  m.querySelector('#q').oninput = e => { query = e.target.value; clearTimeout(m._t); m._t = setTimeout(contentView, 300); };
  m.querySelector('#new').onclick = () => { const t = structuredClone(TEMPLATES[kind]); sel = { kind, id: t.id ?? '', data: t, status: 'draft', sort: rows.length * 10, important: false, note: '', isNew: true }; contentView(); };
  m.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => { sel = structuredClone(rows.find(r => r.id === tr.dataset.id)); contentView(); });
  bindEditor();
}
function editorHtml() {
  if (!sel) return `<div class="card"><p class="lead">左の一覧から選ぶか、「新規作成」を押してください。</p></div>`;
  const g = sel.kind === 'guide' ? sel.data : null;
  return `<div class="card"><div class="grid2">
      <label>ID（英数字とハイフン）<input id="e-id" value="${esc(sel.id)}" ${sel.isNew ? '' : 'readonly'}></label>
      <label>状態<select id="e-status">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${k === sel.status ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>並び順（小さいほど上）<input id="e-sort" type="number" value="${sel.sort}"></label>
      <label>運営メモ（アプリには出ない）<input id="e-note" value="${esc(sel.note ?? '')}"></label></div>
    ${['update', 'notice'].includes(sel.kind) ? `<label style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" id="e-imp" ${sel.important ? 'checked' : ''}> 重要（公開時にプッシュ通知を送る）</label>` : ''}
    ${g ? `<div class="bar"><span class="lead" style="margin:0">検証状況：</span>
      <button class="btn m" data-quick="recheck">今日、実機で確認できた</button>
      <button class="btn d" data-quick="fixed">パッチで修正された</button>
      <button class="btn" data-quick="unfix">修正の記録を消す</button></div>` : ''}
    <label>内容（JSON）<textarea id="e-data" spellcheck="false">${esc(JSON.stringify(sel.data, null, 2))}</textarea></label><p class="err" id="e-err"></p>
    <div class="bar"><button class="btn p" id="save">保存</button><button class="btn m" id="pub">保存して公開</button><button class="btn" id="hide">非公開にする</button>
      ${sel.isNew ? '' : `<button class="btn" id="hist">変更履歴</button><button class="btn d" id="del">削除</button>`}</div><div id="hist-box"></div></div>`;
}
function readEditor() {
  const m = main();
  try { sel.data = JSON.parse(m.querySelector('#e-data').value); } catch (e) { m.querySelector('#e-err').textContent = 'JSON の形が正しくありません：' + e.message; return false; }
  sel.id = m.querySelector('#e-id').value.trim();
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(sel.id)) { m.querySelector('#e-err').textContent = 'ID は英小文字・数字・ハイフンで入力してください'; return false; }
  if (sel.data && typeof sel.data === 'object' && !Array.isArray(sel.data) && 'id' in sel.data && sel.data.id !== sel.id && ['guide', 'group'].includes(sel.kind)) sel.data.id = sel.id;
  sel.status = m.querySelector('#e-status').value; sel.sort = +m.querySelector('#e-sort').value || 0; sel.note = m.querySelector('#e-note').value;
  sel.important = !!m.querySelector('#e-imp')?.checked;
  return true;
}
async function saveSel(status) {
  if (!readEditor()) return;
  if (status) sel.status = status;
  const { error } = await db.from('entries').upsert({ kind: sel.kind, id: sel.id, data: sel.data, status: sel.status, sort: sel.sort, important: sel.important, note: sel.note });
  if (error) { toast('保存に失敗：' + error.message); return; }
  toast(sel.status === 'published' ? '公開しました' : '保存しました');
  if (sel.status === 'published' && sel.important && confirm('重要なお知らせとしてプッシュ通知を送りますか？')) {
    await sendPush({ title: sel.data.title ?? 'お知らせ', body: (sel.data.body ?? '').slice(0, 120), url: './index.html#news', entry_kind: sel.kind, entry_id: sel.id });
  }
  delete sel.isNew; contentView();
}
function bindEditor() {
  const m = main();
  if (!sel) return;
  m.querySelector('#save').onclick = () => saveSel();
  m.querySelector('#pub').onclick = () => saveSel('published');
  m.querySelector('#hide').onclick = () => saveSel('hidden');
  m.querySelectorAll('[data-quick]').forEach(b => b.onclick = () => {
    if (!readEditor()) return;
    const v = sel.data.verification ??= {};
    const today = new Date().toISOString().slice(0, 10);
    if (b.dataset.quick === 'recheck') { v.recheck = today; v.liveTest = `${today} 実機で確認`; }
    if (b.dataset.quick === 'fixed') { const d = prompt('修正されたパッチの日付（YYYY-MM-DD）', today); if (!d) return; v.fixedIn = d; }
    if (b.dataset.quick === 'unfix') v.fixedIn = null;
    m.querySelector('#e-data').value = JSON.stringify(sel.data, null, 2);
    toast('内容を書き換えました。保存すると反映されます');
  });
  m.querySelector('#del')?.addEventListener('click', async () => {
    if (!confirm(`「${sel.id}」を削除します。元に戻せません。非公開にするだけなら「非公開にする」を使ってください。削除しますか？`)) return;
    const { error } = await db.from('entries').delete().eq('kind', sel.kind).eq('id', sel.id);
    if (error) toast('削除に失敗：' + error.message); else { toast('削除しました'); sel = null; contentView(); }
  });
  m.querySelector('#hist')?.addEventListener('click', async () => {
    const { data } = await db.from('entry_history').select('history_id,status,changed_at,data').eq('kind', sel.kind).eq('id', sel.id).order('changed_at', { ascending: false }).limit(20);
    const box = m.querySelector('#hist-box');
    box.innerHTML = `<table><tr><th>日時</th><th>状態</th><th></th></tr>${(data ?? []).map(h => `<tr><td>${new Date(h.changed_at).toLocaleString('ja-JP')}</td><td>${STATUS[h.status]}</td><td><button class="btn" data-restore="${h.history_id}">この内容に戻す</button></td></tr>`).join('') || '<tr><td colspan="3">履歴はまだありません</td></tr>'}</table>`;
    box.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => { const h = data.find(x => x.history_id == b.dataset.restore); m.querySelector('#e-data').value = JSON.stringify(h.data, null, 2); toast('エディタに戻しました。保存すると反映されます'); });
  });
}

/* ========== 動画リンク（YouTube・TikTok・Instagram） ========== */
async function postsView() {
  const { data } = await db.from('entries').select('id,data,status').eq('kind', 'guide').order('sort');
  const own = (data ?? []).filter(r => r.data.origin !== 'community');
  main().innerHTML = `<h2>動画リンク</h2><p class="lead">グリッチジャパンが投稿した動画のURLを貼ってください。URLがある攻略だけが、アプリで「動画あり」になり、媒体を選んで開けます。</p>
    <div class="list-scroll"><table><tr><th>攻略ルート</th><th>YouTube</th><th>TikTok</th><th>Instagram</th></tr>
    ${own.map(r => `<tr data-id="${esc(r.id)}"><td>${esc(r.data.title)}<br><small style="color:var(--mu)">${esc(r.id)}</small></td>
      ${['youtube', 'tiktok', 'instagram'].map(k => `<td><input data-k="${k}" type="url" placeholder="https://" value="${esc(r.data.posts?.[k] ?? '')}" style="width:100%"></td>`).join('')}</tr>`).join('') || '<tr><td colspan="4">攻略がまだ登録されていません（初期データ登録を先に行ってください）。</td></tr>'}
    </table></div><div class="bar" style="margin-top:12px"><button class="btn p" id="save-posts">保存して反映</button></div>`;
  main().querySelector('#save-posts').onclick = async () => {
    const bad = [];
    const rows = [...main().querySelectorAll('tr[data-id]')].map(tr => {
      const r = own.find(x => x.id === tr.dataset.id);
      const posts = {};
      tr.querySelectorAll('input').forEach(i => { const v = i.value.trim(); if (!v) return; if (!/^https:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|tiktok\.com|instagram\.com)\//.test(v)) bad.push(r.id); else posts[i.dataset.k] = v; });
      return { r, posts };
    }).filter(({ r, posts }) => JSON.stringify(r.data.posts ?? {}) !== JSON.stringify(posts));
    if (bad.length) return toast('YouTube・TikTok・Instagram のURLではないものがあります：' + bad.join('、'));
    for (const { r, posts } of rows) {
      const { error } = await db.from('entries').update({ data: { ...r.data, posts } }).eq('kind', 'guide').eq('id', r.id);
      if (error) return toast('保存に失敗：' + error.message);
    }
    toast(`${rows.length}件を保存しました`); postsView();
  };
}

/* ========== 更新候補（自動収集） ========== */
async function candidatesView() {
  const { data } = await db.from('candidates').select('*, sources(name)').eq('status', 'pending').order('created_at', { ascending: false });
  const { data: gRows } = await db.from('entries').select('id,data').eq('kind', 'guide').order('sort');
  const guides = (gRows ?? []).filter(r => r.data.origin !== 'community');
  const videos = (data ?? []).filter(c => c.genre === 'video'), tips = (data ?? []).filter(c => c.genre === 'guide');
  const news = (data ?? []).filter(c => c.genre !== 'video' && c.genre !== 'guide');
  const outlet = c => (c.original_title ?? '').match(/（([^（）]+)）$/)?.[1] ?? c.sources?.name ?? '出典';
  const SEC = { glitch: ['グリッチ', ['金策', '車', 'その他']], guide: ['攻略', ['武器', '車', 'ステータス', 'レアアイテム']], event: ['イベント', []] };
  const shelfOpts = (sec, cur) => `<option value="">（分類なし）</option>` + (SEC[sec]?.[1] ?? []).map(x => `<option ${x === cur ? 'selected' : ''}>${x}</option>`).join('');
  const vidKey = url => /\/shorts\//.test(url) ? 'youtube' : 'youtubeLong';
  main().innerHTML = `<h2>更新候補</h2><p class="lead">1時間ごとに自動で集めた動画・攻略の記事・ニュースです。内容と出典を確認してから公開してください。ここにあるものは、承認するまで利用者には表示されません。要約がないものは「下書きとして取り込む」で本文を書いてから公開します。</p>
    <div class="bar"><button class="btn" id="run">今すぐ収集する</button></div>
    ${videos.length ? `<h3 style="margin-top:18px">新しい動画（${videos.length}）</h3><p class="lead">YouTube に投稿した動画です。どの攻略の動画かを選んで「攻略に付ける」を押すと、アプリのその攻略に動画ボタンが出ます。AI が選んだ攻略があれば、最初から選ばれています。</p>` : ''}
    ${videos.map(c => `<div class="cand vid" data-id="${c.id}"><div class="meta"><span class="tag official">${vidKey(c.url) === 'youtube' ? 'ショート' : '本編'}</span><span>${esc(c.published_on ?? '')}</span></div>
      <h3>${esc(c.title_ja ?? c.original_title ?? '')}</h3><p>${esc(c.summary_ja ?? '')}</p>
      <div class="meta"><a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">動画を開く</a></div>
      <div class="bar" style="margin:10px 0 0"><select data-guide style="max-width:100%"><option value="">（攻略を選ぶ）</option>${guides.map(g => `<option value="${esc(g.id)}" ${c.related_guides?.[0] === g.id ? 'selected' : ''}>${esc(g.data.title)}${g.data.posts?.[vidKey(c.url)] ? '（付け替え）' : ''}</option>`).join('')}</select>
      <button class="btn m" data-ok="attach">攻略に付ける</button><button class="btn d" data-ok="reject">却下</button></div>
      ${c.related_guides?.length ? '' : '<div class="meta">当てはまる攻略が見つかりませんでした。新しい攻略なら、コンテンツから攻略を作ってから付けてください。</div>'}</div>`).join('')}
    ${tips.length ? `<h3 style="margin-top:18px">攻略の記事（${tips.length}）</h3><p class="lead">攻略サイトやニュースで見つかった、グリッチ・入手方法・場所などの記事です。出典を開いて内容を確かめ、手順を自分の言葉で書いてから公開してください（文章をそのまま写さないでください）。アプリでは「SNS・攻略サイトの情報（未確認）」として表示されます。</p>` : ''}
    ${tips.map(c => `<div class="cand tip" data-id="${c.id}"><div class="meta"><span class="tag ${c.trust ?? ''}">攻略</span><span>${esc(outlet(c))}</span><span>${esc(c.published_on ?? '')}</span></div>
      <h3>${esc(c.title_ja ?? c.original_title ?? '')}</h3><p>${esc(c.summary_ja ?? '')}</p>
      ${c.related_guides?.length ? `<div class="meta">同じ内容の攻略がすでにあるかもしれません：${c.related_guides.map(id => esc(guides.find(g => g.id === id)?.data.title ?? id)).join('、')}</div>` : ''}
      <div class="meta"><a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">出典を開く</a></div>
      <details style="margin-top:8px"><summary>攻略として作る</summary>
        <label>題名<input data-f="title" value="${esc(c.title_ja ?? (c.original_title ?? '').replace(/（[^（）]+）$/, ''))}" style="width:100%"></label>
        <label>ひとことで（概要）<input data-f="summary" value="${esc(c.summary_ja ?? '')}" style="width:100%"></label>
        <label>場所<input data-f="place" style="width:100%"></label>
        <label>種類 <select data-f="section">${Object.entries(SEC).map(([k, [l]]) => `<option value="${k}" ${(c.extra?.section ?? 'guide') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>分類 <select data-f="shelf">${shelfOpts(c.extra?.section ?? 'guide', c.extra?.shelf)}</select></label>
        <label>手順（1行に1つ）<textarea data-f="steps" rows="6" style="width:100%"></textarea></label>
        <label>注意点（1行に1つ・任意）<textarea data-f="cautions" rows="2" style="width:100%"></textarea></label>
        <div class="bar" style="margin:10px 0 0"><button class="btn m" data-ok="tip-publish">攻略として公開</button><button class="btn" data-ok="tip-draft">下書きに保存</button></div>
      </details>
      <div class="bar" style="margin:10px 0 0"><button class="btn d" data-ok="reject">却下</button></div></div>`).join('')}
    ${(videos.length || tips.length) && news.length ? '<h3 style="margin-top:18px">ニュース・パッチ</h3>' : ''}
    ${news.map(c => `<div class="cand" data-id="${c.id}"><div class="meta"><span class="tag ${c.trust ?? ''}">${({ official: '公式', press: '報道', rumor: '未確定' })[c.trust] ?? '不明'}</span><span>${esc(c.genre ?? '分類なし')}</span><span>${esc(c.sources?.name ?? '')}</span><span>${esc(c.published_on ?? '')}</span>${c.important ? '<span class="tag review">重要</span>' : ''}</div>
      <h3>${esc(c.title_ja ?? c.original_title ?? '（要約できませんでした）')}</h3><p>${esc(c.summary_ja ?? '')}</p>
      ${c.related_guides?.length ? `<div class="meta">影響がありそうな攻略：${c.related_guides.map(esc).join('、')}</div>` : ''}
      <div class="meta"><a href="${esc(c.url.split('#v-')[0])}" target="_blank" rel="noopener noreferrer">出典を開く</a></div>
      <div class="bar" style="margin:10px 0 0">${c.summary_ja ? '<button class="btn m" data-ok="publish">承認して公開</button>' : ''}<button class="btn" data-ok="draft">下書きとして取り込む</button><button class="btn d" data-ok="reject">却下</button></div></div>`).join('')}
    ${(data ?? []).length ? '' : '<p class="lead">確認待ちの候補はありません。</p>'}`;
  main().querySelector('#run').onclick = async () => {
    toast('収集を始めました');
    const { data: r, error } = await db.functions.invoke('collect');
    toast(error ? (error.context?.status === 429 ? '少し前に収集したばかりです。25分ほどあけてください' : '収集に失敗：' + error.message) : `新しい候補 ${r.added} 件`); candidatesView();
  };
  main().querySelectorAll('.cand.tip [data-f="section"]').forEach(sl => sl.onchange = () => { sl.closest('.cand').querySelector('[data-f="shelf"]').innerHTML = shelfOpts(sl.value); });
  main().querySelectorAll('.cand').forEach(el => el.querySelectorAll('[data-ok]').forEach(b => b.onclick = async () => {
    const c = data.find(x => x.id === el.dataset.id);
    const now = new Date().toISOString();
    if (b.dataset.ok === 'reject') {
      await db.from('candidates').update({ status: 'rejected', reviewed_at: now, reviewed_by: user.id }).eq('id', c.id);
      toast('却下しました'); return candidatesView();
    }
    if (b.dataset.ok === 'tip-publish' || b.dataset.ok === 'tip-draft') {
      const f = k => el.querySelector(`[data-f="${k}"]`).value.trim();
      const lines = k => f(k).split('\n').map(x => x.trim()).filter(Boolean);
      if (!f('title') || !lines('steps').length) return toast('題名と手順を書いてください');
      const status = b.dataset.ok === 'tip-publish' ? 'published' : 'draft';
      if (status === 'published' && !confirm('利用者のアプリにすぐ表示されます。公開しますか？')) return;
      const today = now.slice(0, 10), pid = 'c-' + today.replace(/-/g, '') + '-' + c.id.slice(0, 6), rid = pid + '-1';
      const src = [[outlet(c), c.url]];
      const route = { id: rid, origin: 'community', madeAt: now, title: f('title'), summary: f('summary'), route: [], requirements: ['特別な条件の記録なし'],
        steps: lines('steps').map(t => ({ t })), rewards: [], cautions: lines('cautions'), media: [], sources: src,
        evidence: [{ kind: 'unverified', statement: '実機での確認はこれから。', basis: 'document', start: null, end: null, file: null, reference: c.url, external: true }],
        verification: { review: '実機での確認はこれから', reviewedOn: today, liveTest: null, game: null, version: null, compatibility: null, fixedIn: null, recheck: null } };
      const pageData = { id: pid, title: f('title'), section: f('section'), shelves: f('shelf') ? [f('shelf')] : [], place: f('place'), cover: null, summary: f('summary'),
        origin: 'community', added: today, methods: [{ id: rid, label: '手順' }] };
      const { error } = await db.from('entries').insert([
        { kind: 'guide', id: rid, data: route, status, sort: 9000 },
        { kind: 'group', id: pid, data: pageData, status, sort: 9000 }]);
      if (error) return toast('保存に失敗：' + error.message);
      await db.from('candidates').update({ status: 'approved', entry_id: pid, reviewed_at: now, reviewed_by: user.id }).eq('id', c.id);
      toast(status === 'published' ? '攻略を公開しました' : '下書きに保存しました（コンテンツ → 攻略ページ／攻略ルート で公開できます）'); return candidatesView();
    }
    if (b.dataset.ok === 'attach') {
      const gid = el.querySelector('[data-guide]').value;
      if (!gid) return toast('付ける攻略を選んでください');
      const g = guides.find(x => x.id === gid);
      const posts = { ...(g.data.posts ?? {}), [vidKey(c.url)]: c.url };
      const { error } = await db.from('entries').update({ data: { ...g.data, posts } }).eq('kind', 'guide').eq('id', gid);
      if (error) return toast('保存に失敗：' + error.message);
      await db.from('candidates').update({ status: 'approved', entry_id: gid, reviewed_at: now, reviewed_by: user.id }).eq('id', c.id);
      toast(`「${g.data.title}」に動画を付けました`); return candidatesView();
    }
    const id = 'n-' + (c.published_on ?? now.slice(0, 10)) + '-' + c.id.slice(0, 6);
    const entry = {
      genre: c.genre ?? 'official', trust: c.trust ?? 'press', date: c.published_on ?? now.slice(0, 10), version: null,
      title: c.title_ja ?? (c.original_title ?? '').replace(/（[^（）]+）$/, ''), body: c.summary_ja ?? '',
      impact: c.related_guides?.length ? `関係しそうな攻略：${c.related_guides.join('、')}（確認中）` : '',
      sources: [[(c.original_title ?? '').match(/（([^（）]+)）$/)?.[1] ?? c.sources?.name ?? '出典', c.url.split('#v-')[0]]]
    };
    const status = b.dataset.ok === 'publish' ? 'published' : 'draft';
    const { error } = await db.from('entries').insert({ kind: 'update', id, data: entry, status, sort: -Date.parse(entry.date) / 1e5 | 0, important: c.important });
    if (error) return toast('取り込みに失敗：' + error.message);
    await db.from('candidates').update({ status: 'approved', entry_id: id, reviewed_at: now, reviewed_by: user.id }).eq('id', c.id);
    toast(status === 'published' ? '公開しました' : '下書きに取り込みました（コンテンツ → 最新情報 で編集できます）');
    if (status === 'published' && c.important && confirm('重要な情報です。プッシュ通知を送りますか？')) await sendPush({ title: entry.title, body: entry.body.slice(0, 120), url: './index.html#news', entry_kind: 'update', entry_id: id });
    candidatesView();
  }));
}

/* ========== 情報収集先 ========== */
async function sourcesView() {
  const { data } = await db.from('sources').select('*').order('name');
  main().innerHTML = `<h2>情報収集先</h2><p class="lead">定期実行（README の手順で設定）で確認するページです。公式は「公式」、報道は「報道」、SNSの投稿などは「未確定」にしてください。</p>
    <table><tr><th>名前</th><th>URL</th><th>形式</th><th>確かさ</th><th>最終確認</th><th></th></tr>
    ${(data ?? []).map(s => `<tr><td>${esc(s.name)}</td><td style="word-break:break-all"><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.url)}</a></td><td>${s.type}</td><td><span class="tag ${s.trust}">${s.trust}</span></td><td>${s.last_checked_at ? new Date(s.last_checked_at).toLocaleString('ja-JP') : '—'}</td>
      <td><button class="btn" data-toggle="${s.id}">${s.active ? '停止' : '再開'}</button></td></tr>`).join('')}</table>
    <form class="card" style="margin-top:16px;display:grid;gap:8px"><strong>追加</strong><div class="grid2"><label>名前<input name="name" required></label><label>URL<input name="url" type="url" required></label>
      <label>形式<select name="type"><option value="html">ページ</option><option value="rss">RSS</option></select></label><label>確かさ<select name="trust"><option value="official">公式</option><option value="press" selected>報道</option><option value="rumor">未確定</option></select></label></div><button class="btn p">追加する</button></form>`;
  main().querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => { const s = data.find(x => x.id === b.dataset.toggle); await db.from('sources').update({ active: !s.active }).eq('id', s.id); sourcesView(); });
  main().querySelector('form').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const { error } = await db.from('sources').insert(f); toast(error ? '追加に失敗：' + error.message : '追加しました'); sourcesView(); };
}

/* ========== プッシュ通知 ========== */
async function sendPush(payload) {
  const { data, error } = await db.functions.invoke('notify', { body: payload });
  toast(error ? '通知に失敗：' + error.message : `通知を送りました（成功 ${data.sent}／失敗 ${data.failed}）`);
}
async function pushView() {
  const { count } = await db.from('push_subscriptions').select('*', { count: 'exact', head: true });
  const { data: log } = await db.from('push_log').select('*').order('sent_at', { ascending: false }).limit(20);
  main().innerHTML = `<h2>プッシュ通知</h2><p class="lead">通知を受け取る設定にしている端末：${count ?? 0} 台。重要なアップデートだけに使ってください。</p>
    <form class="card" style="display:grid;gap:8px;max-width:620px"><label>タイトル<input name="title" required maxlength="40"></label><label>本文<input name="body" required maxlength="120"></label>
      <label>開く画面<input name="url" value="./index.html#news"></label><button class="btn p">送信する</button></form>
    <h3 style="margin-top:22px">送信履歴</h3><table><tr><th>日時</th><th>タイトル</th><th>成功</th><th>失敗</th></tr>${(log ?? []).map(l => `<tr><td>${new Date(l.sent_at).toLocaleString('ja-JP')}</td><td>${esc(l.title)}</td><td>${l.sent}</td><td>${l.failed}</td></tr>`).join('')}</table>`;
  main().querySelector('form').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); if (confirm(`「${f.title}」を ${count ?? 0} 台に送信します。よろしいですか？`)) { await sendPush(f); pushView(); } };
}

/* ========== 画像・動画 ========== */
async function mediaView() {
  const { data } = await db.storage.from('media').list('', { limit: 200, sortBy: { column: 'created_at', order: 'desc' } });
  const url = n => db.storage.from('media').getPublicUrl(n).data.publicUrl;
  main().innerHTML = `<h2>画像・動画</h2><p class="lead">アップロードした画像の URL を、攻略の <code>cover</code> や手順の <code>img</code> にそのまま入れられます。動画は再生用の URL（YouTube など）を収録動画の <code>file</code> に入れてください。</p>
    <div class="bar"><input type="file" id="up" accept="image/*,video/mp4" multiple><button class="btn p" id="go">アップロード</button></div>
    <table><tr><th>ファイル</th><th>URL</th></tr>${(data ?? []).filter(f => f.name !== '.emptyFolderPlaceholder').map(f => `<tr><td>${esc(f.name)}</td><td style="word-break:break-all"><code>${esc(url(f.name))}</code></td></tr>`).join('')}</table>`;
  main().querySelector('#go').onclick = async () => {
    for (const file of main().querySelector('#up').files) {
      const name = Date.now().toString(36) + '-' + file.name.replace(/[^\w.-]/g, '_');
      const { error } = await db.storage.from('media').upload(name, file, { upsert: false });
      toast(error ? `${file.name}：失敗 ${error.message}` : `${file.name}：完了`);
    }
    mediaView();
  };
}

/* ========== 初期データ登録 ========== */
function seedRows() {
  const out = [];
  guides.forEach((g, i) => out.push({ kind: 'guide', id: g.id, data: g, sort: i * 10 }));
  groups.forEach((g, i) => out.push({ kind: 'group', id: g.id, data: g, sort: i * 10 }));
  updates.forEach((u, i) => out.push({ kind: 'update', id: 'u-' + u.date + '-' + i, data: u, sort: i * 10, important: u.genre === 'patch' }));
  Object.entries(typeof ITEMS !== 'undefined' ? ITEMS : {}).forEach(([id, list], i) => out.push({ kind: 'items', id, data: list, sort: i * 10 }));
  out.push({ kind: 'config', id: 'news_genres', data: NEWS_GENRES, sort: 0 });
  if (typeof ITEM_SOURCES !== 'undefined') out.push({ kind: 'config', id: 'item_sources', data: ITEM_SOURCES, sort: 10 });
  return out;
}
function seedView() {
  if (typeof guides === 'undefined') { main().innerHTML = '<h2>初期データ登録</h2><p class="lead">登録は済んでいます。この操作は、アプリのデータが入った Mac の中の管理画面からだけ行えます。</p>'; return; }
  const rowsToSeed = seedRows();
  const count = k => rowsToSeed.filter(r => r.kind === k).length;
  main().innerHTML = `<h2>初期データ登録</h2><p class="lead">アプリに同梱している内容（攻略ルート ${count('guide')}件、攻略ページ ${count('group')}件、最新情報 ${count('update')}件、アイテム情報 ${count('items')}件）をクラウドに登録します。最初の1回だけ使います。</p>
    <p class="lead">すでに同じ ID があるものは上書きしません。登録後は、このページではなく「コンテンツ」から編集してください。</p>
    <div class="bar"><button class="btn" id="draft">下書きとして登録</button><button class="btn p" id="pub">公開状態で登録</button></div><p id="out" class="lead"></p>`;
  const go = async status => {
    const body = rowsToSeed.map(r => ({ ...r, status, important: r.important ?? false }));
    const { error } = await db.from('entries').upsert(body, { onConflict: 'kind,id', ignoreDuplicates: true });
    main().querySelector('#out').textContent = error ? '登録に失敗：' + error.message : `${body.length}件を登録しました（既存の ID は変更していません）。`;
  };
  main().querySelector('#draft').onclick = () => go('draft');
  main().querySelector('#pub').onclick = () => confirm('利用者のアプリにすぐ表示されます。公開状態で登録しますか？') && go('published');
}

start();

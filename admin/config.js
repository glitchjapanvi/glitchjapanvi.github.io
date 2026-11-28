'use strict';
/*
 * 接続先の設定。空のままなら、アプリ本体に同梱した内容（guides.js ほか）だけで動く。
 * Supabase のプロジェクトを作ったら URL と anon キー（公開してよいキー）を入れる。
 * service_role キーは絶対にここへ書かない。
 */
const APP_CONFIG = {
  supabaseUrl: 'https://ejudrbgmrwrxgparavpp.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVqdWRyYmdtcndyeGdwYXJhdnBwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4NDQzNDUsImV4cCI6MjExMTQyMDM0NX0.pq7C3fMou5gnmdl1daErBuvA2Djv68wPrOLsjZF9KWU', // 公開してよい anon キー（RLSで保護）
  vapidPublicKey: '',       // プッシュ通知用の公開鍵（README の手順で作る）
  refreshMinutes: 5         // アプリを開いている間、更新を確かめる間隔
};

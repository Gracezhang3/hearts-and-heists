// Supabase Edge Function: sends a push notification to the right player when
// something happens in the game. Called by the database triggers in
// supabase/push-triggers.example.sql, which prove themselves with HOOK_SECRET.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') ?? 'mailto:hello@example.com',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
);

type Msg = { to: string; actor: string; title: string; body: string; tab: string; tag: string };

function decide(table: string, type: string, r: any, o: any): Msg | null {
  const changed = (k: string, from: any, to: any) => o && o[k] === from && r[k] === to;
  if (table === 'missions') {
    if (type === 'INSERT') return { to: r.to_id, actor: r.from_id, title: '📨 New mission', body: r.title, tab: 'map', tag: 'm' + r.id };
    if (changed('status', 'active', 'submitted')) return { to: r.from_id, actor: r.to_id, title: '📸 Evidence submitted', body: `{name} finished “${r.title}”. Review it!`, tab: 'missions', tag: 'm' + r.id };
    if (changed('status', 'submitted', 'completed')) return { to: r.to_id, actor: r.from_id, title: '🏆 Mission complete!', body: `“${r.title}” approved. +${r.tokens} tokens`, tab: 'missions', tag: 'm' + r.id };
    if (changed('status', 'submitted', 'active')) return { to: r.to_id, actor: r.from_id, title: '↩ Try again', body: `{name} sent “${r.title}” back`, tab: 'missions', tag: 'm' + r.id };
  }
  if (table === 'memories') {
    if (type === 'INSERT') return { to: r.to_id, actor: r.from_id, title: '📸 A memory appeared on your map', body: r.hint, tab: 'map', tag: 'v' + r.id };
    if (o && !o.found_at && r.found_at) return { to: r.from_id, actor: r.to_id, title: '🥹 Memory found', body: `{name} found “${r.hint}”`, tab: 'missions', tag: 'v' + r.id };
  }
  if (table === 'rewards') {
    if (type === 'INSERT') return { to: r.to_id, actor: r.from_id, title: '🎁 New gift in your shop', body: r.title, tab: 'shop', tag: 'g' + r.id };
    if (changed('status', 'available', 'bought')) return { to: r.from_id, actor: r.to_id, title: '🛍 Gift unlocked', body: `{name} unlocked “${r.title}”`, tab: 'shop', tag: 'g' + r.id };
    if (changed('status', 'bought', 'used')) return { to: r.from_id, actor: r.to_id, title: '💌 Redeem request!', body: `{name} wants “${r.title}” now`, tab: 'shop', tag: 'g' + r.id };
  }
  return null;
}

Deno.serve(async (req) => {
  // The project's anon key is public, so callers must also know the shared secret.
  const secret = Deno.env.get('HOOK_SECRET');
  if (!secret || req.headers.get('x-hook-secret') !== secret) return new Response('forbidden', { status: 403 });
  const { type, table, record, old_record } = await req.json();
  const msg = decide(table, type, record, old_record);
  if (!msg) return new Response('ignored');

  const { data: actor } = await db.from('profiles').select('name').eq('id', msg.actor).maybeSingle();
  const body = msg.body.replace('{name}', actor?.name ?? 'Your partner');
  const { data: subs } = await db.from('push_subscriptions').select('endpoint, subscription').eq('user_id', msg.to);

  const payload = JSON.stringify({ title: msg.title, body, tag: msg.tag, url: `./?tab=${msg.tab}` });
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try { await webpush.sendNotification(s.subscription, payload); sent++; }
    catch (e: any) {
      // Phone unsubscribed or app removed: forget this device.
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
      else console.error('push failed', e?.statusCode, e?.body ?? e?.message);
    }
  }));
  return new Response(`sent to ${sent} of ${subs?.length ?? 0} device(s)`);
});

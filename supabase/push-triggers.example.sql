-- Tells the notify function when something happens in the game.
-- Template: fill in the three <...> values, then run in Supabase -> SQL Editor. Safe to re-run.
-- Never commit the filled-in copy: HOOK_SECRET must stay private.
create extension if not exists pg_net;

create or replace function public.notify_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := '<SUPABASE_URL>/functions/v1/notify',
    body := jsonb_build_object('type', tg_op, 'table', tg_table_name, 'record', to_jsonb(new),
      'old_record', case when tg_op = 'UPDATE' then to_jsonb(old) end),
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer <SUPABASE_ANON_KEY>', 'x-hook-secret', '<HOOK_SECRET>'));
  return null;
exception when others then
  return null;  -- a notification problem must never block the game itself
end $$;
revoke execute on function public.notify_push() from public, anon, authenticated;

drop trigger if exists push_missions on public.missions;
create trigger push_missions after insert or update on public.missions for each row execute function public.notify_push();
drop trigger if exists push_memories on public.memories;
create trigger push_memories after insert or update on public.memories for each row execute function public.notify_push();
drop trigger if exists push_rewards on public.rewards;
create trigger push_rewards after insert or update on public.rewards for each row execute function public.notify_push();

select count(*) = 3 as ready from pg_trigger where tgname in ('push_missions', 'push_memories', 'push_rewards');

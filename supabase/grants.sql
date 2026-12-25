-- Lets signed-in players use the game tables. The privacy rules (row-level security)
-- in schema.sql still decide which rows each player can see. Safe to re-run.
grant usage on schema public to authenticated, service_role;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.missions to authenticated;
grant select, insert, delete on public.memories, public.rewards to authenticated;
grant select, insert on public.mission_secrets, public.memory_secrets, public.reward_secrets to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant execute on function public.my_partner(), public.pair_with(text), public.norm_txt(text),
  public.unlock_memory(uuid, text, double precision, double precision),
  public.buy_reward(uuid), public.use_reward(uuid) to authenticated;
-- For the notification sender.
grant select on public.profiles to service_role;
grant select, delete on public.push_subscriptions to service_role;

select bool_and(has_table_privilege('authenticated', 'public.' || t, 'select'))
   and bool_and(relrowsecurity) as ready
from unnest(array['profiles','missions','mission_secrets','memories','memory_secrets',
                  'rewards','reward_secrets','push_subscriptions']) t
join pg_class c on c.oid = ('public.' || t)::regclass;

-- =============================================================================
-- Week 8: the Prompt Chain Tool.
-- Run once in the Supabase SQL Editor, AFTER week7-domain.sql (Admin Panel
-- repo). Safe to re-run: policies, checks and functions are re-applied.
--
--   * Superadmins can create, edit and delete prompt chains and their steps,
--     and add or remove humor-mix rows (week7 only let them edit weights).
--   * Length checks on chain and step text.
--   * generation_requests.kind gains 'chain_run' (a run from the tool).
--   * reorder_prompt_chain_steps(chain, step ids) renumbers steps 1..N.
--   * duplicate_prompt_chain(chain, name, slug) copies a chain with its steps,
--     mix and few-shot examples.
--
-- Until this runs, inserts fail with 42501 (no RLS policy), updates and
-- deletes silently change 0 rows, and the functions are missing (PGRST202 /
-- 42883); the tool shows a setup notice.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Superadmin write policies
-- ---------------------------------------------------------------------------
-- Week 7 already lets everyone read these tables. Policies call
-- is_superadmin() as (select ...), so it runs once per statement.
do $$
declare t text;
begin
  foreach t in array array['prompt_chains', 'prompt_chain_steps'] loop
    execute format('drop policy if exists "Superadmins insert %s" on public.%I', t, t);
    execute format(
      'create policy "Superadmins insert %s" on public.%I for insert to authenticated
         with check ((select public.is_superadmin()))', t, t);
    execute format('drop policy if exists "Superadmins update %s" on public.%I', t, t);
    execute format(
      'create policy "Superadmins update %s" on public.%I for update to authenticated
         using ((select public.is_superadmin())) with check ((select public.is_superadmin()))', t, t);
    execute format('drop policy if exists "Superadmins delete %s" on public.%I', t, t);
    execute format(
      'create policy "Superadmins delete %s" on public.%I for delete to authenticated
         using ((select public.is_superadmin()))', t, t);
  end loop;
end $$;

-- The mix: week7 has the update policy; add insert and delete.
drop policy if exists "Superadmins insert prompt_chain_mix" on public.prompt_chain_mix;
create policy "Superadmins insert prompt_chain_mix"
  on public.prompt_chain_mix for insert to authenticated
  with check ((select public.is_superadmin()));

drop policy if exists "Superadmins delete prompt_chain_mix" on public.prompt_chain_mix;
create policy "Superadmins delete prompt_chain_mix"
  on public.prompt_chain_mix for delete to authenticated
  using ((select public.is_superadmin()));

-- ---------------------------------------------------------------------------
-- 2. Checks
-- ---------------------------------------------------------------------------
-- Named and re-added on every run, so editing a limit here and re-running
-- updates it. The tool validates the same limits before saving.
alter table public.prompt_chains
  drop constraint if exists prompt_chains_name_length,
  add constraint prompt_chains_name_length check (char_length(name) between 1 and 80),
  drop constraint if exists prompt_chains_description_length,
  add constraint prompt_chains_description_length check (coalesce(char_length(description), 0) <= 500);

alter table public.prompt_chain_steps
  drop constraint if exists prompt_chain_steps_name_length,
  add constraint prompt_chain_steps_name_length check (char_length(name) between 1 and 80),
  drop constraint if exists prompt_chain_steps_purpose_length,
  add constraint prompt_chain_steps_purpose_length check (coalesce(char_length(purpose), 0) <= 300),
  drop constraint if exists prompt_chain_steps_system_prompt_length,
  add constraint prompt_chain_steps_system_prompt_length check (char_length(system_prompt) between 1 and 8000),
  drop constraint if exists prompt_chain_steps_user_prompt_length,
  add constraint prompt_chain_steps_user_prompt_length check (char_length(user_prompt) between 1 and 8000);

-- 'chain_run' = a superadmin running a chain from the Prompt Chain Tool.
-- (week7-domain.sql lists it too, so re-running week7 afterwards keeps it.)
alter table public.generation_requests
  drop constraint if exists generation_requests_kind_check,
  add constraint generation_requests_kind_check
    check (kind in ('upload', 'more_jokes', 'describe', 'chain_run'));

-- A chain's own few-shot examples are deleted with it. week7's "on delete set
-- null" would turn them into "All chains" examples that feed every chain, now
-- that the tool can delete chains.
alter table public.ai_generation_examples
  drop constraint if exists ai_generation_examples_chain_id_fkey,
  add constraint ai_generation_examples_chain_id_fkey
    foreign key (chain_id) references public.prompt_chains (id) on delete cascade;

-- Only superadmins log chain runs. RESTRICTIVE, so it only narrows the
-- week7 policies; Caption Arena's own uploads and jokes are unaffected.
do $$
declare cmd text;
begin
  foreach cmd in array array['insert', 'update'] loop
    execute format('drop policy if exists "Chain runs are superadmin-only (%s)" on public.generation_requests', cmd);
    execute format(
      'create policy "Chain runs are superadmin-only (%s)" on public.generation_requests as restrictive for %s to authenticated
         with check (generation_requests.kind <> ''chain_run'' or (select public.is_superadmin()))',
      cmd, cmd);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Functions (called from the tool with supabase.rpc)
-- ---------------------------------------------------------------------------
-- Both run as the caller (SECURITY INVOKER), so RLS still applies, and both
-- reject non-superadmins up front with 42501 instead of silently changing
-- nothing. Bad arguments raise 22023; a taken slug raises 23505.

-- Puts a chain's steps in the given order: p_step_ids must list every step of
-- the chain exactly once, and they become step_order 1..N in one transaction.
create or replace function public.reorder_prompt_chain_steps(p_chain_id bigint, p_step_ids bigint[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ids bigint[] := coalesce(p_step_ids, '{}');
  v_count integer;
  v_max integer;
begin
  if not public.is_superadmin() then
    raise exception 'Only superadmins can reorder prompt chain steps.' using errcode = '42501';
  end if;

  -- Lock the chain so a concurrent reorder or new step waits for this one.
  perform 1 from public.prompt_chains c where c.id = p_chain_id for update;
  if not found then
    raise exception 'Prompt chain % not found.', p_chain_id using errcode = '22023';
  end if;

  select count(*), coalesce(max(s.step_order), 0) into v_count, v_max
  from public.prompt_chain_steps s
  where s.chain_id = p_chain_id;

  if cardinality(v_ids) <> v_count
     or (select count(distinct x) from unnest(v_ids) as u(x)) <> v_count
     or exists (
       select 1 from unnest(v_ids) as u(x)
       where x is null or not exists (
         select 1 from public.prompt_chain_steps s where s.id = u.x and s.chain_id = p_chain_id))
  then
    raise exception 'List every step of the chain exactly once.' using errcode = '22023';
  end if;

  -- unique (chain_id, step_order) is checked row by row, and step_order must
  -- stay >= 1, so park the steps above the current highest number first
  -- (in their new order), then shift them down to 1..N.
  update public.prompt_chain_steps s
  set step_order = v_max + o.ord
  from unnest(v_ids) with ordinality as o(step_id, ord)
  where s.id = o.step_id and s.chain_id = p_chain_id;

  update public.prompt_chain_steps s
  set step_order = s.step_order - v_max
  where s.chain_id = p_chain_id and s.id = any (v_ids);
end;
$$;

revoke all on function public.reorder_prompt_chain_steps(bigint, bigint[]) from public, anon;
grant execute on function public.reorder_prompt_chain_steps(bigint, bigint[]) to authenticated;

-- Copies a chain (active, with the given name and slug), its steps (same
-- order, numbered 1..N), its humor mix and its own few-shot examples.
-- Returns the new chain's id.
create or replace function public.duplicate_prompt_chain(p_chain_id bigint, p_name text, p_slug text)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_new_id bigint;
begin
  if not public.is_superadmin() then
    raise exception 'Only superadmins can duplicate prompt chains.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 80 then
    raise exception 'Name must be 1 to 80 characters.' using errcode = '22023';
  end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,59}$' then
    raise exception 'Slug must be 2 to 60 lowercase letters, digits or dashes.' using errcode = '22023';
  end if;

  insert into public.prompt_chains (slug, name, description, is_active)
  select p_slug, v_name, c.description, true
  from public.prompt_chains c
  where c.id = p_chain_id
  returning id into v_new_id;

  if v_new_id is null then
    raise exception 'Prompt chain % not found.', p_chain_id using errcode = '22023';
  end if;

  insert into public.prompt_chain_steps
    (chain_id, step_order, name, purpose, input_type, output_type, system_prompt, user_prompt, temperature)
  select v_new_id, row_number() over (order by s.step_order, s.id),
         s.name, s.purpose, s.input_type, s.output_type, s.system_prompt, s.user_prompt, s.temperature
  from public.prompt_chain_steps s
  where s.chain_id = p_chain_id;

  insert into public.prompt_chain_mix (chain_id, flavor, label, instruction, weight, sort_order)
  select v_new_id, m.flavor, m.label, m.instruction, m.weight, m.sort_order
  from public.prompt_chain_mix m
  where m.chain_id = p_chain_id;

  -- created_at is kept (and ids follow it) so {{examples}}, which takes the
  -- newest ones, picks the same examples for the copy as for the source.
  insert into public.ai_generation_examples (chain_id, image_description, caption, flavor, is_active, created_at)
  select v_new_id, e.image_description, e.caption, e.flavor, e.is_active, e.created_at
  from public.ai_generation_examples e
  where e.chain_id = p_chain_id
  order by e.created_at, e.id;

  return v_new_id;
end;
$$;

revoke all on function public.duplicate_prompt_chain(bigint, text, text) from public, anon;
grant execute on function public.duplicate_prompt_chain(bigint, text, text) to authenticated;

-- Let the API see the new functions right away.
notify pgrst, 'reload schema';

-- Check: every row should say ok = true.
select 'chain + step write policies' as item,
       count(*) = 6 as ok
from pg_policies
where schemaname = 'public' and tablename in ('prompt_chains', 'prompt_chain_steps')
  and policyname like 'Superadmins %'
union all
select 'mix insert + delete policies', count(*) = 2
from pg_policies
where schemaname = 'public' and tablename = 'prompt_chain_mix'
  and policyname in ('Superadmins insert prompt_chain_mix', 'Superadmins delete prompt_chain_mix')
union all
select 'chain_run kind allowed', coalesce(bool_or(pg_get_constraintdef(oid) like '%chain_run%'), false)
from pg_constraint
where conname = 'generation_requests_kind_check'
union all
select 'chain runs superadmin-only', count(*) = 2
from pg_policies
where schemaname = 'public' and tablename = 'generation_requests'
  and policyname like 'Chain runs are superadmin-only%'
union all
select 'reorder_prompt_chain_steps()',
       to_regprocedure('public.reorder_prompt_chain_steps(bigint, bigint[])') is not null
union all
select 'duplicate_prompt_chain()',
       to_regprocedure('public.duplicate_prompt_chain(bigint, text, text)') is not null;

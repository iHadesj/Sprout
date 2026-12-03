-- Sprout · carinho ao vivo.
--
-- 1. Regar escolhe o jardim (water_garden) e cuida dele:
--    - as folhas amareladas voltam a ficar verdes: o "esquecido" passa a contar 3 dias a partir
--      da última sessão OU da última regada (garden_stats.last_watered_at);
--    - a planta seca mais recente daquele jardim rebrota (plants.revived_at): um broto verde
--      nasce do lado do tronco seco. É enfeite: o status continua 'dead', nada conta ponto,
--      estatística ou crescimento. Desistir continua matando a planta.
-- 2. Bilhete na flor: até 80 caracteres. Só quem plantou e o dono do jardim leem.
-- 3. Corações trocados entre duas pessoas (hearts_between), somados desde sempre.
-- 4. Focar juntos: quem dos amigos está focando agora (friends_focusing) e, no mural,
--    "você e @fulano focaram juntos" quando as sessões concluídas se cruzam por 10 min ou mais.
--    Sem pontos: focar junto não faz nada crescer além do foco de cada um.
-- 5. Presentes ao vivo: a tabela gifts entra na publicação do Realtime. A RLS continua valendo
--    (cada um só recebe os presentes em que é from_id ou to_id).
--
-- Pode rodar de novo sem erro (tudo é "se não existe" / "cria ou troca"): rodar duas vezes no
-- SQL Editor não quebra nada nem duplica nada.

-- ---------- 1. regar escolhe o jardim ----------

alter table public.gifts add column if not exists garden_id uuid references public.gardens (id) on delete set null;
create index if not exists gifts_watered on public.gifts (garden_id, created_at) where kind = 'water';

alter table public.plants add column if not exists revived_at timestamptz;
alter table public.plants add column if not exists revived_by uuid references auth.users (id) on delete set null;

/**
 * Rega um jardim de um amigo (1 regada por amigo por dia, somando os jardins dele).
 * Devolve o id da planta seca que rebrotou, ou null se não tinha nenhuma pra rebrotar.
 */
create or replace function public.water_garden(p_garden uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_garden gardens;
  v_tz text;
  v_plant uuid;
begin
  select * into v_garden from gardens where id = p_garden and archived_at is null;
  if not found or v_garden.user_id = auth.uid() or not are_friends(auth.uid(), v_garden.user_id) then
    raise exception 'jardim não encontrado' using errcode = 'SP007';
  end if;
  select coalesce(timezone, 'America/Sao_Paulo') into v_tz from profiles where id = auth.uid();
  if exists (
    select 1 from gifts
     where from_id = auth.uid() and to_id = v_garden.user_id and kind = 'water'
       and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date
  ) then
    raise exception 'você já regou os jardins dessa pessoa hoje' using errcode = 'SP008';
  end if;

  -- a seca mais recente que ainda não rebrotou
  update plants set revived_at = now(), revived_by = auth.uid()
   where id = (
     select id from plants
      where garden_id = p_garden and status = 'dead' and revived_at is null
      order by ended_at desc nulls last, planted_at desc
      limit 1
   )
  returning id into v_plant;

  insert into gifts (from_id, to_id, kind, note, garden_id)
  values (auth.uid(), v_garden.user_id, 'water', v_garden.name, p_garden);
  return v_plant;
end;
$$;

-- a view ganha a última regada no fim (create or replace view só deixa acrescentar coluna no fim)
create or replace view public.garden_stats with (security_invoker = true) as
select g.id as garden_id,
       g.user_id,
       count(s.id) filter (where s.status = 'completed')::int as completed,
       count(s.id) filter (where s.status in ('failed', 'abandoned'))::int as failed,
       count(s.id) filter (where s.status = 'invalid')::int as invalid,
       coalesce(sum(s.planned_minutes) filter (where s.status = 'completed'), 0)::int as minutes,
       count(s.id) filter (where s.focus_rating = 'nao')::int as honest_nos,
       max(s.ended_at) filter (where s.status = 'completed') as last_completed_at,
       max(s.ended_at) filter (where s.status in ('failed', 'abandoned')) as last_failed_at,
       -- regada de amigo: tira o amarelado (a RLS de gifts deixa o dono ver o que recebeu)
       (select max(w.created_at) from public.gifts w where w.garden_id = g.id and w.kind = 'water') as last_watered_at
  from public.gardens g
  left join public.sessions s on s.garden_id = g.id
 group by g.id, g.user_id;

/** Na visita: quando o amigo focou e quando foi regado, por jardim (pra ilha dele amarelar ou não). */
create or replace function public.friend_garden_care(p_user uuid)
returns table (garden_id uuid, last_completed_at timestamptz, last_watered_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  if p_user <> auth.uid() and not are_friends(auth.uid(), p_user) then
    raise exception 'vocês não são amigos' using errcode = 'SP007';
  end if;
  return query
    select g.id,
           (select max(s.ended_at) from sessions s where s.garden_id = g.id and s.status = 'completed'),
           (select max(w.created_at) from gifts w where w.garden_id = g.id and w.kind = 'water')
      from gardens g
     where g.user_id = p_user and g.archived_at is null;
end;
$$;

-- ---------- 2. bilhete na flor ----------

alter table public.flowers add column if not exists note text;
alter table public.flowers drop constraint if exists flower_note;
alter table public.flowers add constraint flower_note check (note is null or char_length(note) between 1 and 80);

-- ganha o bilhete: apagar e criar de novo (com default, as duas versões brigariam na chamada)
drop function if exists public.plant_flower(uuid, text);

/** Planta uma flor num jardim de um amigo, num lugar livre da ilha, com um bilhete opcional. */
create or replace function public.plant_flower(p_garden uuid, p_color text, p_note text default null)
returns public.flowers
language plpgsql security definer set search_path = public
as $$
declare
  v_garden gardens;
  v_flower flowers;
  v_note text := nullif(btrim(p_note), '');
  v_x double precision;
  v_z double precision;
  v_angle double precision;
  v_radius double precision;
begin
  select * into v_garden from gardens where id = p_garden and archived_at is null;
  if not found or v_garden.user_id = auth.uid() or not are_friends(auth.uid(), v_garden.user_id) then
    raise exception 'jardim não encontrado' using errcode = 'SP007';
  end if;
  if p_color !~ '^#[0-9a-f]{6}$' then
    raise exception 'cor inválida' using errcode = 'SP005';
  end if;
  if char_length(v_note) > 80 then
    raise exception 'o bilhete cabe até 80 letras' using errcode = 'SP005';
  end if;
  if exists (
    select 1 from flowers f join gardens g on g.id = f.garden_id
     where f.from_id = auth.uid() and g.user_id = v_garden.user_id and f.planted_at > now() - interval '7 days'
  ) then
    raise exception 'você já plantou uma flor pra essa pessoa esta semana' using errcode = 'SP009';
  end if;

  for i in 1..30 loop
    v_angle := random() * 2 * pi();
    v_radius := 0.5 + sqrt(random()) * 1.9;
    v_x := cos(v_angle) * v_radius;
    v_z := sin(v_angle) * v_radius;
    exit when not exists (
      select 1 from plants where garden_id = p_garden and (position_x - v_x) ^ 2 + (position_z - v_z) ^ 2 < 0.25
      union all
      select 1 from flowers where garden_id = p_garden and (position_x - v_x) ^ 2 + (position_z - v_z) ^ 2 < 0.16
    );
  end loop;

  insert into flowers (from_id, garden_id, color, position_x, position_z, note)
  values (auth.uid(), p_garden, p_color, v_x, v_z, v_note)
  returning * into v_flower;
  insert into gifts (from_id, to_id, kind, note) values (auth.uid(), v_garden.user_id, 'flower', v_garden.name);
  return v_flower;
end;
$$;

-- muda o retorno (ganha `note`): apagar e criar de novo
drop function if exists public.garden_flowers(uuid);

/**
 * Flores de um jardim (seu ou de um amigo), com o nome de quem plantou. O bilhete só vem pra
 * quem plantou e pro dono do jardim: outro amigo que visita vê a flor, não o recado.
 */
create function public.garden_flowers(p_garden uuid)
returns table (id uuid, color text, position_x double precision, position_z double precision, planted_at timestamptz,
               from_username text, note text)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_owner uuid;
begin
  select user_id into v_owner from gardens where gardens.id = p_garden;
  if v_owner is null or (v_owner <> auth.uid() and not are_friends(auth.uid(), v_owner)) then
    raise exception 'vocês não são amigos' using errcode = 'SP007';
  end if;
  return query
    select f.id, f.color, f.position_x, f.position_z, f.planted_at, p.username,
           case when f.from_id = auth.uid() or v_owner = auth.uid() then f.note end
      from flowers f join profiles p on p.id = f.from_id
     where f.garden_id = p_garden
     order by f.planted_at;
end;
$$;

-- ---------- 3. corações trocados ----------

/** Corações que você mandou pra essa pessoa e que ela mandou pra você, desde sempre. */
create or replace function public.hearts_between(p_friend uuid)
returns table (sent int, received int)
language sql stable security definer set search_path = public
as $$
  select coalesce(sum(amount) filter (where from_id = auth.uid()), 0)::int,
         coalesce(sum(amount) filter (where to_id = auth.uid()), 0)::int
    from gifts
   where kind = 'heart'
     and are_friends(auth.uid(), p_friend)
     and ((from_id = auth.uid() and to_id = p_friend) or (from_id = p_friend and to_id = auth.uid()));
$$;

-- ---------- 4. focar juntos ----------

/**
 * Amigos com um foco rodando agora (heartbeat recente e dentro do tempo), com o jardim e
 * quando acaba. Quem não é amigo não aparece.
 */
create or replace function public.friends_focusing()
returns table (user_id uuid, username text, avatar_path text, garden_name text, garden_color text,
               started_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public
as $$
  with friends as (
    select case when requester_id = auth.uid() then addressee_id else requester_id end as id
      from friendships
     where status = 'accepted' and auth.uid() in (requester_id, addressee_id)
  )
  select s.user_id, p.username, p.avatar_path, g.name, g.color, s.started_at,
         s.started_at + make_interval(mins => s.planned_minutes)
    from sessions s
    join friends f on f.id = s.user_id
    join profiles p on p.id = s.user_id
    join gardens g on g.id = s.garden_id
   where s.status = 'active'
     and s.last_heartbeat_at > now() - interval '90 seconds'
     and s.started_at + make_interval(mins => s.planned_minutes) > now()
   order by s.started_at;
$$;

/**
 * Mural: as conquistas de antes (árvore adulta, dias seguidos) e, novo, "focaram juntos":
 * por dia e por amigo, quanto tempo as suas sessões concluídas se cruzaram com as dele
 * (10 min ou mais). Esse evento vem com o amigo em user_id/username e não se aplaude.
 */
create or replace function public.friend_feed()
returns table (event_key text, user_id uuid, username text, kind text, detail text, garden_name text,
               happened_at timestamptz, claps int, clapped boolean, is_me boolean)
language sql stable security definer set search_path = public
as $$
  with people as (
    select auth.uid() as id
    union
    select case when requester_id = auth.uid() then addressee_id else requester_id end
      from friendships
     where status = 'accepted' and auth.uid() in (requester_id, addressee_id)
  ), adults as (
    select 'adult:' || p.id as event_key, p.user_id, 'adult' as kind, p.species as detail, g.name as garden_name,
           p.ended_at as happened_at
      from plants p join gardens g on g.id = p.garden_id
     where p.user_id in (select id from people) and p.status = 'grown'
       and p.ended_at > now() - interval '14 days'
  ), last_days as (
    select fd.user_id, max(fd.day) as last_day from focus_days fd
     where fd.user_id in (select id from people) group by fd.user_id
  ), streaks as (
    select 'streak:' || s.user_id || ':' || s.current_streak || ':' || d.last_day as event_key, s.user_id, 'streak' as kind,
           s.current_streak::text as detail, null::text as garden_name,
           (d.last_day + interval '12 hours') at time zone coalesce(pr.timezone, 'America/Sao_Paulo') as happened_at
      from user_streaks s
      join last_days d on d.user_id = s.user_id
      join profiles pr on pr.id = s.user_id
     where s.user_id in (select id from people)
       and s.current_streak in (3, 7, 14, 21, 30, 50, 100, 200, 365)
  ), crossings as (
    select b.user_id as friend_id,
           (a.ended_at at time zone coalesce(me.timezone, 'America/Sao_Paulo'))::date as day,
           extract(epoch from least(a.ended_at, b.ended_at) - greatest(a.started_at, b.started_at)) / 60 as minutes,
           greatest(a.ended_at, b.ended_at) as ended_at
      from sessions a
      join sessions b on b.user_id in (select id from people) and b.user_id <> a.user_id
                     and b.status = 'completed'
                     and b.started_at < a.ended_at and a.started_at < b.ended_at
      join profiles me on me.id = a.user_id
     where a.user_id = auth.uid() and a.status = 'completed'
       and a.ended_at > now() - interval '14 days'
  ), together as (
    select 'together:' || c.friend_id || ':' || c.day as event_key, c.friend_id as user_id, 'together' as kind,
           round(sum(c.minutes))::int::text as detail, null::text as garden_name, max(c.ended_at) as happened_at
      from crossings c
     group by c.friend_id, c.day
    having sum(c.minutes) >= 10
  ), events as (
    select * from adults union all select * from streaks union all select * from together
  )
  select e.event_key, e.user_id, pr.username, e.kind, e.detail, e.garden_name, e.happened_at,
         (select count(*) from claps c where c.event_key = e.event_key)::int,
         exists (select 1 from claps c where c.event_key = e.event_key and c.from_id = auth.uid()),
         e.user_id = auth.uid()
    from events e join profiles pr on pr.id = e.user_id
   order by e.happened_at desc
   limit 30;
$$;

-- ---------- 5. presentes ao vivo ----------

-- no Supabase a publicação já existe; nos testes (PGlite) não, e aí não há o que ligar
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'gifts'
     ) then
    alter publication supabase_realtime add table public.gifts;
  end if;
end;
$$;

-- ---------- permissões ----------

revoke execute on function
  public.water_garden(uuid),
  public.friend_garden_care(uuid),
  public.plant_flower(uuid, text, text),
  public.garden_flowers(uuid),
  public.hearts_between(uuid),
  public.friends_focusing(),
  public.friend_feed()
from public, anon;

grant execute on function
  public.water_garden(uuid),
  public.friend_garden_care(uuid),
  public.plant_flower(uuid, text, text),
  public.garden_flowers(uuid),
  public.hearts_between(uuid),
  public.friends_focusing(),
  public.friend_feed()
to authenticated;

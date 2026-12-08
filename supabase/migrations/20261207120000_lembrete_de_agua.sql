-- Sprout · lembrete de água na pausa.
--
-- 1. profiles.water_reminder: a pessoa liga, na ficha, o lembrete pra si mesma (texto padrão).
-- 2. water_notes: o recado de água de um amigo pra outro ("vai beber água, malovi"), um por par
--    e direção. Aparece nas pausas de quem recebeu. Quem mandou troca ou tira; quem recebeu
--    apaga (é assim que silencia). Amizade desfeita: o recado some das pausas.
-- 3. drank_water: o "Bebi" da pausa avisa quem mandou o recado (presente 'drink', aparece no
--    bilhete dele como "@fulano bebeu água"). No máximo 1 aviso a cada 10 min pro mesmo amigo.
--
-- Tudo aqui é carinho: nada mexe em planta, sessão, estatística ou crescimento.
-- Pode rodar mais de uma vez sem erro.

-- ---------- 1. a chave na ficha ----------

alter table public.profiles add column if not exists water_reminder boolean not null default false;

-- ---------- 2. recados de água ----------

create table if not exists public.water_notes (
  from_id    uuid not null references auth.users (id) on delete cascade,
  to_id      uuid not null references auth.users (id) on delete cascade,
  note       text not null,
  updated_at timestamptz not null default now(),
  primary key (from_id, to_id),
  constraint water_note_length check (char_length(note) between 1 and 80),
  constraint water_note_not_self check (from_id <> to_id)
);

create index if not exists water_notes_to on public.water_notes (to_id);

alter table public.water_notes enable row level security;

-- cada um lê o que mandou e o que recebeu; escrever, só pelas funções
drop policy if exists "ver meus recados de agua" on public.water_notes;
create policy "ver meus recados de agua" on public.water_notes
  for select to authenticated using ((select auth.uid()) in (from_id, to_id));

revoke all on public.water_notes from anon;
revoke insert, update, delete, truncate on public.water_notes from authenticated;

/** Deixa (ou troca) o recado de água pra um amigo. Em branco tira o recado. */
create or replace function public.set_water_note(p_to uuid, p_note text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_note text := nullif(btrim(p_note), '');
begin
  if not are_friends(auth.uid(), p_to) then
    raise exception 'vocês não são amigos' using errcode = 'SP007';
  end if;
  if v_note is null then
    delete from water_notes where from_id = auth.uid() and to_id = p_to;
    return;
  end if;
  if char_length(v_note) > 80 then
    raise exception 'o recado cabe até 80 letras' using errcode = 'SP005';
  end if;
  insert into water_notes (from_id, to_id, note) values (auth.uid(), p_to, v_note)
  on conflict (from_id, to_id) do update set note = excluded.note, updated_at = now();
end;
$$;

/** Quem recebeu apaga o recado de um amigo (não aparece mais nas pausas). */
create or replace function public.dismiss_water_note(p_from uuid)
returns void
language sql security definer set search_path = public
as $$
  delete from water_notes where from_id = p_from and to_id = auth.uid();
$$;

/** Recados de água que eu recebi, de quem ainda é amigo, do mais antigo pro mais novo. */
create or replace function public.my_water_notes()
returns table (from_id uuid, from_username text, note text, updated_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select w.from_id, p.username, w.note, w.updated_at
    from water_notes w
    join profiles p on p.id = w.from_id
   where w.to_id = auth.uid() and are_friends(w.from_id, w.to_id)
   order by w.updated_at;
$$;

-- ---------- 3. "Bebi" avisa quem mandou ----------

alter table public.gifts drop constraint if exists gift_kind;
alter table public.gifts add constraint gift_kind check (kind in ('water', 'heart', 'flower', 'clap', 'seed', 'drink'));

/**
 * O "Bebi" da pausa: vira um presente 'drink' pra quem mandou o recado.
 * Devolve false (sem erro) quando não tem a quem avisar: o recado foi tirado, a amizade
 * acabou ou já avisou esse amigo nos últimos 10 min.
 */
create or replace function public.drank_water(p_from uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from water_notes where from_id = p_from and to_id = auth.uid())
     or not are_friends(auth.uid(), p_from) then
    return false;
  end if;
  if exists (
    select 1 from gifts
     where from_id = auth.uid() and to_id = p_from and kind = 'drink'
       and created_at > now() - interval '10 minutes'
  ) then
    return false;
  end if;
  insert into gifts (from_id, to_id, kind) values (auth.uid(), p_from, 'drink');
  return true;
end;
$$;

-- ---------- permissões ----------

revoke execute on function
  public.set_water_note(uuid, text),
  public.dismiss_water_note(uuid),
  public.my_water_notes(),
  public.drank_water(uuid)
from public, anon;

grant execute on function
  public.set_water_note(uuid, text),
  public.dismiss_water_note(uuid),
  public.my_water_notes(),
  public.drank_water(uuid)
to authenticated;

-- o app enxerga as funções novas na hora
notify pgrst, 'reload schema';

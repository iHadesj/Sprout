-- Sprout · ajuste do regar e sem placar de corações.
--
-- 1. Regar é só pelo water_garden (que escolhe o jardim, rebrota a seca e tira o amarelado).
--    O send_gift deixa de aceitar 'water': antes dava pra regar pelos dois caminhos e o do
--    app antigo gastava a regada do dia sem jardim nenhum (sem rebrotar nem tirar o amarelado).
-- 2. Regada antiga, sem jardim, não conta mais pro limite do dia: quem regou pelo app antigo
--    durante a troca de versão consegue regar de novo, agora do jeito novo.
-- 3. Sai o hearts_between ("mandados × recebidos"): parecia placar, e carinho não é competição.
-- 4. Pede pro PostgREST recarregar o cache das funções (o app enxerga as mudanças na hora).
--
-- Pode rodar mais de uma vez sem erro.

-- ---------- 1 e 2. regar ----------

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
  -- 1 regada por amigo por dia (somando os jardins dele); a do app antigo, sem jardim, não conta
  if exists (
    select 1 from gifts
     where from_id = auth.uid() and to_id = v_garden.user_id and kind = 'water' and garden_id is not null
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

/** Corações (1 a 999 por envio) e chamar pra focar (1 por amigo por dia). Regar é no water_garden. */
create or replace function public.send_gift(p_to uuid, p_kind text, p_amount int default 1)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_tz text;
begin
  if p_kind = 'water' then
    raise exception 'pra regar, escolha o jardim (atualize o app)' using errcode = 'SP005';
  end if;
  if p_kind not in ('heart', 'seed') or p_amount not between 1 and 999 then
    raise exception 'presente inválido' using errcode = 'SP005';
  end if;
  if not are_friends(auth.uid(), p_to) then
    raise exception 'vocês não são amigos' using errcode = 'SP007';
  end if;
  if p_kind = 'seed' then
    select coalesce(timezone, 'America/Sao_Paulo') into v_tz from profiles where id = auth.uid();
    if exists (
      select 1 from gifts
       where from_id = auth.uid() and to_id = p_to and kind = 'seed'
         and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date
    ) then
      raise exception 'você já chamou essa pessoa hoje' using errcode = 'SP008';
    end if;
  end if;
  insert into gifts (from_id, to_id, kind, amount)
  values (auth.uid(), p_to, p_kind, case when p_kind = 'heart' then p_amount else 1 end);
end;
$$;

-- ---------- 3. sem placar de corações ----------

drop function if exists public.hearts_between(uuid);

-- ---------- permissões (as mesmas de antes) ----------

revoke execute on function public.water_garden(uuid), public.send_gift(uuid, text, int) from public, anon;
grant execute on function public.water_garden(uuid), public.send_gift(uuid, text, int) to authenticated;

-- ---------- 4. o app enxerga as funções novas na hora ----------

notify pgrst, 'reload schema';

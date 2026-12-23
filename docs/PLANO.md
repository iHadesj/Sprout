# Sprout — Arquitetura

## Visão geral

Sprout é um pomodoro em que cada sessão concluída sem trapaça faz crescer um jardim 3D, e desistir ou se distrair faz a planta murchar. O usuário cria um jardim para cada área da vida que quiser (faculdade, treino, inglês, trabalho) e vê o próprio esforço virar paisagem.

- Público: quem procrastina e quer um motivo visual pra manter o foco.
- Princípio central: trapacear não compensa. Sem ranking público, o único enganado é o próprio usuário.
- Regra de ouro técnica: o servidor decide se uma sessão vale; o navegador só detecta distração e relata.
- Nome: Sprout ("broto" em inglês). Antes de lançar, conferir se está livre nas lojas de app, no GitHub e no domínio.

## Stack

React com TypeScript no front e Supabase no back: você já conhece PostgreSQL, e o Supabase te dá Postgres, login e regras de acesso sem escrever um servidor do zero.

| Camada | Escolha | Por quê |
| --- | --- | --- |
| Build | Vite | Rápido, padrão atual pra React |
| Linguagem | TypeScript | Pega erro de tipo antes de rodar; bom passo pra sair do vibe coding |
| 3D | three.js via @react-three/fiber + @react-three/drei | Escreve a cena 3D como componentes React |
| Animação de UI | Motion (antigo Framer Motion), import de motion/react | Transições de tela, anel do timer, avisos |
| Estado local | Zustand | Simples, sem boilerplate; guarda o estado do timer |
| Dados do servidor | TanStack Query | Cache e recarregamento das chamadas ao Supabase |
| Rotas | React Router | Telas: jardins, foco, estatísticas, conta |
| Backend | Supabase (Postgres, Auth, RLS, funções RPC) | Tempo da sessão validado no banco com now() |
| Testes | Vitest | Testar a máquina de estados do timer |
| Deploy | Vercel | Você já usa no portfólio |

Alternativa pra depois: trocar o Supabase por uma API em Spring Boot. Dá mais trabalho, mas treina Java de verdade. A lógica de validação seria a mesma.

## Regras do pomodoro e do crescimento

Cada sessão de foco concluída alimenta uma planta; uma planta adulta precisa de 5 sessões honestas, e desistir no meio mata a planta da vez.

**Ciclo**

- Padrão: 25 min de foco, 5 min de pausa, pausa longa de 15 min a cada 4 ciclos.
- Cada jardim pode ter seu tempo, mas dentro de limites: foco entre 15 e 60 min. Abaixo de 15 vira atalho pra farmar planta.
- Durante o foco não existe botão de pausa. Só "desistir", que mata a planta.
- Pular a pausa é permitido, mas a próxima sessão só começa depois de pelo menos 1 min (evita emendar no automático).

**Crescimento**

- Cada jardim tem uma planta "em crescimento" por vez. Ela ganha pontos ao fim de cada sessão válida: 2 se o usuário diz que focou de verdade, 1 se foi "mais ou menos", 0 se não focou.
- 10 pontos = planta adulta. Ela fica no jardim pra sempre e a próxima sessão planta uma semente nova em outro lugar da ilha.
- Planta que morreu também fica, seca e cinza. O jardim mostra a história real, inclusive os dias ruins.
- Limite diário: no máximo 10 sessões por dia contam pra crescimento (somando todos os jardins). Passou disso, o tempo é registrado nas estatísticas mas não cresce nada.
- 3 dias sem nenhuma sessão num jardim: as folhas amarelam. Uma sessão volta tudo ao normal. Nada é apagado; a ideia é lembrar, não castigar.

## Sistema anti-trapaça

O navegador detecta distração e o servidor mede o tempo; como tudo no navegador pode ser manipulado, nenhuma recompensa é calculada lá.

O objetivo não é parar um hacker, é parar o impulso de se sabotar. Quem edita o JavaScript pra ganhar planta falsa só enganou a si mesmo, e sem ranking não há prêmio nenhum pra isso.

**Ciclo de uma sessão (texto do diagrama)**

```text
Começar (start_session) -> Foco 25 min -> [tempo acabou] -> Revisão ("focou de verdade?") -> Tempo ok? (servidor)
   sim -> Concluída (planta cresce)
   não -> Inválida (sem crescer, sem morrer)
Durante o foco: saiu da aba -> Aviso 10 s
   voltou em até 10 s -> volta pro Foco
   passou de 10 s ou 3 saídas -> Falhou (planta morre)
```

Sair da aba abre um aviso de 10 s; só a sessão que chega ao fim e passa na checagem de tempo do servidor faz a planta crescer.

**No navegador (detectar distração)**

- `visibilitychange` (Page Visibility API) e `blur` da janela: saiu da aba, começa um aviso de 10 s com a planta tremendo e murchando. Voltou a tempo, segue, mas conta uma "saída". Passou de 10 s, a sessão falha.
- 3 saídas numa mesma sessão = falha, mesmo que todas curtas.
- O tempo é medido com `performance.now()`, que não muda se o usuário mexer no relógio do PC. A cada segundo compara com `Date.now()`; se divergirem mais de 2 s, a sessão é marcada como inválida.
- Heartbeat: a cada 60 s o front chama `session_heartbeat` no servidor. Fechar a aba para de mandar, e a sessão expira sozinha.
- No `pagehide` (fechou a aba) tenta avisar o servidor com `navigator.sendBeacon`; se não chegar, o heartbeat resolve.
- Ponto em aberto: no celular, travar a tela também dispara `visibilitychange`, e o navegador não diferencia travar de trocar de app.

**No servidor (decidir se vale)**

- O horário de início é o `now()` do Postgres; o front nunca manda horário.
- Ao finalizar, o banco calcula a duração. Só vale se for pelo menos a duração planejada (tolerância de 5 s) e no máximo a planejada + 3 min.
- Sem heartbeat há mais de 3 min = sessão inválida. Sem heartbeat há mais de 5 min = abandonada, e a planta morre.
- Só uma sessão ativa por usuário (índice único no banco): abrir duas abas pra dobrar não funciona.
- Pontos de crescimento e limite diário são calculados no banco. O usuário não tem permissão de dar update direto em plantas nem em sessões (RLS).

**Honestidade como mecânica**

- Ao fim do foco: "Você focou de verdade?" com sim, mais ou menos e não.
- Responder "não" não cresce a planta, mas também não mata, e soma numa sequência de honestidade que vira um selo no jardim.
- Opcional: marcar o que distraiu (celular, cansaço, barulho, fome). Vira estatística útil: "você se distrai mais com o celular depois das 22h".

**O que o web não consegue**

- Bloquear outros apps ou sites. Isso fica pra v2, com extensão de navegador ou app mobile.

## Modelo de dados

Quatro tabelas bastam pro MVP; jardins o usuário edita livremente, plantas e sessões só mudam pelas funções do servidor.

| Tabela | Colunas principais | Quem escreve |
| --- | --- | --- |
| profiles | id (= auth.users.id), username, timezone, created\_at | Usuário (só a própria linha) |
| gardens | id, user\_id, name, color, biome, focus\_minutes, break\_minutes, created\_at, archived\_at | Usuário (CRUD dos próprios) |
| plants | id, garden\_id, user\_id, species, growth (0 a 10), status (growing, grown, dead), position\_x, position\_z, planted\_at | Só funções RPC |
| sessions | id, user\_id, garden\_id, plant\_id, planned\_minutes, started\_at, last\_heartbeat\_at, ended\_at, status (active, completed, failed, abandoned, invalid), fail\_reason, focus\_rating (sim, medio, nao), distraction\_tag, exits\_count | Só funções RPC |

Restrições que fazem o trabalho pesado:

```sql
-- só uma sessão ativa por usuário
create unique index one_active_session
  on sessions (user_id) where status = 'active';

-- limites do tempo de foco
alter table gardens add constraint focus_range
  check (focus_minutes between 15 and 60);

alter table sessions add constraint rating_values
  check (focus_rating in ('sim', 'medio', 'nao'));

-- RLS: leitura só do que é seu; plants e sessions sem policy de insert/update
alter table plants enable row level security;
create policy "ler minhas plantas" on plants
  for select using (user_id = auth.uid());
```

Estatísticas (minutos por jardim, sequência de dias, sequência de honestidade) saem de views em cima de sessions, sem tabela extra.

## Funções do servidor (RPC)

Quatro funções em Postgres controlam todo o ciclo: `start_session`, `session_heartbeat`, `finish_session` e `fail_session`. O front chama com `supabase.rpc('nome', { ... })`.

Todas são `security definer`: rodam com permissão do dono do banco, por isso conseguem escrever em plants e sessions mesmo com a RLS bloqueando o usuário. Por isso também toda query filtra por `auth.uid()`.

**start\_session**

```sql
create or replace function start_session(p_garden_id uuid)
returns sessions
language plpgsql security definer set search_path = public
as $$
declare
  v_garden  gardens;
  v_plant   plants;
  v_session sessions;
begin
  select * into v_garden from gardens
   where id = p_garden_id and user_id = auth.uid() and archived_at is null;
  if not found then
    raise exception 'jardim não encontrado';
  end if;

  -- sessões esquecidas viram abandonadas e a planta morre
  with expiradas as (
    update sessions set status = 'abandoned', ended_at = now()
     where user_id = auth.uid() and status = 'active'
       and last_heartbeat_at < now() - interval '5 minutes'
    returning plant_id
  )
  update plants set status = 'dead'
   where id in (select plant_id from expiradas);

  -- planta em crescimento ou semente nova em posição aleatória
  select * into v_plant from plants
   where garden_id = v_garden.id and status = 'growing'
   limit 1;
  if not found then
    insert into plants (garden_id, user_id, species, growth, status, position_x, position_z)
    values (v_garden.id, auth.uid(), 'arvore', 0, 'growing',
            random() * 8 - 4, random() * 8 - 4)
    returning * into v_plant;
  end if;

  -- o índice único barra uma segunda sessão ativa
  insert into sessions (user_id, garden_id, plant_id, planned_minutes,
                        started_at, last_heartbeat_at, status)
  values (auth.uid(), v_garden.id, v_plant.id, v_garden.focus_minutes,
          now(), now(), 'active')
  returning * into v_session;

  return v_session;
end;
$$;
```

**session\_heartbeat e fail\_session**

```sql
create or replace function session_heartbeat(p_session_id uuid)
returns void
language sql security definer set search_path = public
as $$
  update sessions set last_heartbeat_at = now()
   where id = p_session_id and user_id = auth.uid() and status = 'active';
$$;

create or replace function fail_session(p_session_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_plant uuid;
begin
  update sessions set status = 'failed', ended_at = now(), fail_reason = p_reason
   where id = p_session_id and user_id = auth.uid() and status = 'active'
  returning plant_id into v_plant;

  if v_plant is not null then
    update plants set status = 'dead' where id = v_plant;
  end if;
end;
$$;
```

**finish\_session**

```sql
create or replace function finish_session(
  p_session_id uuid,
  p_focus_rating text,
  p_exits int,
  p_distraction text default null
)
returns sessions
language plpgsql security definer set search_path = public
as $$
declare
  s          sessions;
  v_tz       text;
  v_planned  interval;
  v_elapsed  interval;
  v_today    int;
  v_points   int;
begin
  select * into s from sessions
   where id = p_session_id and user_id = auth.uid() and status = 'active'
   for update;
  if not found then
    raise exception 'sessão inválida';
  end if;

  v_planned := make_interval(mins => s.planned_minutes);
  v_elapsed := now() - s.started_at;

  -- terminou cedo demais, tarde demais ou ficou sem heartbeat
  if v_elapsed < v_planned - interval '5 seconds'
     or v_elapsed > v_planned + interval '3 minutes'
     or now() - s.last_heartbeat_at > interval '3 minutes' then
    update sessions set status = 'invalid', ended_at = now(), exits_count = p_exits
     where id = s.id returning * into s;
    return s;
  end if;

  -- limite diário no fuso do usuário
  select coalesce(timezone, 'America/Sao_Paulo') into v_tz
    from profiles where id = auth.uid();

  select count(*) into v_today from sessions
   where user_id = auth.uid() and status = 'completed'
     and (ended_at at time zone v_tz)::date = (now() at time zone v_tz)::date;

  update sessions
     set status = 'completed', ended_at = now(), focus_rating = p_focus_rating,
         exits_count = p_exits, distraction_tag = p_distraction
   where id = s.id returning * into s;

  v_points := case p_focus_rating when 'sim' then 2 when 'medio' then 1 else 0 end;

  if v_today < 10 and v_points > 0 then
    update plants
       set growth = least(growth + v_points, 10),
           status = case when growth + v_points >= 10 then 'grown' else status end
     where id = s.plant_id;
  end if;

  return s;
end;
$$;
```

Depois de criar, rode `revoke execute on function ... from anon;` em cada uma, pra só usuário logado conseguir chamar.

## Estrutura de pastas do front-end

Organize por funcionalidade (feature), não por tipo de arquivo: tudo do timer fica junto, tudo do jardim fica junto.

```text
src/
  app/                 # rotas, providers (Query, Supabase), layout
  features/
    auth/              # login, cadastro, sessão do Supabase
    gardens/           # listar, criar, editar e arquivar jardins
    focus/
      timerMachine.ts      # estados: idle, focus, review, break
      useFocusSession.ts   # chama as RPCs, controla o ciclo
      useDistractionGuard.ts # visibilitychange, blur, relógio
      useHeartbeat.ts      # chama session_heartbeat a cada 60 s
      FocusScreen.tsx
      ReviewScreen.tsx     # "você focou de verdade?"
    stats/             # gráficos e sequências
  three/
    GardenScene.tsx    # Canvas, luz, câmera
    Island.tsx
    Plant.tsx          # desenha a planta pelo growth/status
    Grass.tsx          # grama instanciada
  components/          # botões, cards, modais reutilizáveis
  lib/
    supabase.ts        # client
    api.ts             # funções tipadas que chamam as RPCs
  stores/
    focusStore.ts      # zustand: sessão atual, tempo, saídas
supabase/
  migrations/          # SQL versionado (tabelas, RLS, funções)
```

Dica de aprendizado: escreva `timerMachine.ts` como uma função pura (estado atual + evento = próximo estado), sem React. Assim dá pra testar no Vitest sem abrir o navegador, e o bug de timer fica fácil de achar. Comece com `useReducer`; se crescer muito, vale olhar XState.

## Cena 3D: low poly detalhado

Mesma ilha clara e aconchegante do plano, mas com o nível de detalhe do projeto do buquê: plantas com muitas facetas e as arestas dos triângulos desenhadas por cima.

**Direção visual**

- Ilha flutuante clara, céu azul suave e cores vivas: verdes, marrom de terra, flores rosa, amarelas e lilás.
- Toda malha com facetas visíveis (`flatShading`) e um contorno fino nas arestas, num tom mais claro da própria cor. Esse contorno é o que dá o acabamento de cristal ou papercraft do buquê.
- Plantas modeladas de verdade: flores com pétalas, folhas facetadas e miolo dourado, em vez de só cone e esfera.
- Pétalas triangulares caem quando a planta fica adulta; folhinhas e pólen flutuam leves no ar.
- Planta morta: mesma forma, dessaturada, levemente tombada e com contorno acinzentado.

**Contorno das arestas**

- Jeito certo: shader com coordenadas baricêntricas. Cada vértice do triângulo recebe (1,0,0), (0,1,0) ou (0,0,1); no fragment shader, o que fica perto da borda ganha a cor do contorno. É uma passada só, sem duplicar geometria. Exige geometria não indexada (`geometry.toNonIndexed()`).
- Pra manter luz e sombra, injete o contorno num `MeshStandardMaterial` com `onBeforeCompile`, ou use `shaderMaterial` do drei.
- Jeito simples pra começar: `EdgesGeometry` + `lineSegments`. Serve pra poucas plantas; troque pelo shader quando o jardim crescer.

**Montando a ilha**

- Ilha: `cylinderGeometry` com 7 a 9 lados e alguns segmentos na altura, pra ter facetas no topo e na terra embaixo, com o mesmo contorno das plantas.
- `<Float>` do drei faz a ilha flutuar devagar.
- Luz: `ambientLight` fraca + `directionalLight` com sombra; `<ContactShadows>` pra sombra suave.
- Câmera: `<OrbitControls>` com zoom e rotação limitados.
- Cor da ilha e das flores puxa pela cor do jardim, assim cada área da vida tem identidade.

**Planta pelo crescimento**

| growth | Aparência |
| --- | --- |
| 0 | Semente facetada meio enterrada |
| 1 a 3 | Broto com 2 folhas |
| 4 a 6 | Muda: caule, 4 a 6 folhas e botão fechado |
| 7 a 9 | Planta jovem: botão abrindo, primeiras pétalas |
| 10 | Adulta: flores abertas, miolo dourado, pétalas caindo ao completar |
| status dead | Mesma forma, cinza e tombada |

- Modelagem: no Blender, mirando algo entre 200 e 800 triângulos por planta, exportando .glb e carregando com `useGLTF`. Ou gerar as flores por código, reaproveitando o que você fez no projeto do buquê.
- Cada espécie com uma malha por estágio. A troca de estágio anima com escala (lerp no `useFrame`) e um leve brilho no contorno.
- Murchar durante a distração: a planta lê do `focusStore` quantos segundos o usuário está fora, treme e perde saturação aos poucos.

**Desempenho (mais importante com esse nível de detalhe)**

- Plantas da mesma espécie e estágio com `InstancedMesh`.
- LOD com `<Detailed>` do drei: perto da câmera a versão completa, longe uma versão com bem menos triângulos.
- Só a planta em crescimento usa o detalhe máximo o tempo todo; as outras podem ser mais simples.
- Limite de plantas por ilha (algo como 40 a 60); passou disso, a ilha cresce ou a planta mais antiga vira parte do cenário.
- `frameloop="demand"` quando nada anima e `dpr={[1, 2]}`.
- Testar num PC fraco e num celular intermediário desde a Fase 3, não só no final.

## Animações com Motion

Motion (o novo nome do Framer Motion, `npm i motion`, import de `motion/react`) cuida só da interface 2D; o que se mexe dentro da cena 3D fica com o R3F.

- Troca de telas: `<AnimatePresence>` envolvendo as rotas, com fade e leve deslize.
- Anel do timer: um `<motion.circle>` com `pathLength` indo de 1 a 0 conforme o tempo passa.
- Aviso de saída da aba: barra vermelha que entra pelo topo e esvazia em 10 s.
- Tela de revisão: os três botões (sim, mais ou menos, não) entram em sequência com `staggerChildren`.
- Cards de jardim: `whileHover` com leve elevação e `layout` pra reorganizar a grade quando um jardim é criado ou arquivado.
- Acessibilidade: `useReducedMotion()` desliga movimentos grandes pra quem ativou "reduzir movimento" no sistema.

## Ranking, ligas e compartilhamento

O ranking é entre amigos e em ligas semanais, pontua constância e só conta sessão validada pelo servidor. Entra depois do MVP, porque dá a outras pessoas um motivo real pra trapacear.

**Pontuação**

| Ação | Pontos |
| --- | --- |
| Sessão concluída e válida no modo estrito | 10 |
| Primeira sessão do dia (mantém a sequência) | +5 |
| Completar 7 dias seguidos | +20 |
| Teto diário de sessões | 100 pontos (10 sessões) |

- A resposta "focou de verdade?" não vale ponto no ranking, senão todo mundo responde "sim". Ela continua valendo só pro crescimento do jardim.
- Sessão no modo livre (pode sair da aba) cresce o jardim mas não pontua.
- Participar é opcional: quem desliga usa o app só com o próprio jardim.

**Ligas semanais**

- Grupos de até 30 usuários de ritmo parecido, nas ligas Semente, Broto, Muda, Árvore e Floresta.
- Fecha toda segunda às 00:00 (horário de Brasília): os 5 primeiros sobem, os 5 últimos descem, pontos zeram.

**Grupos de amigos**

- Criados por link de convite (código único). Ranking semanal só entre os membros.
- Meta coletiva da semana (ex.: 40 h somadas). Bateu, todo mundo ganha uma planta rara.
- Salas de estudo juntos: até 5 pessoas numa sessão; se uma sai da aba, a árvore do grupo murcha pra todos.

**Anti-trapaça reforçado**

- Heartbeat recebido com menos de 30 s do anterior é ignorado (limite de requisições).
- Job diário marca a conta como suspeita se ela bate o teto de sessões quase todo dia ou manda heartbeats regulares demais. Conta marcada sai da liga até revisão, mas o jardim continua normal.
- Botão de denúncia dentro dos grupos.

**Recompensas**

- Biomas, skins de planta e decorações na ilha, liberados por conquista, nunca comprados no início.
- Selos no perfil: "30 dias seguidos", "honestidade de ferro", "subiu pra Floresta".

**Compartilhamento**

- Card pro story: posição na liga, horas da semana e um print do jardim. Gerado no navegador a partir do canvas 3D (`preserveDrawingBuffer` ligado no R3F) e enviado com `navigator.share`.
- Timelapse de 10 s do jardim crescendo: o front reproduz o histórico de sessões na cena e grava com `canvas.captureStream()` + `MediaRecorder`.
- Jardim público em `/g/:username`, só se o usuário ativar.
- Convite pro grupo por link: "me ultrapassa se for capaz".

**Banco de dados (novas tabelas)**

| Tabela | Colunas principais | Quem escreve |
| --- | --- | --- |
| groups | id, name, owner\_id, invite\_code, weekly\_goal\_minutes, created\_at | Usuário (dono) |
| group\_members | group\_id, user\_id, role, joined\_at | RPC join\_group |
| leagues | id, tier, week\_start | Job semanal |
| league\_members | league\_id, user\_id, points, final\_rank | Só funções |
| score\_events | id, user\_id, session\_id, points, reason, created\_at | Só finish\_session |
| achievements | id, code, name, description | Admin |
| user\_achievements | user\_id, achievement\_id, earned\_at | Só funções |
| reports | id, reporter\_id, reported\_id, group\_id, reason, status | Usuário |

- Em profiles: `ranked_opt_in`, `flagged`, `public_garden`. Em sessions: `mode` (estrito ou livre).
- O `finish_session` passa a inserir um score\_event quando a sessão é válida, estrita, o usuário participa do ranking e não está marcado.
- Ranking = view somando score\_events da semana por usuário. O fechamento das ligas e o job de suspeitos rodam com a extensão pg\_cron do Postgres.

## Roadmap

Comece sem 3D e sem servidor: se o timer e o anti-trapaça não funcionarem bem sozinhos, jardim bonito nenhum salva o app.

1. **Fase 1 · Timer e regras, sem servidor** — Entrega: máquina de estados do pomodoro, guarda de distração (aba e relógio), tela de revisão. Pronto quando: ficar 10 s fora da aba falha a sessão e mexer no relógio invalida.
2. **Fase 2 · Conta e servidor (Supabase)** — Entrega: login, tabelas, RLS e as RPCs start, heartbeat, finish e fail. Pronto quando: o tempo da sessão é medido só pelo banco e update direto em plants é bloqueado.
3. **Fase 3 · Jardim 3D low poly detalhado** — Entrega: ilha e plantas facetadas com contorno nas arestas, estágios de crescimento, planta murchando. Pronto quando: cada sessão concluída aparece crescendo na cena do jardim certo.
4. **Fase 4 · Polimento e deploy** — Entrega: animações com Motion, estatísticas, sequência de honestidade, deploy na Vercel. Pronto quando: um amigo usa por uma semana sem precisar te perguntar nada.
5. **v2 · Depois do MVP** — Ranking e ligas, salas de estudo juntos, extensão que bloqueia sites, PWA, app mobile. Entra só depois de usar o MVP por algumas semanas.

Cada fase termina num critério testável; só passe pra próxima quando ele for verdade.

## Ajustes feitos na implementação

O que mudou em relação ao texto acima, e por quê. As migrations em `supabase/migrations/` são a fonte da verdade do SQL.

**Segurança**

- `revoke execute ... from anon` não basta: o Postgres dá EXECUTE pra `PUBLIC` em toda função nova. As RPCs fazem `revoke ... from public, anon` e `grant ... to authenticated`.
- Além da RLS, `plants` e `sessions` perderam o privilégio de escrita: tentar dar update vira erro explícito ("permission denied") em vez de "0 linhas".
- As views de estatística usam `security_invoker = true`. Sem isso, uma view ignora a RLS e qualquer usuário leria as sessões de todos.
- Jardim não pode ser apagado, só arquivado: apagar levaria junto as plantas mortas e as sessões, e "o jardim mostra a história real".
- O `profile` é criado por um trigger em `auth.users` no cadastro, e o fuso horário é validado (um fuso inválido quebraria a conta de "hoje").

**Ciclo da sessão (RPCs)**

- `finish_session(p_session_id, p_exits)` é chamada sozinha quando o tempo acaba e só confere o tempo. A resposta "focou de verdade?" vai em `rate_session(p_session_id, p_focus_rating, p_distraction)`, que calcula o crescimento. Motivo: com a nota dentro do `finish_session`, quem não visse o timer acabar (estudando num livro) teria só ~3 min pra responder e perderia uma sessão honesta.
- `invalidate_session(p_session_id)`: relógio mexido invalida sem matar a planta. O `fail_session` mataria.
- `expire_stale_sessions()`: sessão sem heartbeat há mais de **90 s** vira abandonada e a planta morre. Antes eram 5 min, só no `start_session`, e isso deixava o usuário bloqueado esse tempo todo depois de fechar a aba. O app chama ao abrir, pro jardim mostrar a verdade.
- `session_heartbeat` devolve `true/false`: o front descobre se a sessão foi encerrada em outro lugar.
- O aviso de "fechou a aba" usa `fetch` com `keepalive`, não `sendBeacon`, que não manda os headers `apikey` e `Authorization` que o Supabase exige.
- Posição da planta nova: espiral de girassol (ângulo de ouro) em vez de `random() * 8 - 4`. As plantas não se sobrepõem e a ilha cresce com elas. Espécies: margarida, tulipa e rosa.
- Erros com código próprio (`SP001`… `SP005`), pra tela saber o que aconteceu.

**Front**

- O 1 min mínimo depois de pular a pausa fica no `timerMachine` (é regra de hábito, não de validade).
- Durante o foco: confirmação ao fechar/recarregar a aba (`beforeunload`), bloqueio de navegação dentro do app (`useBlocker`) e Wake Lock pra tela do celular não apagar sozinha (atenua o "ponto em aberto" do celular).
- Sininho no fim do foco e da pausa (Web Audio), pra quem não está olhando a tela.
- Login e cadastro em rotas próprias (`/entrar`, `/criar-conta`) debaixo de um `AuthLayout` com uma cena 3D tela cheia: uma ilha pequena com uma muda que reage ao form (folhas brotam com os campos, murcham no erro, floresce no sucesso). O form só relata o estado; quem decide se o login vale continua sendo o Supabase.

**Interpretações**

- "Sequência de honestidade" = quantas vezes a pessoa respondeu "não". Vira selo: 1 (Primeira sinceridade), 5 (Selo de honestidade), 15 (Honestidade de ferro), mostrado no painel e como um marco na ilha.
- "3 dias sem sessão" = 72 h sem sessão concluída (ou desde a criação do jardim).
- Biomas no MVP: campo, cerrado e neve.

**Decidido: sair da aba não conta mais (substitui as regras de aba acima)**

- O modo estrito deixava inviável focar em tarefas *no computador* (VS Code, PDF, aula em outra aba): abrir outro app mostrava o aviso de 10 s e matava a planta. Decisão: existe só o "modo livre", com o crescimento de sempre (sim +2, mais ou menos +1, não 0).
- Saíram: o aviso de 10 s, o limite de 3 saídas, a planta murchando e os motivos `away_too_long`/`too_many_exits` no front (o banco ainda aceita, por causa das sessões antigas). O critério da Fase 1 "ficar 10 s fora da aba falha a sessão" deixa de valer; os outros continuam.
- O que segura a sessão agora: o tempo medido pelo `now()` do banco, a detecção de relógio mexido, o heartbeat (fechar a aba mata a planta), uma sessão por vez, o limite diário e a pergunta honesta no fim.
- O relógio do foco e o heartbeat rodam num Web Worker (`src/lib/backgroundClock.ts`): com a aba em segundo plano, o Chrome segura os timers comuns em até 1x por minuto, e o heartbeat chegaria perto do limite de 90 s do servidor. O heartbeat passou de 60 s pra 30 s.
- No fim do foco e da pausa, além do sininho, uma notificação do sistema (permissão pedida no clique de "Começar foco").
- `finish_session` continua recebendo `p_exits` (o front manda 0), pra não mudar a assinatura no banco.

**Visual: "Caderno de botânico" (substitui as seções de visual e cena acima)**

- Só tema claro, de papel: Newsreader (texto e títulos) e IBM Plex Mono (números e etiquetas). Saíram o modo escuro, o botão de tema e o vidro.
- Cada jardim é uma "prancha" numerada; a página do jardim é uma página dupla (a ilha emoldurada à esquerda, a ficha à direita). A página principal tem o registro do dia (foco de hoje, sequência e a semana em carimbos), a prancha do último jardim aberto com "Focar agora" e o índice.
- Foco, revisão, pausa e fim viram fichas; árvore adulta ganha o carimbo "ADULTA", e sessão perdida ou inválida, "PERDIDA"/"INVALIDADA".
- Estatísticas = "Diário de campo"; conta = "Ficha do pesquisador". A cor das barras (`--chart-bar`) foi validada pelo método da skill de dataviz.
- O login ficou com o desenho próprio dele (cena 3D com a muda que reage ao form, texto em sans).

**Plantas e cena**

- Flores viraram árvores: pinheiro, macieira e cerejeira (migration `20261102120000_arvores.sql` converte as antigas). A cor do jardim aparece nas frutas, flores e bolinhas da adulta.
- No lugar do "contorno escuro nas arestas": copas feitas de dezenas de folhas curvas (distribuídas pelo ângulo de ouro), um fio de luz nas arestas, brilho de contorno (fresnel) e vento no shader. Luz de ilustração: sol quente, sombra azulada e contraluz.
- Ilha com contorno orgânico de 22 lados (em vez de 9), lábio de grama, estratos de terra com degraus, e a base se dissolvendo na cor do papel.

**Amigos (parte da v2, antecipada)**

- Amizade por pedido (nome de usuário, o outro aceita) ou por link de convite (`/amigo/<código>`, aceita na hora). Migration `20261103120000_amigos.sql`.
- Ranking só entre amigos, por minutos de foco na semana (segunda 00:00, Brasília), só sessão concluída pelo servidor e até 10 por dia. Sem ligas públicas: sem a vigia de aba, ranking contra desconhecidos daria motivo pra trapacear.
- Interações sem chat: visitar a ilha do amigo, regar (1 por amigo por dia) e mandar corações (1 a 999 por envio). Quem recebe vê o regador e os corações na ilha ao abrir o Sprout. É enfeite: nada disso mexe em planta ou sessão.
- Amigos não leem as tabelas um do outro: tudo passa por funções que conferem a amizade (`friend_ranking`, `friend_gardens`, `friend_plants`, `send_gift`...). Erros novos: `SP006` (não encontrado), `SP007` (não são amigos), `SP008` (já regou hoje).

**Surpresa**

- `src/features/surprise/surprise.ts`: a árvore velha (com neve em cima no bioma neve) aparece nos jardins de duas contas, pelo id do dono do jardim (o id não muda, o nome de usuário pode mudar): nos jardins de qualquer uma das duas, pra quem estiver olhando. Nada no banco e nada que mexa em regra.
- Antes era um link `?ref=` que marcava o navegador; isso vazava pra outra conta no mesmo navegador. O link antigo agora só é limpo da barra.
- Cervinho (2026-11-15): nos mesmos jardins da árvore velha, menos no cerrado, toda vez que o jardim abre um filhote chega pulando, para ao lado da árvore, olha pra câmera e corre pra trás do tronco, onde some. A câmera abre de perto no palco dele e se afasta depois. Não aparece durante o foco nem com "reduzir movimento". Arquivos: `src/three/Fawn.tsx` (boneco e cena), `fawnGeometry.ts` (as partes, facetadas), `fawnMotion.ts` (poses, linha do tempo e caminhos, em funções puras com testes) e `oldTreeSpot.ts` (lugar da árvore, usado pelos dois).
- O sumiço funciona de qualquer ângulo porque não depende de esconder o bicho inteiro: um plano de corte passa pela câmera e pelo meio do tronco, e o que cruza pro outro lado não é desenhado. A borda do corte fica sempre atrás do tronco.

**Página principal em blocos e mais interações (2026-11-03)**

- A principal virou blocos (bento): o grande tem a ilha do jardim escolhido, a escolha do jardim e o "Começar foco", que já começa a sessão em um clique (`useStartFocus` navega com `state.autostart`; a tela de foco começa sozinha se nada impedir). Ao lado: hoje, sequência, amigos (mural) e jardins.
- Menos texto: três níveis (título da página, título de seção, texto); a etiqueta em mono só rotula dados; sem as frases explicativas e sem o protocolo antes do foco.
- Corações: tocar manda 1, segurar acelera (cada passada manda mais, até 64 por vez); vão pro servidor em lotes de até 999 e sobem ao vivo na ilha do amigo.
- Novas interações (migration `20261105120000_interacoes.sql`): plantar uma flor na ilha de um amigo (1 por semana, fica lá com o nome de quem plantou), aplaudir conquistas no mural (árvore adulta e marcos de dias seguidos; uma vez por conquista; quem recebe vê fogos) e chamar pra focar (1 por dia; se o amigo concluir um foco nas 6 h seguintes, quem chamou fica sabendo). Erro novo: `SP009`.
- Nome de usuário aceita ponto (migration `20261104120000_nome_com_ponto.sql`).

**Layout orgânico, sem grade (2026-11-03, substitui o bento acima)**

- Sai a grade de blocos e qualquer caixa com borda. As cores, as fontes e o papel continuam; muda a forma: botões e chips em cápsula, destaques sobre um halo difuso ou numa "pedrinha" (canto irregular que muda devagar), separadores em onda, listas sem fio entre os itens.
- Peças novas em `src/components/organic/`: `Orbit` (itens num arco), `Wave` (onda que se desenha), `Blob` (mancha atrás da ilha que muda e escorrega na direção do mouse), `Pebble` (número numa pedrinha), `Drift` (lista com recuos alternados), `Magnetic` (o botão principal puxa pro ponteiro) e `InkUnderline` (traço curvo da navegação). As contas das curvas ficam em `curve.ts`.
- Início: a ilha no centro, hoje e sequência em pedrinhas encostadas nela, os jardins num arco e o "Começar foco" logo abaixo; depois de uma onda, seus jardins e o mural. No celular o botão fica na página (visível sem rolar) e só gruda no rodapé quando sai da tela.
- Jardim: a ilha à esquerda sangrando pra fora da coluna; o painel recua seguindo a curva dela (no lugar do `shape-outside`, que exigiria float), números num cacho de pedrinhas. Foco: o tempo dentro de um anel; as respostas da revisão em cápsulas num arco. Na tela de foco nada se mexe sozinho.
- Amigos: ranking como lista curva com avatar e um traço do tamanho dos minutos; os amigos viram um cacho de avatares (pedrinha colorida pela inicial) com minutos da semana e "Visitar jardim". Visita: a ilha no centro e o coração embaixo, com regar, chamar e plantar num arco em volta.
- Navegação: no celular desce pro rodapé numa cápsula com ícones. A troca de página abre num círculo a partir do clique (o recorte some no fim, pra não cortar o que é fixo).
- Movimento expressivo (molas, pop no clique, pedrinhas boiando). Com "reduzir movimento" no sistema fica só fade.

**Neve, folhas e sombra (2026-11-03)**

- Bioma neve: chão branco frio, montinhos de neve, pedras com neve, capim seco, flores de neve (edelvais, campainha-branca e açafrão na cor do jardim), neve caindo e uma luz mais branca (com a luz quente o branco virava bege).
- Espécies de neve só na aparência: o banco continua guardando pinheiro, macieira ou cerejeira; num jardim de neve elas aparecem (e são chamadas) como abeto, bétula e sorveira, com neve nas copas. Nenhuma migration: crescimento, histórico e ranking não mudam, e trocar o bioma troca a aparência de todas as árvores. O texto do aplauso que o servidor escreve ("sua macieira adulta") continua com o nome do banco.
- Folhas: em vez de triângulos dando voltas no ar, folhas que soltam da altura das copas, caem balançando como pêndulo, pousam no chão, ficam um pouco e somem; fazem sombra.
- Sombra: o sol subiu (sombras curtas, debaixo de cada árvore, em vez de compridas cruzando a ilha) e a borda ficou macia (PCF com raio).

**Sessão no celular (2026-11-03, migration `20261106120000_sessao_celular.sql`)**

- No iPhone, com o Safari no fundo, a página congela: o relógio monotônico do navegador para e o heartbeat também. Antes isso virava "relógio mexido" (sessão inválida), "sem heartbeat" (inválida) ou planta morta (90 s sem heartbeat).
- Front: o TICK diz se a página ficou escondida desde o anterior; nesse caso o relógio do sistema vale (só não pode ter voltado) e o timer se acerta por ele. Com a página visível o tempo todo, divergência continua sendo relógio mexido (o critério da Fase 1 segue valendo).
- Servidor: concluir vale até 2 h depois do tempo planejado e heartbeat parado no meio não invalida mais; a sessão só vira abandonada (planta morre) sem heartbeat e depois do planejado + 2 h. O tempo continua medido pelo banco.
- Se o iPhone recarregar a aba, a tela de foco retoma sozinha a sessão do servidor (quando o heartbeat dela parou), com o tempo que já passou. Se outra aba ainda está viva, oferece "Continuar aqui".
- Fechar a aba de propósito continua matando a planta (aviso com keepalive no `pagehide`; ida pro cache de voltar não conta).
- Notificação no iPhone fica pra depois: o Safari não notifica site comum e a página congelada não dispara aviso na hora; precisaria de push pelo servidor.

## Backlog e progresso

Esta seção é a memória do projeto: o que já foi feito, o que está em andamento e o que falta.
Quem trabalha aqui atualiza esta lista **a cada etapa concluída**, não no fim da tarefa (regra
no `CLAUDE.md`). Marcadores: `[ ]` a fazer, `[~]` em andamento, `[x]` feito, com a data.

### Estado geral (2026-11-16)

Fases 1 a 4 do roadmap estão fechadas, e boa parte da v2 foi antecipada: amigos, ranking da
semana, visita ao jardim, regar, corações, flores plantadas por amigos, aplausos no mural e
chamar pra focar. Biomas campo, cerrado e neve. Surpresas (árvore velha, cervinho).

### Do plano original, ainda não feito

- [ ] Conquistas: tabelas `achievements` / `user_achievements` e a folha de selos no caderno.
- [ ] Card pro story: print do canvas 3D (`preserveDrawingBuffer`) numa prancha de papel + `navigator.share`.
- [ ] Timelapse do jardim (`canvas.captureStream()` + `MediaRecorder`).
- [ ] Jardim público em `/g/:username`, opt-in.
- [ ] Salas de estudo juntos (até 5 pessoas numa sessão).
- [ ] Grupos e ligas semanais (decidido: sem ranking público com desconhecidos).
- [ ] PWA: manifest, service worker, instalar no celular, notificação por service worker no Android.
- [ ] Extensão de navegador que bloqueia sites.

### Melhorias propostas em 2026-11-16

Levantamento feito lendo o código inteiro. A numeração é a da conversa que originou a lista.

**Estética**

- [x] 1. Grão de papel na cena 3D (2026-11-19). Feito no shader, não em CSS por cima do `<Canvas>` (daria uma caixa). Detalhes em "Grão, respiração e timer flutuante".
- [x] 2. Luz pela hora do dia (2026-11-16). Detalhes abaixo, em "Feito".
- [x] 3. Chuva no dia da perda (2026-11-16). Detalhes abaixo, em "Feito".
- [x] 4. Estação do ano (2026-11-16). Detalhes abaixo, em "Feito".
- [x] 5. Avatar botânico (2026-11-16). Detalhes abaixo, em "Feito".
- [x] 6. Som ambiente no foco (2026-11-16). Detalhes abaixo, em "Feito".

**Interação e features**

- [ ] 7. Intenção da sessão: "o que você vai fazer?" antes do foco; aparece no diário e na ficha da árvore.
- [ ] 8. Prancha da árvore adulta (ficha de herbário) e uma página "Herbário" com todas.
- [ ] 9. Selos / conquistas, apurados por view no banco (nada calculado no front).
- [x] 10. "Quem está focando agora": RPC `friends_focusing()`, avatar aceso na home, marca de "focaram juntos". Sem chat e sem pontos. (2026-12-01, em "Carinho ao vivo")
- [ ] 11. Carimbos fechados no mural, no lugar de chat livre.
- [ ] 12. Escolher onde plantar a próxima semente (o servidor valida a posição).
- [ ] 13. Rebobinar o jardim: ver a ilha em qualquer data passada, reconstruída das sessões.
- [x] 14. Timer flutuante com Document Picture-in-Picture (2026-11-19). Detalhes em "Grão, respiração e timer flutuante".
- [x] 15. Guia de respiração na pausa (2026-11-19), removido em 2026-11-27.

**Decidido não fazer**

- Modo escuro: briga com o tema de papel.
- Qualquer coisa que faça planta crescer sem foco (presente virar árvore, regar a própria ilha).
  (2026-12-01: regada de amigo faz a seca mais recente *rebrotar*, mas é só enfeite: o status
  continua `dead`, nada conta ponto, estatística nem crescimento. Ver "Carinho ao vivo".)
- Movimento na tela de foco.
- Ranking público com desconhecidos.

### Estética 2 a 6: concluída (2026-11-16)

Etapas, na ordem:

1. [x] Luz pela hora do dia (item 2) — 2026-11-16.
2. [x] Chuva no dia da perda (item 3) — 2026-11-16.
3. [x] Estação do ano (item 4) — 2026-11-16.
4. [x] Avatar botânico (item 5) — 2026-11-16.
5. [x] Som ambiente no foco (item 6) — 2026-11-16.

### Feito

**Luz pela hora do dia (item 2, 2026-11-16)**

- A luz do jardim segue o relógio de quem está olhando: de madrugada é luar azulado, às 5 h a
  primeira luz rasante e rosada, de manhã sol baixo e quente, ao meio-dia alto e claro (a luz
  que existia antes), às 18 h dourado com sombra comprida, às 19:30 crepúsculo arroxeado.
- `src/three/daylight.ts` (novo): função pura `daylightAt(hora, bioma)` com os momentos do dia
  em `KEYS` e interpolação entre eles. Devolve direção e altura do sol, cores (sol, céu, chão,
  contraluz), intensidades e `night` (0 de dia, 1 na noite fechada). Também `hourOf(date)`,
  `shadowReach(elevação, raio)` e `mixHex`. Testes em `daylight.test.ts` (15 casos): o sol nunca
  vem de dentro da ilha, a volta da meia-noite não pula, hora fora de 0–24 dá a volta, a noite
  nunca escurece a ponto de sumir com a ilha, a neve é mais fria que o campo.
- **Não é modo escuro**: o papel continua claro e a luz do céu nunca desce de 0.78, então a ilha
  continua legível de madrugada. É a cor e a altura do sol que mudam, não o tema.
- `SceneLights.tsx`: passou a receber `light` (a luz daquela hora). Sem ela, usa meio-dia — por
  isso o login e o viveiro continuam exatamente como eram. A caixa da sombra cresce quando o sol
  baixa (`shadowReach`), senão a sombra comprida sairia da caixa e não seria desenhada.
- `facetMaterial.ts`: o brilho de contorno (fresnel) era sempre quente (`#fff0cc`). Agora guarda
  a força com que foi criado (`userData.rimStrength`) e `setRimTint` troca só a cor; à noite ele
  vira luar (`#cfdcff`). Sem isso a cena noturna parecia só "escura", não noturna.
- `useSceneMaterials(yellow, motion, depth, night)`: ganhou o `night` e retinge os 4 materiais.
- `Particles.tsx`: `Fireflies`, vaga-lumes que só aparecem de noite. Vagam devagar em volta de um
  ponto e piscam pela escala (zero = sumiu), pra caber num `instancedMesh` só. Não aparecem no
  bioma neve nem com "reduzir movimento".
- `GardenScene.tsx`: lê a hora com `useNow` de 5 em 5 min (a mudança é lenta), calcula a luz e
  passa pra luz, pros materiais e pros vaga-lumes.
- Em desenvolvimento, `?hora=20` em qualquer jardim força a hora da luz, pra ver amanhecer, pôr
  do sol e noite sem esperar o dia passar. Em produção é sempre o relógio de verdade.
- Durante o trabalho apareceu um `-` solto no fim de
  `supabase/migrations/20261022120100_seguranca.sql`, que quebrava os 4 testes do banco
  ("syntax error at or near -"). Removido; `npm test` volta a passar inteiro (164 testes).

**Chuva no dia da perda (item 3, 2026-11-16)**

- No jardim em que uma árvore morreu hoje (desistiu, ou a sessão foi abandonada), chove na ilha
  até virar o dia no fuso da pessoa. É o mesmo princípio das folhas amarelas: o jardim mostra a
  história real, inclusive os dias ruins — sem apagar nada e sem castigar.
- Migration `20261116120000_chuva.sql`: a view `garden_stats` ganhou `last_failed_at`
  (`max(ended_at) filter (where status in ('failed','abandoned'))`), do mesmo jeito que já tinha
  `last_completed_at`. `create or replace view` só deixa acrescentar coluna no fim, e foi o que
  se fez; o `security_invoker = true` continua. Teste novo em `supabase/tests/estatisticas.test.ts`.
- `src/lib/database.types.ts`: `last_failed_at` no Row de `garden_stats`.
- `insights.ts`: `isRaining(lastFailedAt, fuso, agora)` — função pura, compara o dia da perda com
  o dia de hoje **no fuso da pessoa** (meia-noite em São Paulo não é meia-noite em UTC).
  4 testes novos em `insights.test.ts`.
- `daylight.ts`: `overcast(light, amount)` fecha o céu — sol cinza e fraco (45%), contraluz
  menos quente. A luz do céu (`hemisphere`) não muda: chuva não é noite, a ilha continua legível.
- `Particles.tsx`: `Rainfall`, fios d'água caindo depressa e tortos pro lado do mesmo vento das
  folhas; quem passa do chão volta lá pra cima. Um `instancedMesh` só, 120 fios.
- Na chuva, as folhas que caem dão lugar à chuva e os vaga-lumes não aparecem. No bioma neve já
  está nevando, então lá a perda aparece só no céu fechado.
- Passa pela cena como `raining`: `GardenLayout` e `GardensScreen` calculam (view + fuso do
  perfil), `FocusLauncher` e `GardenStage` repassam. O resumo pro leitor de tela também avisa.

**Estação do ano (item 4, 2026-11-16)**

- A cena muda com a estação: primavera com pétalas rosa e verde novo, verão com verde fechado e
  luz quente, outono com a copa alaranjada e muitas folhas caindo, inverno pálido e azulado com
  quase nada no ar.
- Hemisfério **sul** (o app é brasileiro): dezembro é verão, junho é inverno. As datas são as
  convencionais dos solstícios e equinócios. Quem usar de outro hemisfério vê a estação trocada —
  se um dia isso importar, o caminho é escolher a estação no jardim (coluna nova em `gardens`).
- `src/three/season.ts` (novo): `seasonOf(date)` e `seasonLook(season)`, com a cara de cada
  estação (tingimento da copa e da grama, cores e quantidade das folhas que caem, e o empurrão
  na luz). Função pura, 8 testes em `season.test.ts`.
- A copa é tingida **no shader**, não reconstruindo a árvore: `facetMaterial.ts` ganhou
  `uSeason` (cor) e `uSeasonMix` (quanto entra), aplicados só nas partes com folha (`vLeafy`,
  o mesmo atributo que o amarelado do jardim esquecido usa). Multiplica a cor em vez de
  substituir, então o claro-escuro de cada folha continua lá e a copa não vira um borrão.
  Vale pra todas as espécies de uma vez e não custa geometria nova — a árvore seca fica de fora,
  ela já saiu do ciclo.
- `daylight.ts`: `seasonalLight(light, warmth)` dá um empurrão de cor na luz (outono esquenta,
  inverno esfria), sem mexer na força dela. A ordem é hora → estação → chuva.
- `Particles.tsx`: `FallingLeaves` agora recebe `count` (outono 16, inverno 4).
- `useSceneMaterials` passou a receber um objeto (`{ yellow, motion, depth, night, season }`) em
  vez de 5 argumentos soltos, que já estava ilegível.
- No bioma neve é sempre inverno: aquela ilha é de neve o ano inteiro.
- Em desenvolvimento, `?estacao=outono` (primavera, verao, outono, inverno) força a estação.
  Dá pra juntar com `?hora=`, ex.: `/jardim/<id>?estacao=outono&hora=17`.

**Avatar botânico (item 5, 2026-11-16)**

- No lugar da pedrinha com a inicial, cada amigo vira um raminho desenhado a traço: haste
  curva, 2 a 5 folhas alternadas e, na ponta, um botão, um fruto ou um cachinho. Sempre o mesmo
  desenho pra mesma pessoa.
- A semente é o **id**, não o nome de usuário: o id não muda, o nome pode mudar, e seria estranho
  o raminho de alguém virar outro porque a pessoa se renomeou. Sem id, cai no nome.
- `src/features/friends/sprig.ts` (novo): `sprigOf(seed)` devolve os caminhos SVG (haste, folhas,
  ponta) e as cores. A folha é uma gota feita de duas curvas quadráticas; o ponto e a direção de
  encaixe saem da curva da haste (ponto e derivada da cúbica). 8 testes em `sprig.test.ts`,
  inclusive "a mesma pessoa tem sempre o mesmo raminho" e "o desenho cabe na caixa".
- A pedrinha ficou com um véu da cor da pessoa (`color-mix` com o papel), no lugar da cor cheia:
  dá pra diferenciar de longe sem brigar com o traço.
- Atenção de CSS: o preenchimento das folhas e da ponta vai no atributo `fill` de cada caminho
  (a cor é por pessoa), então o CSS **não** declara `fill` nessas classes — regra de CSS ganha de
  atributo de apresentação e apagaria a cor.
- Os três lugares que mostram avatar (`FriendsScreen`) passam `seed={...user_id}`.

**Som ambiente no foco (item 6, 2026-11-16)**

- Na ficha do foco, quatro cápsulas: Silêncio (padrão), Chuva, Vento e Folhas. Tudo gerado no
  Web Audio, sem arquivo de som: ruído filtrado já soa como chuva, e um filtro que abre e fecha
  devagar já soa como vento. Zero download e zero licença de áudio.
- **Desligado por padrão**: ninguém é surpreendido com som. A escolha fica neste navegador
  (`localStorage`), como o último jardim aberto.
- `src/lib/audio.ts` (novo): um `AudioContext` só pro app, com `primeAudio()` (roda no clique de
  "Começar foco", que é o que libera áudio no navegador) e `audio()`. O `chime.ts` passou a usar
  ele em vez de ter o próprio — eram dois contextos pro mesmo app.
- `src/lib/ambience.ts` (novo): monta o caminho do som de cada tipo, entra e sai com fade (som
  que aparece de uma vez assusta), e guarda a preferência. O ruído é um trecho de 3 s em looping
  com o fim misturado ao começo, senão o emendar daria um clique. 6 testes.
- `src/features/focus/Ambience.tsx` (novo): as cápsulas. Começa e para junto com a fase de foco
  (montou, toca; desmontou, para). É um controle parado — não anima sozinho, como o resto da
  tela de foco.
- **Não dá pra conferir o som por aqui**: o que foi verificado é que as cápsulas aparecem,
  marcam, guardam a escolha e que ligar/desligar sem áudio liberado não quebra. Ouvir é com você.

**Chuva e folhas gravadas (2026-11-17)**

- [x] Chuva e folhas deixaram de ser ruído gerado: tocam as gravações de `public/sounds/`
  (`chuva.mp3`, ~5 min; `folhas.mp3`, ~17 s). Vento continua gerado no Web Audio.
- [x] Só um trecho toca, em looping até o foco acabar (qualquer duração): chuva usa 2 min a partir
  da metade do arquivo; folhas, ~15 s a partir do 2º segundo. O fim e o começo dos arquivos ficam
  de fora porque gravação costuma ter fade ali. O recorte é feito em memória, então o arquivo
  original fica intacto e dá pra trocar o trecho mexendo só em `CLIPS` (`src/lib/ambience.ts`).
- [x] A emenda do loop não dá clique nem "corte": `seamlessLoop` mistura o fim do trecho com o
  som que vinha logo antes do começo dele (mistura de potência constante), então o loop vai
  virando o começo aos poucos. A mistura é longa — 4 s na chuva, 2 s nas folhas (`blend` em
  `CLIPS`) — porque com 1 s ainda dava pra notar a troca. Função pura, 4 testes novos.
- [x] Download e recorte acontecem uma vez por aba (cache em `loops`); se o arquivo falhar, o foco
  segue em silêncio e tenta de novo no próximo. Se a pessoa trocar de som enquanto a gravação
  ainda carrega, o que chegar atrasado é ignorado.
- [x] Volume pela metade: o vento foi de 0.2 pra 0.1; as gravações tocam a 0.5 do volume
  original. O sininho do fim não mudou.
- Os arquivos chegaram como `rain.mp3.mp3` e `leaves.mp3.mp3`; foram renomeados e movidos pra
  `public/sounds/`. A chuva tem 7,5 MB e só é baixada quando alguém escolhe "Chuva".

**Ajuste depois de olhar as fotos (2026-11-16)**

Primeira versão de luz e estação ficou fraca demais nas fotos. O que mudou:

- A noite estava clara demais (parecia dia nublado). A luz do céu à noite caiu de 0.78 pra 0.52
  e o "luar" ficou mais azul. Continua legível no papel — não é modo escuro —, mas agora é noite.
- O tingimento da estação multiplicava a cor da folha, e multiplicar verde por laranja continua
  verde. Agora a folha é repintada pelo **brilho** dela vezes a cor da estação: o claro-escuro de
  cada folha continua, mas a cor troca de verdade. Os números de `tint` são "a cor que uma folha
  de brilho médio vira", já divididos pelo brilho — por isso passam de 1.
- Os vaga-lumes cresceram um pouco (0.025 → 0.034) e clarearam: do tamanho antigo não se viam.
- As folhas do raminho do avatar eram pequenas demais pra um avatar de 42 px.
- Fica em aberto: o chão da ilha não muda com a estação (só as árvores, o capim e as folhas no
  ar). No outono o verde do chão contra as copas douradas chama atenção. Mudar isso é mexer no
  `islandGeometry` (as cores são de vértice, não de material), então ficou pra depois.

**Ferramenta: conferência visual (`e2e/visual.mjs`)**

- `node e2e/visual.mjs` sobe o Supabase local + o app no Chrome, monta um jardim de mentira e
  fotografa a ilha nas quatro horas do dia, nas quatro estações, nos dois biomas, com e sem
  chuva, mais a tela de foco e uma folha com vários avatares. As fotos vão pra
  `e2e/output/visual/`.
- Não é teste (não passa nem falha): é pra olhar antes de dizer que uma mudança de estética está
  pronta. Foi assim que os ajustes acima apareceram.

**Cervinho: pulo mais natural e quatro números (2026-11-16)**

O cervinho aparecia toda vez que o jardim abria, sempre com a mesma cena. Duas mudanças:

*Pulo mais natural* (`fawnMotion.ts`)

- Antes todo pulo era igual: mesma duração (0,5 s), mesma tabela de poses, só a altura alternando
  um tiquinho. `hopShapes(hops, seed)` passou a sortear duração, altura e tombo de cada pulo; o
  último é mais baixo e mais longo, porque ele está chegando, não arrancando.
- O corpo agora **tomba pro lado** no ar (`roll` novo na pose, aplicado em `body.rotation.z`),
  alternando de lado a cada pulo. Sem isso ele pulava como brinquedo de corda.
- **Absorção no pouso**: o corpo afunda um pouco e volta, o pescoço dá um tranco e as orelhas
  batem pra baixo. Isso acontece no fim de um pulo e continua no começo do seguinte, então usa
  um `cycleBump` (bump que dá a volta no ciclo) — com o bump normal a emenda entre dois pulos
  dava um salto visível, e o teste "os pulos emendam sem tranco" pegou isso.
- Como as durações agora variam, a entrada inteira dura `enterSeconds(hops, seed)`, não
  `hops * HOP_SECONDS`.

*Quatro números* (`FawnAct`)

- Entre chegar e se assustar ele faz alguma coisa, e o jardim **nunca mostra o mesmo número
  duas vezes seguidas** (`nextShow()` guarda o último numa variável do módulo):
  - `chegada`: o de antes — chega, para e olha (olhar mais longo, 2,9 s);
  - `pastando`: dobra as patas da frente, abaixa até a grama, belisca duas vezes e levanta;
  - `sacudida`: sacode o corpo do pescoço ao rabo, orelhas batendo (rápido, como bicho faz);
  - `pulinho`: dois pulos curtos no lugar, de pernas duras — o "pronk" de filhote.
- Quem faz mais, olha menos: cada número diz quanto dura e quanto de olhar vem depois, pra cena
  inteira continuar em 6 a 8 s.
- O fim é o mesmo pra todos (susto → corre pra trás do tronco e some): é o truque que faz o
  sumiço funcionar de qualquer ângulo, então não se mexe nele.
- `lookPose(t, from)` e `startlePose(u, from)` passaram a receber a pose anterior, pra cada
  número emendar no olhar sem a cabeça dar um pulo (tem teste pra isso).
- `FawnPlan` ganhou `show` (o número + a semente dos pulos). `planFawn(..., show = nextShow())`.
- Em desenvolvimento, `?cervo=pastando` (chegada, pastando, sacudida, pulinho) força o número.
- Testes: 31 em `fawnMotion.test.ts` (eram 18). Os novos cobrem a variação dos pulos, a emenda
  entre pulos, o tombo no ar, as fases de cada número, a emenda número→olhar, nenhum casco
  afundando no chão em número nenhum e o sorteio que não repete.
- `e2e/visual.mjs` ganhou a folha `cervinho.png`: congela o relógio do cervinho (pelo
  `window.__sproutFawn` de desenvolvimento) e fotografa os quatro números em sete instantes.
- **O que não dá pra conferir em foto**: se o movimento *flui* bem é coisa de ver rodando. As
  fotos mostram que as poses estão certas (pastando de cabeça baixa, pulinho no ar, nada
  atravessando o chão); o resto é olhar com `?cervo=`.

**Cervinho: pulo, pescoço e sacudida de bicho de verdade (2026-11-17)**

Três defeitos que apareciam rodando: o pulo era duro (parecia que ele só dobrava a perna e
subia), ao abaixar o pescoço a textura bugava e o pescoço se soltava do corpo, e na sacudida o
cervinho inteiro balançava de um lado pro outro, saindo do chão.

- [x] Pulo (`fawnMotion.ts`) — 2026-11-17.
  - Causa: `settle` punha o corpo na altura "casco mais baixo + lift", então os quatro cascos
    saíam do chão juntos e a pata de trás nunca empurrava. E `keys()` usava smoothstep em cada
    quadro-chave: a velocidade zerava em toda pose (cara de stop-motion).
  - `FawnPose.grounded` virou `contact: [frente, trás]`. Com um par só apoiado, esse par fica
    plantado e o corpo gira em volta dele. Agora a pata de trás estica no chão e empurra o corpo,
    e ele pousa com as da frente primeiro, passando por cima delas (o "bound" de cervo).
  - `curve()` (Catmull-Rom) no lugar de `keys()`: a curva passa pelos quadros-chave sem frear.
  - `airborne()`: no voo o corpo segue uma curva que nasce com a velocidade do empurrão e
    chega no pouso freando. A parábola pura dava um quique na decolagem, porque a perna de trás
    perde alcance quando gira pra trás.
  - O número começa do agachado do último pouso (antes pulava 3 cm de uma vez).
- [x] Pescoço (`fawnGeometry.ts`, `Fawn.tsx`, `RIG.neck`) — 2026-11-17.
  - Causa: o pescoço era um tubo aberto girando até 1,46 rad em volta de um ponto na beira do
    peito. A base saía de dentro do tronco com a boca virada pra cima (aparecia o lado de dentro),
    e a ponta furava a cabeça.
  - Agora são dois gomos (`neckBase`, `neckTop`), cada um uma cápsula com meia esfera centrada
    na junta: girar só gira a esfera em volta do próprio centro, então nunca abre buraco. A
    base dobra 60% (pescoço de bicho dobra mais perto do ombro). A canela ganhou uma bolinha
    na junta pelo mesmo motivo.
  - Pastando: abre as patas da frente pros lados (`LegPose.out`, girando no quadril), o corpo
    desce na frente e o focinho chega na grama. Mastiga mexendo a cabeça (`sway`, novo),
    uma orelha vira pra trás escutando.
- [x] Sacudida (`fawnMotion.ts`) — 2026-11-17.
  - Causa: o `roll` girava o tronco com as pernas penduradas, e o `settle` nem sabia que o
    roll existia: os cascos varriam o chão pros lados e saíam dele.
  - `footY` agora faz a conta 3D (roll e abertura da perna). Na sacudida, as pernas giram o
    contrário do tronco e os cascos ficam plantados. A sacudida nasce na cabeça, passa pro
    tronco e termina no rabo (6 Hz, como cachorro), com as orelhas chicoteando atrasadas.
- Testes: 38 em `fawnMotion.test.ts`. Os novos pegam os três bugs (pata de trás plantada no
  empurrão, frente pousando primeiro, altura do corpo sem tranco, perna sem frear no
  quadro-chave, cascos plantados na sacudida, sacudida da cabeça pro rabo, emenda pulo→número).

### Notebook: ilha inteira, borda esfumada nos quatro lados e tamanhos pela altura da tela (2026-11-18)

Pedido: em notebook a ilha aparecia cortada e tudo parecia "com zoom". Medido com prints em
1366×657, 1536×730, 1280×600 e 1093×520 (este último é um note 1366×768 com a escala do Windows
em 125%). Causas: a câmera só enquadrava a ilha pela largura (nunca pela altura), a moldura só
esfumava em cima e embaixo (dos lados era corte seco), e os tamanhos (títulos, pedrinhas, palco)
eram fixos em pixel, pensados pra tela alta: em 1093×520 o "Começar foco" saía da tela.

- [x] 1. Borda esfumada nos quatro lados da moldura da ilha (início, jardim, visita) — 2026-11-18.
  - `tokens.css`: tokens `--scene-fade-y` (o esfumado de cima e de baixo que já existia) e
    `--scene-fade-x` (novo, 9% de cada lado). As molduras (`GardenLayout`, `FocusLauncher`,
    `FriendGarden`) usam os dois cruzados com `mask-composite: intersect`: só fica visível o
    que está dentro das duas faixas, então os cantos também somem. Acabou o corte seco dos lados.
- [x] 2. Câmera enquadra a ilha pela largura e pela altura, dentro da área sem esfumado — 2026-11-18.
  - `src/three/framing.ts` (novo, função pura): projeta na tela a beirada da grama, o lábio de
    terra e o alto das copas, e acha por busca binária a menor distância em que tudo fica fora
    do esfumado. Antes a distância saía só da largura; numa moldura larga e baixa as copas
    passavam do topo e ilhas grandes encostavam nas laterais. Testes em `framing.test.ts`.
  - O alvo da câmera também desce ou sobe até a ilha ficar no meio da faixa permitida: antes
    sobrava céu vazio em cima, e numa moldura baixa a ilha ficava pequena.
  - `GardenScene.tsx`: `defaultCamera` usa `frameCamera`; o `maxDistance` dos controles
    acompanha a distância calculada (o número fixo antigo puxaria a câmera de volta pra perto).
- [x] 3. Tamanhos pela altura da tela em notebook (títulos, palco, pedrinhas, cabeçalho) — 2026-11-18.
  - `global.css`: `h1` e `h2` usam `min(largura, altura)` da tela no `clamp`. Em tela alta
    nada muda; em tela baixa encolhem junto com a altura.
  - `Layout.module.css`: com altura até 760 px, cabeçalho de 56 px (era 72) e marca/links menores.
  - `FocusLauncher.module.css` (principal): título, o quanto ele morde a ilha, palco (mínimo
    250 px) e as pedrinhas de hoje e da sequência acompanham a altura. As pedrinhas foram um
    pouco pra fora (-7%), porque a ilha agora usa a largura toda.
  - `GardenOverview.module.css` e `GardenLayout.module.css` (jardim): espaço entre os blocos,
    respiro do painel e o cacho de pedrinhas acompanham a altura.
  - `FriendGarden.module.css` (visita): palco com mínimo de 240 px (era 300).
  - Resultado em 1093×520: o "Começar foco" da principal volta a caber na tela.
- [x] 4. Conferir com prints nos tamanhos de notebook, no celular e em tela grande — 2026-11-18.
  - Cenários `note` e `noteMede` em `e2e/output/_scenarios.mjs` (ferramenta local). O
    `noteMede` projeta a borda da ilha e diz quanto da moldura ela ocupa. Ilha grande (39
    árvores): antes ia de 1–6% a 94–99% da largura na página do jardim (encostando nas bordas);
    agora fica entre 8% e 92%, fora do esfumado, em 1093×520, 1366×657, 1920×970 e 390×844.

### Foto de perfil (2026-11-18)

Pedido: cada pessoa escolhe a foto que quiser; aparece em todo lugar onde já existe avatar.
Decidido: bucket **público** no Supabase Storage (o nome do arquivo é aleatório, então não dá
pra adivinhar o link), **corte com telinha** (arrastar e dar zoom antes de salvar), e quem não
tem foto continua com o raminho. A foto é reduzida no navegador (256 px, WebP) antes de subir,
e redesenhar no canvas apaga os dados escondidos da foto (EXIF, inclusive a localização GPS).

- [x] 1. Migration: bucket `avatars`, regras de quem grava, coluna `profiles.avatar_path`, amigos e ranking devolvendo a foto — 2026-11-18.
  - `supabase/migrations/20261118120000_foto_de_perfil.sql`: bucket público `avatars` (até 300 KB,
    só WebP, JPEG e PNG). Regras em `storage.objects`: enviar, ver e apagar só dentro da pasta
    com o próprio id. Coluna `avatar_path` com uma regra (`check`) que exige o caminho na pasta
    do dono: sem ela, dava pra apontar a foto pro arquivo de outra pessoa. `list_friends` e
    `friend_ranking` recriadas devolvendo `avatar_path`.
  - `supabase/tests/foto.test.ts` (7 testes): pasta alheia recusada, ninguém apaga a foto do
    outro, visitante não envia, caminho de outra pessoa ou link qualquer recusado, amigos e
    ranking devolvem a foto.
- [x] 2. Supabase local: esquema `storage` no stub e imitação da API de arquivos — 2026-11-18.
  - `supabase/tests/supabase-stub.sql`: `storage.buckets`, `storage.objects` (com RLS ligada) e
    `storage.foldername`, iguais aos do Supabase, pra a migration rodar fora dele.
  - `scripts/local-supabase.mjs`: rotas `/storage/v1/object` (enviar, apagar, ler público). O
    registro do arquivo entra em `storage.objects` como o usuário da requisição, então as regras
    valem de verdade; o conteúdo fica em `local_meta.files`. O corpo das requisições passou a ser
    lido como bytes (a foto não é JSON).
- [x] 3. Conta do corte (função pura, testada) e a telinha de arrastar e dar zoom — 2026-11-18.
  - `src/features/account/avatarCrop.ts`: com zoom 1 a foto cobre a janela pelo lado menor; o
    arraste é preso pra nunca sobrar canto vazio; o zoom é em volta do cursor (ou do meio dos
    dois dedos); `sourceRect` devolve o quadrado da foto original que está dentro da janela.
    8 testes em `avatarCrop.test.ts`.
  - `AvatarCropper.tsx`: a janela tem o formato da pedrinha do avatar (o papel cobre o resto).
    Arrastar com mouse ou dedo, zoom pela roda, pela barrinha ou com pinça; setas e +/- no
    teclado. Ao salvar, redesenha o pedaço num canvas de 256 px (reduzindo pela metade várias
    vezes, pra não serrilhar) e gera WebP (JPEG se o navegador não souber WebP). Redesenhar
    apaga o EXIF da foto, inclusive a localização GPS.
- [x] 4. Ficha: trocar foto, enviar, apagar a antiga, voltar pro raminho — 2026-11-18.
  - `AvatarPicker.tsx` (seção "Foto" da Ficha) e `setAvatar` / `clearAvatar` / `avatarUrl`
    no `api.ts`. O arquivo novo tem nome aleatório (`<id>/<uuid>.webp`), é enviado como bytes
    crus, o perfil passa a apontar pra ele e só então o antigo é apagado.
- [x] 5. `Avatar` mostra a foto em todos os lugares onde aparece — 2026-11-18.
  - `Avatar.tsx` ganhou `photo`: com foto, a imagem preenche a pedrinha; sem foto, ou se ela não
    carregar, o raminho. `FriendsScreen` passa a foto no ranking, nos pedidos e nos amigos.
- [x] 6. Conferir com prints no app local; tipos, lint, testes e build — 2026-11-18.
  - Cenário `foto` em `e2e/output/_scenarios.mjs`: escolhe uma imagem, arrasta, dá zoom pela
    roda, salva (WebP de ~7,6 KB, 256×256), vê a foto no ranking, troca de novo (a antiga é
    apagada do Storage) e volta pro raminho (nenhum arquivo sobra).
  - Bug achado e corrigido: em desenvolvimento o React desfaz e refaz o efeito que abre a foto;
    a imagem da rodada desfeita falhava (link já revogado) e fechava a telinha com "não deu pra
    abrir". Agora o erro de uma rodada desfeita é ignorado.
  - **Pra produção**: a migration precisa rodar no Supabase da nuvem (`supabase db push` ou
    colar o SQL no editor) antes do deploy do front; sem a coluna `avatar_path`, a Ficha e o
    ranking quebram.

### Ficha: cabeçalho com foto e nome que cabe inteiro (2026-11-18)

Pedido: a Ficha estava "meio zoada" e nome comprido aparecia cortado. Causa: o @ tinha tamanho
fixo (até 72 px) com `overflow-wrap: anywhere`, então "@nandinhaaamordoedu.flor" quebrava no
meio da palavra ("nandinhaaamordoe / du.flor"). A foto era uma seção solta, separada do nome.

- [x] 1. Cabeçalho da ficha: foto à esquerda, @ ao lado, data e e-mail embaixo — 2026-11-18.
  - `AvatarPicker.tsx`: a pedrinha com a foto é o próprio botão de trocar (um "+" verde no
    canto); "voltar pro raminho" embaixo, só quando tem foto. A seção "Foto" saiu.
  - `AccountScreen.tsx`: data e e-mail foram pro cabeçalho, ao lado da foto.
- [x] 2. Nome que cabe inteiro — 2026-11-18.
  - `AccountScreen.module.css`: a coluna do nome é um container (`container-type: inline-size`)
    e o tamanho do @ é `largura ÷ (letras × 0,52)`, entre 24 e 64 px (`--chars` vem do
    componente). Se nem no mínimo couber, `breakable()` põe `<wbr>` depois de `.` e `_`: quebra
    ali, nunca no meio de uma palavra.
  - No celular a foto fica em cima e o nome usa a largura toda. Cuidado registrado no CSS: uma
    coluna com `container-type` que encolhe até o conteúdo fica sem largura, e o nome caía pro
    mínimo.
  - Conferido (cenário `ficha`): nome de 24 caracteres numa linha só em 1366×657, 1093×520 e
    390×844; "@edu" em 64 px.

### Grão, respiração e timer flutuante (2026-11-19)

Itens 1, 15 e 14 das melhorias. Só front: nada no banco, nenhuma regra muda. Os que mexem no
banco (7 intenção, 8 herbário, 9 selos...) ficam pra depois de o plano deles ser aprovado.

- [x] 1. Grão de papel na cena 3D (item 1) — 2026-11-19.
  - `src/three/facetMaterial.ts`: o grão entra no fim do shader facetado (ilha, grama, árvores,
    cervinho, árvore velha, login), multiplicando a cor final por um ruído de 3 camadas
    calculado pela posição **na tela** (`gl_FragCoord`), em pixel de CSS (`uGrainScale` =
    1 ÷ densidade da tela). A ilha gira e o grão fica parado, como tinta numa folha.
  - Mesma força e mesmo tom do `--grain` do fundo (`GRAIN = 0.09`, tinta marrom ÷ papel): sobre
    o papel a conta dá exatamente o `--grain`, então a terra que se dissolve no papel embaixo da
    ilha agora tem a mesma textura do papel em volta.
  - Por que não CSS por cima do `<Canvas>` (como estava escrito no item): o grão em
    `mix-blend-mode` cobriria a moldura inteira, e o papel em volta da ilha ficaria com grão
    dobrado num retângulo — uma caixa. No shader, só o que é desenhado ganha grão.
  - Conferido com `e2e/visual.mjs` e recorte ampliado 4× antes/depois: as faces lisas passaram
    a ter a textura do papel. Partículas (folhas, neve, chuva) ficam sem grão: são pequenas e
    usam outro material.
- [x] 2. Guia de respiração na pausa (item 15) — 2026-11-19.
  - Removido em 2026-11-27. A pausa agora mostra o resultado da sessão, o relógio e o botão "Pular pausa". Os detalhes abaixo registram a implementação anterior.
  - Na pausa, ao lado do "Pular pausa", um "Respirar". Tocou, um halo verde dentro do anel
    cresce por 4 s (legenda "puxe o ar") e encolhe por 6 s ("solte devagar"), até tocar em
    "Parar" ou a pausa acabar. Soltar mais devagar do que puxar é o que acalma; sem prender o
    ar, que dá aflição em muita gente.
  - **Só começa no toque**: a pausa fica na tela de foco, e lá nada se mexe sozinho. Com
    "reduzir movimento", o halo não muda de tamanho, só clareia e escurece.
  - `src/features/focus/breathing.ts` (novo, função pura): `breathAt(ms)` diz se é puxar ou
    soltar e quanto falta pra trocar. 6 testes em `breathing.test.ts`.
  - `useBreath.ts` (novo): agenda cada troca pelo que falta, medido no `performance.now()`;
    timeout atrasado não acumula atraso.
  - `BreakPanel.tsx` (novo): a ficha da pausa saiu do `FocusScreen` porque agora tem estado
    (respirando ou não). `TimerLabel` aceita `children`, desenhado atrás do tempo.
  - CSS (`FocusScreen.module.css`): o halo cresce por `transition` com as durações passadas
    pelo componente (`--breath-in`, `--breath-out`), vindas das mesmas constantes da legenda —
    o desenho e o texto não têm como desencontrar.
  - Conferido com `e2e/output/_pausa.mjs` (ferramenta local): halo de 0.5 a 1 e volta, legenda
    trocando, "Parar" volta ao repouso; com "reduzir movimento" o tamanho fica fixo; no celular
    (390×844) os dois botões cabem na mesma linha.
- [x] 3. Timer flutuante com Document Picture-in-Picture (item 14) — 2026-11-19.
  - No foco, embaixo dos sons, "Relógio flutuante": abre uma janelinha (240×240, a pessoa pode
    mudar) que fica por cima do VS Code, do PDF ou da aula, com o anel e o tempo. Combina com o
    "modo livre": dá pra focar em outro app sem perder o tempo de vista.
  - Só Chrome e Edge no computador têm a API; nos outros navegadores (e no celular) o botão
    não aparece. Precisa de clique (o navegador não abre sozinho).
  - Vive enquanto a tela de foco estiver aberta: na revisão mostra "Acabou o foco — volte pro
    Sprout pra responder", na pausa mostra o tempo da pausa. Fecha no botão, no X da janela ou
    sozinha quando a pessoa sai da tela de foco.
  - `src/lib/pictureInPicture.ts` (novo): abre a janela e copia pra ela as folhas de estilo do
    app (tokens, fontes, CSS dos componentes) — ela nasce em branco.
  - `useFloatingWindow.ts` (novo): guarda a janela aberta; a limpeza do efeito é quem fecha,
    então sair da tela fecha junto.
  - `FloatingTimer.tsx` + `.module.css` (novos): o conteúdo, desenhado pelo React do app com
    `createPortal` no `body` da janelinha, lendo o `focusStore`. Tamanhos em `vmin` (acompanham
    a janela). O anel **não usa `motion`**: ele anima pelo requestAnimationFrame da aba
    principal, que para com a aba escondida — justamente quando a janelinha importa. Usa
    `transition` de CSS, que roda na própria janelinha.
  - O tempo continua certo com a aba escondida porque o relógio do foco já batia num Web
    Worker (`backgroundClock.ts`).
  - `vite-env.d.ts`: tipos da API (`documentPictureInPicture`), que o TypeScript ainda não tem.
  - Conferido com `e2e/output/_flutuante.mjs` (ferramenta local, Chrome de verdade): abre num
    clique, estilos e fontes (Plex Mono, Newsreader) carregam lá dentro, o tempo anda com a aba
    do Sprout escondida (24:59 → 24:56), fecha pelo botão, avisa na revisão, mostra a pausa e
    fecha ao sair da tela de foco.

### Carinho ao vivo (2026-12-01)

Interações entre amigos mais vivas e pessoais. Migration nova:
`supabase/migrations/20261201120000_carinho_ao_vivo.sql` (testes em `supabase/tests/carinho.test.ts`).
Precisa rodar no Supabase de verdade (`supabase db push` ou colar no SQL Editor).

- [x] 1. Bug dos corações (2026-12-01). `HeartTap.tsx`: o `flush` zerava a fila antes de mandar
  e, se um envio falhava, o resto sumia calado e o contador dizia que tinha ido. Agora o
  contador desconta o que não chegou e o aviso diz quantos se perderam.
- [x] 2. Tremidinha no celular (2026-12-01). `HeartTap.tsx`: `navigator.vibrate` curto a cada
  envio (mais firme quando o segurar manda muitos), espaçado. Só Android; o Safari não tem.
- [x] 3. Presentes ao vivo (2026-12-01). `gifts` entra na publicação `supabase_realtime` (a RLS
  continua valendo). `useLiveGifts.ts` (novo) escuta os inserts com `to_id` = você e junta os
  lotes de corações; `useReceivedGifts.ts` toca na ilha só os novos, põe no bilhete e avisa.
  Realtime do plano grátis: 200 conexões simultâneas e 2 milhões de mensagens por mês.
- [x] ~~4. Corações trocados (2026-12-01).~~ Tirado em 2026-12-02: "mandados × recebidos"
  parecia placar, e carinho não é competição. `hearts_between` apagado na migration
  `20261202120000_regar_sem_placar.sql`; a linha saiu do `HeartTap`.
- [x] 5. Bilhete na flor (2026-12-01). `flowers.note` (até 80 letras); `plant_flower` ganha
  `p_note` (em branco vira sem bilhete); `garden_flowers` só devolve o bilhete pra quem plantou
  e pro dono do jardim. Na visita: escolhe a cor, escreve, "Plantar". Na ilha, flor com
  bilhete tem uma plaquinha de papel no caule; tocar mostra o recado (`FriendFlowers.tsx`).
- [x] 6. Regar escolhe o jardim e cuida dele (2026-12-01). RPC `water_garden(jardim)` (mesmo
  limite: 1 por amigo por dia), `gifts.garden_id`, `plants.revived_at/revived_by`.
  - O amarelado conta 3 dias da última sessão OU da última regada (`garden_stats.last_watered_at`,
    `isNeglected(..., lastWateredAt)`). Na visita a ilha do amigo agora amarela igual à dele
    (`friend_garden_care`), e o "Regar" avisa "tá amarelando" / "tem planta seca".
  - A seca mais recente do jardim rebrota: um broto verde (a muda do login) nasce do lado do
    tronco seco, com uma chuvinha de folhas (`Resprouts` em `Plant.tsx`). Enfeite: a seca
    continua `dead` pra tudo que conta.
  - O verde volta devagar (`useSceneMaterials`: o `uYellow` vai atrás do alvo), na hora em que a
    água chega no chão (`WATER_LANDS_MS`, em `giftTiming.ts`, sem three.js).
- [x] 7. Regada nova (2026-12-01). `wateringHand.ts` (novo): luva de jardinagem fechada na
  alça (punho na cor do jardim), manga subindo até uma nuvem. `GiftEffects.tsx`: a mão desce do
  céu à esquerda de quem olha, inclina no pulso, rega andando um pouco e sobe. Água com física
  de verdade: sai do chuveirinho na direção do bico com um leque, gravidade e arrasto, para no
  chão da ilha (`heightAt`), respinga e deixa a terra molhada (mancha que cresce e seca).
  Gota que passa da borda cai no vazio. Conferido no Chrome (desktop e 390×844).
- [x] 8. Focar juntos (2026-12-01). RPC `friends_focusing()` (heartbeat de até 90 s). Na home,
  `FocusingNow`: "@fulano tá focando em X · até 15:40 · Focar junto"; na visita, a mesma linha;
  na tela de foco, "focando junto com @fulano" parado (lá nada se mexe). No mural, `friend_feed`
  ganha `together`: por dia e por amigo, sessões concluídas que se cruzam 10 min ou mais. Não
  se aplaude e não dá ponto.

- [x] 9. Ajuste do regar (2026-12-02). Na troca de versão, quem regou com o app antigo aberto
  (pelo `send_gift`) gastou a regada do dia sem jardim: não rebrotou, não tirou o amarelado e
  ainda bloqueou o regar novo. Migration `20261202120000_regar_sem_placar.sql`:
  - `send_gift` não aceita mais `'water'`: regar é só pelo `water_garden`;
  - regada sem jardim não conta no limite do dia (nem no "Regado hoje": `lastGiftTo` em `api.ts`);
  - `notify pgrst, 'reload schema'`: o app enxerga as funções novas na hora.
  - As duas migrations (`carinho_ao_vivo` e esta) agora podem rodar de novo sem erro (`if not
    exists`, `create or replace`), com teste que roda as duas outra vez.

### Vegetação e realismo (2026-12-02)

Mais realismo no chão e nas plantas sem perder o desempenho nem o visual de papel facetado.
Regra: tudo instanciado ou dentro da geometria da ilha; nada de luz nova nem pós-processamento.
Medido antes e depois (triângulos, chamadas à GPU, FPS no Chrome por software, só pra comparar).

Antes: campo e cerrado 14.474 triângulos e 21 chamadas; neve 21.610 e 24.

- [x] 1. Gramado denso (2026-12-02). `meadow.ts` (novo): touceiras de lâminas de alturas e
  inclinações diferentes (as altas curvadas, com 2 triângulos cada), nascendo em manchas de
  ruído (`noise.ts`, novo, com testes): fechado num lugar, ralo no outro. Capim alto na beirada,
  em volta das pedras (`buildIsland` agora devolve `rocks`) e perto das árvores grandes; nunca
  perto de muda/semente (não pode tapar a planta da vez). Cor por tufo (`instanceColor`): manchas
  secas, úmidas e mais escuro na sombra das copas (`useCanopies` no `GardenScene`). Cerrado:
  capim-dourado alto com as cabecinhas de semente. Neve continua como estava.
  - Grama passou a usar a versão Lambert do material facetado (sem especular): capim não brilha
    e o pixel sai mais barato, o que importa com milhares de lâminas na tela.
  - `quality.ts` (novo): aparelho com até 4 núcleos ou 4 GB fica com 60% da grama.
- [x] 2. Chão com manchas (2026-12-02). `islandGeometry.ts`: a cor de cada vértice do topo vem de
  manchas suaves (verde mais fechado/mais claro), partes secas (no cerrado, terra avermelhada) e
  sombra úmida embaixo das copas. O sorteio antigo continua sendo feito na mesma ordem: as ilhas
  de quem já tem jardim mantêm as mesmas pedras e o mesmo relevo.
- [x] 3. Flores do campo e folhagem baixa (2026-12-02). `flora.ts` (novo): canteirinhos de 5 a 10
  flores de um tipo só (na cor do jardim, margarida branca, botão-de-ouro), em vez de flores
  soltas por igual; no campo, trevo nas partes úmidas (as mesmas manchas da grama) e 2 ou 3
  samambaias na sombra de cada árvore grande. Tudo instanciado, longe das plantas da pessoa.
- [x] 4. Contraluz e rajadas (2026-12-02). `facetMaterial.ts`:
  - contraluz: com o sol atrás, folha e grama acendem verde-amareladas (luz atravessando folha
    fina). Só onde é "leafy", com força por material (`translucency`: árvores 0.22, grama
    0.18); o sol vem da luz da hora (`setSun`, chamado no `useSceneMaterials`).
  - rajadas: uma onda larga e lenta atravessa a ilha na direção do vento; onde ela passa, o
    balanço aumenta e tudo deita um pouco pro mesmo lado (a direção do vento é desfeita pela
    rotação de cada tufo/árvore, senão cada um deitaria pra um lado).
- [x] 5. Beirada e raízes (2026-12-02). Franja de capim caindo pela borda (`fringeGeometry` e
  `planFringe` em `meadow.ts`, com o material da grama, então amarela junto) e raízes tortas
  penduradas embaixo da ilha (`islandGeometry.ts`, sorteio próprio, faces viradas pra fora),
  sumindo no papel com a terra.
- [x] 6. Desempenho (2026-12-02). Monitor de desempenho da cena (`PerformanceMonitor` do drei no
  `GardenScene`): se o aparelho não segura ~45 quadros por segundo, a grama, o trevo, a
  samambaia e a franja rareiam um passo (até 20%), sem refazer nada: os tufos estão em ordem
  sorteada e a cena só desenha os primeiros (`InstancedMesh.count`). Sobrando fôlego, volta.
  Só liga com a cena rodando direto (no "reduzir movimento" ela desenha de vez em quando).

### Regar mais humano (2026-12-02)

Pedido: a seca deve ser substituída pelo broto, e a mão entortando pra regar ficou "uncanny".

- [x] 1. Broto no lugar da seca (2026-12-02). `Plant.tsx`: seca com `revived_at` sai do
  `PlantField` e o broto (`Resprouts`) nasce na posição dela, com a chuvinha de folhas
  disfarçando a troca. No banco continua `dead` (estatística e "desistir mata" iguais).
- [x] 2. Pesquisa (2026-12-02). Princípios usados: arcos; quebra sucessiva das juntas (ombro
  começa, cotovelo segue, mão por último); aceleração e desaceleração; antecipação; continuidade
  (nada para de repente: o peso assenta); IK de 2 ossos com "pole vector" pro cotovelo dobrar
  sempre pro mesmo lado; despejar com o antebraço controlando altura e inclinação e o pulso só
  no ajuste fino.
- [x] 3. Braço novo (2026-12-02).
  - `armRig.ts` (novo, com testes): esqueleto em proporção de gente (antebraço ~27 cm, braço
    ~30 cm, aumentados 1,6× junto com a mão pra não parecer braço de criança perto do regador),
    IK de 2 ossos, molas com passos pequenos e a linha do tempo dos alvos (descida com
    desaceleração, antecipação, giro do antebraço, tremor bem leve, subida que sai devagar).
  - `wateringHand.ts`: mão sem luva em medidas reais (palma 8,5 × 10 cm, dedos de 1,8 cm) fechada
    na alça por cima, como num guidão; antebraço e braço facetados com a barriga do músculo no
    lugar certo; cotovelo que não salta (bolinha saltada parecia boneco de madeira); nuvem.
    Sem manga nem luva.
  - `GiftEffects.tsx`: ombro escondido na nuvem, cotovelo pela IK, o antebraço gira no próprio
    eixo pra inclinar (a mão acompanha o antebraço só 45%; o resto o pulso absorve); o braço vem
    do lado de trás (longe da câmera), espelhado quando precisa. A água sai só quando o regador
    está inclinado de verdade (pela mola, não pelo relógio).
  - `giftTiming.ts`: fases novas (chega 1,7 s, inclina 0,7, despeja 2,6, desinclina 0,7, sobe 1,6).
- [x] 4. Conferido quadro a quadro (2026-12-02), com relógio falso a 30 quadros por segundo, de
  três ângulos (perfil, de trás e três-quartos): proporção, pegada, cotovelo, giro, assentar e
  balançar no fim.

### Início refinado (2026-12-03)

Pedido: refinar hierarquia, legibilidade e acabamento da tela Início (`/`) sem mudar a
identidade "Caderno solto". Nada de feature nova, nada de regra nova no banco, tela de foco
intocada. Problemas vistos num print real (1627×815, abertura do cervinho): linha do título
ilegível em cima da copa escura e halo virando mancha; "2 de 10" duas vezes na dobra com
sentidos diferentes; no close-up o esfumado de 9% vira foto retangular de borda seca; "60 min"
solto ao lado do botão (e o grudado do celular dizendo outra coisa); bolinhas da semana com
tracejado de 1px; chips girando até 5°.

Prints em `e2e/output/inicio/` (ferramenta local `e2e/output/_inicio.mjs`, pasta ignorada pelo
git), nos tamanhos 390×844, 1093×520, 1366×657, 1627×815 e 1920×970.

- [x] 1. Prints "antes" nos estados 1 (normal), 7 (nome longo), 10 (regada) e 12 (cervinho) — 2026-12-03.
  - `e2e/output/_inicio.mjs` (ferramenta local): Supabase local em memória, uma conta com 7
    jardins (cada estado liga/desliga por SQL), uma amiga (regada, corações, focando agora) e a
    conta do Edu (cervinho, com o relógio dele congelado em 2,4 s pra foto sair no close-up).
    Chromium do sistema com WebGL por software (SwiftShader). Sem WebGL: `getContext` devolvendo
    `null`. Carregando: o pedaço da cena 3D segurado 8 s.
  - Confirmado no "antes": no close-up a copa encosta no topo e a moldura vira foto retangular;
    "2 de 10" no título e na pedrinha; "60 min / Abrir jardim" empilhado ao lado do botão; a mão
    da regada desce do céu à esquerda, na faixa onde um nome comprido fica.
  - fps de referência (1366×657, 3 rodadas de 10 s): normal 11,6 / 17,4 / 17,2 (a 1ª é
    aquecimento), cervinho 11,6 / 11,8 / 11,6.
  - Único erro de console: o WebSocket do Realtime, que o Supabase local não tem (ambiente).
- [x] 2. Título: kicker acima do h1, halo por letra (`text-shadow` em papel), mini régua — 2026-12-03.
  - `FocusLauncher.tsx`: kicker "Cerejeira · broto" + régua compacta (texto escondido
    "crescimento 2 de 10" pro leitor de tela); sem árvore, "O próximo foco planta uma semente";
    amarelando, "· folhas amarelando" em `--sepia`. No DOM o h1 vem antes (quem navega por
    títulos cai no nome e ouve o kicker logo depois); na tela o kicker sobe com `order: -1`.
  - `FocusLauncher.module.css`: saiu o retângulo de `--halo-light`; o halo agora é
    `text-shadow` em `--paper` (2, 8 e 20 px), que segue as letras. Só o pé do h1 morde a cena
    (`margin-bottom: -0.35em`), e essa faixa ainda é o esfumado de cima da moldura. No celular
    o título fica inteiro no papel.
  - Nome comprido: `text-wrap: balance`, `max-width: 12em` e a coluna vira container; a fonte
    é `min(tamanho normal, 200cqi ÷ (letras × 0.6))`, o que segura qualquer nome de até 40
    letras (limite do banco) em 2 linhas, inclusive no celular.
  - `GrowthRuler.tsx` ganhou `compact`: tracinhos de 8×4 px, cheios em `--ink-2`. O verde
    (`--herb`) não entra: na dobra ele fica só no "Começar foco".
  - Regada de presente: com presente na tela (`data-gifting`), o título vai pra trás da cena,
    então a mão que desce do céu à esquerda nunca fica atrás de texto.
- [x] 3. Pedrinhas: texto das sessões (sem "de 10") e bolinhas da semana sem tracejado — 2026-12-03.
  - `HomeBlocks.tsx` (`TodayPebble`): "2 sessões" (ou "1 sessão"), sem "de 10". Faltando 1 ou 2
    pro limite, "faltam N pro limite do dia" em `--sepia`; com 10 ou mais, "limite do dia". O
    limite continua só texto (a regra mora no banco). Assim o único "X de Y" da dobra é o
    crescimento da árvore, no título.
  - `HomeBlocks.module.css`: bolinha vazia = anel liso de 1.5 px em `--rule-strong` (saiu o
    tracejado de 1 px, que virava ruído); com foco = `--herb` cheia; hoje = anel de `--ink`
    com folga de 2 px. Os anéis são `box-shadow`, então a bolinha tem sempre 12 px. O texto
    escondido de cada dia não mudou.
- [x] 4. Ação principal: um botão só com a duração dentro e o link "Abrir jardim" ao lado — 2026-12-03.
  - `FocusLauncher.tsx`: `StartButton` ("Começar foco · 60 min", a duração em Plex Mono dentro
    do botão) é o mesmo componente no botão da página e na cópia grudada do celular: rótulo,
    duração e ícone não têm como desencontrar. `whileTap` com escala 0.97; o play anima no
    hover do botão inteiro (já vinha do `Button`). Saiu a pilha "60 min / Abrir jardim".
  - `OpenGarden`: link quieto "Abrir jardim" com o `chevron-right`, animado no hover e no foco
    do link inteiro (`useIconHover`), alvo de 44 px de altura.
  - `FocusLauncher.module.css`: a fileira é um grid `1fr · botão · 1fr`, então o botão fica no
    eixo da ilha e o link mora na coluna da direita sem empurrar nada. No celular o link desce
    pra baixo do botão. A duração em mono vai a 0.88em (a Plex Mono tem o olho maior).
  - Cabe sem rolar em 1093×520 (base do botão em ~425 px).
- [x] 5. Chips: rotação de no máximo ±3°, nome longo com reticências, fundo deslizante e teclado — 2026-12-03.
  - `FocusLauncher.tsx` (`GardenChips`): radiogroup com roving tabindex. O Tab entra só no
    escolhido e sai do grupo inteiro; setas trocam o jardim e levam o foco (com volta nas
    pontas), Home e End vão pras pontas. Conferido no navegador (`--teclado` no roteiro).
  - Arco com giro de no máximo 3° (era 5°) e o escolhido reto: `rotate: calc(var(--tilt) * -1)`
    desfaz o giro que o `Orbit` põe no invólucro.
  - Nome com no máximo 22ch e reticências; o nome inteiro fica no `title` e no nome acessível
    (o texto do botão continua inteiro, só o desenho corta).
  - O fundo de tinta do escolhido é um elemento só (`layoutId="garden-chip"`, `spring.snappy`)
    que desliza até o chip clicado. Amostrado quadro a quadro: a transformação é só translação
    e escala horizontal, a altura fica em 44 px, então o giro dos pais não entorta o deslize
    (não precisou do plano B de trocar só a cor).
  - Bug que já existia, achado nos prints do celular: o invólucro dos chips encolhia até o
    conteúdo, então a fileira não rolava, vazava pros dois lados (o escolhido sumia à
    esquerda) e o Chrome alargava a página pra 745 px. Com isso a navegação do rodapé e a
    cópia grudada do "Começar foco" ficavam fora da tela. Agora o invólucro estica
    (`.chipsWrap`), a fileira rola e o escolhido entra na parte visível dela quando muda.
  - Link "Abrir jardim" com canto de cápsula: o anel de foco não vira retângulo.
- [x] 6. Palco: aviso de close-up vindo da cena e vinheta elíptica no lugar do esfumado reto — 2026-12-03.
  - `GardenScene.tsx`: `onCloseUpChange(on)`, chamado por `useCloseUpSignal` só quando o
    close-up começa (cervinho em cena) e quando termina (a câmera se afastou, o `closeUp` que
    já existia). Nunca por quadro: é um efeito que depende só do booleano, e a função mais
    recente fica numa ref (trocar a função não avisa de novo). `GardenStage` só repassa.
  - `FocusLauncher.tsx`: o aviso liga/desliga `data-closeup` direto no elemento do palco (ref),
    sem estado do React: trocar a máscara não re-renderiza nada, nem a cena 3D.
  - `tokens.css`: `@property --vignette` (porcentagem registrada, pra animar com `transition`) e
    o token `--scene-vignette` (elipse `closest-side`, opaca até 55%), com o porquê nos
    comentários.
  - `FocusLauncher.module.css`: a máscara do palco tem três camadas cruzadas, as duas faixas de
    sempre e a elipse. O `--vignette` só muda o tamanho de cada uma: em 0% as faixas ficam em
    100% (iguais às de antes, então o `framing.ts` continua valendo) e a elipse em 300% (a
    moldura inteira cai no miolo opaco dela); em 100% as faixas vão a 200% (o esfumado delas
    sai da moldura) e a elipse a 100%. Transição de 600 ms com `--ease`; com "reduzir
    movimento", troca de uma vez (e o cervinho nem aparece).
  - Conferido com o cervinho correndo solto: `data-closeup` liga quando ele entra, o
    `--vignette` chega a 100% e fica durante a cena, e volta a 0% enquanto a câmera se
    afasta. Recorte ampliado 4×: no topo, onde a copa parava numa faixa horizontal seca,
    agora dissolve. Em 1093×520 o palco é largo e baixo (~3,5:1), então o alto da elipse
    é quase plano no meio, mas o esfumado ocupa ~48 px (a faixa de antes tinha ~19).
  - Página do jardim e visita continuam com as duas faixas (só a Início recebe o aviso).
- [x] 7. Motion da troca de jardim e conferência com "reduzir movimento" — 2026-12-03.
  - `motion.ts`: preset novo `swap` (o antigo sai em 120 ms, opacidade 0 e 6 px pra cima; o
    novo entra como o `fadeUp`) e a variante `exitStill`, só o apagar, pra quem pediu reduzir
    movimento: o `MotionConfig` pula o `y` de uma vez, e o nome antigo dava um tranco de 6 px.
  - `FocusLauncher.tsx`: o cabeçalho do título vive num `AnimatePresence mode="wait"` com
    `key={garden.id}`. A cena troca na hora (o `GardenStage` não é remontado por jardim).
  - Amostrado por quadro (1366×657): o nome some em ~120 ms, o novo entra; o fundo de tinta
    dos chips desliza e assenta em ~450 ms. Pelo screencast do DevTools (~16 ms por quadro),
    a ilha velha fica até ~270 ms e a nova aparece inteira, sem nenhum quadro vazio; então o
    crossfade de 150 ms que a spec deixava de reserva não entrou.
  - Com "reduzir movimento" (emulado): pedrinhas sem `float`/`morph`, vinheta com transição
    0 s, o fundo dos chips pula direto pro escolhido, o nome só apaga e acende (sem `y`), a
    fileira do celular rola sem `smooth` e o `Magnetic` já desligava sozinho.
- [x] 8. Prints "depois" lado a lado, contraste medido no print, fps, typecheck, lint, test e build — 2026-12-03.
  - Prints dos 14 estados nos 5 tamanhos em `e2e/output/inicio/depois/`; antes|depois dos estados
    1, 7, 10 e 12 em `e2e/output/inicio/lado-a-lado/`.
  - Contraste contra os pixels reais (foto normal × foto com o texto transparente e o halo
    mantido; o fundo de cada pixel de letra é o da 2ª foto), estados 1 e 12, 5 tamanhos: kicker
    5,9:1 no pior 5% dos pixels (mínimo 4,5) e h1 12,5:1 (mínimo 3).
  - "Começar foco" inteiro na tela sem rolar em todos os estados nos 4 tamanhos de desktop
    (menor folga: 40 px em 1093×520 com 7 jardins).
  - Achado nos prints do celular: com o bilhete de presente (regada) ou um amigo focando, o
    botão ia pra trás da navegação fixa do rodapé (no amigo focando, inteiro), e a cópia
    grudada só aparecia quando o botão saía por cima. `useStuckOnMobile` agora gruda a cópia
    sempre que o botão (só ele, não o link embaixo) não está inteiro acima da faixa da
    navegação (110 px, com a área segura do iPhone). Conferido nos dois estados.
  - `HomeBlocks.tsx`: "falta 1" / "faltam 2" pro limite do dia.
  - fps (SwiftShader, 1366×657, sem a 1ª rodada de aquecimento): normal 17,5/16,8 (antes
    17,4/17,2, −0,9%), cervinho 12,3/11,6 (antes 11,8/11,6, +1,5%). Dentro dos ±5%.
  - Console: só o WebSocket do Realtime (o Supabase local não tem) e, no estado sem WebGL, o
    erro esperado que o ErrorBoundary troca pela ilhazinha simples.
  - Abaixo da dobra: 24 px até a linha e 18 px até "Seus jardins" no desktop; 40/24 px no
    celular. O ritmo ficou igual ao de antes, então não mexi.
  - typecheck, lint, test (267, 24 arquivos, com o `framing.test.ts`) e build passando.

### Névoa e toque na ilha (2026-12-03)

A ilha flutua alto, no céu: uma névoa macia embaixo dela (véu translúcido sobre as raízes) e a
cena reagindo ao mouse. Decidido com o Edu: névoa macia (não nuvens facetadas) e, no cervinho,
só orelhas e cabeça (o roteiro da surpresa não muda).
Regras: nada se mexe sozinho na tela de foco (névoa parada, hover desligado); com "reduzir
movimento" a névoa fica parada e não há hover; nenhum re-render do React por quadro.

- [x] 1. Névoa macia embaixo da ilha — 2026-12-03.
  - `Mist.tsx` (novo): 10 flocos (sprites, sempre de frente pra câmera) numa coroa um pouco
    mais larga que a ilha, em duas alturas abaixo da beirada, na faixa em que a terra já se
    dissolve no papel. Textura gerada em canvas: tufos redondos sobrepostos, brancos em cima e
    branco-azulados embaixo (névoa da cor do papel sumiria, o canvas é transparente sobre ele).
  - Fora do `<Float>`: a ilha balança e a névoa não, e é isso que dá a sensação de altura.
    Deriva devagar só com a cena viva; parada no foco e com "reduzir movimento". De noite e
    com chuva o véu puxa pro cinza-azulado. Um material por floco (opacidade própria).
  - Primeira versão subia até a beirada da grama (brilho em cima da ilha); as duas camadas
    desceram e os flocos ficaram mais achatados.
- [x] 2. ~~Hover na grama e nas árvores~~ (removido no mesmo dia, a pedido do Edu: a
  vegetação não reage mais ao mouse; `useHandTouch.ts` e os uniforms do toque saíram) — 2026-12-03.
  - `facetMaterial.ts`: uniforms `uPointer`, `uTouch` (mouse em cima), `uStir` (agito, sobe
    quando o mouse anda e acalma em ~1 s), `uPart` e `uRustle` (por material). O capim deita
    pra longe do mouse num raio de 1 unidade, proporcional à altura (não ao quadrado, como o
    vento: capim curto e alto abrem no mesmo ângulo) e achata um pouco. A copa perto do mouse
    chacoalha conforme o agito, só nas partes com folha (`leafy`): o tronco fica firme.
  - `useHandTouch.ts` (novo): segue o mouse no chão (`Island`) e nas árvores (`PlantField`,
    `OldTree`), guarda o ponto e o agito numa ref e escreve nos uniforms no `useFrame`, sem
    estado do React. O mais perto da câmera segura o evento (`stopPropagation`) e o "em cima"
    é um conjunto de objetos (sair do chão atrás da copa não desliga o toque da copa). Só mouse;
    desligado no foco e com "reduzir movimento".
  - Conferido com A/B no mesmo quadro (a cena desenhada duas vezes, toque ligado e desligado):
    o capim em volta do mouse deita e nada fora do raio muda. No SwiftShader a grama já vem
    reduzida (`quality.ts`), então o efeito é mais denso num GPU de verdade.
- [x] 3. Hover no cervinho: orelhas tremem e a cabeça inclina pro cursor — 2026-12-03.
  - `Fawn.tsx`: o `apply` da pose ganhou um 3º argumento opcional (`FawnTouch`) somado por cima
    da pose do roteiro: tremelique das orelhas (rápido, amortecido em ~0,6 s; a orelha de lá
    vem 80 ms depois e mais fraca) e a cabeça tombando ~12° pro lado de onde o mouse chegou,
    com transição, enquanto ele está em cima. Um tremelique por chegada. O roteiro da surpresa
    não muda (ele continua a cena e some atrás da árvore no tempo de sempre).
  - O tremelique só é calculado na janela dele: `sin(Infinity)` é NaN e a orelha sumiria.
  - Conferido com o relógio do cervinho parado: mouse fora, e 60 ms, 200 ms e 900 ms em cima.
- [x] 4. Conferência: prints, fps, typecheck, lint, test e build — 2026-12-03.
  - fps (SwiftShader, 1366×657, sem a 1ª rodada): 10 flocos de névoa tiravam ~20% (cada um
    pinta ~600×280 px translúcidos, quase 6× a área do canvas por quadro). Ficaram 6, menores
    (a textura agora enche o quadro, e nenhum tufo é cortado pela borda dele, o que dava quina
    reta) e rareando junto com o chão quando o monitor de desempenho aperta (até 3). Resultado:
    normal 15,5/16 contra 17,2/17,6 sem névoa (−9%), cervinho 11,4/10,9 contra 12,2 (−8%). O
    toque no shader não custa nada medível (sem névoa e com toque: igual ao de antes).
  - typecheck, lint, test (267) e build passando.

### Lembrete de água na pausa (2026-12-07)

Pedido do Edu (ideia fechada com o Claude do navegador): um aviso pra beber água, pensado pra
Nanda mas feito como feature de todo mundo, sem `if` por id. Decidido com o Edu:
- quem liga: recado de amigo ("@edu: vai beber água, malovi") + uma chave na ficha pra ligar o
  lembrete pra si mesmo (texto padrão). Quem recebe um recado pode apagar;
- quando: em toda pausa (é amarrado à fase `break` da máquina, não a um `setInterval`);
- "Bebi": avisa quem mandou (vira presente `drink`: "@nanda bebeu água") e rega a ilha dela.
  A regada do "Bebi" é **só a animação** (mão, regador, terra molhada): não rebrota seca nem mexe
  no amarelado. Se beber água rebrotasse a árvore morta, desistir do foco deixaria de pesar.
  Continua valendo "nada faz planta crescer além de foco honesto".
- canal: a linha mora na ficha da pausa (entra junto com ela, nada aparece sozinho). A pausa só
  começa depois do "focou de verdade?", com a pessoa olhando a aba; por isso a notificação do
  sistema que leva a água é a do fim do foco ("Foco concluído"), a que chama quem está em outro app.

Etapas:
- [x] 1. Migration `lembrete_de_agua` + testes no PGlite (2026-12-07).
  `supabase/migrations/20261207120000_lembrete_de_agua.sql`: `profiles.water_reminder`, tabela
  `water_notes` (um recado por par e direção, até 80 letras, só leitura pela RLS), RPCs
  `set_water_note` (em branco tira), `dismiss_water_note` (quem recebeu apaga), `my_water_notes`
  (só de quem ainda é amigo) e `drank_water` (presente `drink`, 1 a cada 10 min por amigo; sem
  recado devolve false, sem erro). `gifts.kind` aceita `drink`. Testes em `supabase/tests/agua.test.ts`.
  Precisa rodar no Supabase de verdade (`supabase db push` ou colar no SQL Editor).
- [x] 2. Tipos, api e queries do front (2026-12-07). `database.types.ts` (`water_notes`,
  `profiles.water_reminder`, as 4 RPCs), `api.ts` (`myWaterNotes`, `waterNoteTo`, `setWaterNote`,
  `dismissWaterNote`, `drankWater`). Pasta nova `src/features/water/`: `reminder.ts` (função pura
  `pickReminder`: recado de amigo primeiro, revezando um por pausa; sem recado, a chave da ficha;
  testes em `reminder.test.ts`) e `queries.ts` (sem a migration no banco, fica vazio e nada quebra).
- [x] 3. Linha na pausa, "Bebi" e a regada na ilha (2026-12-07). `WaterReminder.tsx` (novo): recado
  na margem embaixo do tempo da pausa ("recado de @edu" + a frase) com o botão "Bebi". `BreakPanel`
  escolhe o lembrete pelo `completedFocuses` (cada pausa, um número). `waterShow.ts` (store novo):
  o "Bebi" toca a regada na ilha do jardim do foco (`GardenLayout` passa `gifts` pro `GardenStage`)
  e some depois que a terra seca, pra não repetir ao abrir outro jardim. Só animação.
- [x] 4. Água na notificação do fim do foco (2026-12-07). `useFocusSession.ts`: o "Foco concluído"
  ganha uma 2ª linha com o lembrete da pausa que vem (o mesmo que a ficha da pausa vai mostrar).
- [x] 5. "@fulano bebeu água" no bilhete de presentes (2026-12-07). `useReceivedGifts.ts` (`Line.drank`)
  e `sentence.ts` ("bebeu água", "bebeu água 3 vezes"); chega ao vivo como os outros carinhos, sem
  animação na ilha de quem recebe. Teste novo em `sentence.test.ts`.
- [x] 6. Ficha: chave do lembrete e recados recebidos (2026-12-07). `WaterSettings.tsx` (novo, na
  `AccountScreen`): chave em cápsula (`role="switch"`) "Me lembrar de beber água nas pausas" e a
  lista "Recados de amigos" com "Apagar". Recado de amigo vale mesmo com a chave desligada.
- [x] 7. Visita: deixar, trocar e tirar o recado (2026-12-07). `WaterNoteForm.tsx` (novo), embaixo dos
  carinhos no `FriendGarden` (o arco de 3 ações não mudou): link "Deixar um recado de água", campo
  de até 80 letras, e depois "nas pausas de @nanda: “…”" com "Trocar" e "Tirar".
- [x] 8. Conferência (2026-12-07): typecheck, lint, test (284) e build passando. No Chrome com o
  Supabase local, dois usuários (edu e nanda): recado gravado na visita; no foco nada aparece; na
  pausa "recado de @edu" + a frase; "Bebi" toca a regada na ilha, grava 1 `drink` sem jardim e a
  planta fica só com o ponto do foco; o Edu vê "@nanda bebeu água" no bilhete; na ficha a chave
  salva e "Apagar" tira o recado; sem recado e com a chave, a pausa mostra o texto padrão e o
  "Bebi" não manda nada a ninguém.
  - Visto no caminho (já era assim, não mexi): quem não tem nenhum jardim não vê o bilhete de
    presentes na Início (a tela mostra "Plante o primeiro jardim"), mas eles são marcados como vistos.

### Cervo de corpo inteiro, rena de natal e entalhe em relevo (2026-12-23)

O cervinho era um boneco de peças rígidas (emenda aparecendo no pescoço e nas pernas, tronco de
tubo, casco cilíndrico), os cascos escorregavam no chão durante o pulo e o galope, a versão de
natal tinha chifre de garfo, e o "E + F" era marrom sobre marrom, ilegível de longe.

- [x] 1. Esqueleto e malha única (2026-12-23). `fawnSkeleton.ts` (novo): 26 ossos com as medidas do
  `RIG` e o `applyPose`. `fawnGeometry.ts` (reescrito): o volume é descrito por massas fundidas
  (costelas, garupa, coxas, ombros, pescoço, crânio, focinho) e os anéis da malha são lançados de
  dentro até a superfície; cada ponto tem pesos pros ossos, então pescoço, ombro e coxa dobram sem
  emenda. Casco fendido, pálpebra que fecha, boca, narinas. `Fawn.tsx` desenha uma `SkinnedMesh` só
  (eram umas 17 malhas); o mouse testa duas formas simples invisíveis, não a pele.
  - Cuidado: a distância de um elipsoide é aproximada perto do centro. O `cast` anda em passo curto
    e fecha por bisseção; com passo grande aparecia um degrau em volta das costelas.
- [x] 2. Movimento (2026-12-23), em `fawnMotion.ts`.
  - Passada (`Gait`): diz quando e onde cada casco pisa, e os ângulos saem disso (`reachWith`,
    cinemática inversa). O casco apoiado fica cravado no chão. A fuga conta passadas pela distância
    (`GALLOP_LENGTH`), e o palco escolhe a entrada em pulos inteiros (`HOP_LENGTH`).
  - Novos na pose: `spine` (coluna dobra), `breath` (ofegante ao chegar), `skin` (couro solto na
    sacudida), `jaw` (mastiga). O tornozelo (`hoofAngle`) deixa a sola chapada no chão.
  - Pulo mais lento e mais baixo (0,6 s): antes ele caía 3 vezes mais rápido que um bicho com peso.
  - Pastando abre uma pata de cada vez e o focinho chega na grama; na chegada levanta uma pata e
    bate no chão; no susto congela esticado antes de arrancar.
  - `Drag` (`Fawn.tsx`): molas em orelhas, ponta do rabo e guizo; na fuga ele se deita na curva.
- [x] 3. Versão de natal (2026-12-23): galhada em curva com seis galhos por lado (um lado não é o
  espelho exato do outro), nariz redondo com brilho próprio (material `nose`), coleira com
  debrum dourado e guizos, e um guizo grande que balança.
  - A gola de pelo branco que cobria o peito saiu a pedido (2026-12-23, `fawnGeometry.ts`): o peito
    da rena é o mesmo do cervo. Não recolocar.
- [x] 4. Entalhe (2026-12-23). `carving.ts` (reescrito): coração de casca tirada, madeira clara com
  veios e as letras em corte fundo. Um campo de alturas gera a cor e o normal map, então quem
  acende e sombreia o corte é o sol da cena. Sem canvas (`DataTexture`), dá pra testar. A faixa do
  tronco (`OLD_TREE.bandBottom/bandTop`) cresceu e o desenho ficou maior.
- [x] 5. Conferência (2026-12-23): 301 testes, typecheck, lint e build passando. Testes novos: casco
  apoiado não escorrega (pulo e galope), pernas sem estalo, focinho na grama, pesos da pele, letras
  mais escuras que a madeira. Na cena do jardim (campo e neve, dia e noite) com `?cervo=`: fuga
  some atrás do tronco, o mouse mexe a orelha, o clique no entalhe solta o coração, 75 quadros por
  segundo no Chrome deste PC. Falta ver num celular.

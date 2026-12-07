-- =====================================================================
-- 0024 — Recursos de venda telecom
--   * Itens do lead (linhas, fibra, aparelhos…), com tipo de venda
--   * Venda nova × renovação, e de qual lead a renovação veio
--   * Datas de mudança de etapa e de fechamento (lead parado, ciclo de venda)
--   * Pós-venda: pedido, análise da operadora, pendência, ativação…
--   * Metas mensais por pessoa e por revenda
--   * Regras de comissão por operadora/produto, com prazo de estorno
--   * Radar de fidelidade: tarefas e avisos 60/30/7 dias antes do fim
-- =====================================================================

-- ---------- leads: novos campos ----------
alter table public.leads
  add column if not exists tipo_negocio text not null default 'nova',
  add column if not exists lead_origem_id uuid references public.leads(id) on delete set null,
  add column if not exists status_mudou_em timestamptz not null default now(),
  add column if not exists fechado_em timestamptz,
  add column if not exists pos_venda text,
  add column if not exists pos_venda_obs text,
  add column if not exists pos_venda_em timestamptz;

alter table public.leads drop constraint if exists leads_tipo_negocio_check;
alter table public.leads add constraint leads_tipo_negocio_check
  check (tipo_negocio in ('nova', 'renovacao'));
alter table public.leads drop constraint if exists leads_pos_venda_check;
alter table public.leads add constraint leads_pos_venda_check
  check (pos_venda is null or pos_venda in
    ('pedido_enviado', 'analise_operadora', 'pendencia', 'portabilidade', 'instalacao_agendada', 'ativado', 'cancelado'));

-- Valores iniciais para os leads que já existem.
update public.leads set status_mudou_em = updated_at where status_mudou_em > updated_at;
update public.leads set fechado_em = updated_at where status = 'fechado' and fechado_em is null;

create or replace function public.leads_datas_etapa() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.status_mudou_em := now();
    if new.status = 'fechado' then new.fechado_em := now(); end if;
    if new.pos_venda is not null then new.pos_venda_em := now(); end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    new.status_mudou_em := now();
    if new.status = 'fechado' then new.fechado_em := now(); end if;
  end if;
  if new.pos_venda is distinct from old.pos_venda then
    new.pos_venda_em := now();
  end if;
  return new;
end;
$$;
drop trigger if exists trg_leads_datas_etapa on public.leads;
create trigger trg_leads_datas_etapa before insert or update on public.leads
  for each row execute function public.leads_datas_etapa();

create index if not exists idx_leads_fim_fidelidade on public.leads(fim_fidelidade) where fim_fidelidade is not null;

-- ---------- itens do lead ----------
create table if not exists public.lead_itens (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references public.leads(id) on delete cascade,
  produto     text not null check (produto in ('movel', 'fibra', 'fixo', 'internet_dedicada', 'aparelho', 'outro')),
  plano       text,
  quantidade  integer not null default 1 check (quantidade > 0),
  valor_unit  numeric(12,2) not null default 0 check (valor_unit >= 0),
  tipo_venda  text not null default 'nova' check (tipo_venda in ('nova', 'portabilidade', 'migracao', 'renovacao')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_lead_itens_lead on public.lead_itens(lead_id);
drop trigger if exists trg_lead_itens_updated on public.lead_itens;
create trigger trg_lead_itens_updated before update on public.lead_itens
  for each row execute function public.set_updated_at();

alter table public.lead_itens enable row level security;
drop policy if exists "lead_itens_select" on public.lead_itens;
create policy "lead_itens_select" on public.lead_itens for select
  using (current_ativo() and (current_papel() = 'admin' or (is_comercial() and lead_visivel(lead_id))));
drop policy if exists "lead_itens_write" on public.lead_itens;
create policy "lead_itens_write" on public.lead_itens for all
  using (current_ativo() and (current_papel() = 'admin' or (is_comercial() and lead_visivel(lead_id))))
  with check (current_ativo() and (current_papel() = 'admin' or (is_comercial() and lead_visivel(lead_id))));

-- ---------- metas ----------
create table if not exists public.metas (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  profile_id  uuid references public.profiles(id) on delete cascade,
  revenda_id  uuid references public.revendas(id) on delete cascade,
  mes         date not null,                       -- sempre o dia 1
  valor       numeric(14,2) not null default 0 check (valor >= 0),
  vendas      integer not null default 0 check (vendas >= 0),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint metas_um_alvo check ((profile_id is null) <> (revenda_id is null)),
  constraint metas_mes_dia_1 check (extract(day from mes) = 1)
);
create unique index if not exists uq_metas_profile_mes on public.metas(profile_id, mes) where profile_id is not null;
create unique index if not exists uq_metas_revenda_mes on public.metas(revenda_id, mes) where revenda_id is not null;
drop trigger if exists trg_metas_updated on public.metas;
create trigger trg_metas_updated before update on public.metas
  for each row execute function public.set_updated_at();

alter table public.metas enable row level security;
drop policy if exists "metas_select" on public.metas;
create policy "metas_select" on public.metas for select
  using (
    current_papel() = 'admin'
    or (current_ativo() and is_comercial() and empresa_id = current_empresa() and (
          profile_id in (select equipe_visivel())
          or revenda_id is not null
       ))
  );
drop policy if exists "metas_write" on public.metas;
create policy "metas_write" on public.metas for all
  using (
    current_papel() = 'admin'
    or (current_ativo() and is_gestor() and empresa_id = current_empresa() and (
          (profile_id is not null and pode_gerir(profile_id))
          or (revenda_id in (select revendas_da_empresa()) and current_papel() in ('proprietario', 'gerente'))
       ))
  )
  with check (
    current_papel() = 'admin'
    or (current_ativo() and is_gestor() and empresa_id = current_empresa() and (
          (profile_id is not null and pode_gerir(profile_id))
          or (revenda_id in (select revendas_da_empresa()) and current_papel() in ('proprietario', 'gerente'))
       ))
  );

-- ---------- regras de comissão ----------
create table if not exists public.regras_comissao (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references public.empresas(id) on delete cascade,
  operadora     text not null,
  produto       text not null check (produto in ('movel', 'fibra', 'fixo', 'internet_dedicada', 'aparelho', 'outro')),
  tipo_venda    text check (tipo_venda is null or tipo_venda in ('nova', 'portabilidade', 'migracao', 'renovacao')),
  percentual    numeric(6,2) not null default 0 check (percentual >= 0),
  valor_fixo    numeric(12,2) not null default 0 check (valor_fixo >= 0),
  estorno_dias  integer not null default 180 check (estorno_dias >= 0),
  ativo         boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists idx_regras_comissao_empresa on public.regras_comissao(empresa_id);
drop trigger if exists trg_regras_comissao_updated on public.regras_comissao;
create trigger trg_regras_comissao_updated before update on public.regras_comissao
  for each row execute function public.set_updated_at();

alter table public.regras_comissao enable row level security;
drop policy if exists "regras_comissao_select" on public.regras_comissao;
create policy "regras_comissao_select" on public.regras_comissao for select
  using (current_papel() = 'admin' or (current_ativo() and is_comercial() and empresa_id = current_empresa()));
drop policy if exists "regras_comissao_write" on public.regras_comissao;
create policy "regras_comissao_write" on public.regras_comissao for all
  using (current_papel() = 'admin' or (current_ativo() and current_papel() = 'proprietario' and empresa_id = current_empresa()))
  with check (current_papel() = 'admin' or (current_ativo() and current_papel() = 'proprietario' and empresa_id = current_empresa()));

-- ---------- radar de fidelidade ----------
alter table public.tarefas add column if not exists origem text;
create unique index if not exists uq_tarefas_lead_origem on public.tarefas(lead_id, origem)
  where origem is not null and lead_id is not null;

-- Cria, uma vez por marco (60, 30 e 7 dias antes do fim da fidelidade), uma
-- tarefa de ligação para o consultor do lead e um aviso no sininho.
--   * Cliente já fechado com a revenda: hora de renovar.
--   * Lead ainda aberto: a fidelidade com a operadora atual está acabando,
--     então o cliente fica livre da multa para trocar.
-- Idempotente: pode rodar várias vezes por dia.
create or replace function public.radar_fidelidade() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r record;
  criadas integer := 0;
  marco integer;
  v_tarefa uuid;
begin
  for r in
    select l.id, l.rep_id, l.empresa, l.status, l.fim_fidelidade,
           (l.fim_fidelidade - current_date) as dias
      from leads l
      join profiles p on p.id = l.rep_id and p.status = 'ativo'
     where l.fim_fidelidade is not null
       and l.status <> 'perdido'
       and l.fim_fidelidade >= current_date
       and l.fim_fidelidade <= current_date + 60
  loop
    marco := case when r.dias <= 7 then 7 when r.dias <= 30 then 30 else 60 end;
    insert into tarefas (autor_id, lead_id, descricao, quando, tipo, prioridade, urgencia, origem)
    values (
      r.rep_id, r.id,
      case when r.status = 'fechado'
        then format('Renovar contrato de %s: fidelidade termina em %s', r.empresa, to_char(r.fim_fidelidade, 'DD/MM/YYYY'))
        else format('Ligar para %s: fidelidade com a operadora termina em %s, cliente fica livre da multa', r.empresa, to_char(r.fim_fidelidade, 'DD/MM/YYYY'))
      end,
      now(), 'ligacao',
      (case when marco = 7 then 'alta' else 'media' end)::prioridade_tarefa,
      'hoje'::urgencia_tarefa,
      'radar_' || marco
    )
    on conflict (lead_id, origem) where origem is not null and lead_id is not null do nothing
    returning id into v_tarefa;

    if v_tarefa is not null then
      criadas := criadas + 1;
      insert into notificacoes (user_id, tipo, titulo, texto, link, entity_type, entity_id)
      values (r.rep_id, 'sistema',
              format('Fidelidade de %s termina em %s dias', r.empresa, r.dias),
              case when r.status = 'fechado' then 'Hora de falar sobre a renovação.' else 'O cliente fica livre da multa para trocar de operadora.' end,
              'lead', 'lead', r.id);
      v_tarefa := null;
    end if;
  end loop;
  return criadas;
end;
$$;
revoke execute on function public.radar_fidelidade() from public, anon;
grant execute on function public.radar_fidelidade() to authenticated;

-- ---------- realtime ----------
do $$ begin
  begin alter publication supabase_realtime add table public.lead_itens; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.metas; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.regras_comissao; exception when duplicate_object then null; end;
end $$;

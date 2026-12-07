// Recursos de venda telecom (migration 0024):
//   radar de fidelidade, linhas/produtos do lead, pós-venda, metas,
//   comissões, relatórios, lead parado, proposta para imprimir e
//   importação de planilha (CSV).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Ic } from "./icons";
import { Avatar, Btn, Empty, Field, Section, Select, Funil } from "./ui";
import { useAuth } from "./auth";
import { supabase } from "./lib/supabase";
import type { Database, Operadora, PosVenda, Produto, TipoVenda } from "./lib/database.types";
import {
  useLiveLeads, createLead, updateLead, fmtBRL, parseBRL, parseDateOnly, normalizaTelefone,
  OPERADORAS_LIST, MOTIVOS_PERDA, ehGestor, rotuloPapel, type UiLead,
} from "./lib/data-live";

type Item = Database["public"]["Tables"]["lead_itens"]["Row"];
type Meta = Database["public"]["Tables"]["metas"]["Row"];
type Regra = Database["public"]["Tables"]["regras_comissao"]["Row"];
type Pessoa = { id: string; nome: string; papel: string; revenda_id: string | null; status: string };

/* ====================================================================
 * Rótulos
 * ================================================================== */
export const ROTULO_PRODUTO: Record<Produto, string> = {
  movel: "Linha móvel", fibra: "Fibra", fixo: "Telefone fixo",
  internet_dedicada: "Internet dedicada", aparelho: "Aparelho", outro: "Outro",
};
export const ROTULO_TIPO_VENDA: Record<TipoVenda, string> = {
  nova: "Linha nova", portabilidade: "Portabilidade", migracao: "Migração de plano", renovacao: "Renovação",
};
export const ETAPAS_POS_VENDA: { id: PosVenda; label: string; cor: string }[] = [
  { id: "pedido_enviado",      label: "Pedido enviado",        cor: "var(--pc-novo)" },
  { id: "analise_operadora",   label: "Em análise na operadora", cor: "var(--pc-contato)" },
  { id: "pendencia",           label: "Com pendência",         cor: "var(--rose)" },
  { id: "portabilidade",       label: "Portabilidade em curso", cor: "var(--pc-proposta)" },
  { id: "instalacao_agendada", label: "Instalação agendada",   cor: "var(--pc-aguardando)" },
  { id: "ativado",             label: "Ativado",               cor: "var(--pc-fechado)" },
  { id: "cancelado",           label: "Cancelado",             cor: "var(--pc-perdido)" },
];

/* ====================================================================
 * Lead parado
 * ================================================================== */
/** Dias sem mudar de etapa a partir dos quais o lead é considerado parado. */
export const LIMITE_PARADO: Record<string, number> = {
  novo: 3, contato: 5, proposta: 7, negociacao: 5, travado: 30, aguardando: 30,
};
export function diasNaEtapa(l: Pick<UiLead, "status_mudou_em" | "updated_at">): number {
  const ref = l.status_mudou_em ?? l.updated_at;
  return Math.max(0, Math.floor((Date.now() - new Date(ref).getTime()) / 86400000));
}
export function estaParado(l: Pick<UiLead, "status" | "status_mudou_em" | "updated_at">): boolean {
  const lim = LIMITE_PARADO[l.status];
  return lim !== undefined && diasNaEtapa(l) >= lim;
}

/* ====================================================================
 * Radar de fidelidade
 * ================================================================== */
const CHAVE_RADAR = "advox-radar-dia";
/** Roda o radar no banco uma vez por dia por navegador (idempotente lá). */
export function rodarRadarDiario() {
  const hoje = new Date().toISOString().slice(0, 10);
  try { if (localStorage.getItem(CHAVE_RADAR) === hoje) return; } catch { /* ignore */ }
  supabase.rpc("radar_fidelidade" as never).then(({ data, error }) => {
    if (error) { console.warn("[Advox] radar de fidelidade:", error.message); return; }
    try { localStorage.setItem(CHAVE_RADAR, hoje); } catch { /* ignore */ }
    if (data) console.info(`[Advox] radar de fidelidade: ${data} tarefas criadas`);
  });
}

export function diasAteFidelidade(l: Pick<UiLead, "fim_fidelidade">): number | null {
  if (!l.fim_fidelidade) return null;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  return Math.round((parseDateOnly(l.fim_fidelidade).getTime() - hoje.getTime()) / 86400000);
}

export function RadarFidelidade({ onOpenLead, onDesbloquear }: { onOpenLead: (l: UiLead) => void; onDesbloquear?: () => void }) {
  const { profile } = useAuth();
  const gestor = ehGestor(profile?.papel);
  const { leads } = useLiveLeads(gestor ? {} : { repId: profile?.id });
  const [criando, setCriando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const comData = (leads ?? []).filter(l => l.fim_fidelidade && l.status !== "perdido")
    .map(l => ({ l, dias: diasAteFidelidade(l)! }))
    .sort((a, b) => a.dias - b.dias);

  const faixas: { titulo: string; nota: string; itens: typeof comData }[] = [
    { titulo: "Vence em até 7 dias", nota: "Ligue hoje.", itens: comData.filter(x => x.dias >= 0 && x.dias <= 7) },
    { titulo: "Vence em até 30 dias", nota: "Hora de apresentar a proposta.", itens: comData.filter(x => x.dias > 7 && x.dias <= 30) },
    { titulo: "Vence em até 90 dias", nota: "Comece a conversa.", itens: comData.filter(x => x.dias > 30 && x.dias <= 90) },
    { titulo: "Fidelidade já terminou", nota: "Cliente livre da multa.", itens: comData.filter(x => x.dias < 0 && x.dias >= -180) },
  ];
  const presos = comData.filter(x => x.dias > 180 && !["fechado", "travado", "aguardando"].includes(x.l.status) && !x.l.advox_caso_id);

  const iniciarRenovacao = async (l: UiLead) => {
    setCriando(l.id); setAviso(null);
    const { error } = await createLead({
      empresa: l.empresa, contato: l.contato, telefone: l.telefone, email: l.email, cnpj: l.cnpj,
      cidade: l.cidade, uf: l.uf, operadora: l.operadora, valor: l.valor, status: "novo",
      rep_id: l.rep_id, revenda_id: l.revenda_id, origem: "Renovação",
      tipo_negocio: "renovacao", lead_origem_id: l.id,
    });
    setCriando(null);
    setAviso(error ? `Não foi possível criar a renovação: ${error}` : `Renovação de ${l.empresa} criada no funil, na etapa Novo lead.`);
  };

  const linha = ({ l, dias }: { l: UiLead; dias: number }) => (
    <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 16px", borderBottom: "1px solid var(--line)", flexWrap: "wrap" }}>
      <button onClick={() => onOpenLead(l)} style={{ flex: 1, minWidth: 200, display: "flex", alignItems: "center", gap: 10, background: "none", border: 0, padding: 0, textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer" }}>
        <Avatar name={l.contato} size={30} />
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "block", fontWeight: 600 }}>{l.empresa}</span>
          <span style={{ display: "block", fontSize: 13, color: "var(--ink-3)" }}>
            {l.operadora}, {l.status === "fechado" ? "cliente da revenda" : "ainda não fechou"}{gestor && l.rep?.nome ? `, ${l.rep.nome}` : ""}
          </span>
        </span>
      </button>
      <span className="mono" style={{ fontSize: 14, fontWeight: 600, color: dias < 0 ? "var(--green)" : dias <= 7 ? "var(--rose)" : "var(--ink)", minWidth: 110 }}>
        {dias < 0 ? `terminou há ${-dias} ${-dias === 1 ? "dia" : "dias"}` : dias === 0 ? "termina hoje" : `${dias} ${dias === 1 ? "dia" : "dias"}`}
      </span>
      {l.status === "fechado"
        ? <Btn size="sm" variant="default" disabled={criando === l.id} onClick={() => iniciarRenovacao(l)}>Criar renovação</Btn>
        : <Btn size="sm" variant="ghost" onClick={() => onOpenLead(l)}>Abrir lead</Btn>}
    </div>
  );

  return (
    <div className="page-pad" style={{ padding: "22px 24px", display: "flex", flexDirection: "column", gap: 16, maxWidth: 1100 }}>
      <div>
        <h1 className="page-title" style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>Fidelidade</h1>
        <div style={{ fontSize: 14, color: "var(--ink-3)", marginTop: 2 }}>
          Quem está perto de ficar livre da multa. O sistema cria uma tarefa de ligação 60, 30 e 7 dias antes.
        </div>
      </div>
      {aviso && <div style={{ padding: "10px 14px", borderRadius: 8, background: "var(--green-soft)", color: "var(--ink)", fontSize: 14 }}>{aviso}</div>}
      {leads === null ? <div style={{ color: "var(--ink-3)" }}>Carregando…</div> : (
        <>
          {faixas.map(f => (
            <Section key={f.titulo} title={`${f.titulo} (${f.itens.length})`} subtitle={f.nota} noPad>
              {f.itens.length === 0
                ? <div style={{ padding: "14px 16px", fontSize: 14, color: "var(--ink-4)" }}>Ninguém nesta faixa.</div>
                : f.itens.map(linha)}
            </Section>
          ))}
          <Section title={`Presos em contrato longo (${presos.length})`} subtitle="Fidelidade termina daqui a mais de 6 meses. Se a multa trava a venda, o escritório pode ajudar." noPad
            right={onDesbloquear && presos.length > 0 ? <Btn size="sm" variant="gold" icon={<Ic.Unlock size={13} />} onClick={onDesbloquear}>Desbloquear cliente</Btn> : undefined}>
            {presos.length === 0
              ? <div style={{ padding: "14px 16px", fontSize: 14, color: "var(--ink-4)" }}>Nenhum lead aberto com fidelidade longa.</div>
              : presos.slice(0, 30).map(linha)}
          </Section>
          {comData.length === 0 && (
            <Empty icon={<Ic.Calendar size={20} />} title="Nenhum lead com fim de fidelidade" hint="Preencha o fim da fidelidade ao cadastrar ou editar um lead." />
          )}
        </>
      )}
    </div>
  );
}

/* ====================================================================
 * Linhas e produtos do lead
 * ================================================================== */
export function useItens(leadIds: string[] | null) {
  const chave = (leadIds ?? []).join(",");
  const [itens, setItens] = useState<Item[] | null>(null);
  const load = useCallback(async () => {
    if (!leadIds || leadIds.length === 0) { setItens([]); return; }
    const todos: Item[] = [];
    for (let i = 0; i < leadIds.length; i += 200) {
      const { data, error } = await supabase.from("lead_itens").select("*").in("lead_id", leadIds.slice(i, i + 200));
      if (error) { console.warn("[Advox] lead_itens:", error.message); break; }
      todos.push(...((data ?? []) as Item[]));
    }
    setItens(todos);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const ch = supabase.channel(`lead-itens-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "lead_itens" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);
  return { itens, refresh: load };
}

const totalItens = (its: Item[]) => its.reduce((s, i) => s + Number(i.valor_unit) * i.quantidade, 0);

export function LeadItens({ lead }: { lead: UiLead }) {
  const { itens, refresh } = useItens([lead.id]);
  const [novo, setNovo] = useState<{ produto: Produto; plano: string; quantidade: string; valor: string; tipo: TipoVenda }>({ produto: "movel", plano: "", quantidade: "1", valor: "", tipo: "portabilidade" });
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const lista = itens ?? [];

  const sincronizarValor = async (its: Item[]) => {
    const total = totalItens(its);
    if (its.length > 0 && Math.abs(total - Number(lead.valor || 0)) > 0.009) await updateLead(lead.id, { valor: total });
  };

  const adicionar = async (e: React.FormEvent) => {
    e.preventDefault();
    const quantidade = Math.max(1, parseInt(novo.quantidade, 10) || 1);
    setSalvando(true); setErro(null);
    const { data, error } = await supabase.from("lead_itens").insert({
      lead_id: lead.id, produto: novo.produto, plano: novo.plano.trim() || null,
      quantidade, valor_unit: parseBRL(novo.valor), tipo_venda: novo.tipo,
    } as never).select("*").single();
    setSalvando(false);
    if (error) { setErro(error.message); return; }
    setNovo(n => ({ ...n, plano: "", quantidade: "1", valor: "" }));
    await sincronizarValor([...lista, data as Item]);
    refresh();
  };
  const remover = async (id: string) => {
    const { error } = await supabase.from("lead_itens").delete().eq("id", id);
    if (error) { setErro(error.message); return; }
    await sincronizarValor(lista.filter(i => i.id !== id));
    refresh();
  };

  const linhasMoveis = lista.filter(i => i.produto === "movel").reduce((s, i) => s + i.quantidade, 0);
  return (
    <Section title="Linhas e produtos" subtitle={lista.length ? `${linhasMoveis} ${linhasMoveis === 1 ? "linha móvel" : "linhas móveis"}, total ${fmtBRL(totalItens(lista))} por mês` : "O valor do lead passa a ser a soma dos itens."} noPad>
      {lista.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--line)" }}>
              {["Produto", "Plano", "Tipo", "Qtd.", "Valor mensal", ""].map((h, i) => (
                <th key={h + i} style={{ textAlign: i >= 3 && i <= 4 ? "right" : "left", padding: "9px 14px", fontWeight: 500, color: "var(--ink-3)", fontSize: 13 }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lista.map(i => (
              <tr key={i.id} style={{ borderBottom: "1px solid var(--line)" }}>
                <td style={{ padding: "9px 14px", fontWeight: 500 }}>{ROTULO_PRODUTO[i.produto]}</td>
                <td style={{ padding: "9px 14px", color: "var(--ink-2)" }}>{i.plano ?? ""}</td>
                <td style={{ padding: "9px 14px", color: "var(--ink-2)" }}>{ROTULO_TIPO_VENDA[i.tipo_venda]}</td>
                <td className="mono" style={{ padding: "9px 14px", textAlign: "right" }}>{i.quantidade}</td>
                <td className="mono" style={{ padding: "9px 14px", textAlign: "right" }}>{fmtBRL(Number(i.valor_unit) * i.quantidade)}</td>
                <td style={{ padding: "9px 10px", textAlign: "right" }}>
                  <button onClick={() => remover(i.id)} title="Remover item" aria-label="Remover item" style={{ background: "none", border: 0, cursor: "pointer", color: "var(--ink-4)", padding: 4 }}><Ic.X size={14} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form onSubmit={adicionar} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8, padding: 14, alignItems: "end" }}>
        <Field label="Produto">
          <Select value={novo.produto} onChange={e => setNovo({ ...novo, produto: e.target.value as Produto })}
            options={(Object.keys(ROTULO_PRODUTO) as Produto[]).map(p => ({ value: p, label: ROTULO_PRODUTO[p] }))} />
        </Field>
        <Field label="Plano">
          <input value={novo.plano} onChange={e => setNovo({ ...novo, plano: e.target.value })} placeholder="Ex.: 20 GB" style={campo} />
        </Field>
        <Field label="Tipo">
          <Select value={novo.tipo} onChange={e => setNovo({ ...novo, tipo: e.target.value as TipoVenda })}
            options={(Object.keys(ROTULO_TIPO_VENDA) as TipoVenda[]).map(t => ({ value: t, label: ROTULO_TIPO_VENDA[t] }))} />
        </Field>
        <Field label="Quantidade">
          <input value={novo.quantidade} onChange={e => setNovo({ ...novo, quantidade: e.target.value.replace(/\D/g, "") })} inputMode="numeric" style={campo} />
        </Field>
        <Field label="Valor por unidade">
          <input value={novo.valor} onChange={e => setNovo({ ...novo, valor: e.target.value })} placeholder="R$ 0,00" inputMode="decimal" style={campo} />
        </Field>
        <Btn type="submit" variant="primary" size="sm" icon={<Ic.Plus size={13} />} disabled={salvando}>Adicionar</Btn>
      </form>
      {erro && <div style={{ padding: "0 14px 12px", color: "var(--rose)", fontSize: 13 }}>{erro}</div>}
    </Section>
  );
}

const campo: React.CSSProperties = {
  width: "100%", padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8,
  background: "var(--surface)", color: "var(--ink)", fontSize: 14, font: "inherit",
};

/* ====================================================================
 * Pós-venda
 * ================================================================== */
export function PosVendaCampo({ lead }: { lead: UiLead }) {
  const [etapa, setEtapa] = useState<PosVenda | "">(lead.pos_venda ?? "");
  const [obs, setObs] = useState(lead.pos_venda_obs ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setEtapa(lead.pos_venda ?? ""); setObs(lead.pos_venda_obs ?? ""); }, [lead.pos_venda, lead.pos_venda_obs]);
  if (lead.status !== "fechado") return null;
  const salvar = async () => {
    const { error } = await updateLead(lead.id, { pos_venda: etapa || null, pos_venda_obs: obs.trim() || null });
    setMsg(error ? `Não foi possível salvar: ${error}` : "Pós-venda atualizado.");
  };
  return (
    <Section title="Pós-venda" subtitle={lead.pos_venda_em ? `Atualizado em ${new Date(lead.pos_venda_em).toLocaleDateString("pt-BR")}` : "Acompanhe o pedido até a ativação."}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {ETAPAS_POS_VENDA.map(e => (
            <button key={e.id} type="button" onClick={() => setEtapa(e.id)} aria-pressed={etapa === e.id} style={{
              padding: "6px 10px", borderRadius: 99, font: "inherit", fontSize: 13, cursor: "pointer",
              border: `1px solid ${etapa === e.id ? e.cor : "var(--line)"}`,
              background: etapa === e.id ? `color-mix(in oklch, ${e.cor} 14%, var(--surface))` : "var(--surface)",
              color: "var(--ink)", fontWeight: etapa === e.id ? 600 : 400,
            }}>{e.label}</button>
          ))}
        </div>
        <textarea value={obs} onChange={e => setObs(e.target.value)} rows={2} placeholder="Número do pedido, protocolo, pendência…" style={{ ...campo, resize: "vertical" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Btn size="sm" variant="primary" onClick={salvar}>Salvar pós-venda</Btn>
          {msg && <span style={{ fontSize: 13, color: "var(--ink-3)" }}>{msg}</span>}
        </div>
      </div>
    </Section>
  );
}

export function PosVendaTela({ onOpenLead }: { onOpenLead: (l: UiLead) => void }) {
  const { profile } = useAuth();
  const gestor = ehGestor(profile?.papel);
  const { leads } = useLiveLeads(gestor ? { status: "fechado" } : { repId: profile?.id, status: "fechado" });
  const fechados = leads ?? [];
  const semEtapa = fechados.filter(l => !l.pos_venda);
  const colunas = [{ id: "" as const, label: "Sem acompanhamento", cor: "var(--line-strong)" }, ...ETAPAS_POS_VENDA];
  return (
    <div className="page-pad" style={{ padding: "22px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
      <div>
        <h1 className="page-title" style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>Pós-venda</h1>
        <div style={{ fontSize: 14, color: "var(--ink-3)", marginTop: 2 }}>
          Vendas fechadas, do pedido até a ativação. {semEtapa.length > 0 && <strong style={{ color: "var(--amber-text)" }}>{semEtapa.length} sem acompanhamento.</strong>}
        </div>
      </div>
      {leads === null ? <div style={{ color: "var(--ink-3)" }}>Carregando…</div> : fechados.length === 0 ? (
        <Empty icon={<Ic.Check size={20} />} title="Nenhuma venda fechada ainda" hint="Quando um lead for para Fechado, ele aparece aqui para acompanhar a ativação." />
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${colunas.length}, minmax(220px, 1fr))`, gap: 10, overflowX: "auto", paddingBottom: 4 }}>
          {colunas.map(c => {
            const doGrupo = fechados.filter(l => (l.pos_venda ?? "") === c.id);
            return (
              <div key={c.id || "sem"} style={{ background: "var(--surface-2)", border: "1px solid var(--line)", borderRadius: 10, display: "flex", flexDirection: "column", minHeight: 200 }}>
                <div style={{ padding: "10px 12px", display: "flex", alignItems: "center", gap: 8, borderBottom: "1px solid var(--line)" }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: c.cor }} />
                  <span style={{ fontWeight: 600, fontSize: 14, flex: 1 }}>{c.label}</span>
                  <span className="mono" style={{ fontSize: 13, color: "var(--ink-3)" }}>{doGrupo.length}</span>
                </div>
                <div style={{ padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                  {doGrupo.map(l => (
                    <button key={l.id} onClick={() => onOpenLead(l)} style={{ textAlign: "left", font: "inherit", color: "inherit", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, padding: "9px 10px", cursor: "pointer" }}>
                      <div style={{ fontWeight: 600 }}>{l.empresa}</div>
                      <div style={{ fontSize: 13, color: "var(--ink-3)" }}>{l.operadora}, {fmtBRL(Number(l.valor || 0))}{gestor && l.rep?.nome ? `, ${l.rep.nome}` : ""}</div>
                      {l.pos_venda_obs && <div style={{ fontSize: 13, color: "var(--ink-2)", marginTop: 3 }}>{l.pos_venda_obs}</div>}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ====================================================================
 * Pessoas do time (para metas, comissões e relatórios)
 * ================================================================== */
function useTime() {
  const [pessoas, setPessoas] = useState<Pessoa[] | null>(null);
  useEffect(() => {
    supabase.from("profiles").select("id, nome, papel, revenda_id, status")
      .in("papel", ["rep", "coord", "gerente", "proprietario"]).order("nome")
      .then(({ data }) => setPessoas(((data ?? []) as Pessoa[]).filter(p => p.status === "ativo")));
  }, []);
  return pessoas;
}
function useRevendas() {
  const [revendas, setRevendas] = useState<{ id: string; nome: string }[]>([]);
  useEffect(() => {
    supabase.from("revendas").select("id, nome").eq("status", "ativo").order("nome").then(({ data }) => setRevendas((data ?? []) as { id: string; nome: string }[]));
  }, []);
  return revendas;
}

const primeiroDia = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
const nomeMes = (mes: string) => { const t = parseDateOnly(mes).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); return t.charAt(0).toUpperCase() + t.slice(1); };
const somaMes = (mes: string, n: number) => { const d = parseDateOnly(mes); d.setMonth(d.getMonth() + n); return primeiroDia(d); };
const noMes = (iso: string | null, mes: string) => !!iso && iso.slice(0, 7) === mes.slice(0, 7);

function SeletorMes({ mes, setMes }: { mes: string; setMes: (m: string) => void }) {
  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <Btn size="sm" variant="ghost" onClick={() => setMes(somaMes(mes, -1))} title="Mês anterior"><Ic.ArrowLeft size={13} /></Btn>
      <span style={{ fontWeight: 600, minWidth: 150, textAlign: "center" }}>{nomeMes(mes)}</span>
      <Btn size="sm" variant="ghost" onClick={() => setMes(somaMes(mes, 1))} title="Próximo mês"><Ic.Chevron size={13} /></Btn>
    </div>
  );
}

function Barra({ atual, meta }: { atual: number; meta: number }) {
  const pct = meta > 0 ? Math.min(100, Math.round((atual / meta) * 100)) : 0;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 140 }}>
      <div style={{ flex: 1, height: 8, background: "var(--surface-3)", borderRadius: 99, overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: pct >= 100 ? "var(--green)" : "var(--gold)", borderRadius: 99 }} />
      </div>
      <span className="mono" style={{ fontSize: 13, color: "var(--ink-3)", width: 38, textAlign: "right" }}>{meta > 0 ? `${pct}%` : ""}</span>
    </div>
  );
}

/* ====================================================================
 * Metas
 * ================================================================== */
export function useMetas(mes: string) {
  const [metas, setMetas] = useState<Meta[] | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("metas").select("*").eq("mes", mes);
    if (error) console.warn("[Advox] metas:", error.message);
    setMetas((data ?? []) as Meta[]);
  }, [mes]);
  useEffect(() => { load(); }, [load]);
  return { metas, refresh: load };
}

/** Resumo da meta do mês para o Painel (da pessoa ou, para gestores, do time). */
export function MetaResumo({ leads, profileId }: { leads: UiLead[]; profileId?: string }) {
  const mes = primeiroDia();
  const { metas } = useMetas(mes);
  const minhas = (metas ?? []).filter(m => profileId ? m.profile_id === profileId : !!m.profile_id);
  const metaValor = minhas.reduce((s, m) => s + Number(m.valor), 0);
  if (!metas || metaValor === 0) return null;
  const fechadoMes = leads.filter(l => l.status === "fechado" && noMes(l.fechado_em, mes) && (!profileId || l.rep_id === profileId))
    .reduce((s, l) => s + Number(l.valor || 0), 0);
  return (
    <div style={{ minWidth: 220 }}>
      <div style={{ fontSize: 14, color: "var(--ink-3)" }}>Meta do mês</div>
      <div className="titulo mono" style={{ fontSize: 22, fontWeight: 600 }}>{fmtBRL(fechadoMes)} <span style={{ fontSize: 15, color: "var(--ink-3)", fontWeight: 500 }}>de {fmtBRL(metaValor)}</span></div>
      <Barra atual={fechadoMes} meta={metaValor} />
    </div>
  );
}

export function MetasTela() {
  const { profile } = useAuth();
  const [mes, setMes] = useState(primeiroDia());
  const pessoas = useTime();
  const revendas = useRevendas();
  const { metas, refresh } = useMetas(mes);
  const { leads } = useLiveLeads({});
  const [rascunho, setRascunho] = useState<Record<string, { valor: string; vendas: string }>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const podeRevenda = profile?.papel === "proprietario" || profile?.papel === "gerente" || profile?.papel === "admin";
  const consultores = (pessoas ?? []).filter(p => p.papel === "rep" && p.id !== profile?.id);

  const realizado = (filtro: (l: UiLead) => boolean) => {
    const fech = (leads ?? []).filter(l => l.status === "fechado" && noMes(l.fechado_em, mes) && filtro(l));
    return { valor: fech.reduce((s, l) => s + Number(l.valor || 0), 0), vendas: fech.length };
  };
  const metaDe = (k: { profile_id?: string; revenda_id?: string }) =>
    (metas ?? []).find(m => (k.profile_id && m.profile_id === k.profile_id) || (k.revenda_id && m.revenda_id === k.revenda_id));

  const salvar = async (k: { profile_id?: string; revenda_id?: string }, chave: string) => {
    const r = rascunho[chave]; if (!r || !profile?.empresa_id) return;
    const atual = metaDe(k);
    const payload = { valor: parseBRL(r.valor), vendas: parseInt(r.vendas || "0", 10) || 0 };
    const { error } = atual
      ? await supabase.from("metas").update(payload as never).eq("id", atual.id)
      : await supabase.from("metas").insert({ ...payload, ...k, mes, empresa_id: profile.empresa_id, created_by: profile.id } as never);
    setMsg(error ? `Não foi possível salvar: ${error.message}` : "Meta salva.");
    if (!error) { setRascunho(x => { const n = { ...x }; delete n[chave]; return n; }); refresh(); }
  };

  const linha = (chave: string, nome: string, sub: string, k: { profile_id?: string; revenda_id?: string }, filtro: (l: UiLead) => boolean) => {
    const m = metaDe(k);
    const r = rascunho[chave] ?? { valor: m ? String(m.valor).replace(".", ",") : "", vendas: m ? String(m.vendas) : "" };
    const real = realizado(filtro);
    const alterado = !!rascunho[chave];
    return (
      <tr key={chave} style={{ borderBottom: "1px solid var(--line)" }}>
        <td style={{ padding: "10px 14px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Avatar name={nome} size={28} />
            <div><div style={{ fontWeight: 600 }}>{nome}</div><div style={{ fontSize: 13, color: "var(--ink-3)" }}>{sub}</div></div>
          </div>
        </td>
        <td style={{ padding: "8px 10px" }}><input aria-label={`Meta em valor de ${nome}`} value={r.valor} onChange={e => setRascunho(x => ({ ...x, [chave]: { ...r, valor: e.target.value } }))} placeholder="R$ 0" inputMode="decimal" style={{ ...campo, width: 120 }} /></td>
        <td style={{ padding: "8px 10px" }}><input aria-label={`Meta de vendas de ${nome}`} value={r.vendas} onChange={e => setRascunho(x => ({ ...x, [chave]: { ...r, vendas: e.target.value.replace(/\D/g, "") } }))} placeholder="0" inputMode="numeric" style={{ ...campo, width: 70 }} /></td>
        <td className="mono" style={{ padding: "10px 14px", textAlign: "right" }}>{fmtBRL(real.valor)}<div style={{ fontSize: 13, color: "var(--ink-3)" }}>{real.vendas} {real.vendas === 1 ? "venda" : "vendas"}</div></td>
        <td style={{ padding: "10px 14px" }}><Barra atual={real.valor} meta={m ? Number(m.valor) : 0} /></td>
        <td style={{ padding: "8px 14px", textAlign: "right" }}>{alterado && <Btn size="sm" variant="primary" onClick={() => salvar(k, chave)}>Salvar</Btn>}</td>
      </tr>
    );
  };

  const cab = (
    <thead>
      <tr style={{ borderBottom: "1px solid var(--line)" }}>
        {["", "Meta em valor", "Vendas", "Realizado", "Andamento", ""].map((h, i) => (
          <th key={i} style={{ textAlign: i === 3 ? "right" : "left", padding: "9px 14px", fontWeight: 500, color: "var(--ink-3)", fontSize: 13 }}>{h}</th>
        ))}
      </tr>
    </thead>
  );

  return (
    <div className="page-pad" style={{ padding: "22px 24px", display: "flex", flexDirection: "column", gap: 16, maxWidth: 1100 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title" style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>Metas</h1>
          <div style={{ fontSize: 14, color: "var(--ink-3)", marginTop: 2 }}>Valor fechado no mês contra a meta de cada pessoa e revenda.</div>
        </div>
        <SeletorMes mes={mes} setMes={setMes} />
      </div>
      {msg && <div style={{ fontSize: 14, color: "var(--ink-3)" }}>{msg}</div>}
      {podeRevenda && revendas.length > 0 && (
        <Section title="Revendas" noPad>
          <div className="scroll-x"><table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>{cab}<tbody>
            {revendas.map(r => linha(`r:${r.id}`, r.nome, "Revenda", { revenda_id: r.id }, l => l.revenda_id === r.id))}
          </tbody></table></div>
        </Section>
      )}
      <Section title="Consultores" noPad>
        {pessoas === null ? <div style={{ padding: 16, color: "var(--ink-3)" }}>Carregando…</div> : consultores.length === 0
          ? <Empty icon={<Ic.Users size={18} />} title="Nenhum consultor no seu time" />
          : <div className="scroll-x"><table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>{cab}<tbody>
              {consultores.map(p => linha(`p:${p.id}`, p.nome, rotuloPapel(p.papel), { profile_id: p.id }, l => l.rep_id === p.id))}
            </tbody></table></div>}
      </Section>
    </div>
  );
}

/* ====================================================================
 * Comissões
 * ================================================================== */
function regraPara(regras: Regra[], operadora: string, produto: Produto, tipo: TipoVenda): Regra | undefined {
  const ativas = regras.filter(r => r.ativo && r.operadora === operadora && r.produto === produto);
  return ativas.find(r => r.tipo_venda === tipo) ?? ativas.find(r => r.tipo_venda === null);
}

type LinhaComissao = { lead: UiLead; valor: number; estorno: boolean; detalhe: string };

/** Comissão de cada venda fechada no mês e estornos de cancelamentos no prazo. */
export function calcularComissoes(leads: UiLead[], itens: Item[], regras: Regra[], mes: string): LinhaComissao[] {
  const linhas: LinhaComissao[] = [];
  for (const l of leads) {
    if (l.status !== "fechado") continue;
    const its = itens.filter(i => i.lead_id === l.id);
    const base = its.length ? its : [{ produto: "movel" as Produto, tipo_venda: (l.tipo_negocio === "renovacao" ? "renovacao" : "nova") as TipoVenda, quantidade: 1, valor_unit: Number(l.valor || 0) } as Item];
    let total = 0; let semRegra = 0;
    for (const i of base) {
      const r = regraPara(regras, l.operadora, i.produto, i.tipo_venda);
      if (!r) { semRegra++; continue; }
      total += Number(i.valor_unit) * i.quantidade * Number(r.percentual) / 100 + Number(r.valor_fixo) * i.quantidade;
    }
    const detalhe = semRegra ? `${semRegra} ${semRegra === 1 ? "item sem regra" : "itens sem regra"}` : `${base.length} ${base.length === 1 ? "item" : "itens"}`;
    if (noMes(l.fechado_em, mes)) linhas.push({ lead: l, valor: total, estorno: false, detalhe });
    if (l.pos_venda === "cancelado" && noMes(l.pos_venda_em, mes) && l.fechado_em && l.pos_venda_em) {
      const dias = (new Date(l.pos_venda_em).getTime() - new Date(l.fechado_em).getTime()) / 86400000;
      const prazo = Math.max(0, ...base.map(i => regraPara(regras, l.operadora, i.produto, i.tipo_venda)?.estorno_dias ?? 0));
      if (dias <= prazo && total > 0) linhas.push({ lead: l, valor: -total, estorno: true, detalhe: `cancelado com ${Math.round(dias)} dias` });
    }
  }
  return linhas;
}

export function ComissoesTela() {
  const { profile } = useAuth();
  const gestor = ehGestor(profile?.papel);
  const dono = profile?.papel === "proprietario" || profile?.papel === "admin";
  const [mes, setMes] = useState(primeiroDia());
  const { leads } = useLiveLeads(gestor ? {} : { repId: profile?.id });
  const ids = useMemo(() => (leads ?? []).filter(l => l.status === "fechado").map(l => l.id), [leads]);
  const { itens } = useItens(leads ? ids : null);
  const [regras, setRegras] = useState<Regra[] | null>(null);
  const [aba, setAba] = useState<"extrato" | "regras">("extrato");
  const carregarRegras = useCallback(async () => {
    const { data, error } = await supabase.from("regras_comissao").select("*").order("operadora").order("produto");
    if (error) console.warn("[Advox] regras_comissao:", error.message);
    setRegras((data ?? []) as Regra[]);
  }, []);
  useEffect(() => { carregarRegras(); }, [carregarRegras]);

  const linhas = leads && itens && regras ? calcularComissoes(leads, itens, regras, mes) : null;
  const porPessoa = new Map<string, { nome: string; total: number; vendas: number; estornos: number }>();
  for (const x of linhas ?? []) {
    const k = x.lead.rep_id; const nome = x.lead.rep?.nome ?? "Sem consultor";
    const a = porPessoa.get(k) ?? { nome, total: 0, vendas: 0, estornos: 0 };
    a.total += x.valor; if (x.estorno) a.estornos++; else a.vendas++;
    porPessoa.set(k, a);
  }

  return (
    <div className="page-pad" style={{ padding: "22px 24px", display: "flex", flexDirection: "column", gap: 16, maxWidth: 1100 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title" style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>Comissões</h1>
          <div style={{ fontSize: 14, color: "var(--ink-3)", marginTop: 2 }}>Calculadas pelas regras da empresa sobre as linhas e produtos de cada venda fechada.</div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <div className="seg-rola" style={{ display: "inline-flex", background: "var(--surface-3)", border: "1px solid var(--line)", borderRadius: 8, padding: 2 }}>
            {([["extrato", "Extrato do mês"], ["regras", "Regras"]] as const).map(([id, rot]) => (
              <button key={id} onClick={() => setAba(id)} aria-pressed={aba === id} style={{ padding: "6px 12px", border: 0, borderRadius: 6, font: "inherit", fontSize: 13, fontWeight: 500, cursor: "pointer", background: aba === id ? "var(--surface)" : "transparent", color: aba === id ? "var(--ink)" : "var(--ink-3)" }}>{rot}</button>
            ))}
          </div>
          {aba === "extrato" && <SeletorMes mes={mes} setMes={setMes} />}
        </div>
      </div>

      {aba === "regras" ? <RegrasComissao regras={regras} podeEditar={dono} onMudou={carregarRegras} /> : linhas === null ? (
        <div style={{ color: "var(--ink-3)" }}>Calculando…</div>
      ) : (
        <>
          {(regras ?? []).length === 0 && (
            <div style={{ padding: "12px 14px", borderRadius: 8, background: "var(--amber-soft)", border: "1px solid var(--amber-border)", fontSize: 14 }}>
              Nenhuma regra de comissão cadastrada. {dono ? "Cadastre na aba Regras." : "Peça ao proprietário da empresa para cadastrar."}
            </div>
          )}
          {gestor && porPessoa.size > 0 && (
            <Section title="Total por consultor" noPad>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <tbody>
                  {[...porPessoa.values()].sort((a, b) => b.total - a.total).map(p => (
                    <tr key={p.nome} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "10px 14px", fontWeight: 600 }}>{p.nome}</td>
                      <td style={{ padding: "10px 14px", color: "var(--ink-3)" }}>{p.vendas} {p.vendas === 1 ? "venda" : "vendas"}{p.estornos ? `, ${p.estornos} ${p.estornos === 1 ? "estorno" : "estornos"}` : ""}</td>
                      <td className="mono" style={{ padding: "10px 14px", textAlign: "right", fontWeight: 600 }}>{fmtBRL(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}
          <Section title="Extrato" subtitle={`Total do mês: ${fmtBRL(linhas.reduce((s, x) => s + x.valor, 0))}`} noPad>
            {linhas.length === 0 ? <div style={{ padding: 16, color: "var(--ink-4)" }}>Nenhuma venda fechada neste mês.</div> : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <tbody>
                  {linhas.map((x, i) => (
                    <tr key={x.lead.id + i} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "10px 14px" }}><div style={{ fontWeight: 600 }}>{x.lead.empresa}</div><div style={{ fontSize: 13, color: "var(--ink-3)" }}>{x.lead.operadora}, {x.detalhe}{gestor && x.lead.rep?.nome ? `, ${x.lead.rep.nome}` : ""}</div></td>
                      <td style={{ padding: "10px 14px", color: x.estorno ? "var(--rose)" : "var(--ink-3)" }}>{x.estorno ? "Estorno" : "Venda"}</td>
                      <td className="mono" style={{ padding: "10px 14px", textAlign: "right", fontWeight: 600, color: x.estorno ? "var(--rose)" : "var(--ink)" }}>{fmtBRL(x.valor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

function RegrasComissao({ regras, podeEditar, onMudou }: { regras: Regra[] | null; podeEditar: boolean; onMudou: () => void }) {
  const { profile } = useAuth();
  const [nova, setNova] = useState({ operadora: "Vivo", produto: "movel" as Produto, tipo: "" as TipoVenda | "", pct: "", fixo: "", estorno: "180" });
  const [erro, setErro] = useState<string | null>(null);
  const adicionar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.empresa_id) { setErro("Seu perfil não está ligado a uma empresa."); return; }
    const { error } = await supabase.from("regras_comissao").insert({
      empresa_id: profile.empresa_id, operadora: nova.operadora, produto: nova.produto, tipo_venda: nova.tipo || null,
      percentual: parseBRL(nova.pct), valor_fixo: parseBRL(nova.fixo), estorno_dias: parseInt(nova.estorno, 10) || 0,
    } as never);
    if (error) { setErro(error.message); return; }
    setErro(null); setNova(n => ({ ...n, pct: "", fixo: "" })); onMudou();
  };
  const alternar = async (r: Regra) => { await supabase.from("regras_comissao").update({ ativo: !r.ativo } as never).eq("id", r.id); onMudou(); };
  const remover = async (r: Regra) => { await supabase.from("regras_comissao").delete().eq("id", r.id); onMudou(); };
  return (
    <Section title="Regras de comissão" subtitle="Percentual sobre o valor mensal, mais um valor fixo por unidade. Cancelamento dentro do prazo gera estorno." noPad>
      {(regras ?? []).length > 0 && (
        <div className="scroll-x"><table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr style={{ borderBottom: "1px solid var(--line)" }}>
            {["Operadora", "Produto", "Tipo de venda", "Percentual", "Fixo por unidade", "Prazo de estorno", ""].map((h, i) => (
              <th key={i} style={{ textAlign: "left", padding: "9px 14px", fontWeight: 500, color: "var(--ink-3)", fontSize: 13 }}>{h}</th>
            ))}
          </tr></thead>
          <tbody>
            {(regras ?? []).map(r => (
              <tr key={r.id} style={{ borderBottom: "1px solid var(--line)", opacity: r.ativo ? 1 : 0.5 }}>
                <td style={{ padding: "9px 14px", fontWeight: 600 }}>{r.operadora}</td>
                <td style={{ padding: "9px 14px" }}>{ROTULO_PRODUTO[r.produto]}</td>
                <td style={{ padding: "9px 14px" }}>{r.tipo_venda ? ROTULO_TIPO_VENDA[r.tipo_venda] : "Qualquer"}</td>
                <td className="mono" style={{ padding: "9px 14px" }}>{Number(r.percentual).toLocaleString("pt-BR")}%</td>
                <td className="mono" style={{ padding: "9px 14px" }}>{fmtBRL(Number(r.valor_fixo))}</td>
                <td style={{ padding: "9px 14px" }}>{r.estorno_dias} dias</td>
                <td style={{ padding: "9px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                  {podeEditar && <><Btn size="sm" variant="ghost" onClick={() => alternar(r)}>{r.ativo ? "Desativar" : "Ativar"}</Btn><Btn size="sm" variant="ghost" onClick={() => remover(r)}>Excluir</Btn></>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {podeEditar ? (
        <form onSubmit={adicionar} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8, padding: 14, alignItems: "end" }}>
          <Field label="Operadora"><Select value={nova.operadora} onChange={e => setNova({ ...nova, operadora: e.target.value })} options={OPERADORAS_LIST as string[]} /></Field>
          <Field label="Produto"><Select value={nova.produto} onChange={e => setNova({ ...nova, produto: e.target.value as Produto })} options={(Object.keys(ROTULO_PRODUTO) as Produto[]).map(p => ({ value: p, label: ROTULO_PRODUTO[p] }))} /></Field>
          <Field label="Tipo de venda"><Select value={nova.tipo} onChange={e => setNova({ ...nova, tipo: e.target.value as TipoVenda | "" })} options={[{ value: "", label: "Qualquer" }, ...(Object.keys(ROTULO_TIPO_VENDA) as TipoVenda[]).map(t => ({ value: t, label: ROTULO_TIPO_VENDA[t] }))]} /></Field>
          <Field label="Percentual"><input value={nova.pct} onChange={e => setNova({ ...nova, pct: e.target.value })} placeholder="Ex.: 80" inputMode="decimal" style={campo} /></Field>
          <Field label="Fixo por unidade"><input value={nova.fixo} onChange={e => setNova({ ...nova, fixo: e.target.value })} placeholder="R$ 0" inputMode="decimal" style={campo} /></Field>
          <Field label="Estorno (dias)"><input value={nova.estorno} onChange={e => setNova({ ...nova, estorno: e.target.value.replace(/\D/g, "") })} inputMode="numeric" style={campo} /></Field>
          <Btn type="submit" variant="primary" size="sm" icon={<Ic.Plus size={13} />}>Adicionar regra</Btn>
        </form>
      ) : <div style={{ padding: 14, fontSize: 14, color: "var(--ink-3)" }}>Só o proprietário da empresa altera as regras.</div>}
      {erro && <div style={{ padding: "0 14px 12px", color: "var(--rose)", fontSize: 13 }}>{erro}</div>}
    </Section>
  );
}

/* ====================================================================
 * Relatórios
 * ================================================================== */
export function RelatoriosTela() {
  const { profile } = useAuth();
  const gestor = ehGestor(profile?.papel) || profile?.papel === "admin";
  const { leads } = useLiveLeads(gestor ? {} : { repId: profile?.id });
  const [periodo, setPeriodo] = useState<"30" | "90" | "365">("90");
  const desde = Date.now() - Number(periodo) * 86400000;
  const lista = (leads ?? []).filter(l => new Date(l.created_at).getTime() >= desde);
  const fechados = lista.filter(l => l.status === "fechado");
  const perdidos = lista.filter(l => l.status === "perdido");
  const decididos = fechados.length + perdidos.length;
  const ciclo = fechados.filter(l => l.fechado_em).map(l => (new Date(l.fechado_em!).getTime() - new Date(l.created_at).getTime()) / 86400000);
  const cicloMedio = ciclo.length ? Math.round(ciclo.reduce((a, b) => a + b, 0) / ciclo.length) : null;
  const motivos = MOTIVOS_PERDA.map(m => ({ m, n: perdidos.filter(l => l.motivo_perda === m).length })).filter(x => x.n > 0);
  const semMotivo = perdidos.filter(l => !l.motivo_perda || !(MOTIVOS_PERDA as readonly string[]).includes(l.motivo_perda)).length;
  const maxMotivo = Math.max(1, ...motivos.map(x => x.n), semMotivo);
  const porOperadora = (OPERADORAS_LIST as Operadora[]).map(op => {
    const ls = lista.filter(l => l.operadora === op);
    const f = ls.filter(l => l.status === "fechado");
    return { op, total: ls.length, fechados: f.length, valor: f.reduce((s, l) => s + Number(l.valor || 0), 0) };
  });
  const porConsultor = new Map<string, { nome: string; total: number; fechados: number; perdidos: number; valor: number; parados: number }>();
  for (const l of lista) {
    const k = l.rep_id; const a = porConsultor.get(k) ?? { nome: l.rep?.nome ?? "Sem consultor", total: 0, fechados: 0, perdidos: 0, valor: 0, parados: 0 };
    a.total++; if (l.status === "fechado") { a.fechados++; a.valor += Number(l.valor || 0); } if (l.status === "perdido") a.perdidos++;
    if (estaParado(l)) a.parados++;
    porConsultor.set(k, a);
  }
  const parados = (leads ?? []).filter(estaParado);
  const numero = (rot: string, val: string, nota: string) => (
    <div><div style={{ fontSize: 14, color: "var(--ink-3)" }}>{rot}</div><div className="titulo mono" style={{ fontSize: 28, fontWeight: 600, lineHeight: 1.15 }}>{val}</div><div style={{ fontSize: 13, color: "var(--ink-3)" }}>{nota}</div></div>
  );
  const th = (h: string, i: number) => <th key={h} style={{ textAlign: i === 0 ? "left" : "right", padding: "9px 14px", fontWeight: 500, color: "var(--ink-3)", fontSize: 13 }}>{h}</th>;
  return (
    <div className="page-pad" style={{ padding: "22px 24px", display: "flex", flexDirection: "column", gap: 16, maxWidth: 1200 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title" style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>Relatórios</h1>
          <div style={{ fontSize: 14, color: "var(--ink-3)", marginTop: 2 }}>Leads criados no período.</div>
        </div>
        <div className="seg-rola" style={{ display: "inline-flex", background: "var(--surface-3)", border: "1px solid var(--line)", borderRadius: 8, padding: 2 }}>
          {([["30", "30 dias"], ["90", "90 dias"], ["365", "12 meses"]] as const).map(([id, rot]) => (
            <button key={id} onClick={() => setPeriodo(id)} aria-pressed={periodo === id} style={{ padding: "6px 12px", border: 0, borderRadius: 6, font: "inherit", fontSize: 13, fontWeight: 500, cursor: "pointer", background: periodo === id ? "var(--surface)" : "transparent", color: periodo === id ? "var(--ink)" : "var(--ink-3)" }}>{rot}</button>
          ))}
        </div>
      </div>
      {leads === null ? <div style={{ color: "var(--ink-3)" }}>Carregando…</div> : (
        <>
          <section style={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "14px 40px" }}>
              {numero("Taxa de fechamento", decididos ? `${Math.round((fechados.length / decididos) * 100)}%` : "—", `${fechados.length} fechados e ${perdidos.length} perdidos`)}
              {numero("Valor fechado", fmtBRL(fechados.reduce((s, l) => s + Number(l.valor || 0), 0)), `${lista.length} leads criados`)}
              {numero("Tempo médio de venda", cicloMedio === null ? "—" : `${cicloMedio} ${cicloMedio === 1 ? "dia" : "dias"}`, "da criação ao fechamento")}
              {numero("Leads parados", String(parados.length), "sem mudar de etapa no prazo")}
            </div>
            <Funil leads={lista} />
          </section>
          <div className="grid-2col" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "start" }}>
            <Section title="Por que perdemos" subtitle={`${perdidos.length} ${perdidos.length === 1 ? "lead perdido" : "leads perdidos"}`}>
              {perdidos.length === 0 ? <div style={{ color: "var(--ink-4)", fontSize: 14 }}>Nenhum lead perdido no período.</div> : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {[...motivos, ...(semMotivo ? [{ m: "Sem motivo informado", n: semMotivo }] : [])].sort((a, b) => b.n - a.n).map(x => (
                    <div key={x.m}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span>{x.m}</span><span className="mono">{x.n}</span></div>
                      <div style={{ height: 6, background: "var(--surface-3)", borderRadius: 99, marginTop: 3 }}><div style={{ width: `${(x.n / maxMotivo) * 100}%`, height: "100%", background: "var(--pc-perdido)", borderRadius: 99 }} /></div>
                    </div>
                  ))}
                </div>
              )}
            </Section>
            <Section title="Por operadora atual do cliente" noPad>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead><tr style={{ borderBottom: "1px solid var(--line)" }}>{["Operadora", "Leads", "Fechados", "Valor"].map(th)}</tr></thead>
                <tbody>
                  {porOperadora.map(o => (
                    <tr key={o.op} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "9px 14px", fontWeight: 600 }}>{o.op}</td>
                      <td className="mono" style={{ padding: "9px 14px", textAlign: "right" }}>{o.total}</td>
                      <td className="mono" style={{ padding: "9px 14px", textAlign: "right" }}>{o.fechados}</td>
                      <td className="mono" style={{ padding: "9px 14px", textAlign: "right" }}>{fmtBRL(o.valor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          </div>
          {gestor && (
            <Section title="Por consultor" noPad>
              <div className="scroll-x"><table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead><tr style={{ borderBottom: "1px solid var(--line)" }}>{["Consultor", "Leads", "Fechados", "Perdidos", "Taxa", "Parados", "Valor fechado"].map(th)}</tr></thead>
                <tbody>
                  {[...porConsultor.values()].sort((a, b) => b.valor - a.valor).map(c => {
                    const dec = c.fechados + c.perdidos;
                    return (
                      <tr key={c.nome} style={{ borderBottom: "1px solid var(--line)" }}>
                        <td style={{ padding: "9px 14px", fontWeight: 600 }}>{c.nome}</td>
                        <td className="mono" style={{ padding: "9px 14px", textAlign: "right" }}>{c.total}</td>
                        <td className="mono" style={{ padding: "9px 14px", textAlign: "right" }}>{c.fechados}</td>
                        <td className="mono" style={{ padding: "9px 14px", textAlign: "right" }}>{c.perdidos}</td>
                        <td className="mono" style={{ padding: "9px 14px", textAlign: "right" }}>{dec ? `${Math.round((c.fechados / dec) * 100)}%` : "—"}</td>
                        <td className="mono" style={{ padding: "9px 14px", textAlign: "right", color: c.parados ? "var(--amber-text)" : undefined }}>{c.parados}</td>
                        <td className="mono" style={{ padding: "9px 14px", textAlign: "right", fontWeight: 600 }}>{fmtBRL(c.valor)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            </Section>
          )}
        </>
      )}
    </div>
  );
}

/* ====================================================================
 * Proposta para imprimir / salvar em PDF
 * ================================================================== */
export function PropostaModal({ lead, onClose }: { lead: UiLead; onClose: () => void }) {
  const { profile } = useAuth();
  const { itens } = useItens([lead.id]);
  const [revenda, setRevenda] = useState<{ nome: string; logo_url: string | null; cnpj: string | null } | null>(null);
  const [validade, setValidade] = useState("15");
  const [condicoes, setCondicoes] = useState("Preços mensais por unidade. Ativação sujeita à análise de crédito da operadora.");
  useEffect(() => {
    supabase.from("revendas").select("nome, logo_url, cnpj").eq("id", lead.revenda_id).maybeSingle()
      .then(({ data }) => setRevenda(data as typeof revenda));
  }, [lead.revenda_id]);
  const lista = itens ?? [];
  const total = lista.length ? totalItens(lista) : Number(lead.valor || 0);
  const hoje = new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
  return (
    <div onClick={onClose} className="modal-backdrop" style={{ position: "fixed", inset: 0, zIndex: 100, background: "oklch(0.10 0.04 250 / 0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div onClick={e => e.stopPropagation()} className="modal-shell fade-up" style={{ width: 860, maxWidth: "100%", maxHeight: "92vh", background: "var(--surface)", border: "1px solid var(--line-2)", borderRadius: 10, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div className="nao-imprimir" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <strong style={{ flex: 1 }}>Proposta para {lead.empresa}</strong>
          <label style={{ fontSize: 13, color: "var(--ink-3)", display: "flex", alignItems: "center", gap: 6 }}>Validade (dias)
            <input value={validade} onChange={e => setValidade(e.target.value.replace(/\D/g, ""))} style={{ ...campo, width: 60, padding: "5px 8px" }} />
          </label>
          <Btn size="sm" variant="primary" icon={<Ic.Download size={13} />} onClick={() => window.print()}>Imprimir ou salvar PDF</Btn>
          <Btn size="sm" variant="ghost" onClick={onClose}>Fechar</Btn>
        </div>
        <div style={{ overflow: "auto", background: "var(--surface-2)", padding: 18 }}>
          <div className="proposta-impressao" style={{ background: "#fff", color: "#0e1a33", maxWidth: 760, margin: "0 auto", padding: "40px 44px", borderRadius: 6, fontFamily: "Barlow, system-ui, sans-serif", fontSize: 14, lineHeight: 1.5 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 20, borderBottom: "2px solid #01153f", paddingBottom: 16 }}>
              {revenda?.logo_url ? <img src={revenda.logo_url} alt={revenda.nome} style={{ height: 48, maxWidth: 200, objectFit: "contain" }} /> : <img src="/brand/advox-logo.png" alt="Advox Telecom" style={{ height: 44 }} />}
              <div style={{ textAlign: "right", fontSize: 13, color: "#33415c" }}>
                <div style={{ fontWeight: 600, color: "#0e1a33" }}>{revenda?.nome ?? ""}</div>
                {revenda?.cnpj && <div>CNPJ {revenda.cnpj}</div>}
                <div>{hoje}</div>
              </div>
            </div>
            <h1 style={{ fontSize: 26, margin: "22px 0 4px" }}>Proposta comercial</h1>
            <div style={{ color: "#33415c" }}>Para <strong style={{ color: "#0e1a33" }}>{lead.empresa}</strong>, aos cuidados de {lead.contato}{lead.cnpj ? `, CNPJ ${lead.cnpj}` : ""}</div>
            <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 22 }}>
              <thead><tr style={{ borderBottom: "1px solid #c9d1dd" }}>
                {["Produto", "Plano", "Tipo", "Qtd.", "Valor unitário", "Subtotal"].map((h, i) => <th key={h} style={{ textAlign: i >= 3 ? "right" : "left", padding: "8px 6px", fontWeight: 600, fontSize: 13 }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {(lista.length ? lista : [{ id: "x", produto: "movel", plano: null, quantidade: 1, valor_unit: Number(lead.valor || 0), tipo_venda: "nova" } as Item]).map(i => (
                  <tr key={i.id} style={{ borderBottom: "1px solid #e9edf3" }}>
                    <td style={{ padding: "8px 6px" }}>{ROTULO_PRODUTO[i.produto]}</td>
                    <td style={{ padding: "8px 6px" }}>{i.plano ?? ""}</td>
                    <td style={{ padding: "8px 6px" }}>{ROTULO_TIPO_VENDA[i.tipo_venda]}</td>
                    <td style={{ padding: "8px 6px", textAlign: "right" }}>{i.quantidade}</td>
                    <td style={{ padding: "8px 6px", textAlign: "right" }}>{fmtBRL(Number(i.valor_unit))}</td>
                    <td style={{ padding: "8px 6px", textAlign: "right" }}>{fmtBRL(Number(i.valor_unit) * i.quantidade)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr>
                <td colSpan={5} style={{ padding: "12px 6px", textAlign: "right", fontWeight: 600 }}>Total mensal</td>
                <td style={{ padding: "12px 6px", textAlign: "right", fontWeight: 700, fontSize: 18 }}>{fmtBRL(total)}</td>
              </tr></tfoot>
            </table>
            <div style={{ marginTop: 18 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Condições</div>
              <textarea className="nao-imprimir" value={condicoes} onChange={e => setCondicoes(e.target.value)} rows={3} style={{ ...campo, background: "#fff", color: "#0e1a33" }} />
              <div className="so-imprimir" style={{ whiteSpace: "pre-wrap" }}>{condicoes}</div>
              <div style={{ marginTop: 6 }}>Proposta válida por {validade || "15"} dias a partir de {hoje}.</div>
            </div>
            <div style={{ marginTop: 48, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 40 }}>
              <div style={{ borderTop: "1px solid #0e1a33", paddingTop: 6, fontSize: 13 }}>{profile?.nome}<br />{revenda?.nome}</div>
              <div style={{ borderTop: "1px solid #0e1a33", paddingTop: 6, fontSize: 13 }}>{lead.contato}<br />{lead.empresa}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ====================================================================
 * Importar planilha (CSV)
 * ================================================================== */
function lerCSV(texto: string): string[][] {
  const sep = (texto.split("\n")[0].match(/;/g)?.length ?? 0) > (texto.split("\n")[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const linhas: string[][] = []; let campoAtual = ""; let linha: string[] = []; let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campoAtual += '"'; i++; }
      else if (c === '"') aspas = false;
      else campoAtual += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campoAtual); campoAtual = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campoAtual); campoAtual = "";
      if (linha.some(x => x.trim())) linhas.push(linha);
      linha = [];
    } else campoAtual += c;
  }
  linha.push(campoAtual); if (linha.some(x => x.trim())) linhas.push(linha);
  return linhas;
}

const CAMPOS_IMPORT: { id: string; rotulo: string; apelidos: string[] }[] = [
  { id: "empresa", rotulo: "Empresa", apelidos: ["empresa", "razao social", "razão social", "nome fantasia", "cliente"] },
  { id: "contato", rotulo: "Contato", apelidos: ["contato", "nome", "responsavel", "responsável"] },
  { id: "telefone", rotulo: "Telefone", apelidos: ["telefone", "celular", "whatsapp", "fone"] },
  { id: "email", rotulo: "E-mail", apelidos: ["email", "e-mail"] },
  { id: "cnpj", rotulo: "CNPJ", apelidos: ["cnpj", "cpf/cnpj", "documento"] },
  { id: "cidade", rotulo: "Cidade", apelidos: ["cidade", "municipio", "município"] },
  { id: "uf", rotulo: "UF", apelidos: ["uf", "estado"] },
  { id: "operadora", rotulo: "Operadora", apelidos: ["operadora", "operadora atual"] },
  { id: "valor", rotulo: "Valor", apelidos: ["valor", "valor mensal", "fatura", "ticket"] },
  { id: "fim_fidelidade", rotulo: "Fim da fidelidade", apelidos: ["fim fidelidade", "fim da fidelidade", "fidelidade", "vencimento"] },
];
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function dataBR(v: string): string | null {
  const t = v.trim(); if (!t) return null;
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) { const ano = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${ano}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function ImportarLeadsModal({ onClose }: { onClose: () => void }) {
  const { profile } = useAuth();
  const [linhas, setLinhas] = useState<string[][] | null>(null);
  const [mapa, setMapa] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);

  const ler = (f: File) => {
    const leitor = new FileReader();
    leitor.onload = () => {
      const tab = lerCSV(String(leitor.result ?? ""));
      setLinhas(tab);
      const cab = (tab[0] ?? []).map(semAcento);
      const m: Record<string, number> = {};
      for (const c of CAMPOS_IMPORT) { const idx = cab.findIndex(h => c.apelidos.some(a => h === semAcento(a))); if (idx >= 0) m[c.id] = idx; }
      setMapa(m);
    };
    leitor.readAsText(f, "utf-8");
  };

  const dados = (linhas ?? []).slice(1);
  const valor = (l: string[], campo: string) => (mapa[campo] !== undefined ? (l[mapa[campo]] ?? "").trim() : "");
  const operadoraDe = (v: string): Operadora => (OPERADORAS_LIST as Operadora[]).find(o => semAcento(o) === semAcento(v)) ?? "Vivo";

  const importar = async () => {
    if (!profile?.revenda_id) { setResultado("Seu perfil não está ligado a uma revenda."); return; }
    setBusy(true);
    const registros = dados.filter(l => valor(l, "empresa")).map(l => ({
      empresa: valor(l, "empresa"), contato: valor(l, "contato") || valor(l, "empresa"),
      telefone: normalizaTelefone(valor(l, "telefone")), email: valor(l, "email") || null, cnpj: valor(l, "cnpj") || null,
      cidade: valor(l, "cidade") || null, uf: valor(l, "uf").toUpperCase().slice(0, 2) || null,
      operadora: operadoraDe(valor(l, "operadora")), valor: parseBRL(valor(l, "valor")),
      fim_fidelidade: dataBR(valor(l, "fim_fidelidade")), status: "novo" as const, origem: "Planilha",
      rep_id: profile.id, revenda_id: profile.revenda_id,
    }));
    let ok = 0; const erros: string[] = [];
    for (let i = 0; i < registros.length; i += 100) {
      const { error } = await supabase.from("leads").insert(registros.slice(i, i + 100) as never);
      if (error) erros.push(error.message); else ok += Math.min(100, registros.length - i);
    }
    setBusy(false);
    setResultado(erros.length ? `${ok} leads importados. Erro: ${erros[0]}` : `${ok} leads importados. Eles estão no seu funil, na etapa Novo lead.`);
  };

  return (
    <div onClick={onClose} className="modal-backdrop" style={{ position: "fixed", inset: 0, zIndex: 100, background: "oklch(0.10 0.04 250 / 0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div onClick={e => e.stopPropagation()} className="modal-shell fade-up" style={{ width: 760, maxWidth: "100%", maxHeight: "90vh", background: "var(--surface)", border: "1px solid var(--line-2)", borderRadius: 10, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center" }}>
          <strong style={{ flex: 1, fontSize: 16 }}>Importar planilha de clientes</strong>
          <Btn size="sm" variant="ghost" onClick={onClose}>Fechar</Btn>
        </div>
        <div style={{ padding: 18, overflow: "auto", display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ fontSize: 14, color: "var(--ink-2)" }}>
            No Excel, use <strong>Arquivo, Salvar como, CSV</strong>. A primeira linha precisa ter os nomes das colunas (empresa, contato, telefone, operadora, valor, fim da fidelidade…). Os leads entram no seu funil, na etapa Novo lead.
          </div>
          <input type="file" accept=".csv,text/csv" onChange={e => e.target.files?.[0] && ler(e.target.files[0])} />
          {linhas && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 8 }}>
                {CAMPOS_IMPORT.map(c => (
                  <Field key={c.id} label={c.rotulo}>
                    <Select value={mapa[c.id] !== undefined ? String(mapa[c.id]) : ""} onChange={e => setMapa(m => { const n = { ...m }; if (e.target.value === "") delete n[c.id]; else n[c.id] = Number(e.target.value); return n; })}
                      options={[{ value: "", label: "Não importar" }, ...(linhas[0] ?? []).map((h, i) => ({ value: String(i), label: h || `Coluna ${i + 1}` }))]} />
                  </Field>
                ))}
              </div>
              <div style={{ fontSize: 14 }}><strong>{dados.filter(l => valor(l, "empresa")).length}</strong> linhas com empresa preenchida. Prévia:</div>
              <div className="scroll-x" style={{ border: "1px solid var(--line)", borderRadius: 8 }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr>{["Empresa", "Contato", "Telefone", "Operadora", "Valor", "Fidelidade"].map(h => <th key={h} style={{ textAlign: "left", padding: "7px 10px", color: "var(--ink-3)", fontWeight: 500 }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {dados.slice(0, 5).map((l, i) => (
                      <tr key={i} style={{ borderTop: "1px solid var(--line)" }}>
                        <td style={{ padding: "7px 10px" }}>{valor(l, "empresa")}</td>
                        <td style={{ padding: "7px 10px" }}>{valor(l, "contato")}</td>
                        <td style={{ padding: "7px 10px" }}>{valor(l, "telefone")}</td>
                        <td style={{ padding: "7px 10px" }}>{operadoraDe(valor(l, "operadora"))}</td>
                        <td style={{ padding: "7px 10px" }}>{fmtBRL(parseBRL(valor(l, "valor")))}</td>
                        <td style={{ padding: "7px 10px" }}>{dataBR(valor(l, "fim_fidelidade")) ?? ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <Btn variant="primary" disabled={busy || mapa.empresa === undefined || !!resultado} onClick={importar}>{busy ? "Importando…" : "Importar leads"}</Btn>
                {mapa.empresa === undefined && <span style={{ fontSize: 13, color: "var(--rose)" }}>Escolha qual coluna é a Empresa.</span>}
              </div>
            </>
          )}
          {resultado && <div style={{ padding: "10px 14px", borderRadius: 8, background: "var(--surface-2)", fontSize: 14 }}>{resultado}</div>}
        </div>
      </div>
    </div>
  );
}


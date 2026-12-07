import React, { useState, useEffect } from "react";
import { Ic } from "./icons";
import { Avatar, Badge, DesbloquearTopbar, Input, LogoAdvox, useIsMobile } from "./ui";
import { ModalDesbloquear } from "./modal";
import { RepDashboard, RepLeadDetail, RepTarefas, RepCasos } from "./rep";
import { CoordDashboard, CoordLeads, CoordCasos, CoordTarefas } from "./coord";
import { AdvDashboard, AdvCasoDetail, AdvPrazos } from "./adv";
import {
  AdminDashboard, AdminRepresentantes, AdminAdvogados, AdminAuditoria,
  AdminTodosLeads, AdminTodosCasos, AdminConfig, AdminRevendas,
} from "./admin";
import { PerfilScreen, NotifPanel } from "./shared";
import { MinhaAgenda } from "./agenda";
import { Clientes } from "./clientes";
import { PainelAdvoxChat } from "./advoxchat";
import { PersonaSwitcher, FaixaImpersonacao } from "./persona-switcher";
import { MeuTime, MinhasRevendas } from "./equipe";
import { PoliticaPrivacidade } from "./privacidade";
import {
  PIPELINE_COMERCIAL, PIPELINE_JURIDICO,
  type Persona, type Representante, type User as MockUser,
} from "./data";
import { useLiveNotificacoes, useRevendaInfo, useApplyRevendaTheme, rotuloPapel, type UiLead as Lead, type UiCaso as Caso } from "./lib/data-live";
import { RadarFidelidade, PosVendaTela, MetasTela, ComissoesTela, RelatoriosTela, rodarRadarDiario } from "./vendas";
import { useAuth, AuthGate, PendingApproval, AuthLoading, ProfileErrorScreen, NovaSenha, type Profile } from "./auth";

const PAPEL_TO_PERSONA: Record<Profile["papel"], Persona> = {
  rep: "rep",
  coord: "coord",
  gerente: "coord",
  proprietario: "coord",
  advogado: "adv",
  admin: "admin",
};

type NavItem = {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: string;
  sub?: string;
};

const NAV: Record<Persona, NavItem[]> = {
  rep: [
    { id: "dashboard",  label: "Painel",          icon: <Ic.Dashboard size={16} /> },
    { id: "agenda",     label: "Minha agenda",    icon: <Ic.Calendar size={16} /> },
    { id: "clientes",   label: "Clientes",        icon: <Ic.Users size={16} /> },
    { id: "fidelidade", label: "Fidelidade",      icon: <Ic.Clock size={16} /> },
    { id: "posvenda",   label: "Pós-venda",       icon: <Ic.Flag size={16} /> },
    { id: "tarefas",    label: "Tarefas",         icon: <Ic.Check size={16} /> },
    { id: "casos",      label: "Leads no jurídico", icon: <Ic.Scale size={16} /> },
    { id: "comissoes",  label: "Comissões",       icon: <Ic.Money size={16} /> },
    { id: "relatorios", label: "Relatórios",      icon: <Ic.Pipeline size={16} /> },
    { id: "advoxchat",  label: "Painel AdvoxChat", icon: <Ic.Whats size={16} /> },
  ],
  coord: [
    { id: "dashboard", label: "Painel",            icon: <Ic.Dashboard size={16} /> },
    { id: "agenda",    label: "Minha agenda",      icon: <Ic.Calendar size={16} /> },
    { id: "clientes",  label: "Clientes",          icon: <Ic.Briefcase size={16} /> },
    { id: "fidelidade", label: "Fidelidade",       icon: <Ic.Clock size={16} /> },
    { id: "posvenda",  label: "Pós-venda",         icon: <Ic.Flag size={16} /> },
    { id: "time",      label: "Meu time",          icon: <Ic.Users size={16} /> },
    { id: "leads",     label: "Leads da equipe",   icon: <Ic.Briefcase size={16} /> },
    { id: "casos",     label: "Leads no jurídico", icon: <Ic.Scale size={16} /> },
    { id: "tarefas",   label: "Tarefas da equipe", icon: <Ic.Check size={16} /> },
    { id: "metas",     label: "Metas",             icon: <Ic.Spark size={16} /> },
    { id: "comissoes", label: "Comissões",         icon: <Ic.Money size={16} /> },
    { id: "relatorios", label: "Relatórios",       icon: <Ic.Pipeline size={16} /> },
    { id: "advoxchat", label: "Painel AdvoxChat",  icon: <Ic.Whats size={16} /> },
  ],
  adv: [
    { id: "dashboard", label: "Painel",  icon: <Ic.Dashboard size={16} /> },
    { id: "prazos",    label: "Prazos",  icon: <Ic.Calendar size={16} /> },
  ],
  admin: [
    { id: "dashboard",      label: "Visão geral",     icon: <Ic.Dashboard size={16} /> },
    { id: "revendas",       label: "Revendas",        icon: <Ic.Building size={16} /> },
    { id: "representantes", label: "Pessoas",  icon: <Ic.Users size={16} /> },
    { id: "advogados",      label: "Advogados",       icon: <Ic.Gavel size={16} /> },
    { id: "leads",          label: "Todos os leads",  icon: <Ic.Briefcase size={16} /> },
    { id: "casos",          label: "Todos os casos",  icon: <Ic.Scale size={16} /> },
    { id: "advoxchat",      label: "Painel AdvoxChat", icon: <Ic.Whats size={16} /> },
    { id: "auditoria",      label: "Auditoria",       icon: <Ic.Audit size={16} /> },
    { id: "config",         label: "Configurações",   icon: <Ic.Settings size={16} /> },
  ],
};

export function App() {
  const { loading, session, profile, profileError, recuperandoSenha } = useAuth();

  // Página pública (link exigido pela Chrome Web Store), com ou sem login.
  if (window.location.pathname.replace(/\/$/, "") === "/privacidade") return <PoliticaPrivacidade />;

  // Veio do link "Esqueci minha senha": primeiro define a senha nova.
  if (recuperandoSenha && session) return <NovaSenha />;
  if (recuperandoSenha && loading) return <AuthLoading />;

  // Render otimista: se já temos profile ativo do cache, mostra a app
  // imediato. onAuthStateChange confirma a session em background — se
  // a session for inválida, o provider derruba pro AuthGate.
  if (profile && profile.status === "ativo") return <AppInner profile={profile} />;

  if (loading) return <AuthLoading />;
  if (!session) return <AuthGate />;
  if (profileError) return <ProfileErrorScreen />;
  if (!profile) return <AuthLoading />;
  return <PendingApproval />;
}

function AppInner({ profile }: { profile: Profile }) {
  const persona: Persona = PAPEL_TO_PERSONA[profile.papel] ?? "rep";
  // Proprietário tem a tela de revendas da empresa.
  const navItems: NavItem[] = profile.papel === "proprietario"
    ? NAV.coord.flatMap(n => n.id === "time" ? [n, { id: "revendas", label: "Revendas", icon: <Ic.Building size={16} /> }] : [n])
    : NAV[persona];
  // A extensão abre o painel com ?painel=advoxchat&aba=… (ver main.tsx).
  const [inicio] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    return q.get("painel") === "advoxchat" ? { route: "advoxchat", aba: q.get("aba") ?? undefined } : null;
  });
  const [route, setRoute] = useState(inicio?.route ?? "dashboard");
  const [openLead, setOpenLead] = useState<Lead | null>(null);
  const [openCaso, setOpenCaso] = useState<Caso | null>(null);
  const [modal, setModal] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [coordFocusRep, setCoordFocusRep] = useState<string | undefined>(undefined);
  const isMobile = useIsMobile();

  // Branding por revenda (logo + cor primária)
  const { info: revendaInfo } = useRevendaInfo(profile.revenda_id);
  useApplyRevendaTheme(revendaInfo?.cor_primaria ?? null);

  // user: derived from real profile, falling back to mock fields for screens
  // that still reference mock-only fields (revenda label, etc.)
  const user: MockUser = {
    nome: profile.nome,
    papel: rotuloPapel(profile.papel),
    email: profile.email,
    revenda: profile.revenda_id ? (revendaInfo?.nome ?? "—") : undefined,
    oab: profile.oab ?? undefined,
    uf: profile.uf ?? "—",
    whats: profile.whats ?? "—",
  };

  const primeiraPersona = React.useRef(true);
  useEffect(() => {
    if (primeiraPersona.current) { primeiraPersona.current = false; return; }
    setRoute("dashboard"); setOpenLead(null); setOpenCaso(null); setCoordFocusRep(undefined);
  }, [persona]);
  // Limpa ?painel=… da URL depois de usar (recarregar não volta para lá).
  useEffect(() => {
    if (inicio) window.history.replaceState(null, "", window.location.pathname);
  }, [inicio]);
  useEffect(() => { if (!isMobile) setDrawerOpen(false); }, [isMobile]);
  // Radar de fidelidade: cria as tarefas de ligação do dia (uma vez por dia).
  useEffect(() => { if (persona === "rep" || persona === "coord") rodarRadarDiario(); }, [persona]);
  useEffect(() => { setDrawerOpen(false); }, [route, persona, openLead, openCaso]);

  const renderMain = () => {
    if (openLead) return <RepLeadDetail lead={openLead} onBack={() => setOpenLead(null)} onOpenDesbloq={() => setModal(true)} />;
    if (openCaso) return <AdvCasoDetail caso={openCaso} onBack={() => setOpenCaso(null)} />;

    if (persona === "rep") {
      if (route === "dashboard")  return <RepDashboard onOpenLead={setOpenLead} onOpenDesbloq={() => setModal(true)} />;
      if (route === "agenda")     return <MinhaAgenda onOpenLead={setOpenLead} />;
      if (route === "clientes")   return <Clientes onOpenLead={setOpenLead} />;
      if (route === "advoxchat")  return <PainelAdvoxChat onOpenLead={setOpenLead} abaInicial={inicio?.aba} />;
      if (route === "tarefas")    return <RepTarefas />;
      if (route === "fidelidade") return <RadarFidelidade onOpenLead={setOpenLead} onDesbloquear={() => setModal(true)} />;
      if (route === "posvenda")   return <PosVendaTela onOpenLead={setOpenLead} />;
      if (route === "comissoes")  return <ComissoesTela />;
      if (route === "relatorios") return <RelatoriosTela />;
      if (route === "casos")      return <RepCasos onOpenLead={setOpenLead} />;
      if (route === "perfil")     return <PerfilScreen user={user} />;
    }
    if (persona === "coord") {
      if (route === "dashboard") return <CoordDashboard onOpenLead={setOpenLead} onIr={setRoute} />;
      if (route === "agenda")    return <MinhaAgenda onOpenLead={setOpenLead} />;
      if (route === "clientes")  return <Clientes onOpenLead={setOpenLead} />;
      if (route === "advoxchat") return <PainelAdvoxChat onOpenLead={setOpenLead} abaInicial={inicio?.aba} />;
      if (route === "time")      return <MeuTime onOpenMembro={(nome) => { setCoordFocusRep(nome); setRoute("leads"); }} />;
      if (route === "revendas" && profile.papel === "proprietario") return <MinhasRevendas />;
      if (route === "leads")     return <CoordLeads onOpenLead={setOpenLead} focusRep={coordFocusRep} onClearFocus={() => setCoordFocusRep(undefined)} />;
      if (route === "casos")     return <CoordCasos onOpenLead={setOpenLead} />;
      if (route === "tarefas")   return <CoordTarefas />;
      if (route === "fidelidade") return <RadarFidelidade onOpenLead={setOpenLead} onDesbloquear={() => setModal(true)} />;
      if (route === "posvenda")  return <PosVendaTela onOpenLead={setOpenLead} />;
      if (route === "metas")     return <MetasTela />;
      if (route === "comissoes") return <ComissoesTela />;
      if (route === "relatorios") return <RelatoriosTela />;
      if (route === "perfil")    return <PerfilScreen user={user} />;
    }
    if (persona === "adv") {
      if (route === "dashboard") return <AdvDashboard onOpenCaso={setOpenCaso} />;
      if (route === "prazos")    return <AdvPrazos />;
      if (route === "perfil")    return <PerfilScreen user={user} />;
    }
    if (persona === "admin") {
      if (route === "dashboard")      return <AdminDashboard />;
      if (route === "revendas")       return <AdminRevendas />;
      if (route === "representantes") return <AdminRepresentantes />;
      if (route === "advogados")      return <AdminAdvogados />;
      if (route === "leads")          return <AdminTodosLeads onOpenLead={setOpenLead} />;
      if (route === "casos")          return <AdminTodosCasos onOpenCaso={setOpenCaso} />;
      if (route === "advoxchat")      return <PainelAdvoxChat onOpenLead={setOpenLead} abaInicial={inicio?.aba} />;
      if (route === "auditoria")      return <AdminAuditoria />;
      if (route === "config")         return <AdminConfig />;
      if (route === "perfil")         return <PerfilScreen user={user} />;
    }
    return null;
  };

  return (
    <div style={{
      height: "100vh", background: "var(--bg)",
      display: "grid", gridTemplateColumns: isMobile ? "1fr" : "240px 1fr",
      position: "relative",
    }}>
      <div
        className={`sidebar-overlay${drawerOpen ? " is-open" : ""}`}
        onClick={() => setDrawerOpen(false)}
      />
      <Sidebar
        persona={persona}
        items={navItems}
        route={route}
        setRoute={(r) => { setRoute(r); setOpenLead(null); setOpenCaso(null); }}
        isMobile={isMobile}
        drawerOpen={drawerOpen}
        revendaInfo={revendaInfo}
      />

      <div style={{ display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 }}>
        <FaixaImpersonacao />
        <Topbar
          user={user}
          persona={persona}
          titulo={openLead ? "Lead" : openCaso ? "Caso" : route === "perfil" ? "Meu perfil" : (navItems.find(n => n.id === route)?.label ?? "")}
          revendaInfo={revendaInfo}
          onOpenNotif={() => setShowNotif(true)}
          onOpenPerfil={() => setRoute("perfil")}
          onOpenDesbloq={persona === "rep" || persona === "coord" ? () => setModal(true) : undefined}
          onToggleDrawer={() => setDrawerOpen(o => !o)}
          isMobile={isMobile}
        />
        <main style={{ flex: 1, minHeight: 0, overflow: "auto", background: "var(--bg)" }}>
          {renderMain()}
        </main>
      </div>

      <ModalDesbloquear open={modal} onClose={() => setModal(false)} />
      <NotifPanel open={showNotif} onClose={() => setShowNotif(false)} />
    </div>
  );
}

type TopbarProps = {
  user: MockUser;
  persona: Persona;
  titulo: string;
  onOpenDesbloq?: () => void;
  revendaInfo: { nome: string; logo_url: string | null } | null;
  onOpenNotif: () => void;
  onOpenPerfil: () => void;
  onToggleDrawer: () => void;
  isMobile: boolean;
};

const PERSONA_BADGE: Record<Persona, { label: string; icon: React.ReactNode }> = {
  rep:   { label: "Consultor",            icon: <Ic.Briefcase size={12} /> },
  coord: { label: "Coordenador",              icon: <Ic.Users size={12} /> },
  adv:   { label: "Advogado",                 icon: <Ic.Gavel size={12} /> },
  admin: { label: "Administrador",            icon: <Ic.Settings size={12} /> },
};

function Topbar({ user, persona, titulo, revendaInfo, onOpenNotif, onOpenPerfil, onOpenDesbloq, onToggleDrawer, isMobile }: TopbarProps) {
  const { signOut, profile } = useAuth();
  const personaInfo = PERSONA_BADGE[persona];
  const { items: notifs } = useLiveNotificacoes(profile?.id);
  const unread = (notifs ?? []).filter(n => !n.lida).length;
  return (
    <div className="topbar" style={{
      display: "flex", alignItems: "center", gap: 14,
      padding: "0 22px", minHeight: 62,
      background: "var(--surface)", borderBottom: "1px solid var(--line)",
      flexShrink: 0,
    }}>
      {isMobile && (
        <button
          onClick={onToggleDrawer}
          aria-label="Abrir menu"
          style={{
            display: "inline-flex", alignItems: "center", justifyContent: "center",
            background: "var(--surface)", border: "1px solid var(--line)",
            borderRadius: 10, padding: 7, cursor: "pointer",
            color: "var(--ink-2)",
          }}
        >
          <Ic.List size={16} />
        </button>
      )}
      {isMobile ? <Wordmark compact /> : (
        <div className="only-mobile" style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink)", whiteSpace: "nowrap" }}>{titulo}</div>
      )}
      <div style={{ flex: 1 }} />

      <div className="topbar-actions" style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        <PersonaSwitcher />
        {onOpenDesbloq && (
          <button onClick={onOpenDesbloq} title="Cliente preso em contrato abusivo? Indique ao jurídico." style={{
            display: "inline-flex", alignItems: "center", gap: 7,
            background: "var(--gold)", color: "var(--gold-ink)", border: 0,
            padding: "9px 14px", borderRadius: 10, fontWeight: 600, fontSize: 13,
            cursor: "pointer", whiteSpace: "nowrap",
            boxShadow: "0 6px 16px -6px color-mix(in oklch, var(--gold) 60%, transparent)",
          }}>
            <Ic.Unlock size={16} /><span className="only-desktop">Desbloquear cliente</span>
          </button>
        )}

        <button onClick={onOpenNotif} className="topbar-icon-btn" style={{
          background: "var(--surface)", border: "1px solid var(--line)",
          borderRadius: 10, padding: "8px 9px", position: "relative",
          color: "var(--ink-2)", cursor: "pointer", flexShrink: 0,
        }}>
          <Ic.Bell size={16} />
          {unread > 0 && (
            <span style={{
              position: "absolute", top: -2, right: -2,
              minWidth: 16, height: 16, padding: "0 4px", borderRadius: 99,
              background: "var(--rose)", color: "white",
              fontSize: 12, fontWeight: 600,
              display: "inline-flex", alignItems: "center", justifyContent: "center",
              border: "1.5px solid var(--surface)",
            }}>{unread > 9 ? "9+" : unread}</span>
          )}
        </button>

        <button onClick={onOpenPerfil} className="topbar-user-btn" style={{
          display: "inline-flex", alignItems: "center", gap: 8,
          background: "var(--surface)", border: "1px solid var(--line)",
          borderRadius: 10, padding: "4px 10px 4px 4px", cursor: "pointer",
          flexShrink: 0,
        }}>
          <Avatar name={user.nome} size={30} />
          <div className="only-desktop" style={{ textAlign: "left" }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{user.nome}</div>
            <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{user.papel || personaInfo.label}</div>
          </div>
          <span className="only-desktop"><Ic.ChevronDown size={12} color="var(--ink-4)" /></span>
        </button>

        <button onClick={signOut} className="topbar-icon-btn" title="Sair" style={{
          background: "var(--surface)", border: "1px solid var(--line)",
          borderRadius: 10, padding: "8px 9px",
          color: "var(--ink-2)", cursor: "pointer", flexShrink: 0,
        }}>
          <Ic.Logout size={16} />
        </button>
      </div>
    </div>
  );
}

function Wordmark({ compact, subtitulo, sobreEscuro }: { compact?: boolean; subtitulo?: string; sobreEscuro?: boolean }) {
  if (compact) return <LogoAdvox sobreEscuro={sobreEscuro} style={{ height: 26, width: "auto", flexShrink: 0 }} />;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <LogoAdvox sobreEscuro={sobreEscuro} style={{ height: 40, width: "auto", maxWidth: 200, objectFit: "contain", objectPosition: "left center" }} />
      {subtitulo && subtitulo !== "CRM Telecom" && (
        <span style={{ fontSize: 13, fontWeight: 500, color: sobreEscuro ? "var(--sidebar-ink-2)" : "var(--ink-3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 190 }}>
          {subtitulo}
        </span>
      )}
    </div>
  );
}

type SidebarProps = {
  revendaInfo: { nome: string; logo_url: string | null } | null;
  persona: Persona;
  items: NavItem[];
  route: string;
  setRoute: (r: string) => void;
  isMobile: boolean;
  drawerOpen: boolean;
};

function Sidebar({ persona, items, route, setRoute, drawerOpen, revendaInfo }: SidebarProps) {
  const { signOut } = useAuth();
  return (
    <aside
      className={`sidebar-drawer${drawerOpen ? " is-open" : ""}`}
      style={{
        background: "var(--sidebar)",
        color: "var(--sidebar-ink)",
        borderRight: "1px solid var(--sidebar-line)",
        display: "flex", flexDirection: "column",
        overflow: "auto", height: "100vh",
      }}>
      <div style={{ padding: "18px 18px 16px", minHeight: 62, display: "flex", alignItems: "center" }}>
        {revendaInfo?.logo_url ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
            <img src={revendaInfo.logo_url} alt={revendaInfo.nome} style={{ height: 32, maxWidth: 160, objectFit: "contain", objectPosition: "left center", background: "#fff", borderRadius: 6, padding: "4px 6px" }} />
            <span style={{ fontSize: 12, color: "var(--sidebar-ink-3)" }}>com Advox Telecom</span>
          </div>
        ) : <Wordmark sobreEscuro subtitulo={revendaInfo?.nome ?? "CRM Telecom"} />}
      </div>

      <nav aria-label={persona === "adv" ? "Jurídico" : "Menu"} style={{ padding: "6px 10px 12px", display: "flex", flexDirection: "column", gap: 1 }}>
        {items.map(it => {
          const active = route === it.id;
          return (
            <button key={it.id} onClick={() => setRoute(it.id)} aria-current={active ? "page" : undefined} className={active ? undefined : "nav-lateral"} style={{
              position: "relative",
              display: "flex", alignItems: "center", gap: 11,
              padding: "10px 12px",
              fontSize: 15, fontWeight: active ? 600 : 500,
              background: active ? "var(--sidebar-ativo)" : "transparent",
              border: 0,
              color: active ? "var(--sidebar-ink)" : "var(--sidebar-ink-2)",
              borderRadius: 8, cursor: "pointer", textAlign: "left",
            }}>
              {active && <span style={{ position: "absolute", left: -10, top: 9, bottom: 9, width: 3, borderRadius: "0 3px 3px 0", background: "var(--ceu)" }} />}
              <span style={{ color: active ? "var(--ceu)" : "var(--sidebar-ink-3)", display: "inline-flex" }}>{it.icon}</span>
              <span style={{ flex: 1 }}>{it.label}</span>
              {it.badge && (
                <span style={{
                  fontSize: 12, fontWeight: 600,
                  background: active ? "var(--ceu)" : "var(--sidebar-ativo)", color: active ? "#01153f" : "var(--sidebar-ink-2)",
                  padding: "1px 7px", borderRadius: 99,
                }}>{it.badge}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div style={{ marginTop: "auto", padding: "12px 14px", borderTop: "1px solid var(--sidebar-line)" }}>
        <button onClick={signOut} className="nav-lateral" style={{
          display: "inline-flex", alignItems: "center", gap: 8,
          background: "transparent", border: 0, borderRadius: 6,
          color: "var(--sidebar-ink-3)", fontSize: 14, cursor: "pointer", padding: "6px 8px",
        }}>
          <Ic.Logout size={16} /> Sair
        </button>
      </div>
    </aside>
  );
}

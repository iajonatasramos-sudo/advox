import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Ic } from "./icons";
import { PIPELINE_COMERCIAL, type Stage, initials } from "./data";

export { useState, useEffect, useRef, useMemo, useCallback };

/* === Responsive hook === */
export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false
  );
  useEffect(() => {
    const mq = window.matchMedia(query);
    const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
    mq.addEventListener("change", handler);
    setMatches(mq.matches);
    return () => mq.removeEventListener("change", handler);
  }, [query]);
  return matches;
}
export const useIsMobile = () => useMediaQuery("(max-width: 768px)");

/* === Button === */
type BtnVariant = "default" | "primary" | "gold" | "ghost" | "soft" | "danger" | "link";
type BtnProps = {
  children?: React.ReactNode;
  variant?: BtnVariant;
  size?: "sm" | "md" | "lg";
  icon?: React.ReactNode;
  iconRight?: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
  className?: string;
  style?: React.CSSProperties;
  title?: string;
};
export function Btn({ children, variant = "default", size = "md", icon, iconRight, onClick, disabled, type, className = "", style, title }: BtnProps) {
  const base: React.CSSProperties = {
    display: "inline-flex", alignItems: "center", gap: 6,
    border: "1px solid transparent",
    fontWeight: 500, fontSize: size === "sm" ? 13 : 14, lineHeight: 1,
    padding: size === "sm" ? "8px 12px" : size === "lg" ? "12px 20px" : "10px 16px",
    borderRadius: 8,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.5 : 1,
    transition: "background-color 140ms cubic-bezier(0.22, 1, 0.36, 1), color 140ms cubic-bezier(0.22, 1, 0.36, 1), border-color 140ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms cubic-bezier(0.22, 1, 0.36, 1)",
    whiteSpace: "nowrap",
    userSelect: "none",
  };
  const variants: Record<BtnVariant, React.CSSProperties> = {
    default:  { background: "var(--surface)", color: "var(--ink)", border: "1px solid var(--line)" },
    primary:  { background: "var(--gold)", color: "var(--gold-ink)", border: "1px solid var(--gold)" },
    gold:     { background: "var(--gold)", color: "var(--gold-ink)", border: "1px solid var(--gold)" },
    ghost:    { background: "transparent", color: "var(--ink-2)", border: "1px solid transparent" },
    soft:     { background: "var(--navy-soft)", color: "var(--navy)", border: "1px solid transparent" },
    danger:   { background: "var(--surface)", color: "var(--rose)", border: "1px solid oklch(0.85 0.05 25)" },
    link:     { background: "transparent", color: "var(--navy)", border: 0, padding: 0 },
  };
  return (
    <button type={type || "button"} onClick={onClick} disabled={disabled} className={`btn ${className}`.trim()} title={title} style={{ ...base, ...variants[variant], ...style }}>
      {icon}<span>{children}</span>{iconRight}
    </button>
  );
}

/* === Badge === */
type BadgeProps = {
  children?: React.ReactNode;
  dotColor?: string;
  color?: string;
  bg?: string;
  border?: string;
  style?: React.CSSProperties;
};
export function Badge({ children, dotColor, color = "var(--ink-2)", bg = "var(--surface-3)", border = "var(--line)", style }: BadgeProps) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 5,
      fontSize: 12, fontWeight: 500, lineHeight: 1,
      padding: "4px 8px",
      color, background: bg,
      border: `1px solid ${border}`,
      borderRadius: 6,
      letterSpacing: "0.005em",
      ...style,
    }}>
      {dotColor && <span style={{ width: 6, height: 6, borderRadius: 99, background: dotColor, flexShrink: 0 }} />}
      {children}
    </span>
  );
}

/* === Status pill === */
type StatusPillProps = {
  stage: string;
  pipeline?: Stage[];
  size?: "sm" | "md";
};
export function StatusPill({ stage, pipeline = PIPELINE_COMERCIAL, size = "md" }: StatusPillProps) {
  const s = pipeline.find(p => p.id === stage);
  if (!s) return null;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 6,
      fontSize: size === "sm" ? 11 : 12, fontWeight: 500,
      padding: size === "sm" ? "3px 8px" : "4px 10px",
      color: `color-mix(in oklch, ${s.color} 70%, black)`,
      background: `color-mix(in oklch, ${s.color} 12%, var(--surface))`,
      border: `1px solid color-mix(in oklch, ${s.color} 22%, var(--surface))`,
      borderRadius: 99,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: 99, background: s.color }} />
      {s.label}
    </span>
  );
}

/* === Avatar === */
type AvatarProps = {
  name?: string;
  size?: number;
  src?: string;
  color?: string;
};
export function Avatar({ name = "?", size = 28, src, color }: AvatarProps) {
  const ini = initials(name);
  return (
    <span style={{
      width: size, height: size,
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      background: src ? `url(${src}) center/cover` : (color || "var(--navy-soft-2)"),
      color: "var(--navy)",
      fontSize: size * 0.4,
      fontWeight: 600,
      borderRadius: 99,
      flexShrink: 0,
    }}>
      {!src && ini}
    </span>
  );
}

/* === KPI === */
type KPIProps = {
  label: string;
  valor: string;
  delta?: string;
  trend?: "up" | "down" | "neutral";
  icon?: React.ReactNode;
};
export function KPI({ label, valor, delta, trend }: KPIProps) {
  const trendColor = trend === "up" ? "var(--green)" : trend === "down" ? "var(--rose)" : "var(--ink-3)";
  return (
    <div style={{
      background: "var(--surface)",
      border: "1px solid var(--line)",
      borderRadius: 10,
      padding: "14px 16px",
      display: "flex", flexDirection: "column", gap: 2,
    }}>
      <span style={{ fontSize: 14, color: "var(--ink-3)", fontWeight: 500 }}>{label}</span>
      <div className="titulo mono" style={{ fontSize: 32, fontWeight: 600, lineHeight: 1.15, color: "var(--ink)" }}>{valor}</div>
      {delta && <div style={{ fontSize: 13, color: trendColor }}>{delta}</div>}
    </div>
  );
}

/* === Funil (assinatura do Painel) ===
 * Uma faixa só com as etapas do funil comercial, na ordem real do processo:
 * cada trecho tem a largura da quantidade de leads naquela etapa. Etapa vazia
 * vira um risco fino, para o funil inteiro continuar legível. */
export function Funil({ leads, onEtapa }: { leads: { status: string; valor?: number | string | null }[]; onEtapa?: (id: string) => void }) {
  const etapas = PIPELINE_COMERCIAL.filter(e => e.id !== "perdido").map(e => {
    const doEstagio = leads.filter(l => l.status === e.id);
    return { ...e, qtd: doEstagio.length, valor: doEstagio.reduce((s, l) => s + Number(l.valor || 0), 0) };
  });
  const total = etapas.reduce((s, e) => s + e.qtd, 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 3, height: 14 }} role="img" aria-label={etapas.map(e => `${e.label}: ${e.qtd}`).join(", ")}>
        {etapas.map(e => (
          <span key={e.id} title={`${e.label}: ${e.qtd}`} style={{
            flex: total ? (e.qtd || 0.08) : 1, minWidth: 6, borderRadius: 4,
            background: e.qtd ? e.color : "var(--surface-3)",
          }} />
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(118px, 1fr))", gap: "10px 16px" }}>
        {etapas.map(e => (
          <button key={e.id} type="button" onClick={() => onEtapa?.(e.id)} disabled={!onEtapa} style={{
            display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1, padding: 0,
            background: "none", border: 0, textAlign: "left", font: "inherit", color: "inherit",
            cursor: onEtapa ? "pointer" : "default",
          }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--ink-3)" }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: e.color }} />{e.label}
            </span>
            <span className="titulo mono" style={{ fontSize: 22, fontWeight: 600, color: e.qtd ? "var(--ink)" : "var(--ink-4)" }}>{e.qtd}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function diasParaFidelidade(fim: string | null | undefined): number | null {
  if (!fim) return null;
  const [y, m, d] = fim.split("-").map(Number);
  const alvo = new Date(y, m - 1, d);
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  return Math.round((alvo.getTime() - hoje.getTime()) / 86400000);
}

/** Assinatura do Advox: barras de sinal mostram quão perto o cliente está de
 *  ficar livre da multa. Quanto mais barras, mais quente a oportunidade. */
export function FidelidadeBadge({ fim, sempre }: { fim: string | null | undefined; sempre?: boolean }) {
  const dias = diasParaFidelidade(fim);
  if (dias === null || (!sempre && dias > 90)) return null;
  const livre = dias < 0;
  const barras = livre || dias <= 7 ? 4 : dias <= 30 ? 3 : dias <= 90 ? 2 : 1;
  const cor = livre ? "var(--green)" : dias <= 7 ? "var(--rose)" : "var(--gold)";
  const texto = livre ? "Livre da multa" : dias === 0 ? "Fidelidade termina hoje" : `Fidelidade: ${dias} ${dias === 1 ? "dia" : "dias"}`;
  return (
    <span title={`Fim da fidelidade: ${fim!.split("-").reverse().join("/")}`} style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--ink-2)" }}>
      <span aria-hidden style={{ display: "inline-flex", alignItems: "flex-end", gap: 2, height: 12 }}>
        {[4, 6, 9, 12].map((h, i) => (
          <span key={h} style={{ width: 3, height: h, borderRadius: 1, background: i < barras ? cor : "var(--line-2)" }} />
        ))}
      </span>
      {texto}
    </span>
  );
}

/* === Input === */
type InputProps = {
  value: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  icon?: React.ReactNode;
  type?: string;
  size?: "sm" | "md";
  style?: React.CSSProperties;
  full?: boolean;
  autoFocus?: boolean;
};
export function Input({ value, onChange, placeholder, icon, type = "text", size = "md", style, full, autoFocus }: InputProps) {
  return (
    <div className="ring-focus" style={{
      display: "inline-flex", alignItems: "center", gap: 7,
      padding: size === "sm" ? "6px 10px" : "8px 12px",
      border: "1px solid var(--line)",
      background: "var(--surface)",
      borderRadius: 8,
      minWidth: full ? "100%" : 240,
      width: full ? "100%" : undefined,
      ...style,
    }}>
      {icon && <span style={{ color: "var(--ink-4)", flexShrink: 0 }}>{icon}</span>}
      <input
        autoFocus={autoFocus}
        type={type}
        value={value} onChange={onChange}
        placeholder={placeholder}
        style={{
          border: 0, outline: 0, background: "transparent",
          fontSize: size === "sm" ? 12 : 13,
          color: "var(--ink)", width: "100%",
          padding: 0,
        }}
      />
    </div>
  );
}

/* === Operadora tag === */
export const OPERADORA_COLORS: Record<string, string> = {
  Vivo: "oklch(0.4 0.15 290)",
  TIM:  "oklch(0.45 0.15 250)",
  Claro:"oklch(0.55 0.16 25)",
  Oi:   "oklch(0.6 0.14 60)",
};
export function OperadoraTag({ op, size = "sm" }: { op: string; size?: "sm" | "md" }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 5,
      fontSize: size === "sm" ? 12 : 13,
      fontWeight: 600,
      padding: size === "sm" ? "3px 7px" : "4px 9px",
      color: OPERADORA_COLORS[op] || "var(--ink-2)",
      background: `color-mix(in oklch, ${OPERADORA_COLORS[op] || "var(--ink-3)"} 10%, var(--surface))`,
      border: 0,
      borderRadius: 6,
    }}>{op}</span>
  );
}

/* === Section === */
type SectionProps = {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  dense?: boolean;
  noPad?: boolean;
};
export function Section({ title, subtitle, right, children, dense, noPad }: SectionProps) {
  return (
    <section style={{
      background: "var(--surface)", border: "1px solid var(--line)",
      borderRadius: 10, overflow: "hidden",
    }}>
      {title && (
        <header style={{
          display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: dense ? "11px 16px" : "14px 18px",
          borderBottom: "1px solid var(--line)",
          background: "var(--surface)",
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink)" }}>{title}</h3>
            {subtitle && <div style={{ fontSize: 13, color: "var(--ink-3)", marginTop: 2 }}>{subtitle}</div>}
          </div>
          {right}
        </header>
      )}
      <div style={{ padding: noPad ? 0 : (dense ? "10px 14px" : "14px 16px") }}>
        {children}
      </div>
    </section>
  );
}

/* === Desbloquear topbar === */
export function DesbloquearTopbar({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="desbloq-bar" style={{
      display: "flex", alignItems: "center", gap: 10,
      background: "linear-gradient(180deg, oklch(0.30 0.06 255), oklch(0.24 0.07 255))",
      color: "var(--navy-ink)",
      padding: "10px 18px",
      borderBottom: "1px solid oklch(0.20 0.06 255)",
    }}>
      <div className="desbloq-msg" style={{ display: "flex", alignItems: "center", gap: 8, paddingRight: 14, borderRight: "1px solid oklch(0.40 0.05 255)", flexShrink: 0 }}>
        <span style={{
          width: 22, height: 22, borderRadius: 4,
          background: "var(--gold)", color: "var(--gold-ink)",
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          flexShrink: 0,
        }}>
          <Ic.Unlock size={13} />
        </span>
        <span style={{ fontSize: 13, fontWeight: 500, color: "oklch(0.92 0.02 240)", whiteSpace: "nowrap" }}>
          Cliente preso em contrato abusivo? Indique agora.
        </span>
      </div>
      <button onClick={onOpen} className="desbloq-btn" style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
        background: "var(--gold)", color: "var(--gold-ink)",
        border: "1px solid var(--gold-2)",
        padding: "7px 14px",
        borderRadius: 6,
        fontWeight: 600, fontSize: 13,
        cursor: "pointer",
        whiteSpace: "nowrap",
        boxShadow: "0 1px 0 var(--gold-2), 0 6px 14px -6px var(--gold-2)",
      }}>
        <Ic.Unlock size={14} /> Desbloquear cliente
      </button>
    </div>
  );
}

/* === Empty === */
type EmptyProps = {
  icon: React.ReactNode;
  title: string;
  hint?: string;
  action?: React.ReactNode;
};
export function Empty({ icon, title, hint, action }: EmptyProps) {
  return (
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      padding: "44px 16px",
      textAlign: "center",
      color: "var(--ink-3)",
    }}>
      <div style={{
        width: 44, height: 44, borderRadius: 99,
        background: "var(--surface-3)", border: "1px solid var(--line)",
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        color: "var(--ink-3)", marginBottom: 12,
      }}>{icon}</div>
      <div style={{ fontSize: 14, fontWeight: 500, color: "var(--ink)", marginBottom: 4 }}>{title}</div>
      {hint && <div style={{ fontSize: 13, color: "var(--ink-3)", maxWidth: 340 }}>{hint}</div>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

/* === Tabs === */
type Tab = {
  id: string;
  label: string;
  icon?: React.ReactNode;
  count?: number;
};
export function Tabs({ tabs, active, onChange }: { tabs: Tab[]; active: string; onChange: (id: string) => void }) {
  return (
    <div className="tabs-row" style={{
      display: "flex", gap: 0,
      borderBottom: "1px solid var(--line)",
      overflowX: "auto",
      WebkitOverflowScrolling: "touch",
      scrollbarWidth: "none",
    }}>
      {tabs.map(t => (
        <button key={t.id} onClick={() => onChange(t.id)} style={{
          background: "transparent", border: 0,
          padding: "10px 14px",
          fontSize: 13, fontWeight: 500,
          color: active === t.id ? "var(--navy)" : "var(--ink-3)",
          borderBottom: active === t.id ? "2px solid var(--navy)" : "2px solid transparent",
          cursor: "pointer",
          marginBottom: -1,
          display: "inline-flex", alignItems: "center", gap: 6,
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}>
          {t.icon}{t.label}
          {t.count != null && (
            <span style={{
              fontSize: 12, color: "var(--ink-4)",
              background: "var(--surface-3)", border: "1px solid var(--line)",
              padding: "1px 7px", borderRadius: 99, marginLeft: 2,
            }}>{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/* === MiniBars === */
type MiniBar = { k: string; v: number };
export function MiniBars({ data, color = "var(--navy)", height = 60 }: { data: MiniBar[]; color?: string; height?: number }) {
  const max = Math.max(...data.map(d => d.v), 1);
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height }}>
      {data.map((d, i) => (
        <div key={i} style={{
          flex: 1,
          height: `${(d.v / max) * 100}%`,
          background: color,
          borderRadius: "2px 2px 0 0",
          minHeight: 2,
          opacity: 0.85,
        }} title={`${d.k}: ${d.v}`} />
      ))}
    </div>
  );
}

/* === BrazilHeatmap === */
export function BrazilHeatmap({ data }: { data: [string, number][] }) {
  const grid: Record<string, [number, number]> = {
    RR: [0,3], AP: [0,5],
    AC: [1,1], AM: [1,2], PA: [1,4], MA: [1,5], PI: [1,6], CE: [1,7], RN: [1,8],
    RO: [2,2], MT: [2,3], TO: [2,4], BA: [2,6], PB: [2,8], PE: [2,7],
    MS: [3,3], GO: [3,4], DF: [3,5], MG: [3,6], ES: [3,7], AL: [2,9], SE: [3,8],
    PR: [4,4], SP: [4,5], RJ: [4,6],
    RS: [5,4], SC: [5,5],
  };
  const map = Object.fromEntries(data);
  const max = Math.max(...data.map(d => d[1]), 1);
  return (
    <div style={{ display: "grid", gridTemplateRows: "repeat(6, 30px)", gridTemplateColumns: "repeat(10, 30px)", gap: 4 }}>
      {Object.entries(grid).map(([uf, [r, c]]) => {
        const v = (map as any)[uf] || 0;
        const intensity = v / max;
        const bg = v === 0 ? "var(--surface-3)" : `oklch(${0.95 - intensity * 0.55} ${0.04 + intensity * 0.08} 255)`;
        const fg = intensity > 0.5 ? "var(--navy-ink)" : "var(--ink-2)";
        return (
          <div key={uf} style={{
            gridRow: r + 1, gridColumn: c + 1,
            background: bg,
            border: "1px solid var(--line)",
            borderRadius: 4,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 12, fontWeight: 600, color: fg,
            cursor: "default",
          }} title={`${uf}: ${v} casos`}>
            {uf}
          </div>
        );
      })}
    </div>
  );
}

/* === KV (key-value row) === */
export function KV({ k, v, mono }: { k: React.ReactNode; v: React.ReactNode; mono?: boolean }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "100px 1fr", gap: 8, fontSize: 13, alignItems: "baseline" }}>
      <span style={{ color: "var(--ink-3)" }}>{k}</span>
      <span className={mono ? "mono" : ""} style={{ color: "var(--ink)", fontWeight: mono ? 500 : 400, wordBreak: "break-word" }}>{v}</span>
    </div>
  );
}

/* === Sidebar block === */
export function SidebarBlock({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--line)" }}>
      <div style={{ fontSize: 13, color: "var(--ink-3)", fontWeight: 500, marginBottom: 8 }}>{title}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{children}</div>
    </div>
  );
}

/* === Field + Select === */
export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <span style={{ fontSize: 12, color: "var(--ink-2)", fontWeight: 500 }}>{label}</span>
      {children}
      {hint && <span style={{ fontSize: 12, color: "var(--ink-4)" }}>{hint}</span>}
    </label>
  );
}

export function Select({ value, onChange, options }: { value: string; onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void; options: Array<string | { value: string; label: string }> }) {
  return (
    <div style={{ position: "relative" }}>
      <select value={value} onChange={onChange} style={{
        width: "100%",
        padding: "8px 30px 8px 12px",
        border: "1px solid var(--line)",
        borderRadius: 8,
        background: "var(--surface)",
        fontSize: 13, color: "var(--ink)",
        appearance: "none",
        cursor: "pointer",
      }}>
        {options.map(o => typeof o === "string"
          ? <option key={o} value={o}>{o}</option>
          : <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <span style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", pointerEvents: "none", color: "var(--ink-4)" }}>
        <Ic.ChevronDown size={14} />
      </span>
    </div>
  );
}

/** Logo completo do Advox: versão padrão no White; no Grey/Dark, a versão
 *  com "ADVOX" em cinza-claro (troca via CSS, ver .logo-claro/.logo-escuro). */
export function LogoAdvox({ style, sobreEscuro }: { style?: React.CSSProperties; sobreEscuro?: boolean }) {
  // Sobre fundo escuro (menu lateral azul-marinho) usa sempre a versão clara do "ADVOX".
  if (sobreEscuro) return <img src="/brand/advox-logo-escuro.png" alt="Advox Telecom" style={style} />;
  return (
    <>
      <img className="logo-claro" src="/brand/advox-logo.png" alt="Advox Telecom" style={style} />
      <img className="logo-escuro" src="/brand/advox-logo-escuro.png" alt="Advox Telecom" style={style} />
    </>
  );
}

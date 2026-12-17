import { Bot, User, AlertTriangle, Clock, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Priority, SeiStatus } from "@/data/mock";
import { Remetente } from "@/types/remetente";
import type { PrioridadeAutomaticaMotivo } from "@/types/sei";
import { isPendingStatus, isProcessingStatus, isFailedStatus } from "@/lib/processStatus";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export const PriorityBadge = ({
  value,
  idade,
  reasons,
}: {
  value: Priority;
  idade?: number | null;
  reasons?: PrioridadeAutomaticaMotivo[];
}) => {
  const map: Record<Priority, string> = {
    Máxima: "bg-priority-high-bg text-priority-high",
    Alta: "bg-orange-500/15 text-orange-700 dark:text-orange-400",
    Média: "bg-priority-medium-bg text-priority-medium",
    Baixa: "bg-priority-low-bg text-priority-low",
  };

  const badge = (
    <span className={cn("inline-flex w-fit items-center px-2.5 py-0.5 rounded-full text-xs font-semibold", map[value])}>
      {value}
    </span>
  );
  if (idade == null && !reasons?.length) return badge;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          aria-label={`Prioridade ${value}; detalhes disponíveis`}
          className="inline-flex cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {badge}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-72 space-y-1.5">
        {idade != null && <p>Idade: {idade} anos</p>}
        {reasons?.map(({ codigo, descricao }, index) => (
          <p key={`${codigo}-${index}`}>{descricao}</p>
        ))}
      </TooltipContent>
    </Tooltip>
  );
};

export const StatusBadge = ({
  value,
  statusProcessamento,
  daysInReview,
}: {
  value: SeiStatus | string;
  statusProcessamento?: string | null;
  daysInReview?: number;
}) => {
  if (isPendingStatus(statusProcessamento)) {
    return (
      <span className="inline-flex w-fit items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-400">
        <Clock className="h-3 w-3" />
        Pendente
      </span>
    );
  }

  if (isProcessingStatus(statusProcessamento)) {
    return (
      <span className="inline-flex w-fit items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/15 text-blue-700 dark:text-blue-400">
        <Loader2 className="h-3 w-3 animate-spin" />
        Processando
      </span>
    );
  }

  if (isFailedStatus(statusProcessamento) || value === "Falha na análise") {
    return (
      <span className="inline-flex w-fit items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-destructive/15 text-destructive">
        <AlertTriangle className="h-3 w-3" />
        Falha na análise
      </span>
    );
  }

  const map: Record<string, string> = {
    "Pré-análise": "bg-accent text-accent-foreground",
    "Em revisão": "bg-priority-medium-bg text-priority-medium",
    "Concluído": "bg-priority-low-bg text-priority-low",
  };

  //Verifica se deve mostrar o alerta de ociosidade.
  const showWarning = value === "Em revisão" && daysInReview !== undefined && daysInReview >= 3;

  return (
    <span className={cn("inline-flex w-fit items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold", map[value] || "bg-accent text-accent-foreground")}>
      {value}
      {showWarning && (
        <span className="relative group flex items-center">
          <AlertTriangle className="h-3.5 w-3.5 text-orange-600 cursor-help" />
          
          {/* Tooltip customizado com Tailwind (aparece instantaneamente) */}
          <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:block w-max px-2 py-1 bg-zinc-900 text-zinc-50 text-[11px] font-normal rounded shadow-md z-50 whitespace-nowrap">
            Esse processo está em revisão há {daysInReview} dias
          </span>
        </span>
      )}
    </span>
  );
};

export const ComplexityBadge = ({ value, justificativa }: { value?: string; justificativa?: string }) => {
  if (!value) {
    return <span className="text-muted-foreground text-xs font-mono">-</span>;
  }

  const normalized = value
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  let colorClass = "bg-secondary text-secondary-foreground";
  let label = value;

  if (normalized === "FACIL" || normalized === "BAIXA" || normalized === "BAIXO") {
    colorClass = "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400";
    label = normalized.startsWith("BAIX") ? "Baixa" : "Fácil";
  } else if (normalized === "MEDIO" || normalized === "MEDIA") {
    colorClass = "bg-amber-500/15 text-amber-700 dark:text-amber-400";
    label = normalized === "MEDIA" ? "Média" : "Médio";
  } else if (normalized === "DIFICIL" || normalized === "ALTA" || normalized === "ALTO") {
    colorClass = "bg-rose-500/15 text-rose-700 dark:text-rose-400";
    label = normalized.startsWith("ALT") ? "Alta" : "Difícil";
  }

  return (
    <span
      className={cn("inline-flex w-fit items-center px-2.5 py-0.5 rounded-full text-xs font-semibold", colorClass, justificativa && "cursor-help")}
      title={justificativa ? `Justificativa da IA: ${justificativa}` : undefined}
    >
      {label}
    </span>
  );
};

export const OriginBadge = ({ origin }: { origin: "ia" | "humano" }) => {
  if (origin === "ia") {
    return (
      <span className="inline-flex w-fit items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-accent text-accent-foreground border border-primary/20">
        <Bot className="h-3 w-3" /> Pré-análise
      </span>
    );
  }
  return (
    <span className="inline-flex w-fit items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-priority-low-bg text-priority-low">
      <User className="h-3 w-3" /> Revisado por humano
    </span>
  );
};

const getContrastColor = (color: string): string => {
  if (color && color.startsWith("#") && (color.length === 7 || color.length === 4)) {
    let hex = color.slice(1);
    if (hex.length === 3) {
      hex = hex.split("").map((c) => c + c).join("");
    }
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 140 ? "#0f172a" : "#ffffff";
  }
  return "#ffffff";
};

export const findMatchingRemetente = (
  numero: string,
  remetentes: Remetente[] | undefined
): Remetente | undefined => {
  if (!numero || !remetentes || remetentes.length === 0) return undefined;
  const numLower = numero.toLowerCase().trim();

  // Sort remetentes by prefix length descending so longer matching prefixes take precedence
  const sorted = [...remetentes].sort(
    (a, b) => (b.prefixo?.length || 0) - (a.prefixo?.length || 0)
  );

  return sorted.find((r) => {
    if (!r.prefixo) return false;
    const prefLower = r.prefixo.toLowerCase().trim();
    return numLower.startsWith(prefLower);
  });
};

export const RemetenteBadge = ({
  numero,
  remetentes,
}: {
  numero: string;
  remetentes: Remetente[] | undefined;
}) => {
  const match = findMatchingRemetente(numero, remetentes);
  if (!match) return null;

  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold shadow-xs shrink-0"
      style={{
        backgroundColor: match.cor,
        color: getContrastColor(match.cor),
      }}
      title={`Remetente: ${match.nome_completo} (${match.prefixo})`}
    >
      {match.sigla}
    </span>
  );
};
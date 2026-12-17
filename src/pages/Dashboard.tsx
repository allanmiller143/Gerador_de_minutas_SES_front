import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { MetricCard } from "@/components/shared/MetricCard";
import { PriorityBadge, StatusBadge, OriginBadge, RemetenteBadge, ComplexityBadge } from "@/components/shared/Badges";
import { MultiSelectRemetenteFilter, filterProcessosByRemetentes } from "@/components/shared/MultiSelectRemetenteFilter";
import { SortableHeader, sortProcessos, SortConfig } from "@/components/shared/SortableHeader";
import { TablePagination } from "@/components/shared/TablePagination";
import { Bot, UserCheck, Send, FileStack, ArrowRight, Eye, Sparkles, FileUp, Loader2, Clock, Info, BarChart3, Pencil, CheckCircle2, RotateCcw, Users  } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { useDashboard } from "@/hooks/useDashboard";
import { useRemetentes } from "@/hooks/useRemetentes";
import { useAnalisarProcesso, useReprocessarFalhas } from "@/hooks/useProcessos";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { UploadDraftModal } from "@/components/shared/UploadDraftModal";
import { isFailedStatus, isProcessingStatus, isPendingStatus } from "@/lib/processStatus";
import { PageTutorialWizard, TutorialStep } from "@/components/shared/PageTutorialWizard";

const DASHBOARD_TUTORIAL_STEPS: TutorialStep[] = [
  {
    target: '[data-tour="dashboard-hero"]',
    title: "Visão Geral e Fluxo",
    description:
      "Bem-vindo ao Dashboard! Aqui você acompanha o fluxo automatizado dos processos: pré-análise com IA, revisão humana e envio final. Use o botão 'Upload PDF' para analisar um novo documento.",
    icon: Sparkles,
    position: "bottom",
  },
  {
    target: '[data-tour="dashboard-metrics"]',
    title: "Métricas Globais",
    description:
      "Acompanhe os principais indicadores em tempo real: quantidade de processos pré-analisados pela IA, em revisão humana, concluídos e total geral.",
    icon: BarChart3,
    position: "bottom",
  },
  {
    target: '[data-tour="table-pre-analise"]',
    title: "Pré-analisados pela IA",
    description:
      "Esta tabela lista os processos que foram processados automaticamente pela inteligência artificial com seu índice de confiança e aguardam a validação de um analista.",
    icon: Bot,
    position: "top",
  },
  {
    target: '[data-tour="btn-revisar"]',
    title: "Iniciar Revisão",
    description:
      "Clique em 'Revisar' para abrir a minuta no editor Minutador, onde você poderá conferir o resumo da IA e realizar os ajustes necessários.",
    icon: Pencil,
    position: "left",
  },
  {
    target: '[data-tour="table-em-revisao"]',
    title: "Em Revisão Humana",
    description:
      "Acompanhe os processos cujas revisões foram iniciadas por analistas e estão atualmente em andamento.",
    icon: UserCheck,
    position: "top",
  },
  {
    target: '[data-tour="table-revisados"]',
    title: "Revisados por Humanos Recentemente",
    description:
      "Nesta seção você pode consultar todos os processos cujas minutas já foram revisadas e salvas pelos analistas, permitindo visualizar os detalhes a qualquer momento.",
    icon: CheckCircle2,
    position: "top",
  },
];

// Componente auxiliar para truncar o assunto e mostrar o ícone de (i) -> ( texto truncado + ... + (i) )
const AssuntoCell = ({ texto }: { texto: string }) => {
  const MAX_LENGTH = 35; // Limite máximo de caracteres

  if (!texto) return <span>—</span>;

  if (texto.length <= MAX_LENGTH) {
    return <span>{texto}</span>;
  }

  return (
    <div className="flex items-center gap-1.5 group cursor-help w-fit" title={texto}>
      <span>{texto.substring(0, MAX_LENGTH)}...</span>
      <Info className="h-3.5 w-3.5 text-muted-foreground shrink-0 transition-colors group-hover:text-primary" />
    </div>
  );
};

const Dashboard = () => {
  const { data, metrics, situacaoUsuarios, isLoading } = useDashboard();
  const { remetentes } = useRemetentes();
  const [filterPre, setFilterPre] = useState<string[]>([]);
  const [filterEmRevisao, setFilterEmRevisao] = useState<string[]>([]);
  const [filterRevisados, setFilterRevisados] = useState<string[]>([]);

  const [numeroPre, setNumeroPre] = useState("");
  const [numeroEmRevisao, setNumeroEmRevisao] = useState("");
  const [numeroRevisados, setNumeroRevisados] = useState("");

  const [sortPre, setSortPre] = useState<SortConfig>({ field: null, direction: null });
  const [sortEmRevisao, setSortEmRevisao] = useState<SortConfig>({ field: null, direction: null });
  const [sortRevisados, setSortRevisados] = useState<SortConfig>({ field: null, direction: null });

  // Pagination states for all 3 Dashboard tables
  const [pagePre, setPagePre] = useState(1);
  const [pageSizePre, setPageSizePre] = useState(10);

  const [pageEmRevisao, setPageEmRevisao] = useState(1);
  const [pageSizeEmRevisao, setPageSizeEmRevisao] = useState(10);

  const [pageRevisados, setPageRevisados] = useState(1);
  const [pageSizeRevisados, setPageSizeRevisados] = useState(10);

  useEffect(() => { setPagePre(1); }, [filterPre, numeroPre, sortPre]);
  useEffect(() => { setPageEmRevisao(1); }, [filterEmRevisao, numeroEmRevisao, sortEmRevisao]);
  useEffect(() => { setPageRevisados(1); }, [filterRevisados, numeroRevisados, sortRevisados]);

  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);

  const handleSort = (
    setSort: React.Dispatch<React.SetStateAction<SortConfig>>,
    field: string
  ) => {
    setSort((prev) => {
      if (prev.field === field) {
        if (prev.direction === "asc") return { field, direction: "desc" };
        if (prev.direction === "desc") return { field: null, direction: null };
      }
      return { field, direction: "asc" };
    });
  };

  const reprocessarFalhasMutation = useReprocessarFalhas();
  const analisarProcessoMutation = useAnalisarProcesso();
  const [analisandoId, setAnalisandoId] = useState<number | null>(null);

  const handleReprocessarIndividual = async (id: number) => {
    setAnalisandoId(id);
    try {
      await analisarProcessoMutation.mutateAsync({ id });
      toast.success("Processo reenviado para análise com sucesso!");
    } catch (err: any) {
      toast.error(err?.response?.data?.erro || "Erro ao reprocessar análise.");
    } finally {
      setAnalisandoId(null);
    }
  };

  const handleReprocessarTodasFalhas = async () => {
    try {
      const res = await reprocessarFalhasMutation.mutateAsync();
      toast.success(res.message || "Processos com falha reenviados para a fila de análise!");
    } catch (err: any) {
      toast.error(err?.response?.data?.erro || "Erro ao reprocessar falhas em lote.");
    }
  };

  const preAnalisados = useMemo(() => {
    if (!data) return [];
    const list = data.filter(
      (s) =>
        (s.status === "Pré-análise" || s.status === "Falha na análise" || isFailedStatus(s.status_processamento)) &&
        (!numeroPre.trim() || s.numero.toLowerCase().includes(numeroPre.trim().toLowerCase()))
    );
    return sortProcessos(
      filterProcessosByRemetentes(
        list,
        filterPre,
        remetentes
      ),
      sortPre.field,
      sortPre.direction,
      remetentes
    );
  }, [data, filterPre, numeroPre, remetentes, sortPre]);

  const emRevisao = useMemo(() => {
    if (!data) return [];
    const list = data.filter(
      (s) => s.status === "Em revisão" && (!numeroEmRevisao.trim() || s.numero.toLowerCase().includes(numeroEmRevisao.trim().toLowerCase()))
    );
    return sortProcessos(
      filterProcessosByRemetentes(
        list,
        filterEmRevisao,
        remetentes
      ),
      sortEmRevisao.field,
      sortEmRevisao.direction,
      remetentes
    );
  }, [data, filterEmRevisao, numeroEmRevisao, remetentes, sortEmRevisao]);

  const revisadosHumanos = useMemo(() => {
    if (!data) return [];
    const list = data.filter(
      (s) => s.status === "Concluído" && (!numeroRevisados.trim() || s.numero.toLowerCase().includes(numeroRevisados.trim().toLowerCase()))
    );
    return sortProcessos(
      filterProcessosByRemetentes(
        list,
        filterRevisados,
        remetentes
      ),
      sortRevisados.field,
      sortRevisados.direction,
      remetentes
    );
  }, [data, filterRevisados, numeroRevisados, remetentes, sortRevisados]);

  const paginatedPre = useMemo(() => {
    const start = (pagePre - 1) * pageSizePre;
    return preAnalisados.slice(start, start + pageSizePre);
  }, [preAnalisados, pagePre, pageSizePre]);

  const paginatedEmRevisao = useMemo(() => {
    const start = (pageEmRevisao - 1) * pageSizeEmRevisao;
    return emRevisao.slice(start, start + pageSizeEmRevisao);
  }, [emRevisao, pageEmRevisao, pageSizeEmRevisao]);

  const paginatedRevisados = useMemo(() => {
    const start = (pageRevisados - 1) * pageSizeRevisados;
    return revisadosHumanos.slice(start, start + pageSizeRevisados);
  }, [revisadosHumanos, pageRevisados, pageSizeRevisados]);

  if (isLoading || !metrics) {
    return (
      <AppLayout title="Dashboard" subtitle="Carregando dados do sistema...">
        <div className="space-y-6 p-4">
          <Skeleton className="h-32 w-full rounded-xl" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="Dashboard" subtitle="Visão geral da análise de processos">
      <div data-tour="dashboard-hero" className="mb-6 rounded-xl border border-border bg-gradient-to-r from-accent/60 to-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4 text-primary" />
          </div>
          <div className="text-sm">
            <div className="font-semibold text-foreground">Como funciona</div>
            <p className="text-muted-foreground">
              Assim que um processo chega, o sistema realiza a <strong>pré-análise automática com IA</strong>. O trabalho humano é <strong>revisar, ajustar e salvar</strong> a resposta antes do envio oficial.
            </p>
          </div>
        </div>

        <Button onClick={() => setIsUploadModalOpen(true)} className="shrink-0 gap-2">
          <FileUp className="h-4 w-4" />
          Upload PDF
        </Button>
      </div>

      <div data-tour="dashboard-metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-2">
        <MetricCard label="Pré-analisados pela IA" value={metrics.preAnalisadosIA} hint="Aguardando revisão humana" icon={Bot} tone="info" />
        <MetricCard label="Em revisão humana" value={metrics.emRevisaoHumana} hint="Revisão em andamento" tone="warning" icon={UserCheck} />
        <MetricCard label="Concluídos" value={metrics.concluidos} hint="Análises finalizadas" icon={Send} tone="success" />
        <MetricCard label="Total no sistema" value={metrics.total} hint="Todos os SEIs" icon={FileStack} tone="primary" />
      </div>

      <div className="flex justify-end mb-6">
        <span
          className="text-xs text-muted-foreground flex items-center gap-1.5"
          title={metrics.rename_ultima_atualizacao_iso || undefined}
        >
          <Clock className="h-3.5 w-3.5" />
          RENAME atualizada em:{" "}
          <strong className="font-medium text-foreground">
            {metrics.rename_ultima_atualizacao || "Aguardando sincronização"}
          </strong>
        </span>
      </div>

      {/* SEIs pré-analisados pela IA */}
      <section data-tour="table-pre-analise" className="bg-card border border-border rounded-xl shadow-card mb-6 overflow-hidden">
        <header className="px-5 py-3 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-accent/40">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-primary shrink-0" />
            <h2 className="font-semibold text-foreground">Pré-analisados pela IA · aguardando revisão humana</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {metrics?.falhasAnalise && metrics.falhasAnalise > 0 ? (
              <Button
                variant="destructive"
                size="sm"
                onClick={handleReprocessarTodasFalhas}
                disabled={reprocessarFalhasMutation.isPending}
                className="h-8 gap-1.5 text-xs shrink-0"
                title="Reenviar todos os processos que falharam para a fila da IA"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${reprocessarFalhasMutation.isPending ? "animate-spin" : ""}`} />
                Reprocessar Falhas ({metrics.falhasAnalise})
              </Button>
            ) : null}
            <Input
              placeholder="Filtrar por nº SEI..."
              className="w-56 sm:w-64 h-8 text-xs bg-background"
              value={numeroPre}
              onChange={(e) => setNumeroPre(e.target.value)}
            />
            <MultiSelectRemetenteFilter selected={filterPre} onChange={setFilterPre} remetentes={remetentes} />
            <Link to="/seis" className="text-sm text-primary font-medium hover:underline inline-flex items-center gap-1 shrink-0">
              Ver todos <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground bg-secondary/50">
                <SortableHeader field="numero" currentSort={sortPre} onSort={(f) => handleSort(setSortPre, f)}>SEI</SortableHeader>
                <SortableHeader field="assunto" currentSort={sortPre} onSort={(f) => handleSort(setSortPre, f)}>Assunto</SortableHeader>
                <SortableHeader field="dataRecebimento" currentSort={sortPre} onSort={(f) => handleSort(setSortPre, f)}>Recebido</SortableHeader>
                <SortableHeader field="prioridade" currentSort={sortPre} onSort={(f) => handleSort(setSortPre, f)}>Prioridade</SortableHeader>
                <SortableHeader field="complexidade" currentSort={sortPre} onSort={(f) => handleSort(setSortPre, f)}>Complexidade</SortableHeader>
                <SortableHeader field="iaConfidence" currentSort={sortPre} onSort={(f) => handleSort(setSortPre, f)}>Confiança IA</SortableHeader>
                <th className="px-5 py-3 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {paginatedPre.map((s, index) => (
                <tr key={s.id} className="border-t border-border hover:bg-secondary/40 transition-colors">
                  <td className="px-5 py-3 font-mono text-xs">
                    <div className="flex items-center gap-2">
                      <span>{s.numero}</span>
                      <RemetenteBadge numero={s.numero} remetentes={remetentes} />
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex flex-col gap-1">
                      <AssuntoCell texto={s.assunto} />
                      <OriginBadge origin="ia" />
                    </div>
                  </td>
                  <td className="px-5 py-3 text-muted-foreground">
                    <div className="flex flex-col">
                      <span>{s.dataRecebimento}</span>
                      {s.tempo_analise !== undefined && s.tempo_analise !== null && (
                        <span className="text-[11px] text-muted-foreground/80 mt-0.5 flex items-center gap-1" title={`Tempo de análise da IA: ${s.tempo_analise}s`}>
                          <Clock className="h-3 w-3 shrink-0" /> {s.tempo_analise < 60 ? `${s.tempo_analise}s` : `${Math.floor(s.tempo_analise / 60)}m ${s.tempo_analise % 60}s`}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <PriorityBadge
                      value={s.prioridade}
                      idade={s.idade}
                      reasons={s.prioridade_automatica_motivos}
                    />
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap">
                    <ComplexityBadge value={s.complexidade} justificativa={s.complexidade_justificativa} />
                  </td>
                  <td className="px-5 py-3 w-40">
                    {isPendingStatus(s.status_processamento) ? (
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Clock className="h-3.5 w-3.5 text-amber-500" />
                        <span>Aguardando análise</span>
                      </div>
                    ) : isProcessingStatus(s.status_processamento) ? (
                      <div className="flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        <span className="text-xs text-muted-foreground animate-pulse">Analisando...</span>
                      </div>
                    ) : isFailedStatus(s.status_processamento) || s.status === "Falha na análise" ? (
                      <div className="flex items-center gap-1 text-xs font-semibold text-destructive" title={s.erro_processamento || undefined}>
                        <span>Falha na análise</span>
                        {s.erro_processamento && <Info className="h-3.5 w-3.5 shrink-0 opacity-70" />}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Progress value={s.iaConfidence * 100} className="h-1.5 flex-1" />
                        <span className="text-xs text-muted-foreground w-9 text-right">{Math.round(s.iaConfidence * 100)}%</span>
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right">
                    {isPendingStatus(s.status_processamento) ? (
                      <Button size="sm" variant="outline" disabled className="cursor-not-allowed opacity-60">
                        <Clock className="mr-1.5 h-3.5 w-3.5" /> Pendente
                      </Button>
                    ) : isProcessingStatus(s.status_processamento) ? (
                      <Button size="sm" disabled className="cursor-not-allowed">
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Analisando
                      </Button>
                    ) : isFailedStatus(s.status_processamento) || s.status === "Falha na análise" ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => handleReprocessarIndividual(s.id)}
                        disabled={analisandoId === s.id}
                        title={s.erro_processamento ? `Erro: ${s.erro_processamento}` : "Clique para tentar analisar novamente"}
                        className="gap-1.5"
                      >
                        <RotateCcw className={`h-3.5 w-3.5 ${analisandoId === s.id ? "animate-spin" : ""}`} />
                        Tentar Novamente
                      </Button>
                    ) : (
                      <Button
                        asChild
                        size="sm"
                        data-tour={index === 0 ? "btn-revisar" : undefined}
                      >
                        <Link to={`/minutador/${s.id}`}>Revisar</Link>
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {preAnalisados.length === 0 && (
                <tr><td colSpan={7} className="px-5 py-8 text-center text-muted-foreground">Nenhum processo aguardando revisão.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          currentPage={pagePre}
          totalPages={Math.ceil(preAnalisados.length / pageSizePre)}
          totalItems={preAnalisados.length}
          itemsPerPage={pageSizePre}
          onPageChange={setPagePre}
          onItemsPerPageChange={setPageSizePre}
          pageSizeOptions={[10, 25, 50]}
        />
      </section>

      {/* Em revisão humana */}
      <section data-tour="table-em-revisao" className="bg-card border border-border rounded-xl shadow-card mb-6 overflow-hidden">
        <header className="px-5 py-3 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-accent/40">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-warning shrink-0" />
            <h2 className="font-semibold text-foreground">Em revisão humana</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              placeholder="Filtrar por nº SEI..."
              className="w-56 sm:w-64 h-8 text-xs bg-background"
              value={numeroEmRevisao}
              onChange={(e) => setNumeroEmRevisao(e.target.value)}
            />
            <MultiSelectRemetenteFilter selected={filterEmRevisao} onChange={setFilterEmRevisao} remetentes={remetentes} />
          </div>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground bg-secondary/50">
                <SortableHeader field="numero" currentSort={sortEmRevisao} onSort={(f) => handleSort(setSortEmRevisao, f)}>SEI</SortableHeader>
                <SortableHeader field="assunto" currentSort={sortEmRevisao} onSort={(f) => handleSort(setSortEmRevisao, f)}>Assunto</SortableHeader>
                <SortableHeader field="analista" currentSort={sortEmRevisao} onSort={(f) => handleSort(setSortEmRevisao, f)}>Revisor</SortableHeader>
                <SortableHeader field="prioridade" currentSort={sortEmRevisao} onSort={(f) => handleSort(setSortEmRevisao, f)}>Prioridade</SortableHeader>
                <SortableHeader field="complexidade" currentSort={sortEmRevisao} onSort={(f) => handleSort(setSortEmRevisao, f)}>Complexidade</SortableHeader>
                <th className="px-5 py-3 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {paginatedEmRevisao.map((s) => (
                <tr key={s.id} className="border-t border-border hover:bg-secondary/40">
                  <td className="px-5 py-3 font-mono text-xs">
                    <div className="flex items-center gap-2">
                      <span>{s.numero}</span>
                      <RemetenteBadge numero={s.numero} remetentes={remetentes} />
                      {s.isEditadoLocalmente && (
                        <span
                          className="h-2 w-2 rounded-full bg-orange-500 shrink-0"
                          title="Texto da IA foi alterado"
                        />
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-3"><AssuntoCell texto={s.assunto} /></td>
                  <td className="px-5 py-3">{s.analista ?? "—"}</td>
                  <td className="px-5 py-3">
                    <PriorityBadge
                      value={s.prioridade}
                      idade={s.idade}
                      reasons={s.prioridade_automatica_motivos}
                    />
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap">
                    <ComplexityBadge value={s.complexidade} justificativa={s.complexidade_justificativa} />
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Button asChild size="sm" variant="outline">
                      <Link to={`/minutador/${s.id}`}>Continuar revisão</Link>
                    </Button>
                  </td>
                </tr>
              ))}
              {emRevisao.length === 0 && (
                <tr><td colSpan={6} className="px-5 py-8 text-center text-muted-foreground">Nenhum processo em revisão humana.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          currentPage={pageEmRevisao}
          totalPages={Math.ceil(emRevisao.length / pageSizeEmRevisao)}
          totalItems={emRevisao.length}
          itemsPerPage={pageSizeEmRevisao}
          onPageChange={setPageEmRevisao}
          onItemsPerPageChange={setPageSizeEmRevisao}
          pageSizeOptions={[10, 25, 50]}
        />
      </section>

      {/* Finalizados por humanos */}
      <section data-tour="table-revisados" className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        <header className="px-5 py-3 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-success shrink-0" />
            <h2 className="font-semibold text-foreground">Revisados por humanos recentemente</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              placeholder="Filtrar por nº SEI..."
              className="w-56 sm:w-64 h-8 text-xs bg-background"
              value={numeroRevisados}
              onChange={(e) => setNumeroRevisados(e.target.value)}
            />
            <MultiSelectRemetenteFilter selected={filterRevisados} onChange={setFilterRevisados} remetentes={remetentes} />
            <Link to="/seis" className="text-sm text-primary font-medium hover:underline inline-flex items-center gap-1 shrink-0">
              Ver todos <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground bg-secondary/50">
                <SortableHeader field="numero" currentSort={sortRevisados} onSort={(f) => handleSort(setSortRevisados, f)}>SEI</SortableHeader>
                <SortableHeader field="assunto" currentSort={sortRevisados} onSort={(f) => handleSort(setSortRevisados, f)}>Assunto</SortableHeader>
                <SortableHeader field="dataRevisao" currentSort={sortRevisados} onSort={(f) => handleSort(setSortRevisados, f)}>Revisado em</SortableHeader>
                <SortableHeader field="analista" currentSort={sortRevisados} onSort={(f) => handleSort(setSortRevisados, f)}>Analista</SortableHeader>
                <SortableHeader field="status" currentSort={sortRevisados} onSort={(f) => handleSort(setSortRevisados, f)}>Status</SortableHeader>
                <SortableHeader field="complexidade" currentSort={sortRevisados} onSort={(f) => handleSort(setSortRevisados, f)}>Complexidade</SortableHeader>
                <th className="px-5 py-3 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {paginatedRevisados.map((s) => (
                <tr key={s.id} className="border-t border-border hover:bg-secondary/40">
                  <td className="px-5 py-3 font-mono text-xs">
                    <div className="flex items-center gap-2">
                      <span>{s.numero}</span>
                      <RemetenteBadge numero={s.numero} remetentes={remetentes} />
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex flex-col gap-1">
                      <AssuntoCell texto={s.assunto} />
                      <OriginBadge origin="humano" />
                    </div>
                  </td>
                  <td className="px-5 py-3 text-muted-foreground">{s.dataRevisao ?? "—"}</td>
                  <td className="px-5 py-3">{s.analista}</td>
                  <td className="px-5 py-3"><StatusBadge value={s.status} /></td>
                  <td className="px-5 py-3 whitespace-nowrap">
                    <ComplexityBadge value={s.complexidade} justificativa={s.complexidade_justificativa} />
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Button asChild size="sm" variant="ghost">
                      <Link to={`/seis/${s.id}`}><Eye className="h-3.5 w-3.5 mr-1" /> Visualizar</Link>
                    </Button>
                  </td>
                </tr>
              ))}
              {revisadosHumanos.length === 0 && (
                <tr><td colSpan={7} className="px-5 py-8 text-center text-muted-foreground">Nenhum processo revisado por humanos.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          currentPage={pageRevisados}
          totalPages={Math.ceil(revisadosHumanos.length / pageSizeRevisados)}
          totalItems={revisadosHumanos.length}
          itemsPerPage={pageSizeRevisados}
          onPageChange={setPageRevisados}
          onItemsPerPageChange={setPageSizeRevisados}
          pageSizeOptions={[10, 25, 50]}
        />
      </section>

      {/* Situação atual por analista */}
      <section className="bg-card border border-border rounded-xl shadow-card mb-6 overflow-hidden">
        <header className="px-5 py-3 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-accent/40">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary shrink-0" />
            <h2 className="font-semibold text-foreground">Distribuição de processos por usuário</h2>
          </div>
          <span className="text-xs text-muted-foreground">
            Situação atual de processos atribuídos entre os analistas
          </span>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground bg-secondary/50">
                <th className="px-5 py-3 font-medium">Usuário</th>
                <th className="px-5 py-3 font-medium text-center">Quantidade de Processos</th>
                <th className="px-5 py-3 font-medium text-center">Processos Pendentes</th>
                <th className="px-5 py-3 font-medium text-center">Processos Concluídos</th>
              </tr>
            </thead>
            <tbody>
              {situacaoUsuarios.map((u) => (
                <tr key={u.id} className="border-t border-border hover:bg-secondary/40 transition-colors">
                  <td className="px-5 py-3 font-medium">{u.username}</td>
                  <td className="px-5 py-3 text-center font-semibold">{u.total_tasks}</td>
                  <td className="px-5 py-3 text-center font-semibold">{u.pendentes}</td>
                  <td className="px-5 py-3 text-center font-semibold">{u.concluidos}</td>
                </tr>
              ))}
              {situacaoUsuarios.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-5 py-6 text-center text-muted-foreground">
                    Nenhum analista ativo cadastrado no sistema.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <UploadDraftModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
      />

      {/* Floating Tutorial Wizard */}
      <PageTutorialWizard
        steps={DASHBOARD_TUTORIAL_STEPS}
        tutorialTitle="Tutorial do Dashboard"
        buttonLabel="Guia da Página"
      />
    </AppLayout>
  );
};

export default Dashboard;
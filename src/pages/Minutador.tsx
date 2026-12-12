import { useState, useRef, useMemo, useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { useGenerateResumo, useRestoreResumo, useResumoVersions, useSeiDetail, useSeiResumoTecnico, useUpdateProcesso } from "@/services/domainData";
import { RichTextEditor, RichTextEditorRef } from "@/components/RichTextEditor";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowLeft, Check, CheckCircle2, Save, Lock, Bot, Sparkles, FileText, RotateCcw, Loader2, Download, AlertTriangle, BookOpen, ExternalLink, FileStack, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { downloadProcessoPDF, downloadKnowledgeBaseFile, enviarParaSEI  } from "@/lib/api";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { useDrafts } from "@/context/DraftsContext";
import { useAnalisarProcesso } from "@/hooks/useProcessos";
import { Skeleton } from "@/components/ui/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { domainDataQueryKeys } from "@/services/domainData";
import ReactMarkdown from "react-markdown";
import { PromptEditorDialog } from "./Resumo_Minuta/PromptEditorDialog";
import { getProcessosPollingInterval, isFailedStatus, isProcessingStatus, isProcessoReadyForView } from "@/lib/processStatus";
import { ProcessoBloqueadoView } from "@/components/shared/ProcessoBloqueadoView";
import { ChatProcessoPanel } from "./Resumo_Minuta/ChatProcessoPanel";
import { marked } from "marked";

const etapas = ["Pré-análise", "Jurisprudências", "Minuta gerada", "Revisão humana"];

const Minutador = () => {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useSeiDetail(id, {
    refetchInterval: (query: any) => {
      const sei = query.state.data?.sei;
      return getProcessosPollingInterval(sei ? [sei] : []);
    }
  });
  const {
    data: resumoData,
    isLoading: isResumoLoading,
    error: resumoError,
  } = useSeiResumoTecnico(id, {
    refetchInterval: (query: any) => {
      const sei = query.state.data?.sei;
      return getProcessosPollingInterval(sei ? [sei] : []);
    }
  });
  const { data: resumoVersions = [] } = useResumoVersions(id);
  const generateResumo = useGenerateResumo(id);
  const restoreResumo = useRestoreResumo(id);
  const sei = data?.sei;
  const { user } = useAuth();
  const { getDraft, saveDraft, finalizeDraft } = useDrafts();

  const existingDraft = useMemo(() => {
    if (!sei) return undefined;
    return getDraft(sei.id) || getDraft(Number(sei.id));
  }, [sei, getDraft]);

  const [editorState, setEditorState] = useState<{
    id: string;
    minuta: string;
    inicial: string;
    base: string | null;
  } | null>(null);
  const [pedidoIncerto, setPedidoIncerto] = useState<{ id: string; minuta: string; base: string | null } | null>(null);
  const [isEditorFocused, setIsEditorFocused] = useState(false);
  const [activeTab, setActiveTab] = useState("resumo");
  const [isChatBusy, setIsChatBusy] = useState(false);
  const minuta = editorState?.id === id ? editorState.minuta : "";
  const setMinuta = (texto: string) => {
    if (isChatBusy) return;
    setPedidoIncerto(null);
    setEditorState((atual) => atual ? { ...atual, minuta: texto } : atual);
  };
  const editorRef = useRef<RichTextEditorRef>(null);

  const { mutateAsync: analisarProcesso, isPending: isAnalyzing } = useAnalisarProcesso();
  const updateProcesso = useUpdateProcesso(id);

  const [isDownloading, setIsDownloading] = useState(false);

  const cleanFilename = (path: string) => {
    if (!path) return "";
    const parts = path.split("/");
    const base = parts[parts.length - 1];
    const match = base.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_(.+)$/i);
    return match ? match[1] : base;
  };

  const handleDownloadPDF = async () => {
    if (!sei || !sei.arquivoPdf) return;
    try {
      setIsDownloading(true);
      const originalName = cleanFilename(sei.arquivoPdf);
      toast.info(`Iniciando o download do arquivo "${originalName}"...`);
      await downloadProcessoPDF(Number(sei.id), originalName);
      toast.success("Download concluído com sucesso!");
    } catch (error: any) {
      console.error(error);
      toast.error(`Falha ao baixar o arquivo: ${error?.message || "Erro de conexão"}`);
    } finally {
      setIsDownloading(false);
    }
  };

  const [downloadingKB, setDownloadingKB] = useState<string | null>(null);

  const handleDownloadKB = async (filePath: string) => {
    try {
      setDownloadingKB(filePath);
      const isFile = filePath.toLowerCase().endsWith(".pdf");
      const displayName = isFile ? (filePath.split("/").pop() || filePath) : filePath;
      toast.info(`Buscando documento "${displayName}"...`);
      await downloadKnowledgeBaseFile(filePath);
      toast.success(`Download de "${displayName}" concluído!`);
    } catch (error: any) {
      console.error(error);
      toast.error(error?.message || "Arquivo não encontrado na base de conhecimento.");
    } finally {
      setDownloadingKB(null);
    }
  };

  const handleAnalisarIA = async () => {
    if (!sei) return;
    try {
      toast.info("Iniciando a geração da minuta com o Gemini... Isso pode levar alguns segundos.");

      const updatedSei = await analisarProcesso({
        id: Number(sei.id),
        apenasMinuta: true
      });

      if (updatedSei) {
        queryClient.invalidateQueries({ queryKey: domainDataQueryKeys.seiDetail(id) });
        toast.success("Geração de minuta enfileirada com sucesso! O processamento está sendo executado em background.");
      }
    } catch (error: any) {
      console.error(error);
      toast.error(`Falha ao gerar minuta por IA: ${error?.message || "Erro desconhecido"}`);
    }
  };

  useEffect(() => {
    if (!sei || isEditorFocused) return;
    const textoServidor = sei.minuta ?? resumoData?.minuta ?? data?.minuta ?? "";
    const baseServidor = sei.minuta ?? null;
    const reconciliarChat = pedidoIncerto?.id === String(sei.id)
      && pedidoIncerto.minuta === editorState?.minuta
      && pedidoIncerto.base !== baseServidor;
    const texto = reconciliarChat ? textoServidor : existingDraft?.minuta ?? textoServidor;
    if (reconciliarChat) {
      if (existingDraft) saveDraft({ ...existingDraft, minuta: textoServidor, foiAlterado: true });
      setPedidoIncerto(null);
    }
    setEditorState((atual) => {
      if (atual?.id === String(sei.id)) {
        if (atual.base !== baseServidor && texto !== textoServidor && !reconciliarChat) return atual;
        if (atual.minuta !== atual.inicial && atual.minuta !== texto && !reconciliarChat) return atual;
        if (atual.minuta === texto && atual.inicial === texto && atual.base === baseServidor) return atual;
      }
      return { id: String(sei.id), minuta: texto, inicial: texto, base: baseServidor };
    });
  }, [data?.minuta, resumoData?.minuta, sei?.id, sei?.minuta, existingDraft?.minuta, editorState?.minuta, isEditorFocused, pedidoIncerto]);

  const isAdmin = user?.role === "administrador";
  const isLockedByOther = !!existingDraft && !!user && existingDraft.ownerEmail !== user.email && !isAdmin;
  const isFinalized = existingDraft?.status === "Concluído";
  const readOnly = isLockedByOther || isFinalized || isProcessingStatus(sei?.status_processamento);
  const hasMinutaConflict = editorState?.id === id && editorState.base !== (sei?.minuta ?? null);

  const etapaAtual = isResumoLoading ? 1 : isFinalized ? 3 : 2;

  const juris = useMemo(
    () => data?.jurisprudencias ?? [],
    [data?.jurisprudencias]
  );

  const resumoTecnico = resumoData?.resumoTecnico;
  const activeResumoVersion = resumoVersions.find((version) => version.is_active);
  const resumoProcesso = resumoTecnico?.resumo_processo;
  const confronto = resumoTecnico?.confronto_documentacao_suporte;
  const insumoParecer = resumoTecnico?.insumo_parecer;
  const minutaOriginal = resumoData?.minuta ?? data?.minuta ?? sei?.iaSugestao ?? "";

  const fontesConsultadas = useMemo(() => {
    if (!sei) return [];
    if (sei.fontes_consultadas_detalhadas && sei.fontes_consultadas_detalhadas.length > 0) {
      return sei.fontes_consultadas_detalhadas;
    }
    return (sei.jurisprudenciasSugeridas || [])
      .filter((item) => typeof item === "string" && (!item.startsWith("j") || item.length > 3))
      .map((texto) => {
        const isProcessDoc =
          texto.toLowerCase().includes("processo") ||
          texto.toLowerCase().includes("laudo") ||
          texto.toLowerCase().includes("prescri") ||
          (sei?.numero ? texto.includes(sei.numero) : false);
        return {
          texto,
          tipo: isProcessDoc ? ("processo" as const) : ("norma_citada" as const),
          tem_arquivo: isProcessDoc && Boolean(sei.arquivoPdf),
          arquivo_nome: null,
          file_path: null,
        };
      });
  }, [sei]);

  const [isSendingSEI, setIsSendingSEI] = useState(false);
  const handleFinalizeAndSendSEI = async () => {
    if (!user || !sei || isChatBusy) return;
    if (isLockedByOther) {
      toast.error("Esta análise pertence a outro usuário.");
      return;
    }

    const mudouOTexto = normalizar(minuta) !== normalizar(minutaOriginal);

    setIsSendingSEI(true);
    try {
      toast.info("Iniciando a criação do documento no SEI via robô... Por favor, aguarde.");
      saveDraft({
        seiId: sei.id,
        minuta,
        ownerEmail: effectiveOwnerEmail,
        ownerName: effectiveOwnerName,
        foiAlterado: mudouOTexto
      });
      await enviarParaSEI(sei.id, minuta);
      finalizeDraft(sei.id, user.name);
      queryClient.invalidateQueries({ queryKey: domainDataQueryKeys.seiDetail(id) });
      toast.success("Documento criado no SEI e análise concluída com sucesso!");
    } catch (err: any) {
      console.error(err);
      toast.error(`Erro ao enviar para o SEI: ${err.message || "Erro desconhecido"}`);
    } finally {
      setIsSendingSEI(false);
    }
  };

  if (isLoading) {
    return (
      <AppLayout title="Carregando..." subtitle="Buscando informações do processo SEI">
        <div className="space-y-6 p-4">
          <Skeleton className="h-10 w-28 rounded-md" />
          <Skeleton className="h-[80px] w-full rounded-xl" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Skeleton className="h-[450px] lg:col-span-2 rounded-xl" />
            <Skeleton className="h-[450px] rounded-xl" />
          </div>
        </div>
      </AppLayout>
    );
  }

  if (error || !sei) {
    return (
      <AppLayout title="SEI não encontrado">
        <div className="p-4 space-y-4">
          <p className="text-muted-foreground">O processo solicitado não existe ou foi removido do sistema.</p>
          <Button asChild>
            <Link to="/">Voltar para o Dashboard</Link>
          </Button>
        </div>
      </AppLayout>
    );
  }

  if (!isProcessoReadyForView(sei)) {
    return (
      <ProcessoBloqueadoView
        processo={sei}
        onReprocessar={async () => {
          try {
            await analisarProcesso({ id: Number(sei.id), apenasMinuta: false });
            queryClient.invalidateQueries({ queryKey: domainDataQueryKeys.seiDetail(id) });
            toast.success("Processo reenviado para processamento.");
          } catch (err: any) {
            toast.error(err?.message || "Erro ao reenviar processo.");
          }
        }}
        isReprocessando={isAnalyzing}
      />
    );
  }

  const effectiveOwnerEmail = isAdmin && existingDraft ? existingDraft.ownerEmail : user?.email ?? "";
  const effectiveOwnerName = isAdmin && existingDraft ? existingDraft.ownerName : user?.name ?? "";

  const normalizar = (txt: string) => (txt || "").replace(/\r/g, "").trim();

  const handleChatMinutaAtualizada = (texto: string, desfeita = false) => {
    setPedidoIncerto(null);
    setEditorState({ id: String(sei.id), minuta: texto, inicial: texto, base: texto });
    setActiveTab("minuta");
    if (user) {
      saveDraft({
        seiId: sei.id, minuta: texto,
        ownerEmail: effectiveOwnerEmail, ownerName: effectiveOwnerName, foiAlterado: true,
      });
    }
    queryClient.setQueryData<typeof data>(domainDataQueryKeys.seiDetail(id), (cached) => cached ? {
      ...cached, sei: { ...cached.sei, minuta: texto, isEditadoLocalmente: true },
    } : cached);
    toast.success(desfeita ? "Edição desfeita. A minuta anterior foi restaurada e salva." : "Minuta atualizada e salva com as alterações solicitadas.");
  };

  const handleSaveDraft = async () => {
    if (!user || isChatBusy) return;
    if (isLockedByOther) { toast.error("Esta análise pertence a outro usuário."); return; }
    const mudouOTexto = normalizar(minuta) !== normalizar(minutaOriginal);
    saveDraft({
      seiId: sei.id,
      minuta,
      ownerEmail: effectiveOwnerEmail,
      ownerName: effectiveOwnerName,
      foiAlterado: mudouOTexto
    });
    try {
      await updateProcesso.mutateAsync({
        minuta,
        foi_alterado: mudouOTexto
      });
      toast.success(isAdmin && existingDraft && existingDraft.ownerEmail !== user.email
        ? `Rascunho salvo (edição administrativa em nome de ${existingDraft.ownerName}).`
        : "Rascunho salvo com sucesso.");
    } catch (err: any) {
      toast.error(`Erro ao salvar no servidor: ${err.message || "Erro desconhecido"}`);
    }
  };

  const handleFinalize = async () => {
    if (!user || isChatBusy) return;
    if (isLockedByOther) { toast.error("Esta análise pertence a outro usuário."); return; }
    const mudouOTexto = normalizar(minuta) !== normalizar(minutaOriginal);
    saveDraft({
      seiId: sei.id,
      minuta,
      ownerEmail: effectiveOwnerEmail,
      ownerName: effectiveOwnerName,
      foiAlterado: mudouOTexto
      });
    try {
      await updateProcesso.mutateAsync({
        status: "Concluído",
        minuta,
        foi_alterado: mudouOTexto
      });
      finalizeDraft(sei.id, user.name);
      toast.success("Análise finalizada e marcada como concluída.");
    } catch (err: any) {
      toast.error(`Erro ao finalizar no servidor: ${err.message || "Erro desconhecido"}`);
    }
  };

  const handleGenerateResumo = async () => {
    await generateResumo.mutateAsync(user?.email ?? user?.name ?? "usuário");
    toast.success("Nova versão de resumo gerada e ativada.");
  };

  const handleRestoreResumo = async (resumoId: number) => {
    await restoreResumo.mutateAsync(resumoId);
    toast.success("Versão anterior restaurada como resumo ativo.");
  };

  return (
    <AppLayout title="Minutador de Resposta" subtitle={`SEI: ${sei.numero}`}>
      <div className="mb-4">
        <Button asChild variant="ghost" size="sm"><Link to="/seis"><ArrowLeft className="h-4 w-4 mr-1" /> Voltar</Link></Button>
      </div>
      {isProcessingStatus(sei?.status_processamento) && (
        <div className="mb-6 p-4 border border-blue-200 bg-blue-50/50 dark:bg-blue-950/20 dark:border-blue-900 rounded-xl flex items-center gap-3 text-blue-800 dark:text-blue-200 animate-pulse">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
          <div className="text-sm">
            <span className="font-semibold">Análise de IA em andamento no background:</span> A minuta e o resumo técnico estão sendo gerados. As edições e ações estão travadas temporariamente.
          </div>
        </div>
      )}

      {isFailedStatus(sei?.status_processamento) && (
        <div className="mb-6 p-4 border border-destructive/20 bg-destructive/5 rounded-xl flex items-center gap-3 text-destructive font-medium">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <div className="text-sm">
            <span className="font-semibold">Falha na análise em background:</span> Ocorreu um erro ao gerar a minuta ou o resumo técnico. Você pode tentar analisar com Gemini novamente.
          </div></div>
      )}
      <div className="bg-card border border-border rounded-xl shadow-card p-6 mb-6">
        <div className="flex items-center justify-between">
          {etapas.map((label, i) => {
            const active = i === etapaAtual && !isFinalized;
            const complete = i < etapaAtual || isFinalized;
            return (
              <div key={label} className="flex-1 flex items-center">
                <div className="flex flex-col items-center text-center flex-1">
                  <div className={cn(
                    "h-9 w-9 rounded-full flex items-center justify-center font-semibold text-sm transition-colors",
                    complete ? "bg-success text-success-foreground" :
                      active ? "bg-primary text-primary-foreground ring-4 ring-primary/20" :
                      "bg-secondary text-muted-foreground"
                    )}>
                    {complete ? <Check className="h-4 w-4" /> : i + 1}
                  </div>
                  <div className={cn("mt-2 text-xs font-medium max-w-[110px]", active ? "text-foreground" : "text-muted-foreground")}>
                    {label}
                  </div>
                </div>
                {i < etapas.length - 1 && (
                  <div className={cn("h-0.5 flex-1 -mt-6 mx-1", complete ? "bg-success" : "bg-border")} />
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="mb-6 rounded-xl border border-primary/20 bg-accent/50 px-4 py-3 text-sm text-accent-foreground flex items-center gap-2">
        <Bot className="h-4 w-4 text-primary" />
        Pré-análise, pesquisa de jurisprudência e minuta inicial já foram geradas pela IA. Revise, ajuste e finalize abaixo.
      </div>


      {sei.alerta_ocr && (
        <div className="mb-4 bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-400 p-3 rounded-lg text-sm flex items-start gap-2 shadow-sm animate-in fade-in">
          <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
          <p><strong>Atenção:</strong> Este processo contém imagens ou PDFs digitalizados. Por esse motivo, o desempenho da IA pode não ser tão bom e este documento precisa de uma atenção maior e de uma conferência mais cuidadosa.</p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 min-w-0 bg-card border border-border rounded-xl shadow-card p-6">
          {hasMinutaConflict && (
            <div role="alert" className="mb-4 space-y-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <p>A minuta mudou no servidor. Seu texto foi mantido no editor. Copie os ajustes que deseja preservar antes de carregar a versão salva.</p>
              <Button variant="outline" size="sm" onClick={() => {
                setPedidoIncerto(null);
                const texto = sei.minuta ?? data.minuta ?? "";
                setEditorState({ id: String(sei.id), minuta: texto, inicial: texto, base: sei.minuta ?? null });
              }}>Carregar versão salva</Button>
            </div>
          )}
          {isLockedByOther && (
            <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive px-4 py-3 text-sm flex items-center gap-2">
              <Lock className="h-4 w-4" />
              Esta análise está sob responsabilidade de <strong className="mx-1">{existingDraft?.ownerName}</strong>. Você pode visualizar, mas não editar.
            </div>
          )}
          {isFinalized && !isLockedByOther && (
            <div className="mb-4 rounded-lg border border-success/30 bg-success/10 text-success px-4 py-3 text-sm flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              Esta análise já foi finalizada.
            </div>
          )}
          {isAdmin && existingDraft && user && existingDraft.ownerEmail !== user.email && !isFinalized && (
            <div className="mb-4 rounded-lg border border-primary/30 bg-accent/60 text-accent-foreground px-4 py-3 text-sm flex items-center gap-2">
              <Lock className="h-4 w-4 text-primary" />
              Edição administrativa: você está modificando a análise de <strong className="mx-1">{existingDraft?.ownerName}</strong>. A autoria será preservada.
            </div>
          )}

          {isChatBusy && (
            <div role="status" aria-live="polite" className="mb-4 flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm text-primary">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              O assistente está processando seu pedido. Se você pediu uma edição, a minuta será atualizada aqui ao concluir.
            </div>
          )}

          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="resumo">Resumo técnico</TabsTrigger>
              <TabsTrigger value="minuta" disabled={isResumoLoading} className={isResumoLoading ? "opacity-50 cursor-not-allowed" : ""}>
                {isResumoLoading ? "Minuta (carregando...)" : "Minuta"}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="resumo" className="mt-0">
              <div className="rounded-xl border border-border bg-secondary/20 p-4">
                <div className="mb-3">
                  <div className="flex flex-col md:flex-row md:items-center gap-3 mb-1 justify-between">
                    <h2 className="font-semibold">Resumo técnico preliminar</h2>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="outline" onClick={handleGenerateResumo} disabled={generateResumo.isPending || isResumoLoading || isChatBusy}>
                        {generateResumo.isPending || isResumoLoading ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <RotateCcw className="h-4 w-4 mr-2" />
                        )}
                        {generateResumo.isPending || isResumoLoading ? "Gerando..." : "Gerar novamente"}
                      </Button>

                      <PromptEditorDialog />
                    </div>
                  </div>
                  {activeResumoVersion && (
                    <p className="text-xs text-muted-foreground mt-1">
                      Versão ativa #{activeResumoVersion.version}, gerada em {new Date(activeResumoVersion.generated_at).toLocaleString("pt-BR")} por {activeResumoVersion.generated_by}.
                    </p>
                  )}
                </div>
                {isResumoLoading ? (
                  <div className="rounded-lg border border-dashed border-primary/30 bg-background/60 p-4 text-sm text-muted-foreground">
                    Gerando resumo técnico preliminar... aguarde. Os dados do processo já estão disponíveis para consulta.
                  </div>
                ) : resumoError ? (
                  <p className="text-sm text-destructive">Não foi possível gerar o resumo técnico preliminar. Tente novamente em instantes.</p>
                ) : resumoTecnico ? (
                  <div className="space-y-5 text-sm">
                    <section>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                        {resumoProcesso?.tipo_demanda
                          ? resumoProcesso.tipo_demanda.charAt(0).toUpperCase() + resumoProcesso.tipo_demanda.slice(1)
                          : "Resumo do processo"}
                      </h3>
                      <dl className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <dt className="text-xs text-muted-foreground">Número</dt>
                          <dd className="font-mono">{sei.numero}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Assunto</dt>
                          <dd>{sei.assunto}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Partes</dt>
                          <dd>{sei.partes ?? "—"}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Status / prioridade</dt>
                          <dd>{sei.status} · {sei.prioridade}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Medicamento solicitado</dt>
                          <dd>{resumoProcesso?.medicamento_solicitado ?? "Não informado"}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">CID informado</dt>
                          <dd>{resumoProcesso?.cid_informado ?? "Não informado"}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Diagnóstico informado</dt>
                          <dd>{resumoProcesso?.diagnostico_informado ?? "Não informado"}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-xs text-muted-foreground">Confiança da IA</dt>
                          <dd>{Math.round(sei.iaConfidence * 100)}%</dd>
                        </div>
                        <div className="md:col-span-2">
                          <dt className="text-xs text-muted-foreground">Objetivo da solicitação</dt>
                          <dd>{resumoProcesso?.objetivo_da_solicitacao ?? sei.resumo ?? "Não informado"}</dd>
                        </div>
                      </dl>
                    </section>
                    <section>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Confronto com documentação de suporte</h3>
                      <div className="space-y-2">
                        <p>CID validado: {confronto?.cid_validado ? "Sim" : "Não"}</p>
                        <p>Medicamento contemplado para o CID: {confronto?.medicamento_contemplado_para_o_cid ?? "indeterminado"}</p>
                        <ul className="list-disc pl-5 space-y-1">
                          {(confronto?.observacoes ?? []).map((item) => <li key={item}>{item}</li>)}
                        </ul>
                      </div>
                    </section>
                    <section>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Insumo para parecer</h3>
                      <div className="space-y-2">
                        <div className="border border-border bg-background/50 rounded-xl p-4 shadow-sm mb-3">
                          <ReactMarkdown
                            components={{
                              p: ({ node, ...props }) => <p className="mb-4 text-sm leading-relaxed" {...props} />
                            }}
                          >
                            {insumoParecer?.conclusao_tecnica_sugerida ?? "Conclusão técnica não informada."}
                          </ReactMarkdown>
                        </div>
                        <p>Necessita revisão humana: {insumoParecer?.necessita_revisao_humana ? "Sim" : "Não"}</p>
                        <p>Nível de confiança: {insumoParecer?.nivel_confianca ?? "não informado"}</p>
                        {insumoParecer?.fundamentos && insumoParecer.fundamentos.length > 0 && (
                          <div>
                            <div className="text-xs text-muted-foreground">Fundamentos</div>
                            <ul className="list-disc pl-5 space-y-1">{insumoParecer.fundamentos.map((item) => <li key={item} />)}</ul>
                          </div>
                        )}
                        {insumoParecer?.alternativas_orientaveis && insumoParecer.alternativas_orientaveis.length > 0 && (
                          <div>
                            <div className="text-xs text-muted-foreground">Alternativas orientáveis</div>
                            <ul className="list-disc pl-5 space-y-1">{insumoParecer.alternativas_orientaveis.map((item) => <li key={item} />)}</ul>
                          </div>
                        )}
                        {insumoParecer?.pendencias_documentais && insumoParecer.pendencias_documentais.length > 0 && (
                          <div>
                            <div className="text-xs text-muted-foreground">Pendências documentais</div>
                            <ul className="list-disc pl-5 space-y-1">{insumoParecer.pendencias_documentais.map((item) => <li key={item} />)}</ul>
                          </div>
                        )}
                      </div>
                    </section>
                    <section>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Fontes consultadas</h3>
                      <ul className="list-disc pl-5 space-y-1">
                        {(resumoTecnico.fontes_consultadas ?? []).map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    </section>
                    <section>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Documento PDF</h3>
                      {sei.documentoPdf ? (
                        <div className="space-y-1 font-mono text-xs break-all">
                          <div>{sei.documentoPdf.filename}</div>
                          <div>{sei.documentoPdf.url}</div>
                        </div>
                      ) : (
                        <p>Nenhum documento PDF informado.</p>
                      )}
                    </section>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Nenhum resumo técnico estruturado retornado pela API.</p>
                )}
                {resumoVersions.length > 0 && (
                  <div className="mt-3 rounded-lg border border-border bg-background/70 p-3">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Versões anteriores</div>
                    <div className="space-y-2">
                      {resumoVersions.map((version) => (
                        <div key={version.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>
                          Versão #{version.version}, gerada em {new Date(version.generated_at).toLocaleString("pt-BR")} uma vez por {version.generated_by}.
                          {version.is_active ? " · ativa" : ""}
                        </span>
                        {!version.is_active && (
                          <Button size="sm" variant="ghost" onClick={() => handleRestoreResumo(version.id)} disabled={restoreResumo.isPending || isChatBusy}>
                            Restaurar
                          </Button>
                        )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </TabsContent>
            <TabsContent value="minuta" className="mt-0">
              {isResumoLoading ? (
                <div className="rounded-lg border border-primary/30 bg-primary/5 p-6 text-center space-y-3">
                <div className="flex items-center justify-center gap-2">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  <p className="font-semibold text-primary">Carregando evidências...</p>
                </div>
                <p className="text-xs text-muted-foreground">Aguarde o carregamento completo das evidências e jurisprudências para começar a editar a minuta.</p>
              </div>
              ) : (
                <>
                  <div className="flex flex-col gap-4 mb-4">
                    <div>
                      <h2 className="font-semibold">
                        {isFinalized ? "Minuta finalizada" : readOnly ? "Minuta (somente leitura)" : "Minuta – pronta para edição"}
                      </h2>
                      {existingDraft && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Última atualização por {existingDraft.ownerName} em {new Date(existingDraft.updatedAt).toLocaleString("pt-BR")}
                        </p>
                      )}
                    </div>
                    {!readOnly && (
                      <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 [&>button]:shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleAnalisarIA}
                          disabled={isAnalyzing || isChatBusy}
                          className="border-primary/40 text-primary hover:bg-primary/5 hover:text-primary transition-all"
                        >
                          <Sparkles className={cn("h-4 w-4 mr-2 text-primary", isAnalyzing && "animate-spin")} />
                          Analisar com Gemini IA
                        </Button>
                        <Button variant="outline" size="sm" onClick={handleSaveDraft} disabled={isAnalyzing || isChatBusy}>
                          <Save className="h-4 w-4 mr-2" /> Salvar rascunho
                        </Button>
                        <Button size="sm" onClick={handleFinalize} disabled={isAnalyzing || isChatBusy}>
                          <CheckCircle2 className="h-4 w-4 mr-2" /> Finalizar análise
                        </Button>
                        <Button
                          size="sm"
                          onClick={handleFinalizeAndSendSEI}
                          disabled={isAnalyzing || isSendingSEI || readOnly || isChatBusy}
                        >
                          {isSendingSEI ? (
                            <>
                              <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Enviando ao SEI...
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-4 w-4 mr-2" /> Finalizar análise e enviar para o SEI
                            </>
                          )}
                        </Button>
                      </div>
                    )}
                  </div>

                  {isAnalyzing && (
                    <div className="mb-4 space-y-2 p-3 bg-primary/5 rounded-lg border border-primary/20 animate-in fade-in slide-in-from-top-2 duration-300">
                      <div className="flex justify-between items-center text-xs font-medium text-primary">
                        <span className="flex items-center gap-1.5">
                          <Bot className="h-3.5 w-3.5 animate-bounce" />
                          O Gemini está analisando os PDFs do processo e as normas técnicas...
                        </span>
                      </div>
                      <div className="h-2 w-full bg-primary/10 rounded-full overflow-hidden">
                        <div className="h-full bg-primary w-full animate-pulse rounded-full" />
                      </div>
                    </div>
                  )}

                  <RichTextEditor
                    ref={editorRef}
                    value={minuta}
                    onChange={setMinuta}
                    onFocusChange={setIsEditorFocused}
                    readOnly={readOnly || isAnalyzing || isChatBusy}
                    minHeight="420px"
                    placeholder="Digite ou edite a minuta aqui..."
                  />
                </>
              )}
            </TabsContent>
          </Tabs>
        </section>
        <div className="space-y-6">
          <ChatProcessoPanel
            key={sei.id}
            processoId={sei.id}
            minuta={minuta}
            minutaBase={sei.minuta ?? null}
            permitirEdicao={!readOnly && sei.status !== "Concluído" && !isResumoLoading && !hasMinutaConflict}
            disabled={isAnalyzing || isSendingSEI || updateProcesso.isPending || generateResumo.isPending || restoreResumo.isPending || isResumoLoading}
            onMinutaAtualizada={handleChatMinutaAtualizada}
            onBusyChange={setIsChatBusy}
            onRequestSettled={(incerto) => {
              setPedidoIncerto(incerto ? { id: String(sei.id), ...incerto } : null);
              queryClient.invalidateQueries({ queryKey: domainDataQueryKeys.seiDetail(id) });
            }}
          />
          <div className="bg-card border border-border rounded-xl shadow-card p-5">
            <div className="flex items-center gap-2 mb-3">
              <Bot className="h-4 w-4 text-primary" />
              <h3 className="font-semibold text-sm">Complexidade do processo</h3>
            </div>

            <div className="flex flex-wrap gap-2 mb-3">
              {(["fácil", "médio", "difícil"] as const).map((nivel) => {
                const cores = {
                  "fácil": "bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-200",
                  "médio": "bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200",
                  "difícil": "bg-red-100 text-red-800 border-amber-300 hover:bg-red-200",
                };
                const selecionado = sei.complexidade === nivel;
                return (
                  <button
                    key={nivel}
                    onClick={async () => {
                      try {
                        await updateProcesso.mutateAsync({ complexidade: nivel });
                        toast.success(`Complexidade atualizada para "${nivel}".`);
                      } catch {
                        toast.error("Erro ao atualizar complexidade.");
                      }
                    }}
                    className={cn(
                      "px-3 py-1 rounded-full border text-xs font-semibold capitalize transition-colors",
                      cores[nivel],
                      selecionado && "ring-2 ring-offset-1 ring-current"
                    )}
                  >
                    {nivel}
                  </button>
                );
              })}
            </div>

            {sei.complexidade_justificativa && (
              <p className="text-xs text-muted-foreground leading-relaxed">
                <span className="font-semibold text-foreground">Justificativa da IA: </span>
                {sei.complexidade_justificativa}
              </p>
            )}

            {!sei.complexidade && (
              <p className="text-xs text-muted-foreground italic">
                A IA ainda não classificou este processo. Selecione manualmente acima.
              </p>
            )}
          </div>
          <aside className="bg-card border border-border rounded-xl shadow-card p-5 h-fit space-y-6">
            {sei.arquivoPdf && (
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <FileText className="h-4 w-4 text-primary" />
                  <h3 className="font-semibold text-sm">Documento do Processo</h3>
                </div>
                <p className="text-xs text-muted-foreground mb-3">
                  Arquivo PDF original recebido pelo SEI.
                </p>
                <div className="p-3 rounded-lg border border-border bg-secondary/15 flex flex-col gap-3">
                  <div className="min-w-0">
                    <span className="text-sm font-semibold text-foreground break-all" title={sei.arquivoPdf}>
                      {cleanFilename(sei.arquivoPdf)}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadPDF}
                    disabled={isDownloading}
                    className="w-full bg-background hover:bg-secondary border-border shadow-sm flex items-center justify-center gap-2"
                  >
                    <Download className={cn("h-4 w-4", isDownloading && "animate-pulse")} />
                      Baixar PDF Original
                    </Button>
                </div>
              </div>
            )}

            {resumoTecnico && (
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <FileText className="h-4 w-4 text-primary" />
                  <h3 className="font-semibold text-sm">Evidências encontradas</h3>
                </div>
                <p className="text-xs text-muted-foreground mb-4">
                  Informações-chave extraídas dos relatórios médicos.
                </p>
                <div className="space-y-4">
                  {resumoTecnico?.evidencias_clinicas_do_processo && resumoTecnico.evidencias_clinicas_do_processo.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold mb-2 text-primary">Evidências Clínicas</div>
                      <ul className="space-y-2">
                        {resumoTecnico.evidencias_clinicas_do_processo.map((item, idx) => (
                          <li key={idx} className="border border-border/50 rounded-lg p-2 bg-secondary/10 text-xs hover:bg-secondary/20 transition-colors">
                            <p className="line-clamp-3">{item}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {confronto?.observacoes && confronto.observacoes.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold mb-2 text-primary">Observações do confronto</div>
                      <ul className="space-y-2">
                        {confronto.observacoes.map((item, idx) => (
                          <li key={idx} className="border border-border/50 rounded-lg p-2 bg-secondary/10 text-xs hover:bg-secondary/20 transition-colors">
                            <p className="line-clamp-3">{item}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {insumoParecer?.fundamentos && insumoParecer.fundamentos.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold mb-2 text-primary">Fundamentos</div>
                      <ul className="space-y-2">
                        {insumoParecer.fundamentos.map((item, idx) => (
                          <li key={idx} className="border border-border/50 rounded-lg p-2 bg-secondary/10 text-xs hover:bg-secondary/20 transition-colors">
                            <p className="line-clamp-3">{item}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {insumoParecer?.alternativas_orientaveis && insumoParecer.alternativas_orientaveis.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold mb-2 text-primary">Alternativas orientáveis</div>
                      <ul className="space-y-2">
                        {insumoParecer.alternativas_orientaveis.map((item, idx) => (
                          <li key={idx} className="border border-border/50 rounded-lg p-2 bg-secondary/10 text-xs hover:bg-secondary/20 transition-colors">
                            <p className="line-clamp-3">{item}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {insumoParecer?.pendencias_documentais && insumoParecer.pendencias_documentais.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold mb-2 text-destructive">Pendências</div>
                      <ul className="space-y-2">
                        {insumoParecer.pendencias_documentais.map((item, idx) => (
                          <li key={idx} className="border border-destructive/30 rounded-lg p-2 bg-destructive/10 text-xs hover:bg-secondary/20 transition-colors">
                            <p className="line-clamp-3">{item}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            )}

            {fontesConsultadas.length > 0 && (
              <div className="border-t border-border pt-4">
                <div className="flex items-center gap-2 mb-2">
                  <BookOpen className="h-4 w-4 text-primary" />
                  <h3 className="font-semibold text-sm">Diretrizes e Fontes Consultadas</h3>
                </div>
                <p className="text-xs text-muted-foreground mb-3">
                  Documentos e normas técnicas identificados pela IA para fundamentar esta minuta.
                  </p>
                <ul className="space-y-2">
                  {fontesConsultadas.map((fonte, idx) => {
                    const isProcessDoc = fonte.tipo === "processo";
                    const isBaseFile = fonte.tipo === "arquivo_base";
                    const isDownloadingThis = downloadingKB === (fonte.file_path || fonte.texto);
                    const displayName = fonte.arquivo_nome ? fonte.arquivo_nome.replace(".pdf", "") : fonte.texto;

                    return (
                      <li key={idx} className="border border-border rounded-lg p-2.5 bg-primary/5 hover:bg-primary/10 transition-all flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          {isProcessDoc ? (
                            <FileStack className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                          ) : isBaseFile ? (
                            <FileText className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                          ) : (
                            <BookOpen className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                          )}
                          <div className="flex flex-col min-w-0 flex-1">
                            <span
                              className="text-xs font-medium text-foreground leading-snug break-words"
                              title={fonte.texto}
                            >
                              {displayName}
                            </span>
                            <span className="text-[10px] text-muted-foreground mt-0.5">
                              {isProcessDoc
                                ? "Autos do Processo SEI"
                                : isBaseFile
                                ? "Documento da Base Técnica"
                                : "Norma / Citação Legal (Sem PDF avulso na base)"}
                            </span>
                          </div>
                        </div>
                        {fonte.tem_arquivo ? (
                          isProcessDoc ? (
                            sei?.arquivoPdf ? (
                              <Button
                              variant="ghost"
                              size="icon"
                              onClick={handleDownloadPDF}
                              disabled={isDownloading}
                              className="h-7 w-7 shrink-0 text-muted-foreground hover:text-blue-500 hover:bg-blue-500/10 transition-all"
                              title="Baixar PDF dos autos do processo"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </Button>
                            ) : null
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDownloadKB(fonte.file_path || fonte.texto)}
                              disabled={isDownloadingThis}
                              className="h-7 w-7 shrink-to-fit text-muted-foreground hover:text-emerald-500 hover:bg-emerald-500/10 transition-all"
                              title={`Baixar ${displayName}`}
                            >
                              <Download className="h-3.5 w-3.5" />
                            </Button>
                          )
                        ) : (
                        <span className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-muted/60 text-muted-foreground shrink-0 cursor-help"
                        title="A IA utilizou esta norma oficial para embasar o parecer técnico. Esse arquivo PDF correspondente ainda não foi adicionado à Base de Conhecimento."
                        >
                        Citação
                        </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-3 pt-2 border-t border-border/50 text-center">
                  <Link
                    to="/knowledge-base"
                    target="_blank"
                    className="text-xs text-primary hover:underline inline-flex items-center gap-1 font-medium"
                  >
                    Acessar Base de Conhecimento (280+ PDFs) <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </AppLayout>
  );
};

export default Minutador;

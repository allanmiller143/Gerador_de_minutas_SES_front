import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { getEffectiveSei, type Priority } from "@/data/mock";
import { useSeiDetail, useUpdateProcesso } from "@/services/domainData";
import { PriorityBadge, StatusBadge, OriginBadge } from "@/components/shared/Badges";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ArrowLeft, FileEdit, Flag, Scale, Bot, Eye, Sparkles } from "lucide-react";
import { useDrafts } from "@/context/DraftsContext";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { getProcessosPollingInterval, isProcessoReadyForView } from "@/lib/processStatus";
import { ProcessoBloqueadoView } from "@/components/shared/ProcessoBloqueadoView";
import { toast } from "sonner";

const SeiDetail = () => {
  const { id } = useParams();
  const { data, isLoading, error } = useSeiDetail(id, {
    refetchInterval: (query) => {
      const s = query.state.data?.sei;
      return getProcessosPollingInterval(s ? [s] : []);
    },
  });
  const { drafts, getEvents } = useDrafts();
  const updateProcesso = useUpdateProcesso(id);
  const base = data?.sei;
  const sei = base ? getEffectiveSei(base, drafts) : undefined;

  const [priorityOpen, setPriorityOpen] = useState(false);
  const [confirmOverrideOpen, setConfirmOverrideOpen] = useState(false);
  const [newPriority, setNewPriority] = useState<Priority | "Automática">("Automática");
  const [manualJustification, setManualJustification] = useState("");
  const [manualFlags, setManualFlags] = useState({
    prioridade_oncologica: false,
    prioridade_crianca: false,
    prioridade_idoso: false,
  });

  const draft = sei ? drafts[sei.id] : undefined;
  const events = useMemo(() => (sei ? getEvents(sei.id) : []), [sei, getEvents]);

  const juris = data?.jurisprudencias ?? [];

  if (isLoading) {
    return <AppLayout title="Carregando SEI" subtitle="Buscando dados do backend..." />;
  }

  if (error) {
    return (
      <AppLayout title="Erro ao carregar SEI">
        <div className="p-4 space-y-4">
          <p role="alert" className="text-sm text-destructive">
            Não foi possível carregar os dados do processo: {error.message}
          </p>
          <Button asChild variant="outline">
            <Link to="/seis"><ArrowLeft className="h-4 w-4 mr-2" /> Voltar para a lista</Link>
          </Button>
        </div>
      </AppLayout>
    );
  }

  if (!sei || !base) {
    return (
      <AppLayout title="Carregando..." subtitle="Buscando detalhes do processo SEI">
        <div className="space-y-6 p-4">
          <div className="flex gap-4">
            <Skeleton className="h-10 w-24 rounded-md" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <Skeleton className="h-[250px] rounded-xl" />
              <Skeleton className="h-[150px] rounded-xl" />
            </div>
            <Skeleton className="h-[450px] rounded-xl" />
          </div>
        </div>
      </AppLayout>
    );
  }

  if (!sei) {
    return (
      <AppLayout title="Processo não encontrado">
        <div className="p-4 space-y-4">
          <p className="text-muted-foreground">O processo solicitado não existe ou foi removido do sistema.</p>
          <Button asChild variant="outline">
            <Link to="/seis"><ArrowLeft className="h-4 w-4 mr-2" /> Voltar para a lista</Link>
          </Button>
        </div>
      </AppLayout>
    );
  }

  if (!isProcessoReadyForView(sei)) {
    return (
      <ProcessoBloqueadoView
        processo={sei}
      />
    );
  }

  // Texto da minuta exibido no detalhe (somente leitura aqui):
  // se há rascunho humano, mostra a versão atual; senão, uma prévia da sugestão da IA.
  const minutaPreview = draft?.minuta ?? data?.minuta ?? sei.iaSugestao;

  // Histórico completo: eventos base + eventos dinâmicos
  const baseHistorico = [
    { at: sei.dataRecebimento, evento: "SEI recebido", ator: "Sistema" },
    { at: sei.dataPreAnalise, evento: "Pré-análise concluída pela IA", ator: "IA · Farmácia SES", detail: `Confiança ${Math.round(sei.iaConfidence * 100)}%` },
  ];
  const dynamicHistorico = events.map((e) => ({
    at: new Date(e.at).toLocaleString("pt-BR"),
    evento: e.detail ?? e.type,
    ator: e.actor,
  }));
  const historico = [...baseHistorico, ...dynamicHistorico];

  const openPriorityEditor = () => {
    setNewPriority(sei.prioridade_manual_override ?? "Automática");
    setManualJustification(sei.prioridade_manual_justificativa ?? "");
    setManualFlags({
      prioridade_oncologica: !!sei.prioridade_oncologica,
      prioridade_crianca: !!sei.prioridade_crianca,
      prioridade_idoso: !!sei.prioridade_idoso,
    });
    setPriorityOpen(true);
  };

  const handleChangePriority = async (confirmed = false) => {
    if (newPriority !== "Automática" && !manualJustification.trim()) {
      toast.error("Informe uma justificativa para a substituição manual da prioridade.");
      return;
    }

    if (
      !confirmed &&
      sei.prioridade === "Máxima" &&
      sei.prioridade_manual_override == null &&
      newPriority !== "Automática" &&
      newPriority !== "Máxima"
    ) {
      setConfirmOverrideOpen(true);
      return;
    }

    const changes: Parameters<typeof updateProcesso.mutateAsync>[0] = {};
    if (manualFlags.prioridade_oncologica !== !!sei.prioridade_oncologica) {
      changes.prioridade_oncologica = manualFlags.prioridade_oncologica;
    }
    if (manualFlags.prioridade_crianca !== !!sei.prioridade_crianca) {
      changes.prioridade_crianca = manualFlags.prioridade_crianca;
    }
    if (manualFlags.prioridade_idoso !== !!sei.prioridade_idoso) {
      changes.prioridade_idoso = manualFlags.prioridade_idoso;
    }

    const currentOverride = sei.prioridade_manual_override ?? null;
    if (newPriority === "Automática") {
      if (currentOverride !== null) {
        changes.prioridade_manual_override = null;
      }
    } else {
      const justification = manualJustification.trim();
      const overrideChanged = newPriority !== currentOverride;
      const justificationChanged = justification !== (sei.prioridade_manual_justificativa ?? "");
      if (overrideChanged) changes.prioridade_manual_override = newPriority;
      if (overrideChanged || justificationChanged) {
        changes.prioridade_manual_justificativa = justification;
      }
    }

    if (Object.keys(changes).length === 0) {
      setPriorityOpen(false);
      return;
    }

    try {
      await updateProcesso.mutateAsync(changes);
      toast.success("Prioridade atualizada com sucesso.");
      setPriorityOpen(false);
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Não foi possível atualizar a prioridade.");
    }
  };

  return (
    <AppLayout title={`SEI ${sei.numero}`} subtitle={sei.assunto}>
      <div className="mb-4">
        <Button asChild variant="ghost" size="sm"><Link to="/seis"><ArrowLeft className="h-4 w-4 mr-1" /> Voltar</Link></Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Metadados */}
          <section className="bg-card border border-border rounded-xl shadow-card p-6">
            <h2 className="font-semibold mb-4">Metadados do processo</h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div><dt className="text-xs text-muted-foreground">Número</dt><dd className="font-mono">{sei.numero}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Assunto</dt><dd>{sei.assunto}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Partes</dt><dd>{sei.partes ?? "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Recebimento</dt><dd>{sei.dataRecebimento}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Pré-análise</dt><dd>{sei.dataPreAnalise}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Revisado em</dt><dd>{sei.dataRevisao ?? "—"}</dd></div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted-foreground">Prioridade efetiva</dt>
                <dd className="mt-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <PriorityBadge
                      value={sei.prioridade}
                      idade={sei.idade}
                      reasons={sei.prioridade_automatica_motivos}
                    />
                  </div>
                  {sei.prioridade_manual_override && (
                    <p className="text-xs text-muted-foreground">
                      Substituição manual: {sei.prioridade_manual_override}
                      {sei.prioridade_manual_justificativa ? ` — ${sei.prioridade_manual_justificativa}` : ""}
                    </p>
                  )}
                </dd>
              </div>
              <div><dt className="text-xs text-muted-foreground">Status</dt><dd className="flex items-center gap-2"><StatusBadge value={sei.status} /><OriginBadge origin={sei.status === "Concluído" ? "humano" : "ia"} /></dd></div>
              <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Analista responsável</dt><dd>{sei.analista ?? "— (ainda não atribuído)"}</dd></div>
            </dl>
          </section>

          {/* Resumo */}
          <section className="bg-card border border-border rounded-xl shadow-card p-6">
            <h2 className="font-semibold mb-3">Resumo do processo</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {sei.resumo ?? "Nenhum resumo registrado."}
            </p>
          </section>

          {/* Prévia da minuta */}
          <section className="bg-card border border-border rounded-xl shadow-card p-6">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                {draft ? <Eye className="h-4 w-4 text-primary" /> : <Sparkles className="h-4 w-4 text-primary" />}
                <h2 className="font-semibold">
                  {draft ? "Minuta atual (prévia)" : "Sugestão de minuta gerada pela IA"}
                </h2>
              </div>
              <span className="text-xs text-muted-foreground">Somente leitura</span>
            </div>
            <div className="border border-border rounded-lg p-4 bg-secondary/30 max-h-80 overflow-auto">
              <pre className="text-sm font-mono whitespace-pre-wrap leading-relaxed text-foreground/90">
{minutaPreview}
              </pre>
            </div>
          </section>

          {/* Jurisprudências */}
          <section className="bg-card border border-border rounded-xl shadow-card p-6">
            <div className="flex items-center gap-2 mb-4">
              <Scale className="h-4 w-4 text-primary" />
              <h2 className="font-semibold">Jurisprudências encontradas pela IA</h2>
            </div>
            <ul className="space-y-3">
              {juris.map((j) => (
                <li key={j.id} className="border border-border rounded-lg p-4 hover:bg-secondary/40 transition-colors">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-primary">{j.tribunal}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{j.numero}</span>
                  </div>
                  <div className="text-sm font-medium mb-1">{j.tema}</div>
                  <p className="text-xs text-muted-foreground">{j.resumo}</p>
                </li>
              ))}
              {juris.length === 0 && (
                <li className="text-sm text-muted-foreground">Nenhuma jurisprudência associada.</li>
              )}
            </ul>
          </section>

          {/* Histórico */}
          <section className="bg-card border border-border rounded-xl shadow-card p-6">
            <h2 className="font-semibold mb-4">Histórico</h2>
            <ol className="relative border-l border-border ml-2 space-y-4">
              {historico.map((h, i) => (
                <li key={i} className="ml-4">
                  <span className="absolute -left-1.5 h-3 w-3 rounded-full bg-primary" />
                  <div className="text-sm font-medium">{h.evento}</div>
                  <div className="text-xs text-muted-foreground">
                    {h.at} · {h.ator}
                    {"detail" in h && h.detail ? ` · ${h.detail}` : ""}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-3">
          <Button asChild className="w-full">
            <Link to={`/minutador/${sei.id}`}>
              <FileEdit className="h-4 w-4 mr-2" />
              {sei.status === "Concluído" ? "Visualizar minuta" : "Editar minuta"}
            </Link>
          </Button>
          <Button
            variant="outline"
            className="w-full"
            disabled={sei.status === "Concluído"}
            title={sei.status === "Concluído" ? "Processo já analisado – prioridade bloqueada" : undefined}
            onClick={openPriorityEditor}
          >
            <Flag className="h-4 w-4 mr-2" /> Alterar prioridade
          </Button>
          {sei.status === "Concluído" && (
            <p className="text-[11px] text-muted-foreground text-center -mt-1">
              A prioridade não pode ser alterada em processos já analisados.
            </p>
          )}

          {/* Card resumo IA */}
          <div className="bg-card border border-border rounded-xl shadow-card p-4">
            <div className="flex items-center gap-2 mb-2">
              <Bot className="h-4 w-4 text-primary" />
              <h3 className="font-semibold text-sm">Avaliação da IA</h3>
            </div>
            <div className="text-xs text-muted-foreground mb-1">Confiança</div>
            <div className="text-2xl font-semibold text-foreground mb-2">{Math.round(sei.iaConfidence * 100)}%</div>
            <p className="text-xs text-muted-foreground">{sei.iaSugestao}</p>
          </div>
        </aside>
      </div>

      {/* Modal – alterar prioridade */}
      <Dialog open={priorityOpen} onOpenChange={setPriorityOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alterar prioridade</DialogTitle>
            <DialogDescription>
              Defina o novo nível de prioridade para o processo <span className="font-mono">{sei.numero}</span>.
            </DialogDescription>
          </DialogHeader>
          <RadioGroup value={newPriority} onValueChange={(v) => setNewPriority(v as Priority | "Automática")} className="py-2">
            {(["Automática", "Máxima", "Alta", "Média", "Baixa"] as const).map((p) => (
              <div key={p} className="flex items-center space-x-2 border border-border rounded-lg p-3 hover:bg-secondary/40">
                <RadioGroupItem value={p} id={`p-${p}`} />
                <Label htmlFor={`p-${p}`} className="flex-1 cursor-pointer flex items-center justify-between">
                  <span>{p}</span>
                  {p !== "Automática" && (
                    <PriorityBadge
                      value={p}
                      idade={sei.idade}
                      reasons={sei.prioridade_automatica_motivos}
                    />
                  )}
                </Label>
              </div>
            ))}
          </RadioGroup>
          {newPriority !== "Automática" && (
            <div className="space-y-2">
              <Label htmlFor="priority-justification">Justificativa da substituição manual</Label>
              <Textarea
                id="priority-justification"
                value={manualJustification}
                onChange={(event) => setManualJustification(event.target.value)}
                placeholder="Informe o motivo da prioridade manual."
                required
              />
            </div>
          )}
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Indicadores manuais de prioridade</legend>
            {([
              ["prioridade_oncologica", "Condição oncológica"],
              ["prioridade_crianca", "Criança ou adolescente"],
              ["prioridade_idoso", "Pessoa idosa"],
            ] as const).map(([field, label]) => (
              <div key={field} className="flex items-center gap-2">
                <Checkbox
                  id={field}
                  checked={manualFlags[field]}
                  onCheckedChange={(checked) => setManualFlags((current) => ({ ...current, [field]: checked === true }))}
                />
                <Label htmlFor={field} className="cursor-pointer">{label}</Label>
              </div>
            ))}
          </fieldset>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPriorityOpen(false)}>Cancelar</Button>
            <Button onClick={() => void handleChangePriority()} disabled={updateProcesso.isPending}>
              {updateProcesso.isPending ? "Salvando..." : "Salvar alterações"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirmOverrideOpen} onOpenChange={setConfirmOverrideOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Substituir prioridade automática Máxima?</AlertDialogTitle>
            <AlertDialogDescription>
              A prioridade automática retornada pelo backend é Máxima. Ao confirmar, a prioridade escolhida será aplicada como substituição manual. A justificativa informada será registrada.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleChangePriority(true)}>
              Confirmar substituição
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
};

export default SeiDetail;

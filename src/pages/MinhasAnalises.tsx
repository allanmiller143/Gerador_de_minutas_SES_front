import { useState, useMemo, useEffect } from "react";
import { Link } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { PriorityBadge, StatusBadge, RemetenteBadge } from "@/components/shared/Badges";
import { SortableHeader, sortProcessos, SortConfig } from "@/components/shared/SortableHeader";
import { TablePagination } from "@/components/shared/TablePagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pencil, Eye, Lock, Search, FileText, Table, UserCheck, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { api, ApiError } from "@/lib/api";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { useDrafts } from "@/context/DraftsContext";
import { useProcessos } from "@/hooks/useProcessos";
import { useRemetentes } from "@/hooks/useRemetentes";
import { Skeleton } from "@/components/ui/skeleton";
import { PageTutorialWizard, TutorialStep } from "@/components/shared/PageTutorialWizard";


const MINHAS_ANALISES_TUTORIAL_STEPS: TutorialStep[] = [
  {
    target: '[data-tour="minhas-analises-card"]',
    title: "Minhas Análises",
    description:
      "Nesta página você encontra a lista de todos os processos SEI cujos rascunhos de minutas ou análises foram iniciados ou concluídos por você.",
    icon: FileText,
    position: "bottom",
  },
  {
    target: '[data-tour="search-input"]',
    title: "Filtrar por Nº SEI",
    description:
      "Digite o número do processo SEI nesta caixa de busca para filtrar rapidamente suas análises em tempo real.",
    icon: Search,
    position: "bottom",
  },
  {
    target: '[data-tour="analises-table"]',
    title: "Tabela de Análises",
    description:
      "Visualize informações essenciais: número do SEI, etiqueta de remetente, assunto, prioridade e a situação (Em revisão ou Concluído). Clique nos cabeçalhos para ordenar a lista.",
    icon: Table,
    position: "top",
  },
  {
    target: '[data-tour="action-analise"]',
    title: "Ações do Processo",
    description:
      "Clique no botão 'Editar' para retomar a elaboração da minuta no Minutador, ou 'Visualizar' para conferir uma análise que já foi concluída.",
    icon: Pencil,
    position: "left",
  },
];

const MinhasAnalises = () => { 
  const { user } = useAuth();
  const { drafts, getEvents } = useDrafts();
  const { data: processos, isLoading, error } = useProcessos();
  const { remetentes } = useRemetentes();
  const [numeroFilter, setNumeroFilter] = useState("");
  const [sortConfig, setSortConfig] = useState<SortConfig>({ field: null, direction: null });

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  useEffect(() => { setCurrentPage(1); }, [numeroFilter, sortConfig]);

  const handleSort = (field: string) => {
    setSortConfig((prev) => {
      if (prev.field === field) {
        if (prev.direction === "asc") return { field, direction: "desc" };
        if (prev.direction === "desc") return { field: null, direction: null };
      }
      return { field, direction: "asc" };
    });
  };

  // "Minhas análises" = SEIs onde o usuário atual é dono do rascunho (em revisão ou concluído)
  const meusIds = useMemo(() => {
    return Object.values(drafts)
      .filter((d) => user && d.ownerEmail === user.email)
      .map((d) => d.seiId);
  }, [drafts, user]);

  const minhas = useMemo(() => {
    if (!processos) return [];

    const list = processos.filter((s) => {
      const atribuidoAMim =
        s.analista !== undefined
          ? (Boolean(user?.name) && s.analista === user?.name) ||
            (Boolean(user?.email) && s.analista === user?.email)
          : meusIds.includes(s.id);

      const matchNumero =
        !numeroFilter.trim() ||
        s.numero.toLowerCase().includes(numeroFilter.trim().toLowerCase());

      return atribuidoAMim && matchNumero;
    });

    return sortProcessos(list, sortConfig.field, sortConfig.direction, remetentes);
  }, [processos, meusIds, user, numeroFilter, sortConfig, remetentes]);

  const paginatedMinhas = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return minhas.slice(start, start + itemsPerPage);
  }, [minhas, currentPage, itemsPerPage]);

  const totalPages = Math.ceil(minhas.length / itemsPerPage);

  const { updateSeiUsername } = useAuth();
  const [seiModalOpen, setSeiModalOpen] = useState(false);
  const [seiInput, setSeiInput] = useState("");
  const [savingSei, setSavingSei] = useState(false);

  const openSeiModal = () => {
    setSeiInput(user?.sei_username || "");
    setSeiModalOpen(true);
  };

  const handleSaveSeiUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSei(true);
    try {
      const normalized = seiInput.trim().toLowerCase() || null;
      const res = await api<{ msg: string; sei_username: string | null }>("/auth/profile", {
        method: "PATCH",
        body: { sei_username: normalized },
      });
      updateSeiUsername(res.sei_username ?? normalized);
      toast.success(
        res.sei_username
          ? `Usuário SEI vinculado: ${res.sei_username}`
          : "Vínculo de usuário SEI removido."
      );
      setSeiModalOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao salvar usuário do SEI");
    } finally {
      setSavingSei(false);
    }
  };

  if (isLoading) {
    return <AppLayout title="Minhas Análises" subtitle="Carregando dados do backend..." />;
  }

  if (error) {
    return <AppLayout title="Minhas Análises" subtitle="Não foi possível carregar os dados do backend." />;
  }

  return (
    <AppLayout title="Minhas Análises" subtitle="SEIs que você revisou ou está revisando">
      <div data-tour="minhas-analises-card" className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        <div className="p-4 flex flex-col sm:flex-row gap-3 sm:items-center border-b border-border">
          <div data-tour="search-input" className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Filtrar por nº SEI..."
              className="pl-9 text-sm"
              value={numeroFilter}
              onChange={(e) => setNumeroFilter(e.target.value)}
            />
          </div>
           <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={openSeiModal}
              className="gap-2 shrink-0"
            >
              <UserCheck className="h-4 w-4" />
              {user?.sei_username ? `SEI: ${user.sei_username}` : "Vincular usuário SEI"}
            </Button>
        </div>
        <table data-tour="analises-table" className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground bg-secondary/50">
              <SortableHeader field="numero" currentSort={sortConfig} onSort={handleSort}>SEI</SortableHeader>
              <SortableHeader field="assunto" currentSort={sortConfig} onSort={handleSort}>Assunto</SortableHeader>
              <SortableHeader field="prioridade" currentSort={sortConfig} onSort={handleSort}>Prioridade</SortableHeader>
              <SortableHeader field="dias_restantes" currentSort={sortConfig} onSort={handleSort} className="whitespace-nowrap">Prazo</SortableHeader>
              <SortableHeader field="status" currentSort={sortConfig} onSort={handleSort}>Situação</SortableHeader>
              <th className="px-5 py-3 font-medium text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="px-5 py-4"><Skeleton className="h-4 w-28" /></td>
                  <td className="px-5 py-4"><Skeleton className="h-4 w-48" /></td>
                  <td className="px-5 py-4"><Skeleton className="h-5 w-16 rounded-full" /></td>
                  <td className="px-5 py-4"><Skeleton className="h-4 w-16" /></td>
                  <td className="px-5 py-4"><Skeleton className="h-5 w-20 rounded-full" /></td>
                  <td className="px-5 py-4 text-right"><Skeleton className="h-8 w-24 ml-auto rounded-md" /></td>
                </tr>
              ))
            ) : (
              paginatedMinhas.map((s, index) => {
                const draft = drafts[s.id];
                const finalized = draft?.status === "Concluído";

                let daysInReview = undefined;
                if (!finalized && draft) {
                  const draftEvents = getEvents(s.id);
                  
                  //Tenta achar o evento de início.
                  let startedAt = draftEvents.find((e) => e.type === "review_started")?.at;
                  
                  //Se não tiver o evento de início, pega o 1º evento de qualquer tipo registrado.
                  if (!startedAt && draftEvents.length > 0) {
                    startedAt = draftEvents[0].at;
                  }
                  
                  //Se não houver evento nenhum, pega a data de atualização do rascunho.
                  if (!startedAt) {
                    startedAt = draft.updatedAt;
                  }

                  if (startedAt) {
                    const startedDate = new Date(startedAt);
                    const today = new Date();
                    
                    startedDate.setHours(0, 0, 0, 0);
                    today.setHours(0, 0, 0, 0);
                    
                    const diffTime = today.getTime() - startedDate.getTime();
                    daysInReview = Math.floor(diffTime / (1000 * 60 * 60 * 24));
                  }
                }
                return (
                  <tr key={s.id} className="border-t border-border hover:bg-secondary/40">
                    <td className="px-5 py-3 font-mono text-xs">
                      <div className="flex items-center gap-2">
                        <span>{s.numero}</span>
                        <RemetenteBadge numero={s.numero} remetentes={remetentes} />
                      </div>
                    </td>
                    <td className="px-5 py-3">{s.assunto}</td>
                    <td className="px-5 py-3">
                      <PriorityBadge
                        value={s.prioridade}
                        idade={s.idade}
                        reasons={s.prioridade_automatica_motivos}
                      />
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap font-medium">
                      {s.dias_restantes !== null && s.dias_restantes !== undefined ? (
                        <span className={s.dias_restantes < 0 ? "text-red-500" : s.dias_restantes === 0 ? "text-orange-500" : "text-muted-foreground"}>
                          {s.dias_restantes < 0 ? "Vencido" : s.dias_restantes === 0 ? "Vence hoje" : `${s.dias_restantes} dias`}
                        </span>
                      ) : (
                        <span className="text-muted-foreground/50">Sem prazo</span>
                    )}
                  </td>
                    <td className="px-5 py-3">
                      <StatusBadge 
                        value={finalized ? "Concluído" : "Em revisão"} 
                        daysInReview={daysInReview} 
                      />
                    </td>
                    <td
                      data-tour={index === 0 ? "action-analise" : undefined}
                      className="px-5 py-3 text-right"
                    >
                      <Button asChild size="sm" variant={finalized ? "ghost" : "default"}>
                        <Link to={`/minutador/${s.id}`}>
                          {finalized ? (
                            <><Eye className="h-3.5 w-3.5 mr-1" /> Visualizar</>
                          ) : (
                            <><Pencil className="h-3.5 w-3.5 mr-1" /> Editar</>
                          )}
                        </Link>
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
              {!isLoading && minhas.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-muted-foreground">
                  <Lock className="h-4 w-4 inline mr-1" />
                  Você ainda não iniciou nenhuma análise. Vá em <Link to="/seis" className="text-primary font-medium hover:underline">SEIs</Link> para começar.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {!isLoading && minhas.length > 0 && (
          <TablePagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={minhas.length}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={setItemsPerPage}
            pageSizeOptions={[5, 10, 20]}
          />
        )}
      </div>

      {/* Floating Tutorial Wizard */}
      <PageTutorialWizard
        steps={MINHAS_ANALISES_TUTORIAL_STEPS}
        tutorialTitle="Tutorial - Minhas Análises"
        buttonLabel="Guia da Página"
      />

      <Dialog open={seiModalOpen} onOpenChange={setSeiModalOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Usuário no SEI</DialogTitle>
            <DialogDescription>
              Informe seu identificador de usuário no SEI para que os processos atribuídos a você no SEI sejam direcionados automaticamente para sua fila.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveSeiUsername} className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label htmlFor="my-sei-username">Usuário do SEI</Label>
              <Input
                id="my-sei-username"
                placeholder="ex: nome.sobrenome"
                value={seiInput}
                onChange={(e) => setSeiInput(e.target.value)}
              />
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={() => setSeiModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingSei}>
                {savingSei && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Salvar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      
    </AppLayout>
  );
};

export default MinhasAnalises;


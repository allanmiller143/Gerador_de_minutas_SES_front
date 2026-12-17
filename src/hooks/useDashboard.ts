import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useProcessos } from "./useProcessos";
import { fetchDashboardMetricsFromAPI } from "@/lib/api";
import { DashboardMetrics } from "../types/sei";
import { isFailedStatus, isProcessoReadyForView } from "@/lib/processStatus";

export const useDashboard = () => {
  const { data, isLoading, error } = useProcessos();

  // Busca a data/hora da RENAME no endpoint /processos/dashboard/metrics
  const { data: backendMetrics } = useQuery({
    queryKey: ["dashboard-metrics"],
    queryFn: fetchDashboardMetricsFromAPI,
    refetchInterval: 60000,
  });

  // Calcula as métricas em tempo de execução com base na lista mesclada global
  const metrics = useMemo<DashboardMetrics | null>(() => {
    if (!data) return null;

    const falhas = data.filter((s) => s.status === "Falha na análise" || isFailedStatus(s.status_processamento)).length;

    return {
      preAnalisadosIA: data.filter((s) => s.status === "Pré-análise" && isProcessoReadyForView(s)).length,
      emRevisaoHumana: data.filter((s) => s.status === "Em revisão").length,
      concluidos: data.filter((s) => s.status === "Concluído").length,
      falhasAnalise: falhas,
      total: data.length,
      rename_ultima_atualizacao: backendMetrics?.rename_ultima_atualizacao ?? null,
      rename_ultima_atualizacao_iso: backendMetrics?.rename_ultima_atualizacao_iso ?? null,
    };
  }, [data, backendMetrics]);

  return {
    data: data || [],
    metrics,
    isLoading,
    error,
  };
};
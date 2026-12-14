import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useProcessos } from "./useProcessos";
import { DashboardMetrics } from "../types/sei";
import { isFailedStatus, isProcessoReadyForView } from "@/lib/processStatus";
import { api } from "@/lib/api";

export interface SituacaoUsuario {
  id: number;
  username: string;
  email: string;
  total_tasks: number;
  pendentes: number;
  concluidos: number;
}

interface DashboardMetricsApiResponse {
  situacao_usuarios?: SituacaoUsuario[];
}

export const useDashboard = () => {
  const { data, isLoading, error } = useProcessos();

  const { data: backendMetrics } = useQuery({
    queryKey: ["dashboard-metrics"],
    queryFn: () => api<DashboardMetricsApiResponse>("/processos/dashboard/metrics"),
    staleTime: 1000 * 60 * 2,
  });

  const metrics = useMemo<DashboardMetrics | null>(() => {
    if (!data) return null;

    const falhas = data.filter((s) => s.status === "Falha na análise" || isFailedStatus(s.status_processamento)).length;

    return {
      preAnalisadosIA: data.filter((s) => s.status === "Pré-análise" && isProcessoReadyForView(s)).length,
      emRevisaoHumana: data.filter((s) => s.status === "Em revisão").length,
      concluidos: data.filter((s) => s.status === "Concluído").length,
      falhasAnalise: falhas,
      total: data.length,
    };
  }, [data]);

  const situacaoUsuarios = useMemo<SituacaoUsuario[]>(() => {
    const baseUsuarios = backendMetrics?.situacao_usuarios ?? [];
    if (!data) return baseUsuarios;

    return baseUsuarios
      .map((u) => {
        const doUsuario = data.filter((p) => p.analista === u.username);
        const concluidos = doUsuario.filter((p) => p.status === "Concluído").length;
        const pendentes = doUsuario.length - concluidos;

        return {
          ...u,
          total_tasks: doUsuario.length,
          pendentes,
          concluidos,
        };
      })
      .sort((a, b) => b.total_tasks - a.total_tasks || a.username.localeCompare(b.username));
  }, [backendMetrics, data]);

  return {
    data: data || [],
    metrics,
    situacaoUsuarios,
    isLoading,
    error,
  };
};
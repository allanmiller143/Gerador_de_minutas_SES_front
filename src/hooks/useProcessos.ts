import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchProcessos, uploadProcessoPDF, analisarProcessoIA, reprocessarFalhasIA, api } from "@/lib/api";
import { useDrafts } from "@/context/DraftsContext";
import { getEffectiveList } from "@/data/mock";
import { ProcessoSEI } from "@/types/sei";
import { getProcessosPollingInterval } from "@/lib/processStatus";

export const useProcessos = () => {
  const { drafts, priorities } = useDrafts();

  const query = useQuery({
    queryKey: ["processos"],
    queryFn: fetchProcessos,
    staleTime: 1000 * 60 * 5, // 5 minutos de cache
    refetchInterval: (query) => {
      const processos = query.state.data as ProcessoSEI[] | undefined;
      return getProcessosPollingInterval(processos);
    },
  });

  const effectiveData = useMemo(() => {
    if (!query.data) return undefined;

    const backendList = query.data as ProcessoSEI[];
    const merged = getEffectiveList(backendList as any, drafts, priorities) as unknown as ProcessoSEI[];
    const analistaById = new Map(
      backendList.map((p) => [String(p.id), p.analista ?? null])
    );

    return merged.map((item) => ({
      ...item,
      analista: analistaById.get(String(item.id)) ?? null,
    }));
  }, [query.data, drafts, priorities]);

  return {
    ...query,
    data: effectiveData,
  };
};

export const useUploadProcesso = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ file, numero, assunto, prioridade }: { file: File; numero: string; assunto: string; prioridade: string }) =>
      uploadProcessoPDF(file, numero, assunto, prioridade),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["processos"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-metrics"] });
    },
  });
};

export const useAnalisarProcesso = () => {
  const queryClient = useQueryClient();

  return useMutation({
    // Ajustado para receber um objeto contendo o ID e a flag opcional
    mutationFn: ({ id, apenasMinuta }: { id: number; apenasMinuta?: boolean }) =>
      analisarProcessoIA(id, apenasMinuta),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["processos"] });
    },
  });
};

export const useReprocessarFalhas = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => reprocessarFalhasIA(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["processos"] });
    },
  });
};

export function useAtribuirProcesso() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, analista }: { id: number; analista: string | null }) =>
      api<{ message: string; processo: any }>(`/processos/${id}/atribuir`, {
        method: "PATCH",
        body: { analista },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["processos"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-metrics"] });
    },
  });
}
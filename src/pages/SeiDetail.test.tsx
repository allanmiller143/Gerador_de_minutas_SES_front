// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "@/context/AuthContext";
import { DraftsProvider } from "@/context/DraftsContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import SeiDetail from "./SeiDetail";

const seiDetail = {
  id: 77,
  numero: "0000077-77.2024.8.26.0053",
  assunto: "Processo de teste",
  dataRecebimento: "20/05/2024",
  dataPreAnalise: "20/05/2024",
  prioridade: "Média",
  status: "Pré-análise",
  status_processamento: "Concluído",
  iaConfidence: 0.9,
  iaSugestao: "Minuta de teste",
  jurisprudenciasSugeridas: [],
};

const automaticReasons = [{ codigo: "prazo_curto", descricao: "Prazo próximo" }];
let processData: Record<string, unknown>;
let patchBodies: Record<string, unknown>[];

const jsonResponse = (data: unknown) =>
  Promise.resolve(new Response(JSON.stringify(data), { status: 200 }));

const renderDetail = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <DraftsProvider>
          <TooltipProvider delayDuration={0}>
            <MemoryRouter initialEntries={["/seis/77"]}>
              <Routes>
                <Route path="/seis/:id" element={<SeiDetail />} />
              </Routes>
            </MemoryRouter>
          </TooltipProvider>
        </DraftsProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
};

describe("SeiDetail priority controls", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    patchBodies = [];
    processData = {
      prioridade: "Média",
      prioridade_automatica_motivos: automaticReasons,
      idade: 67,
      prioridade_oncologica: false,
      prioridade_crianca: false,
      prioridade_idoso: false,
      prioridade_manual_override: null,
      prioridade_manual_justificativa: null,
    };

    vi.spyOn(globalThis, "fetch").mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/seis/77")) {
        return jsonResponse({ sei: seiDetail, jurisprudencias: [], minuta: "" });
      }
      if (url.endsWith("/processos/77/status") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        patchBodies.push(body);
        processData = { ...processData, ...body };
        if (body.prioridade_manual_override === null) {
          processData.prioridade_manual_justificativa = null;
        }
        return jsonResponse(processData);
      }
      if (url.endsWith("/processos/77")) return jsonResponse(processData);
      return jsonResponse({});
    });
  });

  it("exibe os motivos automáticos retornados pelo backend", async () => {
    renderDetail();
    const priority = await screen.findByLabelText("Prioridade Média; detalhes disponíveis");
    fireEvent.focus(priority);
    expect(await screen.findAllByText("Idade: 67 anos")).not.toHaveLength(0);
    expect(await screen.findAllByText("Prazo próximo")).not.toHaveLength(0);
  });

  it("salva somente o indicador manual que foi alterado", async () => {
    renderDetail();
    await screen.findByLabelText(/Prioridade .*; detalhes disponíveis/);
    fireEvent.click(screen.getByRole("button", { name: /alterar prioridade/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Pessoa idosa" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(patchBodies).toHaveLength(1));
    expect(patchBodies[0]).toEqual({ prioridade_idoso: true });
  });

  it("cria substituição manual com justificativa", async () => {
    renderDetail();
    await screen.findByLabelText("Prioridade Média; detalhes disponíveis");
    fireEvent.click(screen.getByRole("button", { name: /alterar prioridade/i }));
    fireEvent.click(screen.getByRole("radio", { name: /Alta/ }));
    fireEvent.change(screen.getByLabelText("Justificativa da substituição manual"), {
      target: { value: "Análise individual do caso" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(patchBodies).toHaveLength(1));
    expect(patchBodies[0]).toEqual({
      prioridade_manual_override: "Alta",
      prioridade_manual_justificativa: "Análise individual do caso",
    });
  });

  it("remove a substituição manual ao selecionar Automática", async () => {
    processData = {
      ...processData,
      prioridade: "Alta",
      prioridade_manual_override: "Alta",
      prioridade_manual_justificativa: "Justificativa anterior",
    };
    renderDetail();
    await screen.findByLabelText("Prioridade Alta; detalhes disponíveis");
    fireEvent.click(screen.getByRole("button", { name: /alterar prioridade/i }));
    fireEvent.click(screen.getByRole("radio", { name: "Automática" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(patchBodies).toHaveLength(1));
    expect(patchBodies[0]).toEqual({ prioridade_manual_override: null });
  });

  it("exige justificativa antes de salvar a substituição", async () => {
    renderDetail();
    await screen.findByLabelText("Prioridade Média; detalhes disponíveis");
    fireEvent.click(screen.getByRole("button", { name: /alterar prioridade/i }));
    fireEvent.click(screen.getByRole("radio", { name: /Baixa/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(patchBodies).toHaveLength(0));
  });

  it("confirma a redução abaixo de Máxima automática antes de salvar", async () => {
    processData = { ...processData, prioridade: "Máxima" };
    renderDetail();
    await screen.findByLabelText("Prioridade Máxima; detalhes disponíveis");
    fireEvent.click(screen.getByRole("button", { name: /alterar prioridade/i }));
    fireEvent.click(screen.getByRole("radio", { name: /Alta/ }));
    fireEvent.change(screen.getByLabelText("Justificativa da substituição manual"), {
      target: { value: "Justificativa de teste" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(await screen.findByText(/prioridade automática retornada pelo backend é Máxima/i)).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar substituição" }));

    await waitFor(() => expect(patchBodies).toHaveLength(1));
    expect(patchBodies[0]).toEqual({
      prioridade_manual_override: "Alta",
      prioridade_manual_justificativa: "Justificativa de teste",
    });
  });
});

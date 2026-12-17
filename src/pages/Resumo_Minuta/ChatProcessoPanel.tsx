import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, MessageCircle, Send, Undo2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";

type ChatRole = "user" | "assistant";

interface ChatMessage {
  role: ChatRole;
  content: string;
}

interface ChatResponse {
  resposta: string;
  conversa: ChatMessage[];
  minuta_atualizada: boolean;
  minuta: string | null;
}

interface ChatProcessoPanelProps {
  processoId: string | number;
  minuta: string;
  minutaBase: string | null;
  permitirEdicao: boolean;
  disabled?: boolean;
  onMinutaAtualizada: (minuta: string, desfeita?: boolean) => void;
  onBusyChange: (busy: boolean) => void;
  onRequestSettled: (incerto: { minuta: string; base: string | null } | null) => void;
}

export const ChatProcessoPanel = ({
  processoId, minuta, minutaBase, permitirEdicao, disabled = false,
  onMinutaAtualizada, onBusyChange, onRequestSettled,
}: ChatProcessoPanelProps) => {
  const [conversa, setConversa] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isUndoing, setIsUndoing] = useState(false);
  const [minutaAnterior, setMinutaAnterior] = useState<{ minuta: string; editada: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const podeDesfazer = !!minutaAnterior && permitirEdicao
    && minuta === minutaAnterior.editada && minutaBase === minutaAnterior.editada;

  useEffect(() => () => {
    requestRef.current?.abort();
    onBusyChange(false);
  }, [onBusyChange]);

  useEffect(() => {
    if (minutaAnterior && minuta !== minutaAnterior.editada) setMinutaAnterior(null);
  }, [minuta, minutaAnterior]);

  useEffect(() => {
    const scrollContainer = scrollRef.current;
    if (!scrollContainer || typeof scrollContainer.scrollTo !== "function") return;

    scrollContainer.scrollTo({
      top: scrollContainer.scrollHeight,
      behavior: "smooth",
    });
  }, [conversa, isSending]);

  const enviarMensagem = async () => {
    const mensagem = input.trim();
    if (!mensagem || requestRef.current || disabled) return;

    const versaoAntesDoPedido = minuta;
    const controller = new AbortController();
    requestRef.current = controller;
    let incerto = false;

    setError(null);
    setIsSending(true);
    onBusyChange(true);
    setInput("");

    const historicoOtimista: ChatMessage[] = [
      ...conversa,
      { role: "user", content: mensagem },
    ];
    setConversa(historicoOtimista);

    try {
      const data = await api<ChatResponse>(`/processos/${processoId}/chat`, {
        method: "POST",
        signal: controller.signal,
        body: {
          messages: conversa,
          message: mensagem,
          minuta_atual: versaoAntesDoPedido,
          minuta_base: minutaBase,
          permitir_edicao: permitirEdicao,
        },
      });
      if (controller.signal.aborted) return;
      if (data.minuta_atualizada && typeof data.minuta === "string") {
        onMinutaAtualizada(data.minuta);
        setMinutaAnterior({ minuta: versaoAntesDoPedido, editada: data.minuta });
      }
      setConversa(data.conversa);
    } catch (err) {
      incerto = !(err instanceof ApiError);
      if (controller.signal.aborted) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível confirmar o resultado do pedido. Recarregue o documento antes de tentar novamente."
      );
      setConversa(conversa);
      setInput(mensagem);
    } finally {
      requestRef.current = null;
      onRequestSettled(incerto || controller.signal.aborted ? { minuta: versaoAntesDoPedido, base: minutaBase } : null);
      if (!controller.signal.aborted) {
        setIsSending(false);
        onBusyChange(false);
      }
    }
  };

  const desfazerEdicao = async () => {
    if (!minutaAnterior || requestRef.current || disabled || !podeDesfazer) return;
    const controller = new AbortController();
    requestRef.current = controller;
    let incerto = false;
    setError(null);
    setIsUndoing(true);
    onBusyChange(true);
    try {
      await api(`/processos/${processoId}/status`, {
        method: "PATCH",
        signal: controller.signal,
        body: { minuta: minutaAnterior.minuta, minuta_base: minutaAnterior.editada },
      });
      if (controller.signal.aborted) return;
      onMinutaAtualizada(minutaAnterior.minuta, true);
      setMinutaAnterior(null);
      setConversa((atual) => [...atual, {
        role: "assistant",
        content: "A última edição do chat foi desfeita. A minuta anterior foi restaurada e salva.",
      }]);
    } catch (err) {
      incerto = !(err instanceof ApiError);
      if (controller.signal.aborted) return;
      setError(err instanceof ApiError ? err.message : "Não foi possível confirmar a restauração. Recarregue o documento antes de tentar novamente.");
    } finally {
      requestRef.current = null;
      onRequestSettled(incerto || controller.signal.aborted ? { minuta, base: minutaBase } : null);
      if (!controller.signal.aborted) {
        setIsUndoing(false);
        onBusyChange(false);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      enviarMensagem();
    }
  };

  return (
    <div className="bg-card border border-border rounded-xl shadow-card p-5">
      <div className="flex items-center gap-2 mb-3">
        <MessageCircle className="h-4 w-4 text-primary" />
        <h3 className="font-semibold text-sm">Chat do processo</h3>
      </div>
      <p className="text-xs text-muted-foreground mb-3">
        Tire dúvidas sobre o processo ou peça alterações específicas na minuta.
        {permitirEdicao ? " As edições são aplicadas e salvas no documento." : " A minuta está somente para leitura."}
      </p>

      {podeDesfazer && (
        <div className="mb-3">
          <Button
            variant="outline"
            size="sm"
            onClick={desfazerEdicao}
            disabled={isSending || isUndoing || disabled}
          >
            {isUndoing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Undo2 className="mr-2 h-4 w-4" />}
            {isUndoing ? "Desfazendo..." : "Desfazer última edição"}
          </Button>
        </div>
      )}

      <div
        ref={scrollRef}
        className="max-h-72 min-h-32 space-y-2 overflow-y-auto rounded-lg border border-border bg-secondary/10 p-3 mb-3"
      >
        {conversa.length === 0 && !isSending && !isUndoing && (
          <p className="text-xs text-muted-foreground">
            Pergunte sobre o processo ou peça, por exemplo: “Troque o título da minuta para Resposta técnica”.
          </p>
        )}

        {conversa.map((msg, idx) => (
          <div
            key={idx}
            className={`flex ${
              msg.role === "user" ? "justify-end" : "justify-start"
            }`}
          >
            <div
              className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-xs whitespace-pre-wrap ${
                msg.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "bg-background border border-border/50"
              }`}
            >
              {msg.content}
            </div>
          </div>
        ))}

        {(isSending || isUndoing) && (
          <div className="flex justify-start">
            <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              {isUndoing ? "Restaurando e salvando a minuta anterior..." : "Analisando o pedido e, se solicitado, editando a minuta..."}
            </div>
          </div>
        )}
      </div>

      {error && <p role="alert" className="text-xs text-destructive mb-2">{error}</p>}

      <div className="flex gap-2">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Digite sua pergunta ou peça uma edição na minuta..."
          rows={1}
          disabled={isSending || isUndoing || disabled}
          className="focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:border-border "
        />
        <Button
          onClick={enviarMensagem}
          disabled={isSending || isUndoing || disabled || !input.trim()}
          aria-label="Enviar mensagem"
          size="icon"
          className="shrink-0"
        >
          {isSending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </Button>
      </div>
    </div>
  );
};

"use client";

import {useQuery} from "@tanstack/react-query";
import {ArrowRight, ArrowUpRight, Bot, Check, ExternalLink, Loader2, Maximize2, PackageSearch, Plus, RotateCcw, Search, Sparkles, Square, WifiOff, X} from "lucide-react";
import {useLocale, useTranslations} from "next-intl";
import Image from "next/image";
import {useEffect, useRef, useState, type FormEvent} from "react";

import {Alert, AlertDescription, AlertTitle} from "@/components/ui/alert";
import {Badge} from "@/components/ui/badge";
import {Bubble, BubbleContent} from "@/components/ui/bubble";
import {Button, buttonVariants} from "@/components/ui/button";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table";
import {ErrorMessage} from "@/components/ui/error-message";
import {Dialog} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Skeleton} from "@/components/ui/skeleton";
import {Textarea} from "@/components/ui/textarea";
import {Link} from "@/i18n/navigation";
import {formatMoney} from "@/lib/format";
import {useCategorySpecLabels, useProducts, useProductsByIds} from "@/features/catalog/queries";
import {CatalogCategoryIcon} from "@/features/catalog/components/catalog-category-icon";
import {useProfile} from "@/features/auth/queries";
import {LoginForm} from "@/features/auth/login-form";
import {ApiClientError} from "@/lib/api/envelope";
import {STATIC_MESSAGE_KEYS} from "@/lib/api/contracts/common";
import {AssistantFailureReason, AssistantTaskKind, ThinkingMode} from "@/lib/domain/assistant-enums";
import {getAssistantModels, streamChat, type ChatData, type CompareData, type ConsultData, type EvaluateData, type SearchData} from "./api";
import type {AgentActivityEvent, Confirmation, ProposalPendingCommand} from "./contracts/stateful";
import {
  ACTIVE_CONVERSATION_STORAGE_KEY,
  CHAT_FOLLOW_BOTTOM_DISTANCE_PX,
  MAX_PRODUCT_QUESTION_CHARS,
  MAX_SELECTED_PRODUCTS,
  MAX_TURN_MESSAGE_CHARS,
  PRODUCT_PICKER_PAGE_SIZE,
  SELECTED_MODEL_STORAGE_KEY,
  SELECTED_THINKING_MODE_STORAGE_KEY,
} from "./constants";
import {AssistantMarkdown} from "./assistant-markdown";
import {AgentActivity} from "./components/agent-activity";
import {AssistantProductCarousel} from "./components/assistant-product-carousel";
import {ModelSelector, resolveModelSelection} from "./components/model-selector";
import {loadConversationHistory, setConversationUrl, setStoredConversationId} from "./conversation-history";
import {cancelRun, waitForRunResult} from "./stateful-api";
import type {AssistantProduct, ChatTurn} from "./models";
import {PcBuildSummary} from "./components/pc-build-summary";
import {ProposalCard} from "./components/proposal-card";
import {ProductQuickViewDialog} from "./components/product-quick-view-dialog";
import {answerMarkdown, orderedSpecs, specDisplay, specLabel} from "./mappers";
import {MessageAttachments} from "./components/message-attachments";
import styles from "./assistant-page.module.css";

type Result = ChatData | SearchData | ConsultData | CompareData | EvaluateData;

const StreamState = {
  STREAMING: "streaming",
  RECONNECTING: "reconnecting",
} as const;
type StreamState = (typeof StreamState)[keyof typeof StreamState];

export function AssistantPage({
  initialConversationId,
  initialProductIds = [],
  initialPrompt = "",
  invalidBuild = false,
  variant = "page",
  onCloseWidget,
  contextProduct,
}: {
  initialConversationId?: string;
  initialProductIds?: string[];
  initialPrompt?: string;
  invalidBuild?: boolean;
  variant?: "page" | "widget";
  onCloseWidget?: () => void;
  contextProduct?: {id: string; name: string};
}) {
  const isWidget = variant === "widget";
  const persistConversation = isWidget ? setStoredConversationId : setConversationUrl;
  const t = useTranslations("assistant");
  const common = useTranslations("common");
  const locale = useLocale();
  const profile = useProfile();
  const [signInOpen, setSignInOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [productIds, setProductIds] = useState<string[]>(initialProductIds);
  const [selectedModelId, setSelectedModelId] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    try {
      return window.localStorage.getItem(SELECTED_MODEL_STORAGE_KEY) || undefined;
    } catch {
      return undefined;
    }
  });
  const [selectedThinkingMode, setSelectedThinkingMode] = useState<ThinkingMode | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    try {
      const stored = window.localStorage.getItem(SELECTED_THINKING_MODE_STORAGE_KEY);
      return stored && Object.values(ThinkingMode).includes(stored as ThinkingMode)
        ? (stored as ThinkingMode)
        : undefined;
    } catch {
      return undefined;
    }
  });
  const modelsQuery = useQuery({
    queryKey: ["assistant", "models"],
    queryFn: ({signal}) => getAssistantModels(signal),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const resolvedModel = resolveModelSelection(modelsQuery.data, selectedModelId, selectedThinkingMode);

  function handleSelectModel(nextModelId: string, defaultThinkingMode?: ThinkingMode) {
    setSelectedModelId(nextModelId);
    setSelectedThinkingMode(defaultThinkingMode);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(SELECTED_MODEL_STORAGE_KEY, nextModelId);
        if (defaultThinkingMode) {
          window.localStorage.setItem(SELECTED_THINKING_MODE_STORAGE_KEY, defaultThinkingMode);
        } else {
          window.localStorage.removeItem(SELECTED_THINKING_MODE_STORAGE_KEY);
        }
      } catch {
        // ignore storage errors
      }
    }
  }

  function handleSelectThinkingMode(nextMode: ThinkingMode) {
    setSelectedThinkingMode(nextMode);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(SELECTED_THINKING_MODE_STORAGE_KEY, nextMode);
      } catch {
        // ignore storage errors
      }
    }
  }
  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>(() => {
    if (initialConversationId) return initialConversationId;
    if (!initialPrompt && !initialProductIds.length && !invalidBuild && typeof window !== "undefined") {
      try {
        return window.sessionStorage.getItem(ACTIVE_CONVERSATION_STORAGE_KEY) || undefined;
      } catch {
        return undefined;
      }
    }
    return undefined;
  });
  const [streamingPrompt, setStreamingPrompt] = useState("");
  const [streamingAnswer, setStreamingAnswer] = useState("");
  const [streamingActivities, setStreamingActivities] = useState<AgentActivityEvent[]>([]);
  const [streamingProductIds, setStreamingProductIds] = useState<string[]>([]);
  const [streamState, setStreamState] = useState<StreamState>(StreamState.STREAMING);
  const [streamError, setStreamError] = useState<unknown>(null);
  const [pendingDelivery, setPendingDelivery] = useState<{conversationId: string; runId: string} | null>(null);
  const lastConfirmationRef = useRef<Confirmation | undefined>(undefined);
  const lastPendingActionRef = useRef<ProposalPendingCommand | undefined>(undefined);
  const [loading, setLoading] = useState(() => Boolean(conversationId));
  const [restoringHistory, setRestoringHistory] = useState(() => Boolean(conversationId));
  const [error, setError] = useState<unknown>(null);
  const streamController = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const followBottom = useRef(true);
  const initialTargetIdRef = useRef<string | undefined>(conversationId);
  const lastResponse = chatTurns.findLast((turn) => turn.response)?.response;
  const proposal = lastResponse && "stateful" in lastResponse ? lastResponse.stateful?.proposal : null;
  const clarificationOptions = lastResponse && "stateful" in lastResponse ? (lastResponse.stateful?.clarificationOptions ?? []) : [];
  const partNamesByVariantId = new Map<string, string>();
  for (const turn of chatTurns) {
    if (turn.response && "stateful" in turn.response && turn.response.stateful?.build) {
      for (const part of turn.response.stateful.build.parts) {
        if (part.variantId) partNamesByVariantId.set(part.variantId, part.name);
      }
    }
  }

  function handleAskAboutProduct(id: string) {
    setProductIds((prev) => (prev.includes(id) || prev.length >= MAX_SELECTED_PRODUCTS ? prev : [...prev, id]));
    textareaRef.current?.focus();
  }

  useEffect(() => () => streamController.current?.abort(), []);

  useEffect(() => {
    if (followBottom.current && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [chatTurns, streamingPrompt, streamingAnswer, streamingActivities, error]);

  useEffect(() => {
    const targetId = initialConversationId ?? initialTargetIdRef.current;
    if (!targetId) return;
    persistConversation(targetId);
    const controller = new AbortController();
    streamController.current = controller;
    void (async () => {
      try {
        const history = await loadConversationHistory(targetId, controller.signal);
        if (controller.signal.aborted) return;
        setChatTurns(history.turns);
        if (history.pendingRunId) {
          setPendingDelivery({conversationId: targetId, runId: history.pendingRunId});
          const result = await waitForRunResult(targetId, history.pendingRunId, controller.signal);
          if (!controller.signal.aborted) {
            setChatTurns((turns) => turns.map((turn) => turn.runId === history.pendingRunId ? {...turn, response: result} : turn));
            setPendingDelivery(null);
          }
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          if (cause instanceof ApiClientError && cause.status === 401) setSignInOpen(true);
          else if (!initialConversationId && cause instanceof ApiClientError && cause.status === 404) {
            setConversationId(undefined);
            persistConversation();
          } else setError(cause);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRestoringHistory(false);
        }
        if (streamController.current === controller) streamController.current = null;
      }
    })();
    return () => controller.abort();
  }, [initialConversationId, persistConversation]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (streamController.current || (!prompt.trim() && !productIds.length)) return;
    const submittedPrompt = prompt.trim() || t(productIds.length > 1 ? "defaultCompare" : "defaultEvaluate");
    await send(submittedPrompt);
  }

  function completeTurn(message: string, attachments: string[], data: ChatData) {
    setConversationId(data.conversation_id);
    setChatTurns((current) => [...current, {prompt: message, response: data, selectedProductIds: attachments}]);
    setStreamingPrompt("");
    setStreamingAnswer("");
    setStreamingActivities([]);
    setPrompt("");
    setProductIds([]);
    setPendingDelivery(null);
  }

  async function send(
    submittedPrompt: string,
    confirmation?: Confirmation,
    attachments = productIds,
    pendingAction?: ProposalPendingCommand,
  ) {
    if (streamController.current) return;
    if (profile.error instanceof ApiClientError && profile.error.status === 401) {
      setSignInOpen(true);
      return;
    }
    const controller = new AbortController();
    const submittedProductIds = confirmation || pendingAction ? [] : [...attachments];
    followBottom.current = true;
    streamController.current = controller;
    setLoading(true);
    setRestoringHistory(false);
    setError(null);
    setStreamingPrompt(submittedPrompt);
    setStreamingAnswer("");
    setStreamingActivities([]);
    setStreamingProductIds(submittedProductIds);
    setStreamState("streaming");
    setStreamError(null);
    setPendingDelivery(null);
    lastConfirmationRef.current = confirmation;
    lastPendingActionRef.current = pendingAction;
    try {
      const data = await streamChat(
        submittedPrompt,
        conversationId,
        {
          onRunAdmitted: (id, runId) => {
            if (!controller.signal.aborted) setPendingDelivery({conversationId: id, runId});
          },
          onStart: (id) => {
            if (!controller.signal.aborted) {
              setConversationId(id);
              persistConversation(id);
            }
          },
          onStatus: (status) => {
            if (!controller.signal.aborted) {
              setStreamingActivities((current) => {
                const last = current[current.length - 1];
                if (last && last.stage === status.stage && last.tool === status.tool && last.detail === status.detail) {
                  return current;
                }
                return [...current, status];
              });
            }
          },
          onDelta: (delta, replace) => {
            if (!controller.signal.aborted) setStreamingAnswer((current) => replace ? delta : current + delta);
          },
          onReconnecting: () => {
            if (!controller.signal.aborted) setStreamState("reconnecting");
          },
        },
        controller.signal,
        {
          ...(pendingAction
            ? {pendingAction}
            : confirmation
              ? {confirmation}
              : {selectedProductIds: submittedProductIds}),
          ...(resolvedModel.modelId ? {modelId: resolvedModel.modelId} : {}),
          ...(resolvedModel.thinkingMode ? {thinkingMode: resolvedModel.thinkingMode} : {}),
        },
      );
      if (controller.signal.aborted) return;
      completeTurn(submittedPrompt, submittedProductIds, data);
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof ApiClientError && cause.status === 401) {
          setSignInOpen(true);
          setStreamingPrompt("");
          setStreamingAnswer("");
        } else {
          // Keep the streaming bubble visible with the error shown inline so the
          // user can retry without losing the conversation context.
          setStreamError(cause);
          if (cause instanceof ApiClientError && cause.messageKey === STATIC_MESSAGE_KEYS.AI_RUN_FAILED) {
            setPendingDelivery(null);
            setStreamingAnswer("");
          }
          setError(null);
        }
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (streamController.current === controller) streamController.current = null;
    }
  }

  async function retryLastSend() {
    if (!streamingPrompt || streamController.current) return;
    if (pendingDelivery) { await resumeDelivery(); return; }
    await send(streamingPrompt, lastConfirmationRef.current, streamingProductIds, lastPendingActionRef.current);
  }

  function stopActiveRun() {
    const delivery = pendingDelivery;
    streamController.current?.abort();
    streamController.current = null;
    setLoading(false);
    setRestoringHistory(false);
    setStreamingPrompt("");
    setStreamingAnswer("");
    setStreamingActivities([]);
    setStreamError(null);
    setPendingDelivery(null);
    lastConfirmationRef.current = undefined;
    lastPendingActionRef.current = undefined;
    if (delivery) {
      void cancelRun(delivery.conversationId, delivery.runId).catch(() => undefined);
    }
  }

  async function resumeDelivery() {
    if (!pendingDelivery) return;
    const delivery = pendingDelivery;
    streamController.current?.abort();
    const controller = new AbortController();
    streamController.current = controller;
    setLoading(true);
    setStreamError(null);
    setStreamState("reconnecting");
    try {
      const result = await waitForRunResult(delivery.conversationId, delivery.runId, controller.signal);
      if (!controller.signal.aborted) completeTurn(streamingPrompt, streamingProductIds, result);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setStreamError(cause);
        if (cause instanceof ApiClientError && cause.messageKey === STATIC_MESSAGE_KEYS.AI_RUN_FAILED) {
          setPendingDelivery(null);
          setStreamingAnswer("");
        }
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (streamController.current === controller) streamController.current = null;
    }
  }

  function dismissStreamError() {
    setStreamingPrompt("");
    setStreamingAnswer("");
    setStreamingActivities([]);
    setStreamError(null);
    lastConfirmationRef.current = undefined;
    lastPendingActionRef.current = undefined;
    setPendingDelivery(null);
  }

  function newConversation() {
    stopActiveRun();
    persistConversation();
    setConversationId(undefined);
    setChatTurns([]);
    setProductIds([]);
    setError(null);
    setPrompt("");
  }

  const fullPageHref = conversationId
    ? `/assistant?conversationId=${encodeURIComponent(conversationId)}`
    : "/assistant";
  const showContextProductChip = Boolean(
    isWidget && contextProduct && !productIds.includes(contextProduct.id) && productIds.length < MAX_SELECTED_PRODUCTS
  );

  return (
    <section className={styles.workspace}>
      <Dialog open={pickerOpen} onClose={() => setPickerOpen(false)} title={t("attachProducts")} closeLabel={common("close")}
        className={`${styles.palette} max-h-[85dvh] w-full max-w-2xl overflow-y-auto`}
        footer={<Button onClick={() => setPickerOpen(false)}>{common("close")}</Button>}>
        <ProductPicker value={productIds} onChange={setProductIds} locale={locale} />
      </Dialog>
      <Dialog
        open={signInOpen}
        onClose={() => setSignInOpen(false)}
        title={t("signInTitle")}
        description={t("signInDescription")}
        closeLabel={t("signInClose")}
      >
        <LoginForm onSuccess={() => setSignInOpen(false)} />
      </Dialog>
      <header className="shrink-0 border-b border-border/60 bg-background/80 backdrop-blur-sm">
        <div className={isWidget ? "flex w-full items-center justify-between gap-2 px-3.5 py-2.5" : "mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6"}>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
              <Bot className="size-4.5" />
            </span>
            <div className="flex min-w-0 items-center gap-2">
              {isWidget ? (
                <p className="truncate text-sm font-semibold tracking-tight">{t("chatTitle")}</p>
              ) : (
                <>
                  <h1 className="truncate text-sm font-semibold tracking-tight sm:text-base">{t("chatTitle")}</h1>
                  <Badge variant="outline" className="hidden border-primary/25 bg-primary/5 px-2 py-0.5 text-[11px] font-medium text-primary sm:inline-flex">
                    <Sparkles className="mr-1 size-3" />
                    {t("catalogGrounded")}
                  </Badge>
                </>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {!isWidget ? (
              <>
                <Link href="/products" className="hidden items-center gap-1 rounded-lg border border-border/70 bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition hover:border-primary/40 hover:bg-primary/5 hover:text-primary lg:inline-flex">
                  {t("browseCatalog")}
                  <ArrowUpRight className="size-3.5 text-muted-foreground" />
                </Link>
                <Link href="/build-pc" className="hidden items-center gap-1 rounded-lg border border-border/70 bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition hover:border-primary/40 hover:bg-primary/5 hover:text-primary lg:inline-flex">
                  {t("buildPc")}
                  <ArrowUpRight className="size-3.5 text-muted-foreground" />
                </Link>
              </>
            ) : null}
            <Button size="sm" variant="outline" onClick={newConversation} aria-label={t("newConversation")} title={t("newConversation")} className={isWidget ? "size-8 rounded-lg p-0" : "h-8 gap-1.5 rounded-lg px-2.5 text-xs"}>
              <Plus className="size-3.5" aria-hidden="true" />
              {!isWidget ? <span className="hidden sm:inline">{t("newConversation")}</span> : null}
            </Button>
            {isWidget ? (
              <>
                <Link
                  href={fullPageHref}
                  onClick={() => onCloseWidget?.()}
                  aria-label={t("openFullPage")}
                  title={t("openFullPage")}
                  className="inline-flex size-8 items-center justify-center rounded-lg border border-border/70 bg-background text-muted-foreground transition hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                >
                  <Maximize2 className="size-3.5" />
                </Link>
                {onCloseWidget ? (
                  <Button size="sm" variant="ghost" onClick={onCloseWidget} aria-label={common("close")} title={common("close")} className="size-8 rounded-lg p-0 text-muted-foreground hover:text-foreground">
                    <X className="size-4" />
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </header>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {invalidBuild && (
          <Alert variant="destructive" className="mx-auto mt-3 w-full max-w-4xl rounded-xl border-destructive/20 bg-destructive/10 px-4 py-2.5">
            <AlertDescription className="text-destructive">{t("invalidBuild")}</AlertDescription>
          </Alert>
        )}
        <div ref={scrollRef} className={styles.scroller} role="log" aria-label={t("conversation")}
          onScroll={(event) => {const element = event.currentTarget; followBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < CHAT_FOLLOW_BOTTOM_DISTANCE_PX;}}>
          <div className={`${isWidget ? "w-full px-3.5" : "mx-auto w-full max-w-4xl px-4 sm:px-6"} ${!chatTurns.length && !streamingPrompt ? "my-auto py-5" : "space-y-4 py-4"}`}>
          {chatTurns.length ? (
            <ChatTranscript turns={chatTurns} locale={locale} compact={isWidget} onAskAboutProduct={handleAskAboutProduct} />
          ) : !streamingPrompt ? (
            <div className={`mx-auto flex flex-col items-center justify-center gap-3 text-center ${isWidget ? "max-w-full" : "max-w-2xl gap-4"}`}>
              <div className={`flex items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-xs ring-1 ring-primary/20 ${isWidget ? "size-10" : "size-12"}`}>
                <Sparkles className={isWidget ? "size-5" : "size-6"} />
              </div>
              <div className="space-y-1">
                <h2 className={`font-bold tracking-tight [text-wrap:balance] ${isWidget ? "text-base" : "text-xl sm:text-2xl"}`}>{t("chatWelcome")}</h2>
                <p className={`text-muted-foreground [text-wrap:pretty] ${isWidget ? "text-xs leading-5" : "max-w-xl text-sm leading-6"}`}>{t("unifiedDescription")}</p>
              </div>
              <div className={`mt-1 grid w-full gap-2 ${isWidget ? "grid-cols-1" : "sm:grid-cols-3"}`}>
                {["suggestionLaptop", "suggestionBuild", "suggestionCompare"].map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={`group flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-card/80 text-left font-medium leading-snug text-foreground shadow-2xs transition hover:border-primary/40 hover:bg-primary/[0.04] ${isWidget ? "px-3 py-2.5 text-xs" : "px-3.5 py-3 text-xs sm:text-sm"}`}
                    onClick={() => {
                      setPrompt(t(key));
                      textareaRef.current?.focus();
                    }}
                  >
                    <span className="line-clamp-2">{t(key)}</span>
                    <ArrowUpRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
                  </button>
                ))}
              </div>
              {!isWidget ? (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <Link
                    href="/products"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                  >
                    <Search className="size-3.5" />
                    {t("browseCatalog")}
                  </Link>
                  <Link
                    href="/build-pc"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                  >
                    <Sparkles className="size-3.5" />
                    {t("buildPc")}
                  </Link>
                </div>
              ) : null}
            </div>
          ) : null}
          {streamingPrompt ? (
            <StreamingChatTurn
              prompt={streamingPrompt}
              answer={streamingAnswer}
              activities={streamingActivities}
              selectedProductIds={streamingProductIds}
              state={streamState}
              error={streamError}
              compact={isWidget}
              onRetry={retryLastSend}
              onDismiss={dismissStreamError}
              onResume={pendingDelivery ? resumeDelivery : undefined}
              onStop={loading ? stopActiveRun : undefined}
            />
          ) : null}
          {restoringHistory && !streamingPrompt ? (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-card/85 px-3.5 py-2.5 text-sm shadow-2xs">
              <span className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
                {t("restoringConversation")}
              </span>
              <Button type="button" size="sm" variant="outline" onClick={stopActiveRun} className="min-h-8 gap-1.5 text-xs">
                <Square className="size-3 fill-current" aria-hidden="true" />
                {t("stop")}
              </Button>
            </div>
          ) : null}
          {error ? <ErrorMessage error={error} /> : null}
          {proposal && !loading && !streamingPrompt ? (
            <ProposalCard
              proposal={proposal}
              disabled={loading}
              compact={isWidget}
              partNamesByVariantId={partNamesByVariantId}
              onConfirm={() =>
                void send(t("confirmProposal"), {
                  schema_version: 2,
                  proposal_id: proposal.proposalId,
                  proposal_hash: proposal.proposalHash,
                  target_revision: proposal.targetRevision,
                  base_requirements_hash: proposal.baseRequirementsHash,
                })
              }
              onDiscard={() =>
                void send(t("discardProposal"), undefined, [], {
                  schema_version: 2,
                  target: "PROPOSAL",
                  action: "DISCARD",
                  proposal_id: proposal.proposalId,
                  proposal_hash: proposal.proposalHash,
                  target_revision: proposal.targetRevision,
                  base_requirements_hash: proposal.baseRequirementsHash,
                })
              }
            />
          ) : null}
          {clarificationOptions.length > 0 && !loading && !streamingPrompt ? (
            <div className="space-y-2 rounded-2xl border border-border/70 bg-card/70 p-3 shadow-2xs">
              <p className="text-xs font-medium text-muted-foreground">{t("quickRepliesLabel")}</p>
              <ul role="list" className="flex flex-wrap gap-2">
                {clarificationOptions.map((option, index) => (
                  <li key={index}>
                    <button
                      type="button"
                      onClick={() => void send(option)}
                      className="min-h-8 rounded-full border border-primary/25 bg-primary/5 px-3.5 py-1.5 text-xs font-medium text-foreground transition hover:border-primary/50 hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      {option}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          </div>
        </div>

        <form onSubmit={(event) => void submit(event)} className={isWidget ? "w-full shrink-0 px-3 pb-3 pt-1" : "mx-auto w-full max-w-4xl shrink-0 px-3 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-1 sm:px-6 sm:pb-2 sm:pt-1.5"}>
          {showContextProductChip && contextProduct ? (
            <div className="mb-1.5 flex items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/[0.04] px-2.5 py-1.5 text-xs">
              <p className="min-w-0 truncate text-muted-foreground">
                <span className="font-medium text-foreground">{t("viewingProduct")}:</span> {contextProduct.name}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 shrink-0 gap-1 rounded-md border-primary/30 px-2 text-[11px] font-medium text-primary hover:bg-primary/10"
                onClick={() => {
                  setProductIds((current) => current.includes(contextProduct.id) ? current : [...current, contextProduct.id].slice(0, MAX_SELECTED_PRODUCTS));
                  textareaRef.current?.focus();
                }}
              >
                <Plus className="size-3" />
                {t("attachCurrentProduct")}
              </Button>
            </div>
          ) : null}
          <div className="min-w-0 rounded-2xl border border-border/80 bg-card px-2.5 py-2 shadow-sm transition focus-within:border-primary/50 focus-within:ring-3 focus-within:ring-primary/10">
            {productIds.length ? <MessageAttachments productIds={productIds} onRemove={(id) => setProductIds((current) => current.filter((item) => item !== id))} /> : null}
            <div className="flex min-w-0 items-end gap-1.5">
              <Popover open={toolsOpen} onOpenChange={setToolsOpen}>
                <PopoverTrigger type="button" disabled={loading} aria-label={t("addToChat")} className={buttonVariants({variant: "ghost", size: "icon", className: "size-9 shrink-0 rounded-xl text-muted-foreground hover:text-foreground"})}>
                  <Plus className="size-4.5" aria-hidden="true" />
                </PopoverTrigger>
                <PopoverContent side="top" align="start" sideOffset={8} className={`${styles.palette} w-auto min-w-56 rounded-xl p-1.5 shadow-lg`}>
                  <Button type="button" variant="ghost" onClick={() => {setToolsOpen(false); setPickerOpen(true);}} className="w-full justify-start gap-2.5 rounded-lg px-3 py-2 text-sm font-medium">
                    <PackageSearch className="size-4 text-primary" aria-hidden="true" />{t("attachProducts")}
                  </Button>
                </PopoverContent>
              </Popover>
            <Textarea
              ref={textareaRef}
              disabled={loading}
              aria-label={t("promptLabel")}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={t("unifiedPlaceholder")}
              rows={1}
              maxLength={productIds.length ? MAX_PRODUCT_QUESTION_CHARS : MAX_TURN_MESSAGE_CHARS}
              className="max-h-36 min-h-9 min-w-0 flex-1 resize-none border-0 bg-transparent px-1.5 py-1.5 text-sm leading-6 shadow-none focus-visible:ring-0 [field-sizing:content]"
            />
              {loading ? (
                <Button
                  type="button"
                  size="icon"
                  variant="destructive"
                  aria-label={t("stop")}
                  title={t("stop")}
                  onClick={stopActiveRun}
                  className="size-9 shrink-0 rounded-xl shadow-xs"
                >
                  <Square className="size-3.5 fill-current" aria-hidden="true" />
                </Button>
              ) : (
                <Button type="submit" size="icon" aria-label={t("send")} className="size-9 shrink-0 rounded-xl shadow-xs" disabled={!prompt.trim() && !productIds.length}>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
              )}
            </div>
            {modelsQuery.data?.models.length ? (
              <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border/50 pt-1.5">
                <ModelSelector
                  catalog={modelsQuery.data}
                  modelId={resolvedModel.modelId}
                  thinkingMode={resolvedModel.thinkingMode}
                  disabled={loading}
                  compact={isWidget}
                  onSelectModel={handleSelectModel}
                  onSelectThinkingMode={handleSelectThinkingMode}
                />
              </div>
            ) : null}
          </div>
          <p className="mt-1 hidden text-center text-[11px] text-muted-foreground/80 sm:block">{t("catalogGroundedHint")}</p>
        </form>
      </div>
    </section>
  );
}

function ProductPicker({value, onChange, locale}: {value: string[]; onChange: (value: string[]) => void; locale: string}) {
  const t = useTranslations("assistant");
  const [keyword, setKeyword] = useState("");
  const products = useProducts({limit: PRODUCT_PICKER_PAGE_SIZE, keyword: keyword.trim() || undefined});
  const selectedProductQuery = useProductsByIds(value);
  const max = MAX_SELECTED_PRODUCTS;
  const allProducts = products.data?.items ?? [];
  const visibleProducts = allProducts;
  const selectedProducts = [...(selectedProductQuery.data ?? []), ...allProducts].filter(
    (product, index, items) => value.includes(product.id) && items.findIndex((item) => item.id === product.id) === index,
  );
  const selectedById = new Map(selectedProducts.map((product) => [product.id, product]));

  function toggle(productId: string) {
    if (value.includes(productId)) {
      onChange(value.filter((id) => id !== productId));
    } else if (value.length < max) {
      onChange([...value, productId]);
    }
  }

  return (
    <div className="min-w-0 space-y-3 pt-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold">
            <PackageSearch className="size-4 text-primary" />
            {t("productPickerTitle")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{t("attachmentHint")}</p>
        </div>
        <Badge variant="outline" className="bg-background">{t("selectedCount", {count: value.length, max})}</Badge>
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          aria-label={t("searchCatalogProducts")}
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder={t("searchCatalogProducts")}
        />
      </div>
      {products.isPending ? (
        <Skeleton className="h-28 rounded-xl" />
      ) : products.isError ? (
        <ErrorMessage error={products.error} />
      ) : visibleProducts.length === 0 ? (
        <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">{t("noCatalogProducts")}</p>
      ) : (
        <div className="grid max-h-[45dvh] min-w-0 grid-cols-1 gap-2 overflow-y-auto overscroll-contain sm:grid-cols-2">
          {visibleProducts.map((product, index) => {
            if (!product.id) return null;
            const selected = value.includes(product.id);
            const disabled = !selected && value.length >= max;
            return (
              <div
                key={product.id ?? index}
                className={`flex min-w-0 items-center gap-2 rounded-xl border p-2 text-left transition ${
                  selected
                    ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                    : disabled
                      ? "cursor-not-allowed opacity-50"
                      : "hover:border-primary/40 hover:bg-background"
                }`}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1 text-left"
                  onClick={() => toggle(product.id!)}
                  disabled={disabled}
                  aria-pressed={selected}
                >
                  <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-background text-primary">
                    {selected ? (
                      <Check className="size-4" />
                    ) : product.imageUrl ? (
                      <Image src={product.imageUrl} alt="" fill sizes="36px" unoptimized className="object-contain p-1" />
                    ) : (
                      <CatalogCategoryIcon categoryName={product.categoryName ?? product.name} className="size-4.5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{product.name}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {formatMoney(product.minPrice ?? product.maxPrice, locale)}
                    </span>
                  </span>
                </button>
                <Link
                  href={`/products/${encodeURIComponent(product.seoName)}`}
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-background hover:text-primary"
                  aria-label={`${t("viewProduct")}: ${product.name}`}
                  title={t("viewProduct")}
                >
                  <ExternalLink className="size-3.5" />
                </Link>
              </div>
            );
          })}
        </div>
      )}
      {value.length ? (
        <div className="flex flex-wrap gap-2" aria-label={t("selectedProducts")}>
          {value.map((id) => {
            const product = selectedById.get(id);
            return (
              <span key={id} className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs">
                {product ? (
                  <Link
                    href={`/products/${encodeURIComponent(product.seoName)}`}
                    className="max-w-56 truncate font-medium hover:text-primary hover:underline"
                  >
                    {product.name}
                  </Link>
                ) : (
                  <span className="max-w-56 truncate">{t("selectedProductFallback")}</span>
                )}
                <button
                  type="button"
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => onChange(value.filter((item) => item !== id))}
                  aria-label={`${t("removeProduct")}: ${product?.name ?? t("selectedProductFallback")}`}
                >
                  <X className="size-3" />
                </button>
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function isComparisonResult(result: Result): boolean {
  if ("stateful" in result && result.stateful?.taskKinds?.length) {
    return result.stateful.taskKinds.includes(AssistantTaskKind.Compare);
  }
  return !("intent" in result) && "answer" in result && "products" in result && !("query" in result);
}

function AssistantResult({
  result,
  locale,
  hideAnswer = false,
  compact = false,
}: {
  result: Result;
  locale: string;
  hideAnswer?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations("assistant");
  const [quickViewProduct, setQuickViewProduct] = useState<AssistantProduct | null>(null);
  const answer = "answer" in result ? result.answer : undefined;
  const products = "products" in result ? (result.products ?? []) : "product" in result && result.product ? [result.product] : [];
  const build = "stateful" in result ? result.stateful?.build : null;
  const isComparison = isComparisonResult(result) && products.length > 1;
  const specLabels = useCategorySpecLabels(isComparison ? products[0]?.category_id : undefined).data;
  const comparisonKeys = isComparison
    ? orderedSpecs(Object.fromEntries(products.flatMap((product) => Object.keys(product.specifications ?? {})).map((key) => [key, true])), specLabels)
        .map(([key]) => key)
        .slice(0, 12)
    : [];
  const catalogT = useTranslations("catalog");
  const hasStock = isComparison && products.some((product) => product.in_stock != null);
  const hasPrice = isComparison && products.some((product) => product.list_price != null);
  const hasComparisonTable = isComparison && comparisonKeys.length > 0;
  if (hideAnswer && !build && !hasComparisonTable) return null;
  return (
    <div className="min-w-0 space-y-3">
        {!hideAnswer ? <AssistantMarkdown>{answer ?? t("noAnswer")}</AssistantMarkdown> : null}
        {build ? <PcBuildSummary build={build} products={products} compact={compact} /> : null}
        {hasComparisonTable ? (
          <div className="overflow-x-auto rounded-xl border border-border/80 bg-card shadow-xs">
            <Table>
              <caption className="sr-only">{t("comparisonTable")}</caption>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead className="whitespace-nowrap px-4 py-3">{t("specification")}</TableHead>
                  {products.map((product, index) => {
                    const canQuickView = Boolean(product.id || product.product_id || product.seo_name);
                    return (
                      <TableHead key={"product_id" in product ? (product.product_id ?? index) : index} className={compact ? "min-w-36 px-3 py-2.5 font-semibold text-foreground" : "min-w-44 px-4 py-3 font-semibold text-foreground"}>
                        {canQuickView ? (
                          <button
                            type="button"
                            onClick={() => setQuickViewProduct(product)}
                            className="group inline-flex items-center gap-1 text-left font-semibold text-foreground transition hover:text-primary hover:underline"
                          >
                            <span>{product.name}</span>
                            <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground transition group-hover:text-primary" />
                          </button>
                        ) : (
                          product.name
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {hasPrice ? (
                  <TableRow>
                    <TableHead className="whitespace-nowrap bg-muted/20 px-4 py-3 font-medium text-muted-foreground">{t("price")}</TableHead>
                    {products.map((product, index) => (
                      <TableCell key={`price-${index}`} className="px-4 py-3 align-top font-semibold text-primary">
                        {product.list_price != null ? formatMoney(product.list_price, locale) : "—"}
                      </TableCell>
                    ))}
                  </TableRow>
                ) : null}
                {hasStock ? (
                  <TableRow>
                    <TableHead className="whitespace-nowrap bg-muted/20 px-4 py-3 font-medium text-muted-foreground">{t("availability")}</TableHead>
                    {products.map((product, index) => (
                      <TableCell key={`stock-${index}`} className="px-4 py-3 align-top">
                        {product.in_stock == null ? "—" : product.in_stock ? catalogT("inStock") : catalogT("outOfStock")}
                      </TableCell>
                    ))}
                  </TableRow>
                ) : null}
                {comparisonKeys.map((key) => (
                  <TableRow key={key}>
                    <TableHead className="whitespace-nowrap bg-muted/20 px-4 py-3 font-medium text-muted-foreground">{specLabel(key, specLabels)}</TableHead>
                    {products.map((product, index) => (
                      <TableCell key={`${key}-${index}`} className="px-4 py-3 align-top whitespace-normal">
                        {specDisplay(key, product.specifications?.[key], specLabels)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
        {quickViewProduct ? (
          <ProductQuickViewDialog
            productId={quickViewProduct.id || quickViewProduct.product_id}
            seoName={quickViewProduct.seo_name}
            open={Boolean(quickViewProduct)}
            onClose={() => setQuickViewProduct(null)}
          />
        ) : null}
    </div>
  );
}

function ChatTranscript({
  turns,
  locale,
  compact = false,
  onAskAboutProduct,
}: {
  turns: ChatTurn[];
  locale: string;
  compact?: boolean;
  onAskAboutProduct?: (productId: string) => void;
}) {
  const t = useTranslations("assistant");
  return (
    <div className="space-y-6">
        {turns.map((turn, index) => {
          const products = turn.response
            ? "products" in turn.response
              ? (turn.response.products ?? [])
              : "product" in turn.response && turn.response.product
                ? [turn.response.product]
                : []
            : [];
          const build = turn.response && "stateful" in turn.response ? turn.response.stateful?.build : null;
          const hasBuild = Boolean(build);
          const hasComparison = Boolean(
            turn.response &&
              isComparisonResult(turn.response) &&
              products.length > 1 &&
              products.some((product) => Object.keys(product.specifications ?? {}).length > 0),
          );
          const buildPartNames = build
            ? new Set(build.parts.map((part) => part.name.trim().toLowerCase()))
            : null;
          const shelfProducts = buildPartNames
            ? products.filter((product) => !buildPartNames.has(product.name.trim().toLowerCase()))
            : products;
          return (
            <div key={index} className="flex flex-col space-y-3">
              <Bubble variant="tinted" align="end" className="max-w-[90%] sm:max-w-[78%]">
                <BubbleContent className="rounded-2xl rounded-tr-sm border-primary/15 px-4 py-2.5 leading-6 shadow-2xs">
                  <p className="mb-0.5 text-[0.65rem] font-semibold uppercase tracking-wider text-primary/80">{t("you")}</p>
                  <p className="whitespace-pre-wrap">{turn.prompt}</p>
                  <MessageAttachments productIds={turn.selectedProductIds} />
                </BubbleContent>
              </Bubble>
              {turn.response ? (
                <Bubble variant="outline" className="w-full max-w-full">
                  <BubbleContent className="w-full rounded-2xl border-border/60 bg-card/85 px-4 py-3.5 leading-7 shadow-2xs">
                    <div className="mb-2 flex items-center gap-2 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      <span className="flex size-5 items-center justify-center rounded-md bg-primary/10 text-primary">
                        <Bot className="size-3.5" />
                      </span>
                      {t("assistantLabel")}
                    </div>
                    <AssistantMarkdown products={products}>
                      {"answer" in turn.response ? answerMarkdown(turn.response) : t("noAnswer")}
                    </AssistantMarkdown>
                  </BubbleContent>
                </Bubble>
              ) : null}
              {turn.response && (hasBuild || hasComparison) ? (
                <AssistantResult
                  result={turn.response}
                  locale={locale}
                  compact={compact}
                  hideAnswer
                />
              ) : null}
              {turn.response && shelfProducts.length > 0 ? (
                <AssistantProductCarousel
                  products={shelfProducts}
                  compact={compact}
                  onAskAboutProduct={onAskAboutProduct}
                />
              ) : null}
            </div>
          );
        })}
    </div>
  );
}

function StreamingChatTurn({
  prompt,
  answer,
  activities = [],
  selectedProductIds,
  state,
  error,
  compact = false,
  onRetry,
  onDismiss,
  onResume,
  onStop,
}: {
  prompt: string;
  answer: string;
  activities?: AgentActivityEvent[];
  selectedProductIds: string[];
  state: StreamState;
  error: unknown;
  compact?: boolean;
  onRetry: () => void;
  onDismiss: () => void;
  onResume?: () => void;
  onStop?: () => void;
}) {
  const t = useTranslations("assistant");
  const failed = Boolean(error);
  const terminal = error instanceof ApiClientError && error.messageKey === STATIC_MESSAGE_KEYS.AI_RUN_FAILED;
  const reason = error instanceof ApiClientError ? error.errors.find((entry) => Object.values(AssistantFailureReason).some((value) => value === entry.code))?.code : undefined;
  const description = reason === AssistantFailureReason.ModelTimeout ? "modelTimeout" : reason === AssistantFailureReason.ModelUnavailable ? "modelUnavailable" : terminal ? "processingFailed" : "networkFailed";
  return (
    <div className="flex flex-col space-y-3">
      <Bubble variant="tinted" align="end" className="max-w-[90%] sm:max-w-[78%]">
        <BubbleContent className="rounded-2xl rounded-tr-sm border-primary/15 px-4 py-2.5 leading-6 shadow-2xs">
          <p className="mb-0.5 text-[0.65rem] font-semibold uppercase tracking-wider text-primary/80">{t("you")}</p>
          <p className="whitespace-pre-wrap">{prompt}</p>
          <MessageAttachments productIds={selectedProductIds} />
        </BubbleContent>
      </Bubble>
      <Bubble variant="outline" className="w-full max-w-full">
        <BubbleContent className="w-full rounded-2xl border-border/60 bg-card/85 px-4 py-3.5 leading-7 shadow-2xs">
          <div className="mb-2 flex items-center gap-2 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            <span className="flex size-5 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Bot className="size-3.5" />
            </span>
            {t("assistantLabel")}
            {!failed ? <span className="size-1.5 animate-pulse rounded-full bg-primary" /> : null}
          </div>
          {!failed && activities.length > 0 ? <AgentActivity steps={activities} compact={compact} /> : null}
          {answer ? (
            <AssistantMarkdown>{answer}</AssistantMarkdown>
          ) : !failed && activities.length === 0 ? (
            <AssistantMarkdown>{t("streaming")}</AssistantMarkdown>
          ) : null}
          {!failed && state === "reconnecting" ? (
            <div role="status" className="mt-3 rounded-xl border border-border/60 bg-muted/40 p-3 text-sm">
              <p className="flex items-center gap-2 font-medium"><Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />{t("reconnecting")}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("recoveringDescription")}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {onResume ? <Button type="button" size="sm" variant="outline" className="min-h-8" onClick={onResume}>{t("checkResult")}</Button> : null}
                {onStop ? (
                  <Button type="button" size="sm" variant="ghost" className="min-h-8 gap-1.5" onClick={onStop}>
                    <Square className="size-3 fill-current" aria-hidden="true" />
                    {t("stop")}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
          {failed ? (
            <Alert variant="destructive" className="mt-3 space-y-2 rounded-xl border-destructive/20 bg-destructive/5 p-3">
              {terminal ? <Bot className="size-4" /> : <WifiOff className="size-4" />}
              <AlertTitle className="text-xs font-medium">{t(terminal ? "responseFailed" : "connectionFailed")}</AlertTitle>
              <AlertDescription className="space-y-2 text-sm leading-6 text-muted-foreground">
                <p>{t(description)}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={onRetry} className="gap-1.5">
                    <RotateCcw className="size-3.5" />
                    {t(onResume ? "checkResult" : "retry")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={onDismiss}>
                    {t("dismiss")}
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          ) : null}
        </BubbleContent>
      </Bubble>
    </div>
  );
}

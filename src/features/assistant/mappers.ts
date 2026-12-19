import type {
  CompareDataDto,
  ConsultDataDto,
  EvaluateDataDto,
  ProductCardDto,
  ProductComparisonDto,
  SearchDataDto,
} from "@/features/assistant/contracts/dto";
import type {SpecLabels} from "@/features/catalog/api";
import type {AnswerPresentation, AssistantProduct, ChatData, CompareData, ConsultData, EvaluateData, SearchData} from "@/features/assistant/models";
import type {StatefulTurnResult} from "./contracts/stateful";
import {AiMode, RequirementValueKind} from "@/lib/domain/assistant-enums";

export function mapStatefulTurn(dto: StatefulTurnResult): ChatData {
  const proposal = dto.flexible?.proposal;
  return {
    conversation_id: dto.run.conversation_id,
    answer: dto.answer,
    intent: AiMode.Chat,
    products: dto.products.map(mapProductCard),
    presentation: dto.presentation ?? undefined,
    stateful: {
      revision: dto.revision,
      taskKinds: dto.flexible?.task_outcomes.map((outcome) => outcome.kind) ?? [],
      proposal: proposal
        ? {
            proposalId: proposal.proposal_id,
            proposalHash: proposal.proposal_hash,
            targetRevision: proposal.target_revision,
            baseRequirementsHash: proposal.base_requirements_hash,
            changes: proposal.changes.map((change) => {
              const value = change.value;
              return {
                operation: change.operation,
                target: change.target,
                subject: change.subject ?? null,
                predicate: change.predicate ?? null,
                operator: change.operator ?? null,
                strength: change.strength ?? null,
                variantId: change.variant_id ?? null,
                value:
                  value?.kind === RequirementValueKind.Text
                    ? {kind: RequirementValueKind.Text, text: value.text}
                    : value?.kind === RequirementValueKind.Quantity
                      ? {kind: RequirementValueKind.Quantity, amount: value.amount, unit: value.unit}
                      : value?.kind === RequirementValueKind.Reference
                        ? {kind: RequirementValueKind.Reference, variantId: value.variant_id}
                        : null,
              };
            }),
          }
        : null,
      clarificationOptions: [
        ...(dto.flexible?.clarification?.items.flatMap((item) => [
          ...item.options.map((option, index) => `${index + 1}. ${option.name} (${option.sku})`),
          ...item.unit_options.map((unit) => (item.quantity_amount != null ? `${item.quantity_amount} ${unit}` : unit)),
        ]) ?? []),
        ...(dto.flexible?.task_clarification?.items.flatMap((item) =>
          item.options.map((option, index) => `${item.mention} — ${index + 1}. ${option.name}`),
        ) ?? []),
      ],
      build: dto.build
        ? {
            totalSpending: dto.build.total_spending_vnd,
            stale: dto.build.stale,
            parts: dto.build.parts.map((part) => ({
              slot: part.slot,
              name: part.name,
              variantId: part.variant_id,
              spending: part.spending_vnd,
              owned: part.is_owned,
              pinned: part.is_pinned,
            })),
          }
        : null,
    },
  };
}

/** What the transcript shows: narrative + details beside the cards, or the full answer (legacy/absent). */
export function answerMarkdown(response: {answer: string; presentation?: AnswerPresentation}): string {
  const presentation = response.presentation;
  return presentation ? [presentation.narrative, ...presentation.details].join("\n\n") : response.answer;
}

const text = (value?: string | null) => value?.trim() ?? "";

export function mapProductCard(dto: ProductCardDto): AssistantProduct {
  return {
    id: text(dto.id),
    name: text(dto.name),
    seo_name: text(dto.seo_name),
    image_url: text(dto.image_url),
    description: text(dto.description),
    list_price: dto.list_price ?? undefined,
    in_stock: dto.in_stock ?? undefined,
    category_id: dto.category_id ?? undefined,
    specifications: dto.specifications ?? {},
    status: text(dto.status),
  };
}

export function mapProductComparison(dto: ProductComparisonDto): AssistantProduct {
  return {
    product_id: text(dto.product_id),
    name: text(dto.name),
    image_url: text(dto.image_url),
    description: text(dto.description),
    list_price: dto.list_price ?? undefined,
    specifications: dto.specifications ?? {},
    status: text(dto.status),
  };
}

export function mapSearchData(dto: SearchDataDto): SearchData {
  return {query: text(dto.query), products: (dto.products ?? []).map(mapProductCard)};
}

export function mapConsultData(dto: ConsultDataDto): ConsultData {
  return {
    answer: text(dto.answer),
    query: text(dto.query),
    products: (dto.products ?? []).map(mapProductCard),
  };
}

export function mapCompareData(dto: CompareDataDto): CompareData {
  return {
    answer: text(dto.answer),
    products: (dto.products ?? []).map(mapProductComparison),
  };
}

export function mapEvaluateData(dto: EvaluateDataDto): EvaluateData {
  return {answer: text(dto.answer), product: mapProductCard(dto.product)};
}

export function formatSpecLabel(value: string): string {
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Category-defined label (the catalog page's source), else the humanized key. */
export function specLabel(key: string, labels?: SpecLabels): string {
  return labels?.[key]?.label ?? formatSpecLabel(key);
}

/** A spec value with the category's unit, when the category defines one. */
export function specDisplay(key: string, value: unknown, labels?: SpecLabels): string {
  const unit = labels?.[key]?.unit;
  const rendered = formatSpecValue(value);
  return unit && rendered !== "—" ? `${rendered} ${unit}` : rendered;
}

/** Specs in the category's display order; keys the category does not define keep their order, last. */
export function orderedSpecs(specifications: Record<string, unknown> | undefined, labels?: SpecLabels): [string, unknown][] {
  const entries = Object.entries(specifications ?? {});
  if (!labels) return entries;
  const rank = (key: string) => labels[key]?.order ?? Number.MAX_SAFE_INTEGER;
  return entries.map((entry, index) => ({entry, index})).sort((a, b) => rank(a.entry[0]) - rank(b.entry[0]) || a.index - b.index).map(({entry}) => entry);
}

export function formatSpecValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(formatSpecValue).join(" · ");
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value) ?? "—";
  return String(value);
}

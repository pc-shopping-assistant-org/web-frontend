"use client";

import {
  IconArrowUpRight,
  IconCheck,
  IconCpu,
  IconLoader2,
  IconShieldCheck,
  IconShoppingCart,
} from "@tabler/icons-react";
import {useLocale, useTranslations} from "next-intl";
import {useState} from "react";

import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardHeader, CardTitle} from "@/components/ui/card";
import {TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow} from "@/components/ui/table";
import {Link} from "@/i18n/navigation";
import {useAddToCart} from "@/features/cart/queries";
import {Slot, slots as builderSlots, type Selection} from "@/features/pc-builder/contracts";
import {formatMoney} from "@/lib/format";
import type {AssistantProduct, ChatData} from "../models";
import {ProductQuickViewDialog} from "./product-quick-view-dialog";

type PcBuildData = NonNullable<NonNullable<ChatData["stateful"]>["build"]>;

const AssistantBuildSlot = {
  STORAGE: "STORAGE",
} as const;

const BUILDER_SLOT_ALIASES: Record<string, Slot> = {
  [AssistantBuildSlot.STORAGE]: Slot.SSD,
};


export function PcBuildSummary({
  build,
  products = [],
  compact = false,
}: {
  build: PcBuildData;
  products?: AssistantProduct[];
  compact?: boolean;
}) {
  const t = useTranslations("assistant.build");
  const locale = useLocale();
  const addToCart = useAddToCart();

  const [addingAll, setAddingAll] = useState(false);
  const [addedCount, setAddedCount] = useState<number | null>(null);
  const [quickViewTarget, setQuickViewTarget] = useState<{productId?: string; seoName?: string; variantId?: string} | null>(null);

  const purchaseableParts = build.parts.filter(
    (part) => Boolean(part.variantId) && !part.owned
  );

  const builderSelection: Selection = {};
  for (const part of build.parts) {
    if (!part.variantId) continue;
    const mappedSlot = BUILDER_SLOT_ALIASES[part.slot] ?? part.slot;
    if ((builderSlots as readonly string[]).includes(mappedSlot)) {
      builderSelection[mappedSlot as Slot] = part.variantId;
    }
  }
  const openBuilderHref = Object.keys(builderSelection).length
    ? `/build-pc?build=${encodeURIComponent(JSON.stringify(builderSelection))}`
    : "/build-pc";

  async function handleAddAllToCart() {
    if (purchaseableParts.length === 0 || addingAll) return;
    setAddingAll(true);
    setAddedCount(0);

    let success = 0;
    for (const part of purchaseableParts) {
      if (!part.variantId) continue;
      try {
        await addToCart.mutateAsync({productVariantId: part.variantId, quantity: 1});
        success += 1;
        setAddedCount(success);
      } catch {
        // continue adding remaining parts even if one encounters an error
      }
    }
    setAddingAll(false);
    setTimeout(() => setAddedCount(null), 3500);
  }

  return (
    <Card className="overflow-hidden border-primary/30 shadow-md">
      <CardHeader className="bg-gradient-to-r from-primary/10 via-primary/5 to-transparent pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <IconCpu className="size-5" />
            </span>
            <div>
              <CardTitle className="text-base font-bold sm:text-lg">
                {t("title")}
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t("subtitle")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="border-emerald-500/40 bg-emerald-50 text-emerald-700 text-xs gap-1">
              <IconShieldCheck className="size-3.5" />
              {t("compatible")}
            </Badge>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {/* Parts Table */}
        <div
          tabIndex={0}
          role="region"
          aria-label={t("title")}
          className="w-full overflow-x-auto rounded-xl border bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <table className="w-full border-separate border-spacing-0 caption-bottom text-sm [&_tbody_tr:last-child_td]:border-b-0 [&_td]:border-b [&_tfoot_td]:border-b-0 [&_tfoot_th]:border-b-0 [&_th]:border-b">
            <TableHeader className="bg-muted text-xs font-semibold text-muted-foreground">
              <TableRow className="border-0 hover:bg-transparent">
                <TableHead scope="col" className={compact ? "h-8 bg-muted px-2.5 py-2" : "h-9 bg-muted px-4 py-2.5"}>{t("colSlot")}</TableHead>
                <TableHead scope="col" className={compact ? "h-8 bg-muted px-2.5 py-2" : "h-9 bg-muted px-4 py-2.5"}>{t("colProduct")}</TableHead>
                <TableHead
                  scope="col"
                  className={`sticky right-0 z-10 border-l border-border/70 bg-muted text-right shadow-[-8px_0_12px_-10px_rgba(0,0,0,0.18)] ${
                    compact ? "h-8 px-2.5 py-2" : "h-9 px-4 py-2.5"
                  }`}
                >
                  {t("colPrice")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {build.parts.map((part, index) => {
                const slotLabel = t.has(`slots.${part.slot}`) ? t(`slots.${part.slot}`) : part.slot;
                const matchedProduct = products.find((p) => p.name.toLowerCase() === part.name.toLowerCase());
                const canQuickView = Boolean(part.variantId || matchedProduct?.id || matchedProduct?.product_id || matchedProduct?.seo_name);
                return (
                  <TableRow key={`${part.slot}-${index}`} className="group border-0 hover:bg-muted/50">
                    <TableCell className={`whitespace-nowrap font-semibold text-xs text-muted-foreground ${compact ? "px-2.5 py-2.5" : "px-4 py-3"}`}>
                      {slotLabel}
                    </TableCell>
                    <TableCell className={`whitespace-nowrap ${compact ? "px-2.5 py-2.5" : "px-4 py-3"}`}>
                      <div className="flex flex-nowrap items-center gap-2">
                        {canQuickView ? (
                          <button
                            type="button"
                            onClick={() =>
                              setQuickViewTarget({
                                productId: matchedProduct?.id || matchedProduct?.product_id,
                                seoName: matchedProduct?.seo_name,
                                variantId: part.variantId ?? undefined,
                              })
                            }
                            className="group/link inline-flex items-center gap-1 whitespace-nowrap text-left font-medium text-foreground leading-snug transition hover:text-primary hover:underline"
                          >
                            <span>{part.name}</span>
                            <IconArrowUpRight className="size-3.5 shrink-0 text-muted-foreground transition group-hover/link:text-primary" aria-hidden="true" />
                          </button>
                        ) : (
                          <Link
                            href={`/products?keyword=${encodeURIComponent(part.name)}`}
                            className="group/link inline-flex items-center gap-1 whitespace-nowrap font-medium text-foreground leading-snug transition hover:text-primary hover:underline"
                          >
                            <span>{part.name}</span>
                            <IconArrowUpRight className="size-3.5 shrink-0 text-muted-foreground transition group-hover/link:text-primary" aria-hidden="true" />
                          </Link>
                        )}
                        {part.owned && (
                          <Badge variant="secondary" className="text-[10px] shrink-0">
                            {t("owned")}
                          </Badge>
                        )}
                        {part.pinned && (
                          <Badge variant="outline" className="text-[10px] shrink-0">
                            {t("pinned")}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell
                      className={`sticky right-0 z-10 whitespace-nowrap border-l border-border/70 bg-background text-right font-semibold tabular-nums text-primary shadow-[-8px_0_12px_-10px_rgba(0,0,0,0.18)] transition-colors group-hover:bg-muted ${
                        compact ? "px-2.5 py-2.5" : "px-4 py-3"
                      }`}
                    >
                      {formatMoney(part.owned ? 0 : part.spending, locale)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter className="border-0 bg-transparent font-semibold">
              <TableRow className="border-0 hover:bg-transparent">
                <th
                  scope="row"
                  colSpan={2}
                  className={`border-t-2 border-t-primary/25 bg-background bg-gradient-to-r from-primary/8 to-primary/5 text-left align-middle ${
                    compact ? "px-2.5 py-2.5" : "px-4 py-3"
                  }`}
                >
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                      {t("total")}
                    </span>
                    {purchaseableParts.length < build.parts.length ? (
                      <span className="text-[11px] font-normal text-muted-foreground">
                        {t("ownedExcluded", {count: build.parts.length - purchaseableParts.length})}
                      </span>
                    ) : null}
                  </div>
                </th>
                <TableCell
                  className={`sticky right-0 z-10 whitespace-nowrap border-t-2 border-t-primary/25 border-l border-l-primary/20 bg-background bg-gradient-to-l from-primary/12 to-primary/8 text-right text-base font-extrabold tabular-nums text-primary shadow-[-8px_0_12px_-10px_rgba(0,0,0,0.18)] ${
                    compact ? "px-2.5 py-2.5" : "px-4 py-3"
                  }`}
                >
                  {formatMoney(build.totalSpending, locale)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </table>
        </div>

        {/* Footer Summary & Add All CTA */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-primary/5 p-4">
          <div>
            <span className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
              {t("total")}
            </span>
            <div className="text-2xl font-black text-primary tracking-tight">
              {formatMoney(build.totalSpending, locale)}
            </div>
            {purchaseableParts.length < build.parts.length && (
              <span className="text-xs text-muted-foreground">
                {t("ownedExcluded", {count: build.parts.length - purchaseableParts.length})}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={openBuilderHref}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-border/80 bg-background px-4 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-primary/5 hover:text-primary sm:text-sm"
            >
              <span>{t("openBuilder")}</span>
              <IconArrowUpRight className="size-4" />
            </Link>
            <Button
              size="lg"
              onClick={handleAddAllToCart}
              disabled={addingAll || purchaseableParts.length === 0}
              className="h-11 min-w-56 gap-2 font-bold shadow-sm"
            >
              {addedCount !== null && !addingAll ? (
                <>
                  <IconCheck className="size-5 text-emerald-300" />
                  <span>{t("added", {count: addedCount})}</span>
                </>
              ) : addingAll ? (
                <>
                  <IconLoader2 className="size-5 animate-spin" />
                  <span>{t("adding", {done: addedCount ?? 0, total: purchaseableParts.length})}</span>
                </>
              ) : (
                <>
                  <IconShoppingCart className="size-5" />
                  <span>{t("addAll")}</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </CardContent>
      {quickViewTarget ? (
        <ProductQuickViewDialog
          productId={quickViewTarget.productId}
          seoName={quickViewTarget.seoName}
          variantId={quickViewTarget.variantId}
          open={Boolean(quickViewTarget)}
          onClose={() => setQuickViewTarget(null)}
        />
      ) : null}
    </Card>
  );
}

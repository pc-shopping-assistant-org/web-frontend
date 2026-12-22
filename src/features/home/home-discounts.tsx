"use client";

import {IconCheck, IconCopy, IconTicket} from "@tabler/icons-react";
import {useQuery} from "@tanstack/react-query";
import {useLocale, useTranslations} from "next-intl";
import {useState} from "react";

import {Button} from "@/components/ui/button";
import {formatMoney} from "@/lib/format";

import {getAvailableDiscounts, type AvailableDiscount} from "./api";

/** The discount codes in effect now; the section is left out when there is none or they cannot be read. */
export function HomeDiscounts() {
  const t = useTranslations("home.discounts");
  const discounts = useQuery({queryKey: ["home", "discounts"], queryFn: getAvailableDiscounts});

  if (!discounts.data?.length) return null;
  return (
    <section className="mt-10" aria-labelledby="home-discounts-title">
      <h2 id="home-discounts-title" className="mb-3 text-lg font-semibold tracking-tight">
        {t("title")}
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {discounts.data.map((discount) => (
          <DiscountTicket key={discount.code} discount={discount} />
        ))}
      </ul>
    </section>
  );
}

function DiscountTicket({discount}: {discount: AvailableDiscount}) {
  const t = useTranslations("home.discounts");
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const amount = discount.discountType === "PERCENT" ? `${discount.value}%` : formatMoney(discount.value, locale);

  async function copy() {
    try {
      await navigator.clipboard.writeText(discount.code);
      setCopied(true);
    } catch {
      // without clipboard access the code is still on screen to type
    }
  }

  return (
    <li className="flex gap-3 rounded-2xl border border-dashed border-primary/40 bg-background p-4">
      <IconTicket className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{t("off", {amount})}</p>
        <p className="line-clamp-2 text-sm text-muted-foreground" title={discount.title}>
          {discount.title}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {discount.minOrderAmount > 0 ? `${t("minOrder", {amount: formatMoney(discount.minOrderAmount, locale)})} · ` : ""}
          {t("until", {date: new Date(discount.endAt).toLocaleDateString(locale === "vi" ? "vi-VN" : "en-US")})}
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <code className="max-w-full break-all rounded-md bg-muted px-2 py-1 text-sm font-semibold">{discount.code}</code>
          <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
            {copied ? <IconCheck className="size-4" aria-hidden="true" /> : <IconCopy className="size-4" aria-hidden="true" />}
            {copied ? t("copied") : t("copy")}
          </Button>
        </div>
      </div>
    </li>
  );
}

"use client";

import {CreditCard} from "lucide-react";
import {useLocale, useTranslations} from "next-intl";
import {useEffect, useRef, useState} from "react";
import {useQuery} from "@tanstack/react-query";

import {Button} from "@/components/ui/button";
import {ErrorMessage} from "@/components/ui/error-message";

import {getOrder} from "./api";
import {orderKeys, useCreateVnpayUrl} from "./queries";

/** Opens the VNPAY page for a payment: the browser leaves the storefront and comes back to the return page. */
export function VnpayPayButton({paymentId, label}: {paymentId: string; label?: string}) {
  const t = useTranslations("orders");
  const common = useTranslations("common");
  const pay = useCreateVnpayUrl();

  async function start() {
    try {
      window.location.assign(await pay.mutateAsync(paymentId));
    } catch {
      // the failed mutation shows its own error below
    }
  }

  return (
    <div className="space-y-3">
      <Button type="button" onClick={() => void start()} disabled={pay.isPending || pay.isSuccess}>
        <CreditCard className="size-4" />
        {pay.isPending || pay.isSuccess ? common("loading") : (label ?? t("payWithVnpay"))}
      </Button>
      {pay.isError ? <ErrorMessage error={pay.error} /> : null}
    </div>
  );
}

/** The way to pay an order that waits for VNPAY, until the time to pay is over; the shop then cancels the order. */
export function VnpayPayment({paymentId, expiresAt}: {paymentId: string; expiresAt?: string}) {
  const t = useTranslations("orders");
  const locale = useLocale();
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(() => setExpired(true), Math.max(0, Date.parse(expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  if (expired) {
    return (
      <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        {t("vnpayExpired")}
      </p>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border border-primary/20 bg-primary/[0.035] p-4">
      <p className="text-sm">{t("vnpayHint")}</p>
      {expiresAt ? (
        <p className="text-sm font-medium">
          {t("vnpayPayBefore", {time: new Date(expiresAt).toLocaleTimeString(locale === "vi" ? "vi-VN" : "en-US", {timeStyle: "short"})})}
        </p>
      ) : null}
      <VnpayPayButton paymentId={paymentId} />
    </div>
  );
}

/**
 * Right after an online order is placed its payment is opened a moment later by the backend. This waits for it, then
 * sends the customer to VNPAY on its own; the button stays as the way to try again.
 */
export function VnpayAutoRedirect({orderId}: {orderId: string}) {
  const t = useTranslations("checkout");
  const pay = useCreateVnpayUrl();
  const started = useRef(false);
  const order = useQuery({
    queryKey: orderKeys.detail(orderId),
    queryFn: () => getOrder(orderId),
    refetchInterval: (query) => (query.state.data?.payments.length ? false : 1500),
  });
  const paymentId = order.data?.payments.find((payment) => payment.status === "PENDING")?.id;

  useEffect(() => {
    if (!paymentId || started.current) return;
    started.current = true;
    pay.mutateAsync(paymentId).then(
      (url) => window.location.assign(url),
      () => {
        // the error is shown below, with the button to try again
      },
    );
  }, [paymentId, pay]);

  return (
    <div className="space-y-3 rounded-xl border bg-muted/40 p-4 text-sm">
      {pay.isError ? (
        <>
          <p className="text-amber-900">{t("vnpayFailed")}</p>
          {paymentId ? <VnpayPayButton paymentId={paymentId} label={t("payWithVnpay")} /> : null}
        </>
      ) : (
        <p className="font-medium">{paymentId ? t("vnpayRedirecting") : t("vnpayPreparing")}</p>
      )}
    </div>
  );
}

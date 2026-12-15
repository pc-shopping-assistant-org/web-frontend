"use client";

import {useLocale, useTranslations} from "next-intl";
import type {FormEvent} from "react";

import {Button} from "@/components/ui/button";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {ErrorMessage} from "@/components/ui/error-message";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import type {AdminOrderDetail} from "@/features/orders/models";
import {useReceiveCancelledShipment} from "@/features/orders/queries";

export function ShipmentReturn({order}: {order: AdminOrderDetail}) {
  const t = useTranslations("admin.shipmentReturn");
  const locale = useLocale();
  const receipt = useReceiveCancelledShipment(order.id);
  const shipment = order.shipmentReturn;
  if (!shipment) return null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    receipt.mutate({
      items: order.items.map((line) => ({
        orderItemId: line.id,
        receivedQuantity: Number(data.get(`${line.id}-received`)),
        sellableQuantity: Number(data.get(`${line.id}-sellable`)),
      })),
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>
          {shipment.returnedAt
            ? t("recorded", {date: new Intl.DateTimeFormat(locale, {dateStyle: "short", timeStyle: "short"}).format(new Date(shipment.returnedAt))})
            : t("description")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {shipment.returnedAt ? (
          <ul className="space-y-2 text-sm">
            {shipment.items.map((line) => {
              const item = order.items.find((candidate) => candidate.id === line.orderItemId);
              return (
                <li key={line.orderItemId}>
                  {item?.productName}{item?.variantLabel ? ` · ${item.variantLabel}` : ""}
                  <span className="block text-muted-foreground">
                    {t("lineSummary", {received: line.receivedQuantity, sellable: line.sellableQuantity})}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {order.items.map((line) => (
              <fieldset key={line.id} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2" disabled={receipt.isPending}>
                <legend className="px-1 text-sm font-medium">
                  {line.productName}{line.variantLabel ? ` · ${line.variantLabel}` : ""} · {t("ordered", {quantity: line.quantity})}
                </legend>
                <div className="space-y-1.5">
                  <Label htmlFor={`${line.id}-received`}>{t("received")}</Label>
                  <Input id={`${line.id}-received`} name={`${line.id}-received`} type="number" min={0} max={line.quantity} step={1} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${line.id}-sellable`}>{t("sellable")}</Label>
                  <Input id={`${line.id}-sellable`} name={`${line.id}-sellable`} type="number" min={0} max={line.quantity} step={1} required />
                </div>
              </fieldset>
            ))}
            {receipt.isError ? <ErrorMessage error={receipt.error} /> : null}
            <Button type="submit" disabled={receipt.isPending}>{t("confirm")}</Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

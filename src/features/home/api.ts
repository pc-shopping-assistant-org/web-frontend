import {backendFetch} from "@/lib/api/client";

export type AvailableDiscount = {
  code: string;
  title: string;
  description?: string | null;
  discountType: "PERCENT" | "FIXED";
  value: number;
  minOrderAmount: number;
  endAt: string;
};

export function getAvailableDiscounts() {
  return backendFetch<AvailableDiscount[]>("/promotion-service/discounts/available");
}

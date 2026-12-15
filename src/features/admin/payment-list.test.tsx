import {cleanup, render, screen, within} from "@testing-library/react";
import {NextIntlClientProvider} from "next-intl";
import type {ReactNode} from "react";
import {afterEach, expect, it, vi} from "vitest";

import viMessages from "@/i18n/messages/vi.json";

import {PaymentListPage} from "./payment-list";

vi.mock("@/i18n/navigation", () => ({Link: ({children, href}: {children: ReactNode; href: string}) => <a href={href}>{children}</a>}));

vi.mock("@/features/payments/queries", () => ({
  useAdminPayments: () => ({
    data: {
      items: [
        {id: "first", orderId: "cancelled-order", amount: 1000, status: "PAID", orderStatus: "CANCELLED", refundPending: true, providerTransactionCode: "TX-CANCELLED"},
        {id: "second", orderId: "active-order", amount: 2000, status: "PAID", orderStatus: "CONFIRMED", refundPending: false, providerTransactionCode: "TX-ACTIVE"},
      ],
      page: 0,
      totalPages: 1,
      totalElements: 2,
    },
  }),
  useAdminPaymentMethods: () => ({data: []}),
  useUpdateAdminPaymentStatus: () => ({mutateAsync: vi.fn()}),
}));

afterEach(cleanup);

it("shows a cancelled order and its pending refund separately, with an action for that payment only", () => {
  render(
    <NextIntlClientProvider locale="vi" timeZone="Asia/Ho_Chi_Minh" messages={viMessages}>
      <PaymentListPage />
    </NextIntlClientProvider>,
  );

  const cancelled = within(screen.getByRole("row", {name: /TX-CANCELLED/}));
  const active = within(screen.getByRole("row", {name: /TX-ACTIVE/}));
  expect(cancelled.getByText("Đơn đã hủy")).toBeInTheDocument();
  expect(cancelled.getByText("Chờ hoàn tiền")).toBeInTheDocument();
  expect(cancelled.getByRole("button", {name: "Ghi nhận đã hoàn tiền"})).toBeInTheDocument();
  expect(active.queryByText("Đơn đã hủy")).not.toBeInTheDocument();
  expect(active.queryByRole("button", {name: "Ghi nhận đã hoàn tiền"})).not.toBeInTheDocument();
});

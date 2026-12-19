import {randomUUID} from "node:crypto";
import type {Page, Route} from "@playwright/test";

export type MockProduct = Record<string, unknown> & {id: string; name: string};
export type MockTurn = {
  answer: string;
  products?: MockProduct[];
  presentation?: {narrative: string; details: string[]} | null;
  /** Adds a COMPARE task outcome so the comparison table renders. */
  compare?: boolean;
  /** Ends the run with a terminal ERROR event instead of a result. */
  failWith?: string;
  /** Delay before the stream produces anything, to observe the in-flight state. */
  delayMs?: number;
};

const CATEGORY_LABELS: [string, string, string | null][] = [
  ["vram_gb", "Dung lượng VRAM", "GB"], ["gpu_chip", "Chip đồ họa", null], ["tdp_watts", "Công suất tiêu thụ", "W"],
  ["socket", "Socket", null], ["chipset", "Chipset", null], ["ram_type", "Loại RAM", null], ["cores", "Số nhân", null],
  ["threads", "Số luồng", null], ["gear_connection", "Kết nối", null], ["gear_lighting", "Đèn LED", null], ["color", "Màu sắc", null],
];

const envelope = (data: unknown) => JSON.stringify({data, message: "SUCCESS", errors: []});
const json = (route: Route, data: unknown, status = 200) =>
  route.fulfill({status, contentType: "application/json", body: envelope(data)});

/** Stub the same-origin BFF: profile, catalog labels, and the stateful AI conversation API. */
export async function mockAssistant(page: Page, turns: MockTurn[]) {
  const conversationId = randomUUID();
  let revision = 0;
  let next = 0;
  const pending = new Map<string, {run: Record<string, unknown>; turn: MockTurn; user: string}>();
  const results = new Map<string, unknown>();
  const history: {runId: string; user: string; turn: MockTurn}[] = [];

  await page.route("**/api/backend/**", (route) => {
    const url = route.request().url();
    if (url.includes("/identity-service/profile"))
      return json(route, {accountId: randomUUID(), email: "e2e@example.test", role: "CUSTOMER", firstName: "E2E", lastName: "Tester", hasPassword: true});
    if (/catalog-service\/categories\/[^/]+\/attributes/.test(url))
      return json(route, {attributes: CATEGORY_LABELS.map(([key, displayName, unit], displayOrder) => ({key, displayName, unit, displayOrder}))});
    if (url.includes("/cart")) return json(route, {items: [], totalItems: 0, totalAmount: 0});
    if (url.includes("/hardware-types") || url.includes("/categories/tree")) return json(route, []);
    return json(route, null, 404);
  });

  await page.route("**/api/ai/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/ai/, "");
    const view = {schema_version: 2, conversation_id: conversationId, revision};
    if (path === "/models")
      return json(route, {default_model_id: "gemini", models: [{id: "gemini", label: "Gemini", provider: "gemini", supported_thinking_modes: [], is_default: true}]});
    if (path === "/conversations" && request.method() === "POST") return json(route, view);
    if (path === `/conversations/${conversationId}` && request.method() === "GET") return json(route, view);
    if (path === `/conversations/${conversationId}/runs` && request.method() === "POST") {
      const body = request.postDataJSON() as {request_id: string; message: string};
      const runId = randomUUID();
      const run = {conversation_id: conversationId, run_id: runId, request_id: body.request_id, status: "RUNNING", base_revision: revision};
      pending.set(runId, {run, turn: turns[Math.min(next++, turns.length - 1)], user: body.message});
      return json(route, run);
    }
    if (path === `/conversations/${conversationId}/messages`)
      return json(route, {
        next_cursor: null,
        items: history.flatMap(({runId, user, turn}) => [
          {run_id: runId, role: "user", content: user, selected_product_ids: [], products: []},
          {run_id: runId, role: "assistant", content: turn.answer, selected_product_ids: [], products: turn.products ?? [], presentation: turn.presentation ?? null},
        ]),
      });
    const runMatch = path.match(/\/runs\/([0-9a-f-]+)(\/events|\/result)?$/);
    if (runMatch) {
      const [, runId, tail] = runMatch;
      if (tail === "/result" && results.has(runId)) return json(route, results.get(runId));
      if (!tail && results.has(runId)) return json(route, {conversation_id: conversationId, run_id: runId, request_id: randomUUID(), status: "COMPLETED", base_revision: 0});
      const entry = pending.get(runId);
      if (tail === "/events" && entry) {
        await new Promise((resolve) => setTimeout(resolve, entry.turn.delayMs ?? 250));
        const frame = (data: Record<string, unknown>) => `data: ${envelope({conversation_id: conversationId, run_id: runId, ...data})}\n\n`;
        let sequence = 0;
        let body = frame({event: "START", sequence: ++sequence, run: entry.run});
        body += frame({event: "STATUS", stage: "SEARCHING_CATALOG"});
        if (entry.turn.failWith) {
          body += frame({event: "ERROR", sequence: ++sequence, code: "AI_RUN_FAILED", reason: entry.turn.failWith});
          return route.fulfill({status: 200, contentType: "text/event-stream", body});
        }
        revision += 1;
        const result = {
          schema_version: 2, run: {...entry.run, status: "COMPLETED"}, revision, answer: entry.turn.answer,
          products: entry.turn.products ?? [], presentation: entry.turn.presentation ?? null, build: null,
          flexible: {status: "COMPLETED", answer: entry.turn.answer, task_outcomes: entry.turn.compare ? [{kind: "COMPARE", status: "COMPLETED"}] : []},
        };
        body += frame({event: "DELTA", sequence: ++sequence, delta: entry.turn.answer, replace: true});
        body += frame({event: "COMPLETED", sequence: ++sequence, result});
        results.set(runId, {conversation_id: conversationId, run_id: runId, event: "COMPLETED", sequence, result});
        history.push({runId, user: entry.user, turn: entry.turn});
        return route.fulfill({status: 200, contentType: "text/event-stream", body});
      }
    }
    return json(route, null, 404);
  });
}

import { randomUUID } from "node:crypto";
import { accountForRequest, CORS, fail, json } from "@/lib/auth";
import {
  actualMicroUsd,
  balanceMicroUsd,
  ensureGrant,
  estimateMicroUsd,
  MAX_OUTPUT_TOKENS,
  MODEL,
  MODEL_LABEL,
  reconcile,
  refund,
  reserve,
} from "@/lib/credits";

export const maxDuration = 60;

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

/** Bounds the prompt so one enormous note cannot drain a month of credit in a click. */
const NOTE_CHAR_BUDGET = 24_000;

const TOOLS = [
  {
    type: "function",
    function: {
      name: "edit_note",
      description:
        "Replace the entire note with new text. Use when the user asks you to rewrite, restructure or clean up the whole note.",
      parameters: {
        type: "object",
        properties: { text: { type: "string", description: "The complete new note text." } },
        required: ["text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "replace_text",
      description:
        "Replace the first exact occurrence of `find` with `replace`. Prefer this for small, targeted changes.",
      parameters: {
        type: "object",
        properties: {
          find: { type: "string", description: "Exact text to find, copied verbatim." },
          replace: { type: "string", description: "Text to put in its place." },
        },
        required: ["find", "replace"],
      },
    },
  },
];

interface Body {
  messages?: { role: "user" | "assistant"; content: string }[];
  note?: { title?: string; text?: string };
  agentic?: boolean;
}

export async function POST(req: Request) {
  const account = await accountForRequest(req);
  if (!account) return fail("Sign in to use Scribe v1.", 401);
  if (account.tier !== "plus") {
    return fail(
      "Scribe v1 is part of Plus. You can use your own key or a local model instead — both are free and unmetered.",
      402
    );
  }

  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return fail("The hosted model isn't configured.", 503);

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return fail("Send JSON.");
  }

  const messages = (body.messages ?? []).filter((m) => m && typeof m.content === "string");
  if (messages.length === 0) return fail("Send at least one message.");

  const noteText = (body.note?.text ?? "").slice(0, NOTE_CHAR_BUDGET);
  const truncated = (body.note?.text ?? "").length > NOTE_CHAR_BUDGET;

  const system = [
    `You are ${MODEL_LABEL}, the assistant built into Scribe, a plain-text notepad.`,
    "Answer about the note the user is looking at. Be brief and concrete; this is a side panel, not an essay.",
    body.agentic
      ? "When the user asks for a change to the note, call a tool instead of pasting the new text into your reply."
      : "You cannot edit the note. If asked to change it, say what you would change.",
    "",
    `Note title: ${body.note?.title ?? "untitled"}`,
    "Note content follows between the markers.",
    "<<<NOTE",
    noteText,
    "NOTE>>>",
    truncated ? "(The note was truncated; you are seeing the first part only.)" : "",
  ].join("\n");

  await ensureGrant(account.id, account.tier);

  const promptChars = system.length + messages.reduce((n, m) => n + m.content.length, 0);
  const estimate = estimateMicroUsd(promptChars, MAX_OUTPUT_TOKENS);
  const balance = await balanceMicroUsd(account.id);

  // Held before the call, not after — otherwise a near-empty balance still buys a request.
  if (balance - estimate < 0) {
    return json(
      {
        error:
          "That would go past this month's credit. Credit resets at the start of next month, or switch to your own key or a local model.",
        creditsRemainingMicroUsd: balance,
      },
      402
    );
  }

  const ref = `chat:${randomUUID()}`;
  await reserve(account.id, estimate, ref);

  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://scribe.local",
        "X-Title": "Scribe",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        messages: [{ role: "system", content: system }, ...messages],
        ...(body.agentic ? { tools: TOOLS, tool_choice: "auto" } : {}),
      }),
    });

    if (!res.ok) {
      await refund(account.id, estimate, ref);
      const detail = await res.text();
      return fail(`The model provider returned ${res.status}. ${detail.slice(0, 200)}`, 502);
    }

    const data = await res.json();
    const choice = data?.choices?.[0];
    const reply: string = choice?.message?.content ?? "";
    const call = choice?.message?.tool_calls?.[0];

    let edit: { kind: string; text?: string; find?: string; replace?: string } | null = null;
    if (call?.function?.name) {
      try {
        const args = JSON.parse(call.function.arguments ?? "{}");
        if (call.function.name === "edit_note" && typeof args.text === "string") {
          edit = { kind: "edit_note", text: args.text };
        } else if (
          call.function.name === "replace_text" &&
          typeof args.find === "string" &&
          typeof args.replace === "string"
        ) {
          edit = { kind: "replace_text", find: args.find, replace: args.replace };
        }
      } catch {
        /* a malformed tool call is treated as no edit rather than a failure */
      }
    }

    const promptTokens = data?.usage?.prompt_tokens ?? Math.ceil(promptChars / 3.5);
    const completionTokens = data?.usage?.completion_tokens ?? 0;
    const actual = actualMicroUsd(promptTokens, completionTokens);
    await reconcile(account.id, estimate, actual, ref);

    return json({
      reply,
      edit,
      model: MODEL_LABEL,
      usage: { promptTokens, completionTokens, microUsd: actual },
      creditsRemainingMicroUsd: await balanceMicroUsd(account.id),
    });
  } catch (e) {
    await refund(account.id, estimate, ref);
    return fail(`Could not reach the model: ${e instanceof Error ? e.message : String(e)}`, 502);
  }
}

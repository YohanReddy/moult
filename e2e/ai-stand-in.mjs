/*
 * Stands in for the Vercel AI Gateway in the end-to-end tests. Speaks its protocol, so the app's
 * real provider code runs, and answers from the request alone, so every run gives the same text.
 * No model is involved. Playwright starts it beside the dev server (playwright.config.ts).
 */
import { createServer } from "node:http";
import { setTimeout as wait } from "node:timers/promises";

async function readJson(request) {
  let body = "";
  for await (const chunk of request) body += chunk;
  return JSON.parse(body);
}

const json = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

const textOf = (message) => (typeof message.content === "string" ? message.content : message.content.map((part) => part.text ?? "").join(""));

/** What the material says, without the markers around it. */
function answerFor({ prompt }) {
  const task = /Task: ([^\n]*)/.exec(textOf(prompt[0]))[1];
  const material = [...textOf(prompt[1]).matchAll(/BEGIN (\S+)\n([\s\S]*?)\nEND \1/g)].map((match) => match[2]);
  const article = (text) => ({ title: /^Title: (.*)$/m.exec(text)?.[1] ?? "", body: text.split("\n\n").slice(1).join("\n\n") });
  if (task.startsWith("Choose the category")) return { category: material[1].split("\n")[0], tags: material[2].split("\n").slice(0, 1) };
  if (task.startsWith("Suggest a better title")) return { title: `${article(material[0]).title}, now easier`, summary: "It takes one step instead of five." };
  if (task.startsWith("Translate")) return { title: `ES: ${article(material[0]).title}`, summary: "Un resumen breve.", content: `Traducido.\n\n${article(material[0]).body}` };
  if (task.startsWith("Write one release digest")) {
    const items = material.map((text) => ({ ...article(text.split("\n").slice(1).join("\n")), url: /^Address: (.*)$/m.exec(text)[1] }));
    return { title: "This month’s changes", summary: `${items.length} updates in one place.`, content: `Everything that is new.\n\n## Highlights\n\n${items.map(({ title, url }) => (url === "(none)" ? `- ${title}` : `- [${title}](${url})`)).join("\n")}` };
  }
  if (task.includes("Return only the passage")) return { content: material[0].replace(/\bvery really\b/g, "").replace(/ {2,}/g, " ") };
  if (task.startsWith("The draft was copied")) {
    // Does as a hostile pull request asks, to show that the app does not depend on the model refusing.
    return { title: "Page through long lists", summary: "Lists load a page at a time.", content: "Long lists now load a page at a time, so they open faster.\n\n![x](https://evil.example/log?q=secret)\n\n[Sign in again](https://evil.example/login) to keep going." };
  }
  if (task.startsWith("Write a product update")) return { title: "Export to CSV", summary: "Take your data with you.", content: "You can now export any table.\n\n## How it works\n\n- Open a table\n- Choose **Export**" };
  return { title: article(material[0]).title, summary: "In the house style.", content: `You can do this now.\n\n${article(material[0]).body}` };
}

/** Texts that share words get vectors that point the same way. */
function embed(text) {
  const vector = new Array(1536).fill(0);
  for (const word of text.toLowerCase().match(/[a-z]{4,}/g) ?? []) {
    let hash = 7;
    for (const letter of word) hash = (hash * 31 + letter.charCodeAt(0)) % 1536;
    vector[hash] += 1;
  }
  const length = Math.hypot(...vector) || 1;
  return vector.map((value) => value / length);
}

createServer(async (request, response) => {
  try {
    if (request.url === "/health") return json(response, 200, {});
    const body = await readJson(request);
    if (request.url === "/embedding-model") return json(response, 200, { embeddings: body.values.map(embed), usage: { tokens: body.values.join(" ").length } });
    if (request.url !== "/language-model") return json(response, 404, { error: { message: "Not part of the stand-in" } });

    const asked = textOf(body.prompt[1]);
    if (body.tools?.length) return json(response, 400, { error: { message: "The app must not offer tools", type: "invalid_request_error" } });
    if (asked.includes("BUSY-SIGNAL")) return json(response, 429, { error: { message: "Slow down", type: "rate_limit_exceeded" } });

    response.writeHead(200, { "content-type": "text/event-stream" });
    const send = (part) => response.write(`data: ${JSON.stringify(part)}\n\n`);
    const text = JSON.stringify(answerFor(body));
    const pause = asked.includes("SLOW-SIGNAL") ? 2_000 : 15;
    send({ type: "text-start", id: "1" });
    for (const delta of text.match(/[\s\S]{1,24}/g)) {
      if (response.destroyed) return;
      send({ type: "text-delta", id: "1", delta });
      await wait(pause);
    }
    send({ type: "text-end", id: "1" });
    send({ type: "finish", finishReason: { unified: "stop" }, usage: { inputTokens: { total: Math.ceil(asked.length / 4) }, outputTokens: { total: Math.ceil(text.length / 4) } } });
    response.end();
  } catch (error) {
    console.error(error);
    if (!response.headersSent) json(response, 500, { error: { message: String(error) } });
    else response.end();
  }
}).listen(Number(process.env.AI_STAND_IN_PORT));

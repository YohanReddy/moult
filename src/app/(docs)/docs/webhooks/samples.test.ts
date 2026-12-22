import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { newSigningSecret, webhookHeaders } from "@/server/webhooks/signature";
import { NODE_SAMPLE, PYTHON_SAMPLE } from "./samples";

const secret = newSigningSecret();
const body = JSON.stringify({ type: "update.published", title: "Größe ✓" });
const good = webhookHeaders([newSigningSecret(), secret], "msg_1", body, new Date());
const stale = webhookHeaders([secret], "msg_1", body, new Date(Date.now() - 10 * 60_000));

const cases = [
  { headers: good, body, valid: true },
  { headers: good, body: `${body} `, valid: false },
  { headers: stale, body, valid: false },
  { headers: { ...good, "webhook-signature": "v1,AAAA" }, body, valid: false },
];

describe("the verification samples in the docs", () => {
  it("Node.js", async () => {
    const { verifyWebhook } = (await import(`data:text/javascript,${encodeURIComponent(NODE_SAMPLE)}`)) as { verifyWebhook: (...args: unknown[]) => boolean };
    for (const entry of cases) expect(verifyWebhook(secret, entry.headers, entry.body)).toBe(entry.valid);
  });

  it.skipIf(spawnSync("python3", ["--version"]).status !== 0)("Python", () => {
    const script = `${PYTHON_SAMPLE}\nimport json, sys\ndata = json.load(sys.stdin)\nprint(json.dumps([verify_webhook(data["secret"], c["headers"], c["body"].encode()) for c in data["cases"]]))`;
    const run = spawnSync("python3", ["-I", "-c", script], { input: JSON.stringify({ secret, cases }), encoding: "utf8" });
    expect(run.stderr).toBe("");
    expect(JSON.parse(run.stdout)).toEqual(cases.map((entry) => entry.valid));
  });
});

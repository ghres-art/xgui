const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const start = html.indexOf("async function dispatchOAuthStep(");
const end = html.indexOf("\nfunction cleanActionLogs", start);
if (start < 0 || end < 0) throw new Error("Could not find OAuth workflow polling function");

test("OAuth polling waits for a run that appears after 45 seconds", async () => {
  let now = 0;
  class FakeDate {
    static now() {
      return now;
    }
  }

  const run = {
    id: 123,
    display_title: "网盘授权 request-123",
    status: "completed",
    conclusion: "success",
    html_url: "https://github.com/example/backend/actions/runs/123",
  };
  const ghApi = async (endpoint) => {
    if (endpoint.endsWith("/dispatches")) return { ok: true };
    if (endpoint.endsWith("/runs?per_page=100")) {
      return { ok: true, json: async () => ({ workflow_runs: now >= 50000 ? [run] : [] }) };
    }
    if (endpoint.endsWith("/jobs?per_page=10")) {
      return {
        ok: true,
        json: async () => ({
          jobs: [{ id: 456, steps: [{ name: "第1步：获取授权链接", number: 1 }] }],
        }),
      };
    }
    if (endpoint.endsWith("/steps/1/logs")) {
      return { ok: true, text: async () => "authorization output" };
    }
    throw new Error(`Unexpected GitHub API request: ${endpoint}`);
  };
  const dispatchOAuthStep = new Function(
    "ghApi",
    "apiErrorText",
    "oauthStatus",
    "waitMs",
    "cfg",
    "Date",
    `${html.slice(start, end)}; return dispatchOAuthStep;`,
  )(
    ghApi,
    () => "",
    () => {},
    async (duration) => {
      now += duration;
    },
    { u: "example", r: "backend" },
    FakeDate,
  );

  const result = await dispatchOAuthStep("1_get_url", {
    requestId: "request-123",
    provider: "drive",
    remoteName: "gdrive",
  });

  assert.equal(result.logs, "authorization output");
  assert.equal(result.runId, 123);
});

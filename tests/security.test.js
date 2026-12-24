const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const { TextDecoder } = require("node:util");

const loadInlineHelper = require("./load-inline-helper.js");
const browserGlobals = {
  URL,
  atob,
  btoa,
  crypto: crypto.webcrypto,
  TextDecoder,
};
const oauthCrypto = loadInlineHelper("oauth-crypto-helper", browserGlobals);
const { parseEndpoint } = loadInlineHelper("webdav-validation-helper", browserGlobals);
const { extractAuthorizationState, validateOAuthCallback } = loadInlineHelper(
  "oauth-callback-validation-helper",
  browserGlobals,
);
const backendDataRender = loadInlineHelper("backend-data-render-helper");

test("WebDAV accepts HTTPS and rejects plaintext or credential-bearing URLs", () => {
  assert.equal(parseEndpoint("https://cloud.example/dav/").protocol, "https:");
  assert.throws(() => parseEndpoint("http://cloud.example/dav/"), /必须使用 HTTPS/);
  assert.throws(() => parseEndpoint("https://user:pass@cloud.example/dav/"), /必须使用 HTTPS/);
});

test("browser decrypts the encrypted OAuth response", async () => {
  const { publicKey, privateKey } = await oauthCrypto.generateKeyPair();
  const token = JSON.stringify({ access_token: "test-secret", refresh_token: "refresh-secret" });
  const aesKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", aesKey, iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const wrappedKey = crypto.publicEncrypt(
    {
      key: Buffer.from(publicKey, "base64"),
      format: "der",
      type: "spki",
      oaepHash: "sha256",
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
    },
    aesKey,
  );
  const payload = {
    version: 1,
    key: wrappedKey.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64");
  assert.equal(await oauthCrypto.decryptToken(encodedPayload, privateKey), token);
});

test("browser rejects tampered OAuth responses", async () => {
  const { privateKey } = await oauthCrypto.generateKeyPair();
  const encodedPayload = Buffer.from(JSON.stringify({ version: 2 })).toString("base64");
  await assert.rejects(oauthCrypto.decryptToken(encodedPayload, privateKey), /不支持此版本/);
});

test("OAuth callback validation preserves pCloud loopback HTTP callbacks with matching state", () => {
  const expectedState = "state";
  assert.equal(
    validateOAuthCallback("http://127.0.0.1:53682/auth?state=state&code=sample", expectedState),
    "http://127.0.0.1:53682/auth?state=state&code=sample",
  );
  assert.equal(
    validateOAuthCallback("http://localhost:53682/auth?state=state&code=sample", expectedState),
    "http://localhost:53682/auth?state=state&code=sample",
  );
  assert.equal(
    validateOAuthCallback("http://[::1]:53682/auth?state=state&code=sample", expectedState),
    "http://[::1]:53682/auth?state=state&code=sample",
  );
});

test("OAuth callback validation rejects external HTTP and permits external HTTPS", () => {
  assert.throws(
    () => validateOAuthCallback("http://provider.example/callback?state=state&code=sample", "state"),
    /HTTP 回调仅允许/,
  );
  assert.equal(
    validateOAuthCallback("https://provider.example/callback?state=state&code=sample", "state"),
    "https://provider.example/callback?state=state&code=sample",
  );
});

test("OAuth callback validation rejects state from another authorization session", () => {
  assert.throws(
    () => validateOAuthCallback("http://127.0.0.1:53682/auth?state=other&code=sample", "expected"),
    /与当前授权链接不匹配/,
  );
});

test("authorization URL state can be extracted once", () => {
  assert.equal(extractAuthorizationState("https://provider.example/auth?state=expected"), "expected");
  assert.throws(
    () => extractAuthorizationState("https://provider.example/auth?state=one&state=two"),
    /没有有效的 OAuth state/,
  );
});

test("backend task and schedule data is escaped and unsafe action IDs are omitted", () => {
  const taskHtml = backendDataRender.renderTask({
    id: '1);alert("x")//',
    status: 'failed" onclick="alert(1)',
    target_remote: "target",
    sub_path: "",
    url: '<img src=x onerror="alert(1)">',
    progress: "<svg onload=alert(1)>",
    created_at: "<script>alert(1)</script>",
  });
  const scheduleHtml = backendDataRender.renderSchedule({
    id: '1);alert("x")//',
    name: "<img src=x onerror=alert(1)>",
    every_days: '<svg onload="alert(1)">',
    run_time: "<script>alert(1)</script>",
    target_remote: "target",
    source_scope: "selected",
    selected_dirs: ['<img src=x onerror="alert(1)">'],
    selected_files: [],
    last_run_date: "<script>alert(1)</script>",
  });

  assert.doesNotMatch(taskHtml, /<img|<svg|<script|onclick="alert|retryT\(|delT\(/);
  assert.doesNotMatch(scheduleHtml, /<img|<svg|<script|onclick="alert|runS\(|delS\(/);
  assert.match(taskHtml, /&lt;img/);
  assert.match(scheduleHtml, /&lt;img/);
});

test("backend task and schedule actions remain available for numeric IDs", () => {
  const taskHtml = backendDataRender.renderTask({
    id: 12,
    status: "failed",
    target_remote: "target",
    url: "https://example.test/share",
    progress: "Failed",
    created_at: "2026-01-01",
  });
  const scheduleHtml = backendDataRender.renderSchedule({
    id: 34,
    name: "daily",
    every_days: 1,
    run_time: "02:30",
    target_remote: "target",
    source_scope: "all",
    last_run_date: "",
  });

  assert.match(taskHtml, /retryT\(12\)/);
  assert.match(taskHtml, /delT\(12\)/);
  assert.match(scheduleHtml, /runS\(34\)/);
  assert.match(scheduleHtml, /delS\(34\)/);
});

const assert = require("node:assert/strict");
const test = require("node:test");
const loadInlineHelper = require("./load-inline-helper.js");
const authSession = loadInlineHelper("auth-session-helper");

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

test("migrates existing login to session storage and removes persistent token", () => {
  const config = { u: "owner", r: "private-backend", t: "github-pat" };
  const sessionStore = createStorage();
  const persistentStore = createStorage({ ct_cfg: JSON.stringify(config) });

  assert.deepEqual(authSession.load(sessionStore, persistentStore), config);
  assert.equal(sessionStore.getItem("ct_cfg"), JSON.stringify(config));
  assert.equal(persistentStore.getItem("ct_cfg"), null);
});

test("prefers current session config and clears stale persistent config", () => {
  const current = { u: "owner", r: "backend", t: "session-pat" };
  const sessionStore = createStorage({ ct_cfg: JSON.stringify(current) });
  const persistentStore = createStorage({ ct_cfg: JSON.stringify({ t: "stale-pat" }) });

  assert.deepEqual(authSession.load(sessionStore, persistentStore), current);
  assert.equal(persistentStore.getItem("ct_cfg"), null);
});

test("saves and clears authentication only through session storage", () => {
  const sessionStore = createStorage();
  const persistentStore = createStorage({ ct_cfg: JSON.stringify({ t: "old-pat" }) });
  const config = { u: "owner", r: "backend", t: "new-pat" };

  authSession.save(config, sessionStore, persistentStore);
  assert.equal(sessionStore.getItem("ct_cfg"), JSON.stringify(config));
  assert.equal(persistentStore.getItem("ct_cfg"), null);

  authSession.clear(sessionStore, persistentStore);
  assert.equal(sessionStore.getItem("ct_cfg"), null);
});

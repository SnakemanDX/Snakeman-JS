// src/core/dom-ready.js
function onReady(fn) {
  if (typeof document === "undefined") return;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", fn, { once: true });
  } else {
    fn();
  }
}

// src/core/errors.js
var SupaBindError = class extends Error {
  constructor(message, cause) {
    super(message);
    this.name = this.constructor.name;
    if (cause) this.cause = cause;
  }
};
var ConfigError = class extends SupaBindError {
};
var ApiError = class extends SupaBindError {
  /**
   * @param {string} message
   * @param {Object} [meta]
   * @param {number} [meta.status]
   * @param {string} [meta.endpoint]
   * @param {*}      [meta.body]
   */
  constructor(message, meta = {}) {
    super(message);
    this.status = meta.status;
    this.endpoint = meta.endpoint;
    this.body = meta.body;
  }
};
var AuthError = class extends SupaBindError {
};
var ValidationError = class extends SupaBindError {
};

// src/core/config.js
function cfg() {
  return typeof window !== "undefined" && window.__CFG || {};
}
function getSupabaseUrl() {
  const v = cfg().supabaseUrl;
  if (!v) throw new ConfigError("window.__CFG.supabaseUrl is required");
  return v.replace(/\/$/, "");
}
function getSupabaseAnonKey() {
  const v = cfg().supabaseAnonKey;
  if (!v) throw new ConfigError("window.__CFG.supabaseAnonKey is required");
  return v;
}
function getApiBase() {
  const v = cfg().apiBase;
  if (v) return v.replace(/\/$/, "");
  try {
    return `${getSupabaseUrl()}/functions/v1`;
  } catch {
    throw new ConfigError(
      "Either window.__CFG.apiBase or window.__CFG.supabaseUrl must be set"
    );
  }
}
function getDebug() {
  return Boolean(cfg().debug);
}
function checkConfig() {
  const c = cfg();
  const missing = [];
  if (!c.supabaseUrl) missing.push("supabaseUrl");
  if (!c.supabaseAnonKey) missing.push("supabaseAnonKey");
  return { ok: missing.length === 0, missing };
}

// src/core/logger.js
var PREFIX = "[snakeman-ux]";
var logger = {
  debug(...args) {
    if (safeGetDebug()) console.log(PREFIX, ...args);
  },
  info(...args) {
    console.info(PREFIX, ...args);
  },
  warn(...args) {
    console.warn(PREFIX, ...args);
  },
  error(...args) {
    console.error(PREFIX, ...args);
  }
};
function safeGetDebug() {
  try {
    return getDebug();
  } catch {
    return false;
  }
}

// src/core/fetch.js
function buildUrl(endpoint) {
  if (endpoint.startsWith("http://") || endpoint.startsWith("https://")) return endpoint;
  const base = getApiBase();
  const ep = endpoint.startsWith("/") ? endpoint.slice(1) : endpoint;
  return `${base}/${ep}`;
}
async function authHeader() {
  try {
    const supa = typeof window !== "undefined" && window.supa;
    if (!supa || !supa.auth) return {};
    const { data } = await supa.auth.getSession();
    const token = data?.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}
async function handleResponse(response, endpoint) {
  const ct = response.headers.get("content-type") || "";
  const isJson = ct.includes("application/json");
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    let body;
    if (isJson) {
      try {
        body = await response.json();
        message = body?.error?.message || body?.message || message;
      } catch {
      }
    } else {
      try {
        body = await response.text();
      } catch {
      }
    }
    throw new ApiError(message, { status: response.status, endpoint, body });
  }
  if (isJson) return response.json();
  return response.text();
}
async function request(method, endpoint, data, opts = {}) {
  const url = buildUrl(endpoint);
  const isFormData = data instanceof FormData;
  const headers = {
    Accept: "application/json",
    ...await authHeader(),
    ...opts.headers || {}
  };
  if (data != null && !isFormData && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  logger.debug(`${method} ${url}`, data);
  const response = await fetch(url, {
    method,
    headers,
    body: data == null ? null : isFormData ? data : JSON.stringify(data),
    ...stripUnknown(opts)
  });
  return handleResponse(response, endpoint);
}
function stripUnknown(opts) {
  const { headers, ...rest } = opts;
  return rest;
}
var apiGet = (endpoint, opts) => request("GET", endpoint, null, opts);
var apiPost = (endpoint, data, opts) => request("POST", endpoint, data, opts);
var apiPut = (endpoint, data, opts) => request("PUT", endpoint, data, opts);
var apiPatch = (endpoint, data, opts) => request("PATCH", endpoint, data, opts);
var apiDelete = (endpoint, opts) => request("DELETE", endpoint, null, opts);

// src/core/auth.js
async function getAuthState() {
  const supa = getSupaClient();
  if (!supa) {
    return { isSignedIn: false, user: null, roles: [] };
  }
  try {
    const { data, error } = await supa.auth.getUser();
    if (error || !data?.user) {
      return { isSignedIn: false, user: null, roles: [] };
    }
    const user = data.user;
    return {
      isSignedIn: true,
      user,
      roles: extractRoles(user)
    };
  } catch (err) {
    logger.warn("getAuthState failed", err);
    return { isSignedIn: false, user: null, roles: [] };
  }
}
function onAuthChange(fn) {
  const supa = getSupaClient();
  if (!supa) return () => {
  };
  const { data } = supa.auth.onAuthStateChange(async () => {
    fn(await getAuthState());
  });
  return () => data?.subscription?.unsubscribe?.();
}
async function signIn({ email, password }) {
  const supa = getSupaClient(true);
  return supa.auth.signInWithPassword({ email, password });
}
async function signOut() {
  const supa = getSupaClient(true);
  return supa.auth.signOut();
}
function getSupaClient(required = false) {
  const supa = typeof window !== "undefined" && window.supa;
  if (!supa && required) {
    throw new Error("window.supa is not initialized \u2014 set up your Supabase client first");
  }
  return supa || null;
}
function extractRoles(user) {
  const candidates = [
    user?.app_metadata?.roles,
    user?.user_metadata?.roles,
    user?.app_metadata?.role,
    user?.user_metadata?.role,
    user?.role
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) return c.map(String);
    if (typeof c === "string") return [c];
  }
  return [];
}

// src/core/registry.js
var modules = [];
var started = false;
var pendingRerun = null;
var observer = null;
function register(name, init, selectors = []) {
  modules.push({ name, init, selectors });
}
function initAll(root) {
  modules.forEach(({ name, init }) => {
    try {
      init(root);
    } catch (err) {
      logger.warn(`[snakeman-ux] ${name} init failed`, err);
    }
  });
}
function startAutoReinit() {
  if (started) return;
  started = true;
  const allSelectors = modules.flatMap((m) => m.selectors).filter(Boolean).join(",");
  if (!allSelectors) {
    logger.debug("[snakeman-ux] no selectors registered, skipping MutationObserver");
    return;
  }
  const target = document.body || document.documentElement;
  if (!target || typeof MutationObserver === "undefined") return;
  observer = new MutationObserver((mutations) => {
    let shouldRerun = false;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches && node.matches(allSelectors) || node.querySelector && node.querySelector(allSelectors)) {
          shouldRerun = true;
          break;
        }
      }
      if (shouldRerun) break;
    }
    if (!shouldRerun) return;
    clearTimeout(pendingRerun);
    pendingRerun = setTimeout(() => {
      logger.debug("[snakeman-ux] DOM mutation detected \u2014 re-running init");
      initAll();
    }, 150);
  });
  observer.observe(target, { childList: true, subtree: true });
}
function stopAutoReinit() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  started = false;
}
function getRegisteredModules() {
  return modules.map(({ name, selectors }) => ({ name, selectors }));
}

// src/core/attrs.ts
function readAttr(el, suffix, opts = {}) {
  const sdx = el.getAttribute(`data-sdx-${suffix}`);
  if (sdx !== null) return sdx;
  const supa = el.getAttribute(`data-supa-${suffix}`);
  if (supa !== null) return supa;
  if (opts.bare) {
    const bare = el.getAttribute(`data-${suffix}`);
    if (bare !== null) return bare;
  }
  return null;
}
function hasAttr(el, suffix, opts = {}) {
  return readAttr(el, suffix, opts) !== null;
}
function attrSelectors(suffix, opts = {}) {
  const out = [`[data-sdx-${suffix}]`, `[data-supa-${suffix}]`];
  if (opts.bare) out.push(`[data-${suffix}]`);
  return out;
}
function eachNew(root, selector, name, fn) {
  const sentinel = `data-sdx-init-${name}`;
  const guarded = selector.split(",").map((part) => `${part.trim()}:not([${sentinel}])`).join(",");
  (root || document).querySelectorAll(guarded).forEach((el) => {
    const mtek = el.getAttribute("data-mtek-init");
    if (mtek !== null && mtek !== "sdx") return;
    fn(el);
    el.setAttribute(sentinel, "");
  });
}

// src/core/state.ts
var Emitter = class {
  constructor() {
    this.listeners = /* @__PURE__ */ new Map();
  }
  on(event, fn) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, /* @__PURE__ */ new Set());
    }
    const set = this.listeners.get(event);
    set.add(fn);
    return () => set.delete(fn);
  }
  once(event, fn) {
    const off = this.on(event, (val) => {
      off();
      fn(val);
    });
    return off;
  }
  emit(event, value) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(value);
      } catch (err) {
        console.warn(`[snakeman-ux] Event handler error for "${String(event)}":`, err);
      }
    }
  }
  off(event, fn) {
    if (!fn) {
      this.listeners.delete(event);
    } else {
      this.listeners.get(event)?.delete(fn);
    }
  }
  removeAll() {
    this.listeners.clear();
  }
};
var Ref = class {
  constructor(initial) {
    this._subs = /* @__PURE__ */ new Set();
    this._value = initial;
  }
  get value() {
    return this._value;
  }
  set value(newVal) {
    if (this._value === newVal) return;
    this._value = newVal;
    this.notify();
  }
  /** Force notification even without a value change (array/object mutations). */
  notify() {
    for (const sub of this._subs) {
      try {
        sub(this._value);
      } catch (err) {
        console.warn("[snakeman-ux] Ref subscriber error:", err);
      }
    }
  }
  subscribe(fn) {
    this._subs.add(fn);
    return () => this._subs.delete(fn);
  }
  /** Peek at the value without subscribing. */
  peek() {
    return this._value;
  }
};
function ref(initial) {
  return new Ref(initial);
}

// src/core/pipeline.ts
var HOOK_ORDER = ["start", "filter", "sort", "paginate", "render"];
var Pipeline = class {
  constructor() {
    this.hooks = /* @__PURE__ */ new Map();
    this.running = false;
    this.queued = null;
    this.events = new Emitter();
    for (const name of HOOK_ORDER) {
      this.hooks.set(name, { name, callbacks: [], result: [] });
    }
  }
  /**
   * Register a callback for a hook stage.
   * Returns a cleanup function to remove the callback.
   */
  addHook(name, callback) {
    const hook = this.hooks.get(name);
    if (!hook) {
      logger.warn(`Unknown pipeline hook: ${name}`);
      return () => {
      };
    }
    hook.callbacks.push(callback);
    return () => {
      const idx = hook.callbacks.indexOf(callback);
      if (idx >= 0) hook.callbacks.splice(idx, 1);
    };
  }
  /**
   * Get the current result of a hook stage.
   */
  getResult(name) {
    return this.hooks.get(name)?.result ?? [];
  }
  /**
   * Set the initial items (input to the "start" hook).
   */
  setItems(items) {
    const start = this.hooks.get("start");
    start.result = items;
  }
  /**
   * Trigger the pipeline from a given hook.
   * All subsequent hooks in the chain re-run.
   * If the pipeline is already running, the trigger is queued.
   */
  async trigger(from = "start", options = {}) {
    if (this.running) {
      this.queued = { from, options };
      return;
    }
    this.running = true;
    try {
      if (options.resetCurrentPage) {
        this.events.emit("pipeline:reset-page", void 0);
      }
      const startIndex = HOOK_ORDER.indexOf(from);
      if (startIndex === -1) return;
      for (let i = startIndex; i < HOOK_ORDER.length; i++) {
        const hookName = HOOK_ORDER[i];
        const hook = this.hooks.get(hookName);
        let items;
        if (i === 0) {
          items = hook.result;
        } else {
          const prevHook = this.hooks.get(HOOK_ORDER[i - 1]);
          items = prevHook.result;
        }
        for (const cb of hook.callbacks) {
          items = await cb(items);
        }
        hook.result = items;
      }
      const renderResult = this.hooks.get("render").result;
      this.events.emit("pipeline:complete", {
        hook: from,
        items: renderResult
      });
    } finally {
      this.running = false;
    }
    if (this.queued) {
      const { from: queuedFrom, options: queuedOptions } = this.queued;
      this.queued = null;
      await this.trigger(queuedFrom, queuedOptions);
    }
  }
  /**
   * Clean up all hooks
   */
  destroy() {
    for (const hook of this.hooks.values()) {
      hook.callbacks.length = 0;
      hook.result = [];
    }
    this.events.removeAll();
  }
};

// src/core/url-sync.ts
function slugify(text, preserveCase = false) {
  if (!text) return "";
  let result = preserveCase ? text : text.toLowerCase();
  result = result.replace(/\s+/g, "-");
  result = result.replace(/[^\w-]+/g, "");
  result = result.replace(/--+/g, "-");
  result = result.replace(/^-+/, "").replace(/-+$/, "");
  return result;
}
function deslugify(slug, possibleValues = []) {
  if (possibleValues.length > 0) {
    const exact = possibleValues.find(
      (val) => slugify(val).toLowerCase() === slug.toLowerCase()
    );
    if (exact) return exact;
    const partial = possibleValues.find(
      (val) => slugify(val).toLowerCase().includes(slug.toLowerCase()) || slug.toLowerCase().includes(slugify(val).toLowerCase())
    );
    if (partial) return partial;
  }
  return slug.replace(/-/g, " ");
}
function defaultUrlSyncConfig(overrides) {
  return {
    strategy: "hash",
    acceptBoth: true,
    filterSeparator: "_",
    valueSeparator: "+",
    encodeValues: true,
    preserveCase: false,
    prefix: "",
    ...overrides
  };
}
function readHash(config) {
  const hash = window.location.hash.substring(1);
  if (!hash) return null;
  const parts = hash.split("&");
  const result = { filters: {}, search: "", sort: null, page: null };
  let found = false;
  for (const part of parts) {
    const prefixed = config.prefix ? part.startsWith(config.prefix) : true;
    const segment = config.prefix ? part.slice(config.prefix.length) : part;
    if (!prefixed) continue;
    if (segment.startsWith("q-")) {
      let searchValue = segment.substring(2);
      if (searchValue.includes("%20") || searchValue.includes("+")) {
        searchValue = decodeURIComponent(searchValue);
      } else if (searchValue.includes("-")) {
        searchValue = searchValue.replace(/-/g, " ");
      }
      result.search = searchValue;
      found = true;
      continue;
    }
    if (segment.startsWith("sort-")) {
      const rest = segment.substring(5);
      const dashIdx = rest.lastIndexOf("-");
      if (dashIdx > 0) {
        result.sort = {
          field: rest.substring(0, dashIdx),
          direction: rest.substring(dashIdx + 1)
        };
        found = true;
      }
      continue;
    }
    if (segment.startsWith("page-")) {
      const pageNum = parseInt(segment.substring(5), 10);
      if (!isNaN(pageNum)) {
        result.page = pageNum;
        found = true;
      }
      continue;
    }
    if (segment.includes(config.filterSeparator)) {
      const sepIdx = segment.lastIndexOf(config.filterSeparator);
      const category = segment.substring(0, sepIdx);
      const valuesStr = segment.substring(sepIdx + 1);
      if (category && valuesStr) {
        result.filters[category] = valuesStr.split(config.valueSeparator);
        found = true;
      }
    }
  }
  return found ? result : null;
}
function readQuery(config) {
  const params = new URLSearchParams(window.location.search);
  const result = { filters: {}, search: "", sort: null, page: null };
  let found = false;
  const prefix = config.prefix ? `${config.prefix}-` : "filter-";
  params.forEach((value, key) => {
    if (key.startsWith(prefix)) {
      const category = key.substring(prefix.length);
      result.filters[category] = value.split(",");
      found = true;
    }
    if (key === (config.prefix ? `${config.prefix}-search` : "search")) {
      result.search = value;
      found = true;
    }
    if (key === (config.prefix ? `${config.prefix}-sort` : "sort")) {
      const [field, direction] = value.split(".");
      if (field) {
        result.sort = { field, direction: direction || "asc" };
        found = true;
      }
    }
    if (key === (config.prefix ? `${config.prefix}-page` : "page")) {
      const num = parseInt(value, 10);
      if (!isNaN(num)) {
        result.page = num;
        found = true;
      }
    }
  });
  return found ? result : null;
}
function readUrlState(config) {
  const empty = { filters: {}, search: "", sort: null, page: null };
  const preferHash = config.strategy === "hash";
  let result = null;
  if (preferHash) result = readHash(config);
  if (!result && (config.acceptBoth || !preferHash)) result = readQuery(config);
  if (!result && !preferHash) result = readHash(config);
  return result ?? empty;
}
function writeHash(config, params) {
  const currentHash = window.location.hash.substring(1);
  const existingParts = currentHash ? currentHash.split("&") : [];
  const prefix = config.prefix || "";
  const preserved = existingParts.filter((part) => {
    const segment = prefix ? part.startsWith(prefix) ? part.slice(prefix.length) : null : part;
    if (segment === null) return true;
    const isSearch = segment.startsWith("q-");
    const isSort = segment.startsWith("sort-");
    const isPage = segment.startsWith("page-");
    const isFilter = segment.includes(config.filterSeparator);
    return !(isSearch || isSort || isPage || isFilter);
  });
  const newParts = [...preserved];
  for (const [category, values] of Object.entries(params.filters)) {
    if (values.length === 0) continue;
    const catSlug = slugify(category, config.preserveCase);
    const valStr = values.map((v) => config.encodeValues ? slugify(v, config.preserveCase) : v).join(config.valueSeparator);
    newParts.push(`${prefix}${catSlug}${config.filterSeparator}${valStr}`);
  }
  if (params.search) {
    newParts.push(`${prefix}q-${slugify(params.search, config.preserveCase)}`);
  }
  if (params.sort) {
    newParts.push(`${prefix}sort-${params.sort.field}-${params.sort.direction}`);
  }
  if (params.page && params.page > 1) {
    newParts.push(`${prefix}page-${params.page}`);
  }
  const newHash = newParts.join("&");
  const newUrl = `${window.location.pathname}${window.location.search}${newHash ? "#" + newHash : ""}`;
  window.history.replaceState({}, "", newUrl);
}
function writeQuery(config, params) {
  const url = new URL(window.location.href);
  const prefix = config.prefix ? `${config.prefix}-` : "filter-";
  const toDelete = [];
  url.searchParams.forEach((_, key) => {
    if (key.startsWith(prefix) || key === "search" || key === "sort" || key === "page") {
      toDelete.push(key);
    }
  });
  toDelete.forEach((k) => url.searchParams.delete(k));
  for (const [category, values] of Object.entries(params.filters)) {
    if (values.length === 0) continue;
    url.searchParams.set(`${prefix}${category}`, values.join(","));
  }
  if (params.search) {
    url.searchParams.set(config.prefix ? `${config.prefix}-search` : "search", params.search);
  }
  if (params.sort) {
    url.searchParams.set(
      config.prefix ? `${config.prefix}-sort` : "sort",
      `${params.sort.field}.${params.sort.direction}`
    );
  }
  if (params.page && params.page > 1) {
    url.searchParams.set(config.prefix ? `${config.prefix}-page` : "page", String(params.page));
  }
  window.history.replaceState({}, "", url.toString());
}
function writeUrlState(config, params) {
  if (config.strategy === "hash") {
    writeHash(config, params);
  } else {
    writeQuery(config, params);
  }
}

// src/modules/supa-validate.js
var LIVE_DEBOUNCE_MS = 250;
var SELECTORS = ["form[data-sdx-validate]", "form[data-supa-validate]"];
function initValidate(root) {
  eachNew(root, SELECTORS.join(","), "validate", setupForm);
}
function setupForm(form) {
  const live = readAttr(form, "validate") === "live";
  const errorEls = /* @__PURE__ */ new Map();
  form.querySelectorAll("[data-error-for]").forEach((el) => {
    errorEls.set(el.getAttribute("data-error-for"), el);
    if (!el.id) el.id = `err-${el.getAttribute("data-error-for")}-${randId()}`;
    el.hidden = true;
    el.setAttribute("aria-live", "polite");
  });
  form.setAttribute("novalidate", "");
  const fields = validatableFields(form);
  fields.forEach((field) => {
    const customName = field.getAttribute("data-validate-fn");
    if (customName) wireCustomValidator(field, customName);
    field.addEventListener("invalid", (e) => {
      e.preventDefault();
      showError(field, errorEls);
    });
    if (live) {
      field.addEventListener("input", debounce(() => {
        if (field.validity.valid) clearError(field, errorEls);
        else showError(field, errorEls);
      }, LIVE_DEBOUNCE_MS));
    } else {
      field.addEventListener("input", () => {
        if (field.validity.valid) clearError(field, errorEls);
      });
    }
    field.addEventListener("blur", async () => {
      if (customName) await runCustomValidator(field, customName);
      if (field.validity.valid) clearError(field, errorEls);
      else if (live || field.dataset.touched) showError(field, errorEls);
      field.dataset.touched = "1";
    });
  });
  form.addEventListener("submit", async (e) => {
    await Promise.all(
      fields.map((f) => {
        const name = f.getAttribute("data-validate-fn");
        return name ? runCustomValidator(f, name) : null;
      })
    );
    if (!form.checkValidity()) {
      e.preventDefault();
      const firstInvalid = fields.find((f) => !f.validity.valid);
      if (firstInvalid) firstInvalid.focus();
    }
  });
  logger.debug("validate: wired form", form);
}
function validatableFields(form) {
  return Array.from(form.elements).filter(
    (el) => ["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName) && el.willValidate && el.name
  );
}
function showError(field, errorEls) {
  const target = errorEls.get(field.name);
  field.setAttribute("aria-invalid", "true");
  if (!target) return;
  target.textContent = field.validationMessage;
  target.hidden = false;
  field.setAttribute("aria-describedby", target.id);
}
function clearError(field, errorEls) {
  const target = errorEls.get(field.name);
  field.removeAttribute("aria-invalid");
  field.removeAttribute("aria-describedby");
  if (target) {
    target.textContent = "";
    target.hidden = true;
  }
}
function wireCustomValidator(field, name) {
  field.setCustomValidity("");
}
async function runCustomValidator(field, name) {
  const fn = typeof window !== "undefined" && (window.SDX || window.SupaBind)?.validators?.[name];
  if (typeof fn !== "function") {
    logger.warn(`validate: custom validator "${name}" not registered`);
    return;
  }
  try {
    const result = await fn(field.value, field, field.form);
    field.setCustomValidity(result || "");
  } catch (err) {
    field.setCustomValidity("Validation failed. Please try again.");
    logger.warn(`validate: custom validator "${name}" threw`, err);
  }
}
function debounce(fn, ms) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
function randId() {
  return Math.random().toString(36).slice(2, 8);
}
register("validate", initValidate, SELECTORS);

// src/modules/supa-auth.js
var SELECTORS2 = "[data-supa-auth], [data-supa-role]";
var authStateCache = null;
var subscribed = false;
function initAuthGate(root) {
  (root || document).querySelectorAll(`${SELECTORS2}:not([data-supa-init])`).forEach((el) => {
    el.hidden = true;
    el.setAttribute("data-supa-init", "auth");
  });
  if (!subscribed) {
    subscribed = true;
    onAuthChange((state) => {
      authStateCache = state;
      reevaluateAll();
    });
  }
  evaluate(root);
}
async function evaluate(root) {
  try {
    authStateCache = authStateCache || await getAuthState();
  } catch (err) {
    logger.warn("auth: failed to read state", err);
    return;
  }
  (root || document).querySelectorAll(SELECTORS2).forEach((el) => {
    el.hidden = !shouldShow(el, authStateCache);
  });
}
function reevaluateAll() {
  document.querySelectorAll(SELECTORS2).forEach((el) => {
    el.hidden = !shouldShow(el, authStateCache);
  });
}
function shouldShow(el, state) {
  const authReq = el.getAttribute("data-supa-auth");
  const roleReq = el.getAttribute("data-supa-role");
  const mode = el.getAttribute("data-supa-role-mode") || "any";
  if (authReq === "signed-in" && !state.isSignedIn) return false;
  if (authReq === "signed-out" && state.isSignedIn) return false;
  if (roleReq) {
    const required = roleReq.split(",").map((r) => r.trim()).filter(Boolean);
    const userRoles = state.roles || [];
    const hasMatch = mode === "all" ? required.every((r) => userRoles.includes(r)) : required.some((r) => userRoles.includes(r));
    if (!hasMatch) return false;
  }
  return true;
}
register("auth-gate", initAuthGate, [
  "[data-supa-auth]",
  "[data-supa-role]"
]);

// src/modules/supa-time-gate.js
var SELECTORS3 = ["form[data-sdx-time-gate]", "form[data-supa-time-gate]"];
function initTimeGate(root) {
  eachNew(root, SELECTORS3.join(","), "time-gate", setupForm2);
}
function setupForm2(form) {
  const minMs = parseInt(readAttr(form, "time-gate"), 10) || 0;
  const mountedAt = Date.now();
  const honeypot = form.querySelector("[data-honeypot]");
  form.addEventListener("submit", (e) => {
    if (honeypot && honeypot.value.trim() !== "") {
      e.preventDefault();
      e.stopPropagation();
      logger.debug("time-gate: honeypot triggered", form);
      form.dispatchEvent(
        new CustomEvent("supa:gate-blocked", {
          bubbles: true,
          detail: { reason: "honeypot" }
        })
      );
      return;
    }
    if (minMs > 0 && Date.now() - mountedAt < minMs) {
      e.preventDefault();
      e.stopPropagation();
      logger.debug(`time-gate: submission blocked, < ${minMs}ms since mount`, form);
      form.dispatchEvent(
        new CustomEvent("supa:gate-blocked", {
          bubbles: true,
          detail: { reason: "too-fast", elapsedMs: Date.now() - mountedAt }
        })
      );
      return;
    }
  });
}
register("time-gate", initTimeGate, SELECTORS3);

// src/modules/supa-shield.js
var STATE = /* @__PURE__ */ new WeakMap();
var SELECTORS4 = ["form[data-sdx-shield]", "form[data-supa-shield]"];
function initShield(root) {
  eachNew(root, SELECTORS4.join(","), "shield", setupForm3);
}
function setupForm3(form) {
  const cfg2 = readConfig(form);
  const state = {
    cfg: cfg2,
    loadedAt: Date.now(),
    mouse: 0,
    keys: 0,
    touch: 0,
    scrolls: 0,
    typedChars: 0,
    pasteCount: 0,
    focusChanges: 0,
    passed: false,
    token: null,
    jsToken: genToken()
  };
  STATE.set(form, state);
  injectHoneypot(form, cfg2.honeypotName);
  if (cfg2.preflightUrl && cfg2.tokenField) ensureHiddenField(form, cfg2.tokenField);
  attachInteractionTrackers(form, state);
  form.addEventListener("submit", (event) => onSubmit(event, form, state), true);
  logger.debug("shield: wired form", form);
}
async function onSubmit(event, form, state) {
  if (event.defaultPrevented) return;
  if (state.passed) return;
  const reason = clientCheck(form, state);
  if (reason) return blockSubmit(event, form, state, reason);
  if (state.cfg.preflightUrl) {
    event.preventDefault();
    event.stopImmediatePropagation();
    const result = await runPreflight(form, state);
    if (!result.ok) return blockSubmit(event, form, state, result.reason || "preflight_failed");
    if (result.token && state.cfg.tokenField) {
      const tokenField = form.querySelector(`[name="${state.cfg.tokenField}"]`);
      if (tokenField) tokenField.value = result.token;
    }
    state.passed = true;
    state.token = result.token || null;
    form.dispatchEvent(new CustomEvent("supa-shield:passed", {
      bubbles: true,
      detail: { form, signals: snapshotSignals(state), token: state.token }
    }));
    form.requestSubmit();
    return;
  }
  state.passed = true;
  form.dispatchEvent(new CustomEvent("supa-shield:passed", {
    bubbles: true,
    detail: { form, signals: snapshotSignals(state) }
  }));
}
function readConfig(form) {
  return {
    minMs: parseInt(readAttr(form, "shield-min-ms"), 10) || 3e3,
    minInteractions: parseInt(readAttr(form, "shield-min-interactions"), 10) || 2,
    honeypotName: readAttr(form, "shield-honeypot-name") || "website_url",
    preflightUrl: readAttr(form, "shield-preflight") || null,
    tokenField: readAttr(form, "shield-token-field") || "ursa_token",
    failMode: readAttr(form, "shield-fail-mode") || "block"
  };
}
function injectHoneypot(form, name) {
  if (form.querySelector("[data-supa-honeypot]")) return;
  const wrap = document.createElement("label");
  wrap.setAttribute("data-supa-honeypot", "");
  wrap.setAttribute("aria-hidden", "true");
  wrap.style.cssText = "position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden;opacity:0";
  wrap.innerHTML = `<span>${name}</span><input type="text" name="${name}" tabindex="-1" autocomplete="off">`;
  form.appendChild(wrap);
}
function ensureHiddenField(form, name) {
  if (form.querySelector(`[name="${name}"]`)) return;
  const f = document.createElement("input");
  f.type = "hidden";
  f.name = name;
  form.appendChild(f);
}
function attachInteractionTrackers(form, state) {
  const throttledMove = throttle(() => {
    state.mouse++;
  }, 200);
  const throttledScroll = throttle(() => {
    state.scrolls++;
  }, 250);
  form.addEventListener("mousemove", throttledMove, { passive: true });
  form.addEventListener("keydown", () => {
    state.keys++;
  }, { passive: true });
  form.addEventListener("touchstart", () => {
    state.touch++;
  }, { passive: true });
  form.addEventListener("scroll", throttledScroll, { passive: true, capture: true });
  form.addEventListener("input", (e) => {
    if (e.target && e.target.matches("input, textarea")) state.typedChars++;
  }, { passive: true });
  form.addEventListener("paste", () => {
    state.pasteCount++;
  }, { passive: true });
  form.addEventListener("focusin", () => {
    state.focusChanges++;
  }, { passive: true });
}
function clientCheck(form, state) {
  const hp = form.querySelector("[data-supa-honeypot] input");
  if (hp && hp.value && hp.value.trim() !== "") return "honeypot";
  if (Date.now() - state.loadedAt < state.cfg.minMs) return "too_fast";
  const total = state.mouse + state.keys + state.touch;
  if (total < state.cfg.minInteractions) return "no_interactions";
  return null;
}
async function runPreflight(form, state) {
  const payload = {
    js_token: state.jsToken,
    signals: snapshotSignals(state),
    form_data: collectFormSnapshot(form)
  };
  const attr = typeof window !== "undefined" && (window.SDX || window.SupaBind)?.attribution?.get?.();
  if (attr) payload.attribution = attr;
  try {
    const res = await fetch(state.cfg.preflightUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      logger.warn("shield: preflight returned", res.status);
      return { ok: false, reason: `preflight_${res.status}` };
    }
    const body = await res.json();
    if (body && body.ok) return { ok: true, token: body.token };
    return { ok: false, reason: body?.reason || "preflight_rejected" };
  } catch (err) {
    logger.warn("shield: preflight exception", err);
    return { ok: true, token: null, _failOpen: true };
  }
}
function snapshotSignals(state) {
  return {
    elapsed_ms: Date.now() - state.loadedAt,
    mouse: state.mouse,
    keys: state.keys,
    touch: state.touch,
    scrolls: state.scrolls,
    typed_chars: state.typedChars,
    paste_count: state.pasteCount,
    focus_changes: state.focusChanges
  };
}
function collectFormSnapshot(form) {
  const out = {};
  Array.from(form.elements).forEach((el) => {
    if (!el.name || el.disabled) return;
    if (el.hasAttribute("data-supa-honeypot") || el.closest("[data-supa-honeypot]")) return;
    if (el.type === "password") return;
    if (el.tagName === "BUTTON") return;
    out[el.name] = el.value;
  });
  return out;
}
function blockSubmit(event, form, state, reason) {
  event.preventDefault();
  event.stopImmediatePropagation();
  logger.debug(`shield: blocked, reason=${reason}`, form);
  form.dispatchEvent(new CustomEvent("supa:gate-blocked", {
    bubbles: true,
    detail: { reason, form, signals: snapshotSignals(state) }
  }));
  if (state.cfg.failMode === "fake-success") {
    const wrap = form.closest(".w-form") || form.parentElement;
    if (wrap) {
      const done = wrap.querySelector(".w-form-done");
      const fail2 = wrap.querySelector(".w-form-fail");
      form.style.display = "none";
      if (done) done.style.display = "block";
      if (fail2) fail2.style.display = "none";
    }
  }
}
function genToken() {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  const raw = ts + rand;
  let h = 0;
  for (let i = 0; i < raw.length; i++) h = (h << 5) - h + raw.charCodeAt(i) | 0;
  return ts + "-" + Math.abs(h).toString(36);
}
function throttle(fn, ms) {
  let last = 0;
  return (...args) => {
    const now = Date.now();
    if (now - last >= ms) {
      last = now;
      fn(...args);
    }
  };
}
register("shield", initShield, SELECTORS4);

// src/modules/sdx-attribution.ts
var COOKIE_NAME = "_sdx_attr";
var FIRST_TOUCH_NAME = "_sdx_attr_ft";
var COOKIE_DAYS = 90;
var LEGACY_LAST = ["_sdxattr", "_supa_attr"];
var LEGACY_FIRST = ["_sdxattr_ft", "_supa_attr_ft"];
var UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
var CLICK_IDS = ["gclid", "fbclid", "msclkid", "ttclid", "li_fat_id"];
var DEFAULT_FORM_SELECTORS = [
  'form[id^="wf-form-"]',
  ".w-form form",
  "form[data-name]"
];
function attributionCfg() {
  const cfg2 = typeof window !== "undefined" && window.__CFG?.attribution || {};
  return {
    injectForms: cfg2.injectForms !== false,
    // default: true
    formSelectors: Array.isArray(cfg2.formSelectors) && cfg2.formSelectors.length ? cfg2.formSelectors : DEFAULT_FORM_SELECTORS
  };
}
var captured = false;
function initAttribution(root) {
  if (!captured) {
    captured = true;
    migrateLegacyStores();
    capture();
  }
  injectForms(root);
}
function capture() {
  const params = readUrlParams();
  const hasNewSignals = UTM_KEYS.some((k) => params[k]) || CLICK_IDS.some((k) => params[k]);
  if (hasNewSignals) {
    const next = {
      ...pick(params, UTM_KEYS),
      ...pick(params, CLICK_IDS),
      last_touch_at: (/* @__PURE__ */ new Date()).toISOString(),
      last_touch_url: window.location.href
    };
    writeStore(COOKIE_NAME, next);
    logger.debug("attribution: last-touch updated", next);
  }
  if (!readStore(FIRST_TOUCH_NAME)) {
    const ft = {
      first_landing_url: window.location.href,
      first_landing_at: (/* @__PURE__ */ new Date()).toISOString(),
      first_referrer: document.referrer || null
    };
    UTM_KEYS.forEach((k) => {
      if (params[k]) ft[`first_${k}`] = params[k];
    });
    CLICK_IDS.forEach((k) => {
      if (params[k]) ft[`first_${k}`] = params[k];
    });
    writeStore(FIRST_TOUCH_NAME, ft);
    logger.debug("attribution: first-touch captured", ft);
  }
}
function migrateLegacyStores() {
  if (!readStore(COOKIE_NAME)) {
    for (const legacy of LEGACY_LAST) {
      const old = readStore(legacy);
      if (old) {
        const flat = { ...old.utm_data || {}, ...old };
        delete flat.utm_data;
        writeStore(COOKIE_NAME, flat);
        logger.debug(`attribution: migrated last-touch from ${legacy}`);
        break;
      }
    }
  }
  if (!readStore(FIRST_TOUCH_NAME)) {
    for (const legacy of LEGACY_FIRST) {
      const old = readStore(legacy);
      if (old) {
        writeStore(FIRST_TOUCH_NAME, old);
        logger.debug(`attribution: migrated first-touch from ${legacy}`);
        break;
      }
    }
  }
}
function get() {
  const lastTouch = readStore(COOKIE_NAME) || {};
  const firstTouch = readStore(FIRST_TOUCH_NAME) || {};
  const fromUrl = readUrlParams();
  const merged = {
    ...firstTouch,
    ...lastTouch,
    ...pick(fromUrl, UTM_KEYS),
    ...pick(fromUrl, CLICK_IDS),
    source_url: window.location.href,
    referrer: document.referrer || null
  };
  const utm = pick(merged, UTM_KEYS);
  if (Object.keys(utm).length) merged.utm_data = utm;
  return merged;
}
function refresh() {
  capture();
}
function clear() {
  [COOKIE_NAME, FIRST_TOUCH_NAME, ...LEGACY_LAST, ...LEGACY_FIRST].forEach((name) => {
    deleteCookie(name);
    try {
      sessionStorage.removeItem(name);
    } catch (_) {
    }
  });
  logger.debug("attribution: cleared");
}
function debug() {
  console.group("[sdx-attribution] current state");
  console.log("URL params:", readUrlParams());
  console.log("last-touch store:", readStore(COOKIE_NAME));
  console.log("first-touch store:", readStore(FIRST_TOUCH_NAME));
  console.log("get() returns:", get());
  console.groupEnd();
}
function injectHiddenField(form, name, value) {
  if (value === null || value === void 0 || value === "") return;
  if (form.querySelector(`input[name="${name}"]`)) return;
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = name;
  input.value = String(value);
  input.setAttribute("data-attr-injected", "1");
  form.appendChild(input);
}
function armForm(form) {
  const attr = get();
  UTM_KEYS.forEach((k) => injectHiddenField(form, k, attr[k]));
  CLICK_IDS.forEach((k) => injectHiddenField(form, k, attr[k]));
  injectHiddenField(form, "first_landing_url", attr.first_landing_url);
  injectHiddenField(form, "first_landing_at", attr.first_landing_at);
  injectHiddenField(form, "source_url", window.location.href);
}
function injectForms(root) {
  const cfg2 = attributionCfg();
  if (!cfg2.injectForms) return;
  const scope = root || document;
  const seen = /* @__PURE__ */ new Set();
  let count = 0;
  for (const selector of cfg2.formSelectors) {
    scope.querySelectorAll(selector).forEach((form) => {
      if (seen.has(form)) return;
      seen.add(form);
      armForm(form);
      count++;
    });
  }
  if (count) logger.debug(`attribution: armed ${count} form(s)`);
}
function setCookie(name, value, days) {
  try {
    const expires = new Date(Date.now() + days * 864e5).toUTCString();
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax${secure}`;
  } catch (_) {
  }
}
function getCookie(name) {
  try {
    const m = document.cookie.match(new RegExp("(^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[2]) : null;
  } catch (_) {
    return null;
  }
}
function deleteCookie(name) {
  try {
    document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  } catch (_) {
  }
}
function readStore(name) {
  if (!name) return null;
  const raw = getCookie(name);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch (_) {
    }
  }
  try {
    const s = sessionStorage.getItem(name);
    if (s) return JSON.parse(s);
  } catch (_) {
  }
  return null;
}
function writeStore(name, value) {
  const json = JSON.stringify(value);
  setCookie(name, json, COOKIE_DAYS);
  try {
    sessionStorage.setItem(name, json);
  } catch (_) {
  }
}
function readUrlParams() {
  const out = {};
  try {
    const sp = new URL(window.location.href).searchParams;
    [...UTM_KEYS, ...CLICK_IDS].forEach((k) => {
      const v = sp.get(k);
      if (v) out[k] = v;
    });
  } catch (_) {
  }
  return out;
}
function pick(src, keys) {
  const out = {};
  keys.forEach((k) => {
    if (src[k] !== void 0 && src[k] !== null && src[k] !== "") out[k] = src[k];
  });
  return out;
}
if (typeof window !== "undefined") {
  window.SDX = window.SDX || {};
  window.SDX.attribution = { get, refresh, clear, debug, injectForms: () => injectForms() };
}
register("attribution", initAttribution, DEFAULT_FORM_SELECTORS);

// src/utils/debounce.js
function debounce2(fn, ms) {
  let t = null;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => {
    clearTimeout(t);
    t = null;
  };
  return wrapped;
}
function throttle2(fn, ms) {
  let last = 0;
  let pending = null;
  let lastArgs = null;
  const wrapped = (...args) => {
    const now = Date.now();
    const remaining = ms - (now - last);
    lastArgs = args;
    if (remaining <= 0) {
      last = now;
      fn(...args);
    } else if (!pending) {
      pending = setTimeout(() => {
        last = Date.now();
        pending = null;
        fn(...lastArgs);
      }, remaining);
    }
  };
  wrapped.cancel = () => {
    clearTimeout(pending);
    pending = null;
  };
  return wrapped;
}

// src/list/data-source.ts
function unwrapRows(data) {
  if (Array.isArray(data)) return data;
  return data?.rows || data?.data || data?.items || data?.downloads || [];
}
function buildEdgeUrl(config) {
  const explicitUrl = config.url;
  if (explicitUrl) {
    if (explicitUrl.startsWith("http://") || explicitUrl.startsWith("https://")) {
      return { baseUrl: explicitUrl, isProxy: explicitUrl.includes("/cms-list") };
    }
    const base = getApiBase().replace(/\/functions\/v1\/?$/, "");
    const baseUrl = `${base}${explicitUrl.startsWith("/") ? "" : "/"}${explicitUrl}`;
    return { baseUrl, isProxy: baseUrl.includes("/cms-list") };
  }
  if (config.endpoint) {
    return { baseUrl: `${getApiBase()}/${config.endpoint}`, isProxy: false };
  }
  return { baseUrl: `${getApiBase()}/cms-list`, isProxy: true };
}
function whereFromFilters(params) {
  if (!params.filters || params.filters.groups.length === 0) return null;
  const parts = [];
  for (const group of params.filters.groups) {
    for (const condition of group.conditions) {
      if (!condition.value || Array.isArray(condition.value) && !condition.value.length) continue;
      const values = Array.isArray(condition.value) ? condition.value.join(",") : condition.value;
      parts.push(`${condition.fieldKey}:${values}`);
    }
  }
  return parts.length ? parts.join(",") : null;
}
function createEdgeSource(config) {
  async function fetchWithParams(params) {
    const { baseUrl, isProxy } = buildEdgeUrl(config);
    const method = (config.method || "GET").toUpperCase();
    const filterWhere = whereFromFilters(params);
    const where = [params.where, filterWhere].filter(Boolean).join(",") || void 0;
    const order = params.sort ? `${params.sort.field}.${params.sort.direction}` : config.order;
    let data;
    if (method === "POST") {
      const body = {};
      if (isProxy && config.endpoint) body.endpoint = config.endpoint;
      if (params.limit > 0) body.limit = params.limit;
      if (params.offset > 0) body.offset = params.offset;
      if (where) body.where = where;
      if (order) body.order = order;
      data = await apiPost(baseUrl, body);
    } else {
      const urlParams = new URLSearchParams();
      if (isProxy && config.endpoint) urlParams.set("endpoint", config.endpoint);
      if (params.limit > 0) urlParams.set("limit", String(params.limit));
      if (params.offset > 0) urlParams.set("offset", String(params.offset));
      if (where) urlParams.set("where", where);
      if (order) urlParams.set("order", order);
      const qs = urlParams.toString();
      data = await apiGet(qs ? `${baseUrl}?${qs}` : baseUrl);
    }
    const rows = unwrapRows(data);
    const total = data?.total || data?.count || rows.length;
    const tableTotal = data?.table_total ?? data?.total_count ?? void 0;
    return { rows, total, tableTotal };
  }
  return {
    mode: config.mode,
    async fetchAll() {
      return fetchWithParams({
        offset: 0,
        limit: config.limit > 0 ? config.limit : 1e4,
        where: config.where
      });
    },
    async fetchPage(params) {
      return fetchWithParams({ ...params, where: params.where ?? config.where });
    }
  };
}
function createSupabaseSource(config) {
  async function fetchWithParams(params) {
    const supa = window.supa;
    if (!supa) throw new ConfigError("window.supa is not initialized (supabase-table source)");
    if (!config.table) throw new ConfigError("data-supa-table is required for the supabase-table source");
    let query = supa.from(config.table).select(config.select || "*", { count: "exact" });
    const whereParts = (params.where || config.where || "").split(",").filter(Boolean);
    for (const pair of whereParts) {
      const [col, rawVal] = pair.split(":").map((s) => s.trim());
      if (col && rawVal) query = query.eq(col, rawVal);
    }
    if (params.filters) {
      for (const group of params.filters.groups) {
        for (const condition of group.conditions) {
          if (!condition.value || Array.isArray(condition.value) && !condition.value.length) continue;
          const values = Array.isArray(condition.value) ? condition.value : [condition.value];
          query = values.length === 1 ? query.eq(condition.fieldKey, values[0]) : query.in(condition.fieldKey, values);
        }
      }
    }
    if (params.sort) {
      query = query.order(params.sort.field, { ascending: params.sort.direction !== "desc" });
    } else if (config.order) {
      const [col, dir] = config.order.split(".");
      if (col) query = query.order(col, { ascending: (dir || "asc") !== "desc" });
    }
    if (params.offset > 0) {
      query = query.range(params.offset, params.offset + (params.limit > 0 ? params.limit : 1e3) - 1);
    } else if (params.limit > 0) {
      query = query.limit(params.limit);
    }
    const { data: rows, error, count } = await query;
    if (error) throw new Error(`supabase query error: ${error.message}`);
    return { rows: rows || [], total: count || (rows || []).length };
  }
  return {
    mode: config.mode,
    async fetchAll() {
      return fetchWithParams({ offset: 0, limit: config.limit > 0 ? config.limit : 0 });
    },
    async fetchPage(params) {
      return fetchWithParams(params);
    }
  };
}
function createWebflowSource(config) {
  async function fetchItems(offset, limit) {
    if (!config.collection) throw new ConfigError("data-supa-collection is required for the webflow source");
    const proxy = config.webflowProxy || typeof window !== "undefined" && window.__CFG?.webflowProxyEndpoint || "webflow/cms";
    const params = new URLSearchParams({
      collectionId: config.collection,
      limit: String(limit > 0 ? limit : 100),
      offset: String(offset)
    });
    if (config.webflowLive === false) params.set("staged", "true");
    const data = await apiGet(`${proxy}?${params.toString()}`);
    const items = data?.items || data?.rows || data?.data || [];
    const rows = items.map((item) => ({
      id: item.id,
      isDraft: item.isDraft,
      isArchived: item.isArchived,
      createdOn: item.createdOn,
      lastUpdated: item.lastUpdated,
      ...item.fieldData || {}
    }));
    const total = data?.pagination?.total ?? rows.length;
    return { rows, total };
  }
  return {
    mode: config.mode,
    async fetchAll() {
      return fetchItems(config.offset, config.limit);
    },
    async fetchPage(params) {
      return fetchItems(params.offset, params.limit);
    }
  };
}
function createJsonSource(config) {
  async function fetchJson() {
    if (!config.url) throw new ConfigError("data-sdx-url (or data-supa-url) is required for the json source");
    const res = await fetch(config.url);
    if (!res.ok) throw new Error(`json fetch failed: ${res.status} ${res.statusText}`);
    const rows = unwrapRows(await res.json());
    return { rows, total: rows.length };
  }
  return {
    mode: "client",
    // static file — always filter/sort in browser
    fetchAll: fetchJson,
    fetchPage: fetchJson
  };
}
function createDomSource() {
  return {
    mode: "client",
    // Items are already in the DOM — the orchestrator collects them directly.
    async fetchAll() {
      return { rows: [], total: 0 };
    },
    async fetchPage() {
      return { rows: [], total: 0 };
    }
  };
}
function createDataSource(config) {
  switch (config.source) {
    case "dom":
      return createDomSource();
    case "json":
      return createJsonSource(config);
    case "webflow":
      return createWebflowSource(config);
    case "supabase-table":
      return createSupabaseSource(config);
    case "edge":
      return createEdgeSource(config);
    default:
      return createDomSource();
  }
}

// src/utils/format.js
function formatValue(value, format) {
  if (value == null || value === "") return "";
  const [type, ...rest] = format.split(":");
  const options = rest.join(":");
  switch (type) {
    case "date":
      return formatDate(value, options || "short");
    case "currency":
      return formatCurrency(value, options || "USD");
    case "number":
      return formatNumber(value, options);
    default:
      return String(value);
  }
}
var DATE_PRESETS = {
  short: (d) => d.toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "numeric" }),
  long: (d) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
  "time-only": (d) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
  datetime: (d) => d.toLocaleString("en-US", { month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }),
  "mm.dd.yy": (d) => `${pad(d.getMonth() + 1)}.${pad(d.getDate())}.${String(d.getFullYear()).slice(-2)}`,
  "mm/dd/yyyy": (d) => `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`,
  "mm-dd-yyyy": (d) => `${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${d.getFullYear()}`,
  "yyyy-mm-dd": (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
};
function formatDate(value, format = "short") {
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  const fn = DATE_PRESETS[format] || DATE_PRESETS.short;
  return fn(d);
}
function formatCurrency(value, currency = "USD") {
  const n = parseFloat(value);
  if (isNaN(n)) return String(value);
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
}
function formatNumber(value, options = "") {
  const n = parseFloat(value);
  if (isNaN(n)) return String(value);
  const decimals = parseInt(options, 10) || 0;
  return n.toFixed(decimals);
}
function pad(n) {
  return String(n).padStart(2, "0");
}

// src/list/template-binding.ts
function resolveValue(row, field) {
  if (field.includes(".")) {
    let current = row;
    for (const part of field.split(".")) {
      if (current == null) return null;
      current = current[part];
    }
    return current;
  }
  return row[field];
}
function findTemplate(listEl) {
  return listEl.querySelector("[data-supa-template], [data-sdx-template]");
}
function getAppendTarget(listEl, template) {
  const parent = template.parentElement;
  return parent && listEl.contains(parent) ? parent : listEl;
}
function bindRow(template, row) {
  const clone = template.cloneNode(true);
  clone.removeAttribute("data-supa-template");
  clone.removeAttribute("data-sdx-template");
  clone.hidden = false;
  clone.style.removeProperty("display");
  if (!clone.style.length) clone.removeAttribute("style");
  clone.removeAttribute("aria-hidden");
  const selfAnd = (selector) => {
    const list2 = Array.from(clone.querySelectorAll(selector));
    if (clone.matches(selector)) list2.unshift(clone);
    return list2;
  };
  selfAnd("[data-supa-text]").forEach((el) => {
    const field = el.getAttribute("data-supa-text");
    if (!field) return;
    const value = resolveValue(row, field);
    if (value == null) return;
    const fmtFn = el.getAttribute("data-supa-format-fn");
    const fmt = el.getAttribute("data-supa-format");
    if (fmtFn) {
      const fn = typeof window !== "undefined" && (window.SDX || window.SupaBind)?.formatters?.[fmtFn];
      el.textContent = typeof fn === "function" ? String(fn(value, row)) : String(value);
    } else if (fmt) {
      el.textContent = formatValue(value, fmt);
    } else {
      el.textContent = String(value);
    }
  });
  selfAnd("[data-supa-attr]").forEach((el) => {
    const mapping = el.getAttribute("data-supa-attr");
    if (!mapping) return;
    for (const pair of mapping.split(",")) {
      const [attr, field] = pair.split(":").map((s) => s.trim());
      if (!attr || !field) continue;
      let value = resolveValue(row, field);
      if (value == null) continue;
      if (typeof value === "object" && value.url) {
        value = value.url;
      }
      el.setAttribute(attr, String(value));
    }
  });
  selfAnd("[data-supa-class]").forEach((el) => {
    const mapping = el.getAttribute("data-supa-class");
    if (!mapping) return;
    for (const pair of mapping.split(",")) {
      const [cls, rawField] = pair.split(":").map((s) => s.trim());
      if (!cls || !rawField) continue;
      const invert = rawField.startsWith("!");
      const field = invert ? rawField.slice(1) : rawField;
      const truthy = !!resolveValue(row, field);
      el.classList.toggle(cls, invert ? !truthy : truthy);
    }
  });
  if (row.id != null) clone.setAttribute("data-supa-row-id", String(row.id));
  return clone;
}
function renderRows(listEl, rows, replace = false) {
  const template = findTemplate(listEl);
  if (!template) return;
  const appendTarget = getAppendTarget(listEl, template);
  template.hidden = true;
  if (replace) {
    Array.from(appendTarget.children).forEach((child) => {
      if (child !== template && !child.hasAttribute("data-supa-template") && !child.hasAttribute("data-sdx-template")) {
        child.remove();
      }
    });
  }
  for (const row of rows) {
    appendTarget.appendChild(bindRow(template, row));
  }
}
function extractListItem(element, rawData) {
  const fields = {};
  element.querySelectorAll("[data-filter-category]").forEach((fieldEl) => {
    const category = fieldEl.getAttribute("data-filter-category");
    if (!category) return;
    const value = fieldEl.getAttribute("data-filter-value") || fieldEl.textContent?.trim() || "";
    fields[category] = { value, type: inferFieldType(value) };
  });
  element.querySelectorAll("[data-supa-text]").forEach((fieldEl) => {
    const fieldName = fieldEl.getAttribute("data-supa-text");
    if (!fieldName || fields[fieldName]) return;
    const value = fieldEl.textContent?.trim() || "";
    fields[fieldName] = { value, type: inferFieldType(value) };
  });
  return {
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `item-${Math.random().toString(36).slice(2)}`,
    element,
    fields,
    rawData
  };
}
function inferFieldType(value) {
  if (!value) return "text";
  if (!isNaN(Number(value))) return "number";
  const date = new Date(value);
  if (!isNaN(date.getTime()) && value.length > 4) return "date";
  return "text";
}

// src/list/filter/engine.ts
function filterItems(items, state) {
  const validGroups = state.groups.map((g) => ({
    ...g,
    conditions: g.conditions.filter((c) => isValidCondition(c))
  })).filter((g) => g.conditions.length > 0);
  if (validGroups.length === 0) return items;
  return items.filter((item) => matchesGroups(item, validGroups, state.groupsMatch));
}
function isValidCondition(c) {
  if (!c.fieldKey || !c.op) return false;
  if (c.op === "empty" || c.op === "not-empty") return true;
  if (Array.isArray(c.value)) return c.value.length > 0;
  return c.value !== "";
}
function matchesGroups(item, groups, groupsMatch) {
  if (groupsMatch === "or") {
    return groups.some((g) => matchesGroup(item, g));
  }
  return groups.every((g) => matchesGroup(item, g));
}
function matchesGroup(item, group) {
  if (group.conditionsMatch === "or") {
    return group.conditions.some((c) => matchesCondition(item, c));
  }
  return group.conditions.every((c) => matchesCondition(item, c));
}
function matchesCondition(item, condition) {
  const fieldKeys = resolveFieldKeys(item, condition.fieldKey);
  if (fieldKeys.length === 0) {
    return condition.op === "empty" || condition.op === "not-empty" ? condition.op === "empty" : false;
  }
  const fieldValues = fieldKeys.map((key) => item.fields[key]?.value ?? "").filter((v) => v !== "" || condition.op === "empty" || condition.op === "not-empty");
  const filterValues = Array.isArray(condition.value) ? condition.value : [condition.value];
  if (condition.op === "empty") {
    return fieldValues.every((v) => v === "");
  }
  if (condition.op === "not-empty") {
    return fieldValues.some((v) => v !== "");
  }
  const fieldMatchFn = condition.fieldMatch === "and" ? "every" : "some";
  const filterMatchFn = condition.filterMatch === "and" ? "every" : "some";
  return filterValues[filterMatchFn](
    (filterVal) => fieldValues[fieldMatchFn](
      (fieldVal) => compare(fieldVal, filterVal, condition.op)
    )
  );
}
function resolveFieldKeys(item, fieldKey) {
  if (fieldKey === "*") return Object.keys(item.fields);
  if (fieldKey.includes(",")) {
    return fieldKey.split(",").map((k) => k.trim()).filter((k) => k in item.fields);
  }
  return fieldKey in item.fields ? [fieldKey] : [];
}
function compare(fieldValue2, filterValue, op) {
  const fv = fieldValue2.toLowerCase();
  const cv = filterValue.toLowerCase();
  switch (op) {
    case "equal":
      return fv === cv;
    case "not-equal":
      return fv !== cv;
    case "contain":
      return fv.includes(cv);
    case "not-contain":
      return !fv.includes(cv);
    case "start":
      return fv.startsWith(cv);
    case "end":
      return fv.endsWith(cv);
    case "greater":
      return numericCompare(fieldValue2, filterValue) > 0;
    case "less":
      return numericCompare(fieldValue2, filterValue) < 0;
    case "greater-equal":
      return numericCompare(fieldValue2, filterValue) >= 0;
    case "less-equal":
      return numericCompare(fieldValue2, filterValue) <= 0;
    default:
      return fv === cv;
  }
}
function numericCompare(a, b) {
  const numA = parseFloat(a);
  const numB = parseFloat(b);
  if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
  const dateA = new Date(a).getTime();
  const dateB = new Date(b).getTime();
  if (!isNaN(dateA) && !isNaN(dateB)) return dateA - dateB;
  return a.localeCompare(b);
}
function searchItems(items, searchTerm) {
  if (!searchTerm) return items;
  const term = searchTerm.toLowerCase();
  return items.filter((item) => {
    for (const field of Object.values(item.fields)) {
      if (field.value.toLowerCase().includes(term)) return true;
    }
    return item.element.textContent?.toLowerCase().includes(term) ?? false;
  });
}

// src/list/filter/elements.ts
var SEL = {
  filterItem: "[data-filter-item]",
  filterButton: "[data-filter-button]",
  filterCheckbox: "[data-filter-checkbox]",
  filterLabel: "[data-filter-label]",
  filterParent: "[data-filter-option]",
  filterGroup: "[data-filter-group]",
  filterSelect: "select[data-filter-select]",
  selectAll: "[data-select-all]",
  clearAll: "[data-clear-all]",
  clearCategory: "[data-clear-category]",
  searchInput: "[data-search-input]",
  searchButton: "[data-search-button]",
  searchClear: "[data-search-clear]",
  searchWrapper: "[data-search-wrapper]",
  noResults: "[data-no-results]",
  totalResults: "[data-total-results]",
  visibleResults: "[data-visible-results]",
  tagTemplate: "[data-tag-template]",
  tagContainer: "[data-tag-container]",
  tagText: "[data-tag-text]",
  tagRemove: "[data-tag-remove]",
  scrollAnchor: "[data-scroll-anchor]",
  suggestionsWrapper: "[data-suggestions-wrapper]",
  suggestionItem: "[data-suggestion-item]"
};
var ATTR = {
  filterValue: "data-filter-value",
  filterCategory: "data-filter-category"
};
var FilterElements = class {
  constructor(root) {
    this.events = new Emitter();
    this.groups = /* @__PURE__ */ new Map();
    this.cleanupFns = [];
    // Tag state
    this.tagTemplate = null;
    this.tagContainer = null;
    this.tagElements = /* @__PURE__ */ new Map();
    // Suggestions state
    this.suggestionsWrapper = null;
    this.suggestionsVisible = false;
    this.recentSearches = [];
    this.itemsRef = [];
    // reference to current items for suggestions
    this.suggestionsConfig = {
      maxSuggestions: 5,
      maxRecentSearches: 5,
      minCharsForSuggestions: 2,
      localStorageKey: "recentSearches",
      primaryDisplayCategory: "title",
      showCategoryType: true,
      categoryLabels: {}
    };
    this.root = root || document;
    this.searchInput = this.q(SEL.searchInput);
    this.tagTemplate = this.q(SEL.tagTemplate);
    this.tagContainer = this.q(SEL.tagContainer);
    this.suggestionsWrapper = this.q(SEL.suggestionsWrapper);
  }
  /** Scoped querySelector helper */
  q(selector) {
    return this.root.querySelector(selector);
  }
  /** Scoped querySelectorAll helper */
  qa(selector) {
    return Array.from(this.root.querySelectorAll(selector));
  }
  /**
   * Initialize all filter elements from the DOM.
   * Returns the initial FilterState based on pre-selected values.
   */
  init() {
    this.initCheckboxes();
    this.initButtons();
    this.initSelects();
    this.initSelectAlls();
    this.initClearButtons();
    this.initSearch();
    this.initSuggestions();
    if (this.tagTemplate) {
      this.tagTemplate.style.display = "none";
    }
    return this.buildFilterState();
  }
  /** Update the items reference (for suggestions) */
  setItems(items) {
    this.itemsRef = items;
  }
  /** Configure suggestions (called from list orchestrator if needed) */
  configureSuggestions(config) {
    Object.assign(this.suggestionsConfig, config);
  }
  /** Get current search term */
  getSearchTerm() {
    return this.searchInput?.value.trim() || "";
  }
  /** Set search term programmatically */
  setSearchTerm(value) {
    if (this.searchInput) {
      this.searchInput.value = value;
      this.updateSearchWrapper();
    }
  }
  /** Clear all filters and search */
  clearAll() {
    this.groups.forEach((group) => {
      group.activeValues.clear();
      group.elements.forEach((el) => this.deactivateElement(el));
      if (group.selectAll) {
        group.selectAll.checked = false;
        group.selectAll.indeterminate = false;
      }
      this.updateGroupState(group.category);
    });
    this.qa(SEL.filterSelect).forEach((select) => {
      if (select.options[0]) select.value = select.options[0].value;
    });
    if (this.searchInput) {
      this.searchInput.value = "";
      this.updateSearchWrapper();
    }
    this.clearAllTags();
    this.events.emit("clear:all", void 0);
    this.events.emit("filter:change", this.buildFilterState());
    this.events.emit("search:change", "");
  }
  /** Clear filters for a specific category */
  clearCategory(category) {
    const group = this.groups.get(category);
    if (!group) return;
    group.activeValues.clear();
    group.elements.forEach((el) => this.deactivateElement(el));
    if (group.selectAll) {
      group.selectAll.checked = false;
      group.selectAll.indeterminate = false;
    }
    this.updateGroupState(category);
    this.clearCategoryTags(category);
    this.events.emit("clear:category", category);
    this.events.emit("filter:change", this.buildFilterState());
  }
  /** Programmatically activate a filter value */
  activateFilter(category, value) {
    const group = this.getGroup(category);
    let canonical = value;
    for (const el of group.elements) {
      const elValue = this.getElementValue(el);
      if (elValue.toLowerCase() === value.toLowerCase()) {
        canonical = elValue;
        this.activateElement(el);
        break;
      }
    }
    group.activeValues.add(canonical);
    this.createTag(canonical, category);
    this.updateGroupState(category);
  }
  /** Build FilterState from current DOM state */
  buildFilterState() {
    const groups = [];
    this.groups.forEach((groupInfo, category) => {
      if (groupInfo.activeValues.size === 0) return;
      const conditions = [{
        id: category,
        fieldKey: category,
        op: "equal",
        value: Array.from(groupInfo.activeValues),
        filterMatch: "or",
        fieldMatch: "or",
        interacted: true
      }];
      groups.push({
        id: category,
        conditionsMatch: "and",
        conditions
      });
    });
    return { groupsMatch: "and", groups };
  }
  /** Update display elements (counts, no-results) */
  updateDisplay(visibleCount, totalCount) {
    this.qa(SEL.totalResults).forEach((el) => {
      el.textContent = String(totalCount);
    });
    this.qa(SEL.visibleResults).forEach((el) => {
      el.textContent = String(visibleCount);
    });
    const noResults = this.q(SEL.noResults);
    if (noResults) {
      noResults.style.display = totalCount > 0 && visibleCount === 0 ? "block" : "none";
    }
    const hasActive = Array.from(this.groups.values()).some((g) => g.activeValues.size > 0);
    const hasSearch = !!this.searchInput?.value;
    this.qa(SEL.clearAll).forEach((btn) => {
      btn.style.display = hasActive || hasSearch ? "" : "none";
    });
  }
  /** All known filter categories (from registered UI elements). */
  getCategories() {
    return Array.from(this.groups.keys());
  }
  /**
   * Facet counts (SCOPE.md Lane D): render per-option match counts and flag
   * zero-result options. `counts` maps category → (lowercased value → count),
   * computed by the orchestrator against every OTHER category's filters.
   *
   * Markup hooks:
   *   <span data-filter-count></span>   inside an option — receives the number
   *   .is-zero-results                  toggled on the option wrapper
   *   data-filter-zero="disable|hide"   on any ancestor — opt-in behavior for
   *                                     zero-count options (active ones exempt)
   */
  updateFacetCounts(counts) {
    this.groups.forEach((group, category) => {
      const perValue = counts.get(category);
      group.elements.forEach((el) => {
        const value = this.getElementValue(el);
        const count = perValue?.get(value.toLowerCase()) ?? 0;
        const wrap = el.closest(SEL.filterParent) || el;
        const countEl = wrap.querySelector("[data-filter-count]");
        if (countEl) countEl.textContent = String(count);
        wrap.classList.toggle("is-zero-results", count === 0);
        const zeroMode = wrap.closest("[data-filter-zero]")?.getAttribute("data-filter-zero");
        if (!zeroMode) return;
        const isActive = group.activeValues.has(value);
        const zero = count === 0 && !isActive;
        if (zeroMode === "disable") {
          if (el instanceof HTMLInputElement || el instanceof HTMLButtonElement) el.disabled = zero;
          wrap.classList.toggle("is-disabled", zero);
        } else if (zeroMode === "hide") {
          wrap.hidden = zero;
        }
      });
    });
  }
  /** Clean up all event listeners */
  destroy() {
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.events.removeAll();
  }
  // ═══════════════════════════════════════════════════════════════
  //  PRIVATE METHODS
  // ═══════════════════════════════════════════════════════════════
  getGroup(category) {
    if (!this.groups.has(category)) {
      this.groups.set(category, {
        category,
        elements: /* @__PURE__ */ new Set(),
        activeValues: /* @__PURE__ */ new Set(),
        selectAll: null
      });
    }
    return this.groups.get(category);
  }
  getElementValue(el) {
    if (el.tagName === "INPUT") {
      const parent = el.closest(SEL.filterParent);
      const label = parent?.querySelector(SEL.filterLabel);
      return label?.getAttribute(ATTR.filterValue) || label?.textContent?.trim() || "";
    }
    return el.getAttribute(ATTR.filterValue) || el.textContent?.trim() || "";
  }
  getElementCategory(el) {
    const directCat = el.getAttribute(ATTR.filterCategory);
    if (directCat) return directCat;
    const parent = el.closest(SEL.filterParent);
    const label = parent?.querySelector(SEL.filterLabel);
    return label?.getAttribute(ATTR.filterCategory) || null;
  }
  activateElement(el) {
    const parent = el.closest(SEL.filterParent);
    if (parent) {
      parent.setAttribute("data-state", "active");
      parent.classList.add("is-active-filter");
    }
    if (el.tagName === "INPUT") el.checked = true;
    if (el.tagName === "BUTTON") el.setAttribute("aria-pressed", "true");
  }
  deactivateElement(el) {
    const parent = el.closest(SEL.filterParent);
    if (parent) {
      parent.removeAttribute("data-state");
      parent.classList.remove("is-active-filter");
    }
    if (el.tagName === "INPUT") el.checked = false;
    if (el.tagName === "BUTTON") el.setAttribute("aria-pressed", "false");
  }
  handleToggle(el, category, value, active2) {
    const group = this.getGroup(category);
    if (active2) {
      group.activeValues.add(value);
      this.activateElement(el);
      this.createTag(value, category);
    } else {
      group.activeValues.delete(value);
      this.deactivateElement(el);
      this.removeTag(value, category);
    }
    this.updateGroupState(category);
    this.events.emit("filter:change", this.buildFilterState());
  }
  updateGroupState(category) {
    const group = this.groups.get(category);
    if (!group) return;
    const groupEl = this.q(`${SEL.filterGroup}[data-filter-group="${category}"]`);
    const groupParent = groupEl?.closest(".filter-group");
    if (groupParent) {
      if (group.activeValues.size > 0) {
        groupParent.setAttribute("data-state", "has-active");
        groupParent.classList.add("has-active-filter");
      } else {
        groupParent.removeAttribute("data-state");
        groupParent.classList.remove("has-active-filter");
      }
    }
    if (group.selectAll) {
      const total = group.elements.size;
      const active2 = group.activeValues.size;
      group.selectAll.checked = active2 > 0;
      group.selectAll.indeterminate = active2 > 0 && active2 < total;
    }
  }
  // ─── Init methods ─────────────────────────────────────────────
  initCheckboxes() {
    this.qa(SEL.filterCheckbox).forEach((checkbox) => {
      const parent = checkbox.closest(SEL.filterParent);
      const label = parent?.querySelector(SEL.filterLabel);
      if (!label) return;
      const category = label.getAttribute(ATTR.filterCategory);
      if (!category) return;
      const value = label.getAttribute(ATTR.filterValue) || label.textContent?.trim() || "";
      const group = this.getGroup(category);
      group.elements.add(checkbox);
      if (checkbox.checked) {
        group.activeValues.add(value);
        this.activateElement(checkbox);
        this.createTag(value, category);
      }
      const handler = () => this.handleToggle(checkbox, category, value, checkbox.checked);
      checkbox.addEventListener("change", handler);
      this.cleanupFns.push(() => checkbox.removeEventListener("change", handler));
    });
  }
  initButtons() {
    this.qa(SEL.filterButton).forEach((button) => {
      const category = button.getAttribute(ATTR.filterCategory);
      if (!category) return;
      const value = button.getAttribute(ATTR.filterValue) || button.textContent?.trim() || "";
      const group = this.getGroup(category);
      group.elements.add(button);
      const parent = button.closest(SEL.filterParent);
      if (parent?.hasAttribute("data-state")) {
        group.activeValues.add(value);
        this.createTag(value, category);
      }
      const handler = (e) => {
        e.preventDefault();
        const isActive = button.closest(SEL.filterParent)?.hasAttribute("data-state") ?? false;
        this.handleToggle(button, category, value, !isActive);
      };
      button.addEventListener("click", handler);
      this.cleanupFns.push(() => button.removeEventListener("click", handler));
    });
  }
  initSelects() {
    this.qa(SEL.filterSelect).forEach((select) => {
      const category = select.getAttribute(ATTR.filterCategory);
      if (!category) return;
      const group = this.getGroup(category);
      const handler = () => {
        group.activeValues.clear();
        this.clearCategoryTags(category);
        const value = select.value;
        if (value && value !== "all") {
          group.activeValues.add(value);
          this.createTag(value, category);
        }
        this.updateGroupState(category);
        this.events.emit("filter:change", this.buildFilterState());
      };
      select.addEventListener("change", handler);
      this.cleanupFns.push(() => select.removeEventListener("change", handler));
    });
  }
  initSelectAlls() {
    this.qa(SEL.selectAll).forEach((selectAll) => {
      const category = selectAll.getAttribute("data-select-all");
      if (!category) return;
      const group = this.getGroup(category);
      group.selectAll = selectAll;
      const handler = () => {
        const checked = selectAll.checked;
        group.elements.forEach((el) => {
          const value = this.getElementValue(el);
          if (value) this.handleToggle(el, category, value, checked);
        });
      };
      selectAll.addEventListener("change", handler);
      this.cleanupFns.push(() => selectAll.removeEventListener("change", handler));
    });
  }
  initClearButtons() {
    this.qa(SEL.clearAll).forEach((btn) => {
      const handler = (e) => {
        e.preventDefault();
        this.clearAll();
      };
      btn.addEventListener("click", handler);
      this.cleanupFns.push(() => btn.removeEventListener("click", handler));
    });
    this.qa(SEL.clearCategory).forEach((btn) => {
      const category = btn.getAttribute(ATTR.filterCategory);
      if (!category) return;
      const handler = (e) => {
        e.preventDefault();
        this.clearCategory(category);
      };
      btn.addEventListener("click", handler);
      this.cleanupFns.push(() => btn.removeEventListener("click", handler));
    });
  }
  initSearch() {
    if (!this.searchInput) return;
    this.updateSearchWrapper();
    const inputHandler = () => {
      this.updateSearchWrapper();
      this.updateSuggestions();
      this.events.emit("search:change", this.searchInput.value.trim());
    };
    this.searchInput.addEventListener("input", inputHandler);
    this.cleanupFns.push(() => this.searchInput?.removeEventListener("input", inputHandler));
    const searchBtn = this.q(SEL.searchButton);
    if (searchBtn) {
      const handler = (e) => {
        e.preventDefault();
        this.hideSuggestions();
        this.saveRecentSearch(this.searchInput.value.trim());
        this.events.emit("search:change", this.searchInput.value.trim());
      };
      searchBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => searchBtn.removeEventListener("click", handler));
    }
    const keyHandler = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.hideSuggestions();
        this.saveRecentSearch(this.searchInput.value.trim());
        this.events.emit("search:change", this.searchInput.value.trim());
      }
      this.handleSuggestionsKeyboard(e);
    };
    this.searchInput.addEventListener("keydown", keyHandler);
    this.cleanupFns.push(() => this.searchInput?.removeEventListener("keydown", keyHandler));
    const focusHandler = () => this.updateSuggestions();
    this.searchInput.addEventListener("focus", focusHandler);
    this.cleanupFns.push(() => this.searchInput?.removeEventListener("focus", focusHandler));
    const clearBtn = this.q(SEL.searchClear);
    if (clearBtn) {
      const handler = (e) => {
        e.preventDefault();
        this.searchInput.value = "";
        this.updateSearchWrapper();
        this.hideSuggestions();
        this.events.emit("search:change", "");
      };
      clearBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => clearBtn.removeEventListener("click", handler));
    }
  }
  updateSearchWrapper() {
    const wrapper = this.q(SEL.searchWrapper);
    if (!wrapper || !this.searchInput) return;
    const hasValue = this.searchInput.value.length > 0;
    if (hasValue) {
      wrapper.setAttribute("data-state", "has-value");
      wrapper.classList.add("has-value");
    } else {
      wrapper.removeAttribute("data-state");
      wrapper.classList.remove("has-value");
    }
  }
  // ═══════════════════════════════════════════════════════════════
  //  TAGS UI
  // ═══════════════════════════════════════════════════════════════
  createTag(value, category) {
    if (!this.tagTemplate || !this.tagContainer) return;
    const key = `${category}-${value}`;
    if (this.tagElements.has(key)) return;
    const tag = this.tagTemplate.cloneNode(true);
    tag.style.display = "flex";
    tag.removeAttribute("data-tag-template");
    tag.setAttribute("data-tag", "");
    tag.setAttribute("data-tag-category", category);
    tag.setAttribute("data-tag-value", value);
    const tagText = tag.querySelector(SEL.tagText);
    if (tagText) tagText.textContent = value;
    const tagRemove = tag.querySelector(SEL.tagRemove);
    if (tagRemove) {
      const handler = () => this.removeFilter(value, category);
      tagRemove.addEventListener("click", handler);
      this.cleanupFns.push(() => tagRemove.removeEventListener("click", handler));
    }
    this.tagContainer.appendChild(tag);
    this.tagElements.set(key, tag);
  }
  removeTag(value, category) {
    const key = `${category}-${value}`;
    const tag = this.tagElements.get(key);
    if (tag) {
      tag.remove();
      this.tagElements.delete(key);
    }
  }
  /** Remove a filter by clicking a tag's remove button */
  removeFilter(value, category) {
    const group = this.groups.get(category);
    if (!group) return;
    for (const el of group.elements) {
      const elValue = this.getElementValue(el);
      if (elValue === value) {
        if (el.tagName === "INPUT") el.checked = false;
        this.handleToggle(el, category, value, false);
        return;
      }
    }
    group.activeValues.delete(value);
    this.removeTag(value, category);
    this.updateGroupState(category);
    this.events.emit("filter:change", this.buildFilterState());
  }
  clearAllTags() {
    if (this.tagContainer) {
      this.tagContainer.querySelectorAll("[data-tag]").forEach((tag) => tag.remove());
    }
    this.tagElements.clear();
  }
  clearCategoryTags(category) {
    this.tagElements.forEach((tag, key) => {
      if (key.startsWith(`${category}-`)) {
        tag.remove();
        this.tagElements.delete(key);
      }
    });
  }
  // ═══════════════════════════════════════════════════════════════
  //  SUGGESTIONS / AUTOCOMPLETE
  // ═══════════════════════════════════════════════════════════════
  initSuggestions() {
    if (!this.suggestionsWrapper || !this.searchInput) return;
    this.loadRecentSearches();
    const clickHandler = (e) => {
      const item = e.target.closest(SEL.suggestionItem);
      if (!item) return;
      const value = item.getAttribute("data-value");
      if (value && this.searchInput) {
        this.searchInput.value = value;
        this.hideSuggestions();
        this.saveRecentSearch(value);
        this.events.emit("search:change", value);
      }
    };
    this.suggestionsWrapper.addEventListener("click", clickHandler);
    this.cleanupFns.push(() => this.suggestionsWrapper?.removeEventListener("click", clickHandler));
    const outsideClickHandler = (e) => {
      if (this.suggestionsWrapper && this.searchInput && !this.searchInput.contains(e.target) && !this.suggestionsWrapper.contains(e.target)) {
        this.hideSuggestions();
      }
    };
    document.addEventListener("click", outsideClickHandler);
    this.cleanupFns.push(() => document.removeEventListener("click", outsideClickHandler));
  }
  loadRecentSearches() {
    try {
      const stored = localStorage.getItem(this.suggestionsConfig.localStorageKey);
      this.recentSearches = stored ? JSON.parse(stored) : [];
    } catch {
      this.recentSearches = [];
    }
  }
  saveRecentSearch(term) {
    if (!term) return;
    this.recentSearches = [
      term,
      ...this.recentSearches.filter((t) => t !== term)
    ].slice(0, this.suggestionsConfig.maxRecentSearches);
    try {
      localStorage.setItem(
        this.suggestionsConfig.localStorageKey,
        JSON.stringify(this.recentSearches)
      );
    } catch {
    }
  }
  updateSuggestions() {
    if (!this.suggestionsWrapper || !this.searchInput) return;
    const value = this.searchInput.value.trim();
    const cfg2 = this.suggestionsConfig;
    if (value.length === 0 || value.length >= cfg2.minCharsForSuggestions) {
      this.suggestionsWrapper.innerHTML = this.buildSuggestionsHTML(value);
      this.showSuggestions();
    } else {
      this.hideSuggestions();
    }
  }
  buildSuggestionsHTML(input) {
    const cfg2 = this.suggestionsConfig;
    let html = "";
    if (this.recentSearches.length > 0 && input.length < cfg2.minCharsForSuggestions) {
      html += `<div data-recent-searches-label class="recent-searches-label">Recent Searches</div>`;
      html += this.recentSearches.map(
        (term) => `<div data-suggestion-item="recent" data-value="${escapeAttr(term)}" class="search-suggestion-item">
              <svg class="recent-icon" width="14" height="14" viewBox="0 0 24 24">
                <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm0 18c-4.4 0-8-3.6-8-8s3.6-8 8-8 8 3.6 8 8-3.6 8-8 8zm.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7V7z"/>
              </svg>
              ${escapeHtml(term)}
            </div>`
      ).join("");
    }
    if (input.length >= cfg2.minCharsForSuggestions) {
      const matches2 = this.getMatchingSuggestions(input);
      if (matches2.length > 0) {
        if (html) html += '<div class="suggestions-divider"></div>';
        html += `<div data-suggestions-label class="suggestions-label">Suggestions</div>`;
        html += matches2.map((match) => {
          const categoryLabel = cfg2.showCategoryType ? cfg2.categoryLabels[match.matchedCategory] || match.matchedCategory : null;
          const categoryHtml = categoryLabel ? `<span class="suggestion-category">${escapeHtml(categoryLabel)}: ${escapeHtml(match.matchedText)}</span>` : "";
          return `<div data-suggestion-item data-value="${escapeAttr(match.matchedText)}" class="search-suggestion-item">
              <svg class="search-icon" width="14" height="14" viewBox="0 0 24 24">
                <path d="M15.5 14h-.8l-.3-.3c1-1.1 1.6-2.6 1.6-4.2C16 5.9 13.1 3 9.5 3S3 5.9 3 9.5 5.9 16 9.5 16c1.6 0 3.1-.6 4.2-1.6l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0C7 14 5 12 5 9.5S7 5 9.5 5 14 7 14 9.5 12 14 9.5 14z"/>
              </svg>
              ${this.highlightMatch(match.displayText, input)} ${categoryHtml}
            </div>`;
        }).join("");
      }
    }
    return html;
  }
  getMatchingSuggestions(input) {
    const inputLower = input.toLowerCase();
    const matchingItems = /* @__PURE__ */ new Map();
    const cfg2 = this.suggestionsConfig;
    for (const item of this.itemsRef) {
      for (const [category, field] of Object.entries(item.fields)) {
        if (field.value.toLowerCase().includes(inputLower)) {
          if (!matchingItems.has(item.element)) {
            const primaryField = item.fields[cfg2.primaryDisplayCategory];
            const displayText = primaryField?.value || field.value;
            matchingItems.set(item.element, {
              displayText,
              matchedCategory: category,
              matchedText: field.value
            });
          }
          break;
        }
      }
      if (matchingItems.size >= cfg2.maxSuggestions) break;
    }
    return Array.from(matchingItems.values());
  }
  highlightMatch(text, input) {
    const index2 = text.toLowerCase().indexOf(input.toLowerCase());
    if (index2 === -1) return escapeHtml(text);
    return escapeHtml(text.slice(0, index2)) + "<strong>" + escapeHtml(text.slice(index2, index2 + input.length)) + "</strong>" + escapeHtml(text.slice(index2 + input.length));
  }
  showSuggestions() {
    if (!this.suggestionsWrapper) return;
    this.suggestionsWrapper.style.display = "block";
    this.suggestionsVisible = true;
  }
  hideSuggestions() {
    if (!this.suggestionsWrapper) return;
    this.suggestionsWrapper.style.display = "none";
    this.suggestionsVisible = false;
  }
  handleSuggestionsKeyboard(e) {
    if (!this.suggestionsVisible || !this.suggestionsWrapper) return;
    const items = this.suggestionsWrapper.querySelectorAll(SEL.suggestionItem);
    const current = this.suggestionsWrapper.querySelector(
      '[data-suggestion-item][data-state="active"]'
    );
    const currentIndex = current ? Array.from(items).indexOf(current) : -1;
    switch (e.key) {
      case "ArrowDown": {
        e.preventDefault();
        const nextIndex = currentIndex + 1 < items.length ? currentIndex + 1 : 0;
        if (current) {
          current.removeAttribute("data-state");
          current.classList.remove("is-active");
        }
        items[nextIndex].setAttribute("data-state", "active");
        items[nextIndex].classList.add("is-active");
        break;
      }
      case "ArrowUp": {
        e.preventDefault();
        const prevIndex = currentIndex - 1 >= 0 ? currentIndex - 1 : items.length - 1;
        if (current) {
          current.removeAttribute("data-state");
          current.classList.remove("is-active");
        }
        items[prevIndex].setAttribute("data-state", "active");
        items[prevIndex].classList.add("is-active");
        break;
      }
      case "Enter": {
        if (current) {
          e.preventDefault();
          const value = current.getAttribute("data-value");
          if (value && this.searchInput) {
            this.searchInput.value = value;
            this.hideSuggestions();
            this.saveRecentSearch(value);
            this.events.emit("search:change", value);
          }
        }
        break;
      }
      case "Escape": {
        e.preventDefault();
        this.hideSuggestions();
        break;
      }
    }
  }
};
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}
function escapeAttr(text) {
  return text.replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// src/list/sort/engine.ts
function sortItems(items, state) {
  if (!state || !state.field) return items;
  const { field, direction } = state;
  const multiplier = direction === "desc" ? -1 : 1;
  return [...items].sort((a, b) => {
    const aField = a.fields[field];
    const bField = b.fields[field];
    if (!aField && !bField) return 0;
    if (!aField) return 1;
    if (!bField) return -1;
    const aVal = aField.value;
    const bVal = bField.value;
    if (aField.type === "number" || bField.type === "number") {
      const aNum = parseFloat(aVal);
      const bNum = parseFloat(bVal);
      if (!isNaN(aNum) && !isNaN(bNum)) return (aNum - bNum) * multiplier;
    }
    if (aField.type === "date" || bField.type === "date") {
      const aDate = new Date(aVal).getTime();
      const bDate = new Date(bVal).getTime();
      if (!isNaN(aDate) && !isNaN(bDate)) return (aDate - bDate) * multiplier;
    }
    return aVal.localeCompare(bVal) * multiplier;
  });
}

// src/list/sort/elements.ts
var SEL2 = {
  sortTrigger: "[data-sort-trigger]",
  sortSelect: "[data-sort-select]"
};
var ATTR2 = {
  field: "data-sort-field",
  direction: "data-sort-direction",
  toggle: "data-sort-toggle"
};
var ACTIVE_CLASS = "is-active-sort";
var SortElements = class {
  constructor(root) {
    this.events = new Emitter();
    this.currentSort = null;
    this.triggers = [];
    this.selects = [];
    this.cleanupFns = [];
    this.root = root || document;
  }
  /**
   * Initialize sort elements from the DOM.
   * Returns the initial SortState (null if nothing pre-selected).
   */
  init() {
    this.initTriggers();
    this.initSelects();
    return this.currentSort;
  }
  /** Get current sort state */
  getSort() {
    return this.currentSort;
  }
  /** Set sort programmatically (e.g., from URL restore) */
  setSort(sort) {
    this.currentSort = sort;
    this.syncUI();
    this.events.emit("sort:change", sort);
  }
  /** Clear sort */
  clear() {
    this.setSort(null);
  }
  destroy() {
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.events.removeAll();
  }
  // ─── Trigger buttons ────────────────────────────────────────
  initTriggers() {
    const triggers = this.root.querySelectorAll(SEL2.sortTrigger);
    this.triggers = Array.from(triggers);
    for (const trigger of this.triggers) {
      const field = trigger.getAttribute(ATTR2.field);
      if (!field) continue;
      const isToggle = trigger.hasAttribute(ATTR2.toggle);
      const initialDir = trigger.getAttribute(ATTR2.direction);
      if (trigger.classList.contains(ACTIVE_CLASS) || trigger.hasAttribute("data-state")) {
        this.currentSort = { field, direction: initialDir || "asc" };
      }
      const handler = (e) => {
        e.preventDefault();
        if (isToggle) {
          this.handleToggleTrigger(trigger, field);
        } else {
          const direction = trigger.getAttribute(ATTR2.direction) || "asc";
          this.handleStaticTrigger(field, direction);
        }
      };
      trigger.addEventListener("click", handler);
      this.cleanupFns.push(() => trigger.removeEventListener("click", handler));
    }
  }
  /**
   * Static trigger: clicking activates this specific field+direction.
   * Clicking again when already active clears the sort.
   */
  handleStaticTrigger(field, direction) {
    if (this.currentSort?.field === field && this.currentSort?.direction === direction) {
      this.currentSort = null;
    } else {
      this.currentSort = { field, direction };
    }
    this.syncUI();
    this.events.emit("sort:change", this.currentSort);
  }
  /**
   * Toggle trigger: cycles through asc → desc → off.
   * The button's data-sort-direction updates to reflect current state.
   */
  handleToggleTrigger(trigger, field) {
    if (this.currentSort?.field !== field) {
      this.currentSort = { field, direction: "asc" };
    } else if (this.currentSort.direction === "asc") {
      this.currentSort = { field, direction: "desc" };
    } else {
      this.currentSort = null;
    }
    if (this.currentSort) {
      trigger.setAttribute(ATTR2.direction, this.currentSort.direction);
    } else {
      trigger.removeAttribute(ATTR2.direction);
    }
    this.syncUI();
    this.events.emit("sort:change", this.currentSort);
  }
  // ─── Sort selects ──────────────────────────────────────────
  initSelects() {
    const selects = this.root.querySelectorAll(SEL2.sortSelect);
    this.selects = Array.from(selects);
    for (const select of this.selects) {
      if (select.value) {
        const parsed = parseSortValue(select.value);
        if (parsed) this.currentSort = parsed;
      }
      const handler = () => {
        const val = select.value;
        if (!val) {
          this.currentSort = null;
        } else {
          this.currentSort = parseSortValue(val);
        }
        this.syncUI();
        this.events.emit("sort:change", this.currentSort);
      };
      select.addEventListener("change", handler);
      this.cleanupFns.push(() => select.removeEventListener("change", handler));
    }
  }
  // ─── UI sync ──────────────────────────────────────────────
  /**
   * Sync all trigger elements to reflect current sort state.
   * Active trigger gets ACTIVE_CLASS + data-state="active".
   * Inactive triggers get cleaned up.
   */
  syncUI() {
    for (const trigger of this.triggers) {
      const field = trigger.getAttribute(ATTR2.field);
      if (!field) continue;
      const isToggle = trigger.hasAttribute(ATTR2.toggle);
      let isActive = false;
      if (this.currentSort?.field === field) {
        if (isToggle) {
          isActive = true;
        } else {
          const dir = trigger.getAttribute(ATTR2.direction) || "asc";
          isActive = this.currentSort.direction === dir;
        }
      }
      trigger.classList.toggle(ACTIVE_CLASS, isActive);
      if (isActive) {
        trigger.setAttribute("data-state", "active");
        trigger.setAttribute("aria-pressed", "true");
        if (this.currentSort) {
          trigger.setAttribute("data-current-direction", this.currentSort.direction);
        }
      } else {
        trigger.removeAttribute("data-state");
        trigger.setAttribute("aria-pressed", "false");
        trigger.removeAttribute("data-current-direction");
      }
    }
    for (const select of this.selects) {
      if (!this.currentSort) {
        select.value = "";
        continue;
      }
      const target = `${this.currentSort.field}.${this.currentSort.direction}`;
      const option = select.querySelector(`option[value="${target}"]`);
      if (option) {
        select.value = target;
      }
    }
  }
};
function parseSortValue(value) {
  if (!value) return null;
  const dotIdx = value.lastIndexOf(".");
  if (dotIdx <= 0) return { field: value, direction: "asc" };
  const field = value.substring(0, dotIdx);
  const dir = value.substring(dotIdx + 1);
  return {
    field,
    direction: dir === "desc" ? "desc" : "asc"
  };
}

// src/list/pagination/index.ts
var Pagination = class {
  constructor(config) {
    this.events = new Emitter();
    this.paginationEl = null;
    this.cleanupFns = [];
    this.config = config;
    this.state = ref({
      currentPage: 1,
      itemsPerPage: config.limit,
      totalItems: 0,
      totalPages: 0
    });
  }
  /**
   * Attach to a pagination container element.
   */
  attachTo(paginationEl) {
    this.paginationEl = paginationEl;
    if (this.config.mode === "load-more") {
      this.initLoadMore();
    } else if (this.config.mode === "pages") {
      this.initPageNumbers();
    }
  }
  /**
   * Client-side pagination: slice items for current page.
   * In "load-more" mode, shows items 0..currentPage*limit.
   * In "pages" mode, shows items for the current page only.
   */
  paginateItems(items) {
    const s = this.state.value;
    s.totalItems = items.length;
    s.totalPages = Math.max(1, Math.ceil(items.length / s.itemsPerPage));
    s.currentPage = Math.min(s.currentPage, s.totalPages);
    this.updateUI();
    if (this.config.mode === "load-more" || this.config.mode === "infinite") {
      const end2 = s.currentPage * s.itemsPerPage;
      return items.slice(0, end2);
    }
    const start = (s.currentPage - 1) * s.itemsPerPage;
    const end = start + s.itemsPerPage;
    return items.slice(start, end);
  }
  /**
   * Update total when server provides it (server mode).
   */
  setTotal(total) {
    const s = this.state.value;
    s.totalItems = total;
    s.totalPages = Math.max(1, Math.ceil(total / s.itemsPerPage));
    this.state.notify();
    this.updateUI();
  }
  /**
   * Reset to page 1
   */
  resetPage() {
    this.state.value.currentPage = 1;
    this.state.notify();
  }
  /**
   * Go to a specific page
   */
  goToPage(page) {
    const s = this.state.value;
    const target = Math.max(1, Math.min(page, s.totalPages));
    if (target === s.currentPage) return;
    s.currentPage = target;
    this.state.notify();
    if (this.config.dataMode === "server") {
      this.events.emit("page:request", {
        offset: (target - 1) * s.itemsPerPage,
        limit: s.itemsPerPage,
        page: target
      });
    }
  }
  destroy() {
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.events.removeAll();
  }
  // ─── Load More ──────────────────────────────────────────────
  initLoadMore() {
    if (!this.paginationEl) return;
    const loadMoreBtn = this.paginationEl.querySelector("[data-supa-pagination-load-more]");
    const loadAllBtn = this.paginationEl.querySelector("[data-supa-pagination-load-all]");
    if (loadMoreBtn) {
      const handler = () => {
        const s = this.state.value;
        if (s.currentPage < s.totalPages) {
          this.goToPage(s.currentPage + 1);
        }
      };
      loadMoreBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => loadMoreBtn.removeEventListener("click", handler));
    }
    if (loadAllBtn) {
      const handler = () => {
        const s = this.state.value;
        s.currentPage = s.totalPages;
        s.itemsPerPage = s.totalItems;
        this.state.notify();
        if (this.config.dataMode === "server") {
          this.events.emit("page:request", { offset: 0, limit: s.totalItems, page: 1 });
        }
      };
      loadAllBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => loadAllBtn.removeEventListener("click", handler));
    }
  }
  // ─── Page Numbers ───────────────────────────────────────────
  initPageNumbers() {
    if (!this.paginationEl) return;
    const prevBtn = this.paginationEl.querySelector("[data-supa-pagination-prev]");
    const nextBtn = this.paginationEl.querySelector("[data-supa-pagination-next]");
    if (prevBtn) {
      const handler = (e) => {
        e.preventDefault();
        if (prevBtn.getAttribute("aria-disabled") === "true") return;
        this.goToPage(this.state.value.currentPage - 1);
      };
      prevBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => prevBtn.removeEventListener("click", handler));
    }
    if (nextBtn) {
      const handler = (e) => {
        e.preventDefault();
        if (nextBtn.getAttribute("aria-disabled") === "true") return;
        this.goToPage(this.state.value.currentPage + 1);
      };
      nextBtn.addEventListener("click", handler);
      this.cleanupFns.push(() => nextBtn.removeEventListener("click", handler));
    }
  }
  // ─── UI Updates ─────────────────────────────────────────────
  updateUI() {
    if (!this.paginationEl) return;
    const s = this.state.value;
    if (this.config.mode === "load-more" || this.config.mode === "infinite") {
      this.updateLoadMoreUI(s);
    } else {
      this.updatePageNumbersUI(s);
    }
  }
  updateLoadMoreUI(s) {
    if (!this.paginationEl) return;
    const loadMoreBtn = this.paginationEl.querySelector("[data-supa-pagination-load-more]");
    const loadAllBtn = this.paginationEl.querySelector("[data-supa-pagination-load-all]");
    const hasMore = s.currentPage < s.totalPages;
    if (loadMoreBtn) {
      loadMoreBtn.style.display = hasMore ? "" : "none";
      const countEl = loadMoreBtn.querySelector("[data-supa-pagination-count]");
      if (countEl) {
        const shown = Math.min(s.currentPage * s.itemsPerPage, s.totalItems);
        const remaining = s.totalItems - shown;
        countEl.textContent = remaining > 0 ? `${remaining} more` : "";
      }
    }
    if (loadAllBtn) {
      loadAllBtn.style.display = hasMore ? "" : "none";
    }
  }
  updatePageNumbersUI(s) {
    if (!this.paginationEl) return;
    const DISABLED = "supa-pagination-disabled";
    const prevBtn = this.paginationEl.querySelector("[data-supa-pagination-prev]");
    const nextBtn = this.paginationEl.querySelector("[data-supa-pagination-next]");
    if (prevBtn) this.setDisabledState(prevBtn, s.currentPage <= 1, DISABLED);
    if (nextBtn) this.setDisabledState(nextBtn, s.currentPage >= s.totalPages, DISABLED);
    const pagesContainer = this.paginationEl.querySelector("[data-supa-pagination-pages]");
    const pageTemplate = this.paginationEl.querySelector("[data-supa-pagination-page-template]");
    const ellipsisTemplate = this.paginationEl.querySelector("[data-supa-pagination-ellipsis-template]");
    if (!pagesContainer || !pageTemplate) return;
    Array.from(pagesContainer.children).forEach((c) => {
      const el = c;
      if (!el.hasAttribute("data-supa-pagination-page-template") && !el.hasAttribute("data-supa-pagination-ellipsis-template")) {
        el.remove();
      }
    });
    const pages = buildPageList(s.currentPage, s.totalPages);
    for (const entry of pages) {
      if (entry === "...") {
        const el = ellipsisTemplate ? ellipsisTemplate.cloneNode(true) : document.createElement("span");
        if (!ellipsisTemplate) {
          el.textContent = "\u2026";
          el.setAttribute("aria-hidden", "true");
        } else {
          el.removeAttribute("data-supa-pagination-ellipsis-template");
        }
        el.classList.add("supa-pagination-ellipsis");
        pagesContainer.appendChild(el);
      } else {
        const clone = pageTemplate.cloneNode(true);
        clone.removeAttribute("data-supa-pagination-page-template");
        const linkOrBtn = clone.querySelector("[data-supa-pagination-page-num]") || clone;
        linkOrBtn.textContent = String(entry);
        if (entry === s.currentPage) {
          clone.setAttribute("aria-current", "page");
          clone.classList.add("supa-pagination-current");
        }
        clone.dataset.page = String(entry);
        const page = entry;
        clone.addEventListener("click", (e) => {
          e.preventDefault();
          this.goToPage(page);
        });
        pagesContainer.appendChild(clone);
      }
    }
  }
  setDisabledState(el, disabled, className) {
    el.setAttribute("aria-disabled", String(disabled));
    el.classList.toggle(className, disabled);
    if (el.tagName === "BUTTON") el.disabled = disabled;
    if (disabled && el.hasAttribute("data-supa-pagination-hide-when-disabled")) {
      el.style.display = "none";
    } else {
      el.style.display = "";
    }
  }
};
function buildPageList(current, total, maxVisible = 7) {
  if (total <= maxVisible) return Array.from({ length: total }, (_, i) => i + 1);
  const list2 = [];
  const left = Math.max(1, current - 2);
  const right = Math.min(total, current + 2);
  if (left > 1) {
    list2.push(1);
    if (left > 2) list2.push("...");
  }
  for (let i = left; i <= right; i++) list2.push(i);
  if (right < total) {
    if (right < total - 1) list2.push("...");
    list2.push(total);
  }
  return list2;
}

// src/list/index.ts
var INSTANCES = /* @__PURE__ */ new WeakMap();
var SupaList = class {
  constructor(listEl) {
    this.pagination = null;
    this.events = new Emitter();
    this.allItems = [];
    this.filterState = ref({ groupsMatch: "and", groups: [] });
    this.sortState = ref(null);
    this.searchTerm = ref("");
    this.destroyed = false;
    this.config = readListConfig(listEl);
    this.pipeline = new Pipeline();
    const scopeRoot = listEl.closest("[data-filter-scope]") || listEl.parentElement || void 0;
    this.filterElements = new FilterElements(scopeRoot);
    this.sortElements = new SortElements(scopeRoot);
    this.dataSource = createDataSource(this.config);
    this.setupPipeline();
    this.setupFilterElements();
    this.setupSortElements();
    this.setupPagination();
    this.setupUrlSync();
    INSTANCES.set(listEl, this);
  }
  async init() {
    if (this.destroyed) return;
    if (this.config.mode === "client") {
      await this.loadAllItems();
    } else {
      await this.loadServerPage();
    }
  }
  destroy() {
    this.destroyed = true;
    this.pipeline.destroy();
    this.filterElements.destroy();
    this.sortElements.destroy();
    this.pagination?.destroy();
    this.events.removeAll();
    INSTANCES.delete(this.config.element);
  }
  /** Re-fetch (fetch sources) or re-collect (dom source) and re-run the pipeline. */
  async reload() {
    if (this.config.mode === "server") {
      await this.loadServerPage();
    } else {
      await this.loadAllItems();
    }
  }
  // ─── Pipeline setup ─────────────────────────────────────────
  setupPipeline() {
    this.pipeline.addHook("filter", (items) => {
      let result = items;
      const fs = this.filterState.value;
      if (fs.groups.length > 0) {
        result = filterItems(result, fs);
      }
      const term = this.searchTerm.value;
      if (term) {
        result = searchItems(result, term);
      }
      return result;
    });
    this.pipeline.addHook("sort", (items) => {
      return sortItems(items, this.sortState.value);
    });
    if (this.config.mode === "client") {
      this.pipeline.addHook("paginate", (items) => {
        return this.pagination ? this.pagination.paginateItems(items) : items;
      });
    }
    this.pipeline.addHook("render", (items) => {
      this.renderItems(items);
      return items;
    });
    this.pipeline.events.on("pipeline:reset-page", () => {
      this.pagination?.resetPage();
    });
  }
  // ─── Filter elements wiring ─────────────────────────────────
  setupFilterElements() {
    const initialState = this.filterElements.init();
    this.filterState.value = initialState;
    const debouncedTrigger = debounce2(() => {
      if (this.config.mode === "client") {
        this.pipeline.trigger("filter", { resetCurrentPage: true, scrollToAnchor: true });
      } else {
        this.loadServerPage();
      }
      this.updateUrlState();
      this.maybeScrollToAnchor();
    }, 50);
    this.filterElements.events.on("filter:change", (state) => {
      this.filterState.value = state;
      debouncedTrigger();
    });
    const debouncedSearch = debounce2(() => {
      if (this.config.mode === "client") {
        this.pipeline.trigger("filter", { resetCurrentPage: true });
      } else {
        this.loadServerPage();
      }
      this.updateUrlState();
    }, 300);
    this.filterElements.events.on("search:change", (term) => {
      this.searchTerm.value = term;
      debouncedSearch();
    });
  }
  // ─── Sort elements wiring ──────────────────────────────────
  setupSortElements() {
    const initialSort = this.sortElements.init();
    if (initialSort) {
      this.sortState.value = initialSort;
    }
    this.sortElements.events.on("sort:change", (sort) => {
      this.sortState.value = sort;
      if (this.config.mode === "client") {
        this.pipeline.trigger("sort", { resetCurrentPage: true, scrollToAnchor: true });
      } else {
        this.loadServerPage();
      }
      this.updateUrlState();
      this.maybeScrollToAnchor();
    });
  }
  /**
   * data-scroll-on-filter (restored legacy filter.js behavior): after a filter
   * or sort change, scroll back to [data-scroll-anchor] (else the list) minus
   * data-scroll-offset — so the user sees the top of the fresh results instead
   * of a random mid-list position. Search deliberately does not scroll.
   */
  maybeScrollToAnchor() {
    if (!this.config.scrollOnFilter) return;
    const listEl = this.config.element;
    const scope = listEl.closest("[data-filter-scope]") || document;
    const anchor = scope.querySelector("[data-scroll-anchor]") || listEl;
    const top = anchor.getBoundingClientRect().top + window.scrollY - this.config.scrollOffset;
    window.scrollTo({
      top: Math.max(0, top),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
    });
  }
  // ─── Pagination setup ───────────────────────────────────────
  setupPagination() {
    if (!this.config.paginationMode) return;
    this.pagination = new Pagination({
      mode: this.config.paginationMode,
      limit: this.config.limit || 20,
      dataMode: this.config.mode
    });
    const paginationEl = findPaginationEl(this.config.element);
    if (paginationEl) {
      this.pagination.attachTo(paginationEl);
    }
    if (this.config.mode === "server") {
      this.pagination.events.on("page:request", async ({ offset, limit }) => {
        this.config.offset = offset;
        this.config.limit = limit;
        await this.loadServerPage();
      });
    }
    if (this.config.mode === "client") {
      this.pagination.state.subscribe(() => {
        this.pipeline.trigger("paginate");
      });
    }
  }
  // ─── URL sync ───────────────────────────────────────────────
  setupUrlSync() {
    const urlState = readUrlState(this.config.urlSync);
    for (const [categorySlug, valueSlugs] of Object.entries(urlState.filters)) {
      for (const valueSlug of valueSlugs) {
        this.filterElements.activateFilter(categorySlug, deslugify(valueSlug));
      }
    }
    if (urlState.search) {
      this.filterElements.setSearchTerm(urlState.search);
      this.searchTerm.value = urlState.search;
    }
    if (urlState.sort) {
      const restoredSort = {
        field: urlState.sort.field,
        direction: urlState.sort.direction === "desc" ? "desc" : "asc"
      };
      this.sortState.value = restoredSort;
      this.sortElements.setSort(restoredSort);
    }
    if (urlState.page && this.pagination) {
      this.pagination.state.value.currentPage = urlState.page;
      this.pagination.state.notify();
    }
    this.filterState.value = this.filterElements.buildFilterState();
    if (this.config.mode === "server") {
      window.addEventListener("hashchange", () => {
        const newState = readUrlState(this.config.urlSync);
        this.filterElements.clearAll();
        for (const [cat, vals] of Object.entries(newState.filters)) {
          for (const v of vals) {
            this.filterElements.activateFilter(cat, deslugify(v));
          }
        }
        if (newState.search) {
          this.filterElements.setSearchTerm(newState.search);
          this.searchTerm.value = newState.search;
        }
        this.filterState.value = this.filterElements.buildFilterState();
        this.pagination?.resetPage();
        this.loadServerPage();
      });
    }
  }
  updateUrlState() {
    const filters = {};
    for (const group of this.filterState.value.groups) {
      for (const cond of group.conditions) {
        const values = Array.isArray(cond.value) ? cond.value : [cond.value];
        if (values.length > 0) {
          filters[cond.fieldKey] = values;
        }
      }
    }
    writeUrlState(this.config.urlSync, {
      filters,
      search: this.searchTerm.value || void 0,
      sort: this.sortState.value,
      page: this.pagination?.state.value.currentPage
    });
  }
  // ─── Data loading ───────────────────────────────────────────
  async loadAllItems() {
    const listEl = this.config.element;
    const source = this.config.source;
    if (source === "dom") {
      this.allItems = this.collectDomItems();
    } else {
      setListState(listEl, "loading");
      dispatch(listEl, "supa-list:loading", { source, el: listEl });
      let rows;
      let total;
      try {
        const result = await this.dataSource.fetchAll();
        rows = result.rows;
        total = result.total;
      } catch (err) {
        logger.warn("list: fetch failed", err);
        setListState(listEl, "error");
        dispatch(listEl, "supa-list:error", { source, el: listEl, error: err });
        return;
      }
      rows = dispatchTransform(listEl, source, rows);
      renderRows(listEl, rows, true);
      listEl._supaData = rows;
      this.allItems = this.collectDomItems();
      this.allItems.forEach((item, i) => {
        item.rawData = rows[i];
      });
      this.pagination?.setTotal(total);
      setListState(listEl, rows.length === 0 ? "empty" : "loaded");
      dispatch(listEl, "supa-list:loaded", {
        source,
        el: listEl,
        count: rows.length,
        rows,
        total
      });
    }
    if (source === "dom") {
      dispatch(listEl, "supa-list:loaded", {
        source,
        el: listEl,
        count: this.allItems.length,
        rows: this.allItems.map((i) => i.rawData ?? i.fields),
        total: this.allItems.length
      });
    }
    this.filterElements.setItems(this.allItems);
    this.pipeline.setItems(this.allItems);
    await this.pipeline.trigger("start");
  }
  async loadServerPage() {
    const listEl = this.config.element;
    const source = this.config.source;
    const params = {
      filters: this.filterState.value,
      sort: this.sortState.value ?? void 0,
      offset: this.config.offset,
      limit: this.config.limit,
      where: this.config.where
    };
    setListState(listEl, "loading");
    dispatch(listEl, "supa-list:loading", { source, el: listEl });
    try {
      const { rows: fetched, total, tableTotal } = await this.dataSource.fetchPage(params);
      const rows = dispatchTransform(listEl, source, fetched);
      renderRows(listEl, rows, true);
      listEl._supaData = rows;
      this.allItems = this.collectDomItems();
      this.allItems.forEach((item, i) => {
        item.rawData = rows[i];
      });
      this.filterElements.setItems(this.allItems);
      this.pipeline.setItems(this.allItems);
      await this.pipeline.trigger("render");
      this.pagination?.setTotal(total);
      this.filterElements.updateDisplay(rows.length, total);
      const scope = listEl.closest("[data-results-scope]") || document;
      const totalEl = scope.querySelector("[data-total-results]");
      const visibleEl = scope.querySelector("[data-visible-results]");
      const tableTotalEl = scope.querySelector("[data-table-total]");
      if (totalEl) totalEl.textContent = String(total);
      if (visibleEl) visibleEl.textContent = String(rows.length);
      if (tableTotalEl && tableTotal !== void 0) tableTotalEl.textContent = String(tableTotal);
      setListState(listEl, rows.length === 0 ? "empty" : "loaded");
      dispatch(listEl, "supa-list:loaded", {
        source,
        el: listEl,
        count: rows.length,
        rows,
        total,
        limit: this.config.limit,
        offset: this.config.offset
      });
      dispatch(listEl, "supa-list:filter-ready", { total, visible: rows.length, tableTotal });
    } catch (err) {
      logger.warn("list: server page load failed", err);
      setListState(listEl, "error");
      dispatch(listEl, "supa-list:error", { source, el: listEl, error: err });
    }
  }
  // ─── DOM helpers ────────────────────────────────────────────
  collectDomItems() {
    const listEl = this.config.element;
    let elements = Array.from(listEl.querySelectorAll("[data-filter-item]")).filter((el) => !el.hasAttribute("data-supa-template") && !el.hasAttribute("data-sdx-template"));
    if (elements.length === 0) {
      elements = Array.from(listEl.querySelectorAll(".w-dyn-item"));
    }
    if (elements.length === 0) {
      const template = findTemplate(listEl);
      const appendTarget = template ? getAppendTarget(listEl, template) : listEl;
      elements = Array.from(appendTarget.children).filter(
        (c) => c instanceof HTMLElement && !c.hasAttribute("data-supa-template") && !c.hasAttribute("data-sdx-template") && !c.hasAttribute("data-supa-loading") && !c.hasAttribute("data-supa-empty") && !c.hasAttribute("data-supa-error")
      );
    }
    return elements.map((el) => extractListItem(el));
  }
  renderItems(items) {
    const visibleIds = new Set(items.map((i) => i.id));
    for (const item of this.allItems) {
      const show = visibleIds.has(item.id);
      const el = item.element;
      const displayValue = el.tagName === "TR" || el.tagName === "TBODY" ? "table-row" : "";
      el.style.display = show ? displayValue : "none";
    }
    const ordered = this.pipeline.getResult("sort");
    if (ordered.length > 1) {
      const parent = ordered[0].element.parentElement;
      if (parent && ordered.every((i) => i.element.parentElement === parent)) {
        for (const item of ordered) parent.appendChild(item.element);
      }
    }
    const total = this.config.mode === "server" ? this.pagination?.state.value.totalItems ?? this.allItems.length : this.allItems.length;
    this.filterElements.updateDisplay(items.length, total);
    if (this.config.mode === "client") {
      this.filterElements.updateFacetCounts(this.computeFacetCounts());
    }
    this.events.emit("render", { visible: items.length, total });
    dispatch(this.config.element, "supa-list:render", { visible: items.length, total });
  }
  computeFacetCounts() {
    const counts = /* @__PURE__ */ new Map();
    const state = this.filterState.value;
    const term = this.searchTerm.value;
    for (const category of this.filterElements.getCategories()) {
      const reduced = {
        groupsMatch: state.groupsMatch,
        groups: state.groups.filter((g) => g.id !== category)
      };
      let candidates = reduced.groups.length ? filterItems(this.allItems, reduced) : this.allItems;
      if (term) candidates = searchItems(candidates, term);
      const perValue = /* @__PURE__ */ new Map();
      for (const item of candidates) {
        const raw = item.fields[category]?.value;
        if (!raw) continue;
        const key = raw.toLowerCase();
        perValue.set(key, (perValue.get(key) || 0) + 1);
      }
      counts.set(category, perValue);
    }
    return counts;
  }
};
function dispatch(el, name, detail) {
  el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
}
function dispatchTransform(el, source, rows) {
  const event = new CustomEvent("supa-list:transform", {
    bubbles: true,
    detail: { source, el, rows }
  });
  el.dispatchEvent(event);
  return Array.isArray(event.detail.rows) ? event.detail.rows : rows;
}
var STATE_ATTR = "data-supa-state";
function setListState(el, state) {
  el.setAttribute(STATE_ATTR, state);
  toggleSlot(el.querySelector(":scope > [data-supa-loading]"), state === "loading");
  toggleSlot(el.querySelector(":scope > [data-supa-empty]"), state === "empty");
  toggleSlot(el.querySelector(":scope > [data-supa-error]"), state === "error");
}
function toggleSlot(el, on) {
  if (el) el.hidden = !on;
}
function resolveSource(listEl) {
  const explicit = (readAttr(listEl, "source") || "").toLowerCase();
  if (explicit === "dom" || explicit === "static") return "dom";
  if (explicit === "json") return "json";
  if (explicit === "webflow") return "webflow";
  if (explicit === "edge") return "edge";
  if (explicit === "supabase-table" || explicit === "supabase") return "supabase-table";
  const legacyMode = (listEl.getAttribute("data-supa-mode") || "").toLowerCase();
  if (legacyMode === "edge") return "edge";
  if (legacyMode === "supabase") return "supabase-table";
  if (listEl.hasAttribute("data-supa-collection")) return "webflow";
  if (listEl.hasAttribute("data-supa-endpoint")) return "edge";
  if (listEl.hasAttribute("data-supa-table")) return "supabase-table";
  if (readAttr(listEl, "url")) return "edge";
  return "dom";
}
function findPaginationEl(listEl) {
  const name = readAttr(listEl, "list") || "";
  const all = Array.from(document.querySelectorAll("[data-supa-pagination], [data-sdx-pagination]"));
  if (!all.length) return null;
  if (name) {
    const named = all.find((el) => (el.getAttribute("data-supa-pagination") || el.getAttribute("data-sdx-pagination")) === name);
    if (named) return named;
  }
  const listCount = document.querySelectorAll("[data-supa-list], [data-sdx-list]").length;
  return listCount === 1 ? all[0] : null;
}
function readListConfig(listEl) {
  const source = resolveSource(listEl);
  const filterMode = readAttr(listEl, "filter");
  let mode;
  if (source === "dom" || source === "json" || source === "webflow") {
    mode = "client";
  } else if (filterMode === "server") {
    mode = "server";
  } else if (filterMode === "client") {
    mode = "client";
  } else {
    const limit = parseInt(readAttr(listEl, "limit") || "0", 10);
    mode = limit > 0 && limit <= 200 ? "client" : "server";
  }
  let paginationMode;
  const paginationEl = findPaginationEl(listEl);
  if (paginationEl) {
    paginationMode = paginationEl.getAttribute("data-supa-pagination-mode") || paginationEl.getAttribute("data-sdx-pagination-mode") || "load-more";
  }
  const urlSync = defaultUrlSyncConfig({
    strategy: listEl.getAttribute("data-url-strategy") || "hash",
    prefix: listEl.getAttribute("data-url-prefix") || ""
  });
  return {
    element: listEl,
    source,
    mode,
    endpoint: readAttr(listEl, "endpoint") || void 0,
    url: readAttr(listEl, "url") || void 0,
    table: readAttr(listEl, "table") || void 0,
    collection: readAttr(listEl, "collection") || void 0,
    webflowProxy: readAttr(listEl, "webflow-proxy") || void 0,
    webflowLive: readAttr(listEl, "webflow-live") !== "false",
    method: readAttr(listEl, "method") || void 0,
    select: readAttr(listEl, "select") || void 0,
    limit: parseInt(readAttr(listEl, "limit") || (source === "webflow" ? "100" : "20"), 10),
    offset: parseInt(readAttr(listEl, "offset") || "0", 10),
    order: readAttr(listEl, "order") || void 0,
    where: readAttr(listEl, "where") || void 0,
    urlSync,
    paginationMode,
    scrollOnFilter: listEl.hasAttribute("data-scroll-on-filter"),
    scrollOffset: parseInt(listEl.getAttribute("data-scroll-offset") || "50", 10)
  };
}
function getListInstance(el) {
  return INSTANCES.get(el) || null;
}
async function reloadList(el) {
  const instance = el && INSTANCES.get(el);
  if (instance) return instance.reload();
}
function mountList(listEl) {
  const list2 = new SupaList(listEl);
  list2.init().catch((err) => logger.warn("list: init failed", err));
  listEl.addEventListener("supa-list:reload", () => {
    list2.reload();
  });
  return list2;
}
var standaloneRan = false;
function initStandaloneFilter() {
  if (standaloneRan) return;
  const hasFilterUI = document.querySelector("[data-filter-button], [data-filter-checkbox], [data-filter-select], [data-search-input]");
  const hasList = document.querySelector("[data-supa-list], [data-sdx-list]");
  if (!hasFilterUI || hasList) return;
  const items = Array.from(document.querySelectorAll("[data-filter-item]")).map((el) => extractListItem(el));
  if (items.length === 0) return;
  standaloneRan = true;
  const filterElements = new FilterElements();
  filterElements.init();
  filterElements.setItems(items);
  const pipeline = new Pipeline();
  pipeline.setItems(items);
  pipeline.addHook("filter", (allItems) => {
    const state = filterElements.buildFilterState();
    let result = allItems;
    if (state.groups.length > 0) result = filterItems(result, state);
    const search = filterElements.getSearchTerm();
    if (search) result = searchItems(result, search);
    return result;
  });
  pipeline.addHook("render", (visible) => {
    const visibleIds = new Set(visible.map((i) => i.id));
    for (const item of items) {
      const el = item.element;
      const show = visibleIds.has(item.id);
      el.style.display = show ? el.tagName === "TR" || el.tagName === "TBODY" ? "table-row" : "" : "none";
    }
    filterElements.updateDisplay(visible.length, items.length);
    return visible;
  });
  const triggerFilter = debounce2(() => {
    pipeline.trigger("filter");
  }, 50);
  filterElements.events.on("filter:change", triggerFilter);
  filterElements.events.on("search:change", triggerFilter);
  pipeline.trigger("start");
}

// src/modules/sdx-list.ts
var SELECTORS5 = ["[data-supa-list]", "[data-sdx-list]"];
function initList(root) {
  eachNew(root, SELECTORS5.join(","), "list", (el) => {
    mountList(el);
  });
  initStandaloneFilter();
}
register("list", initList, SELECTORS5);
if (typeof window !== "undefined") {
  window.SDX = window.SDX || {};
  window.SDX.list = window.SDX.list || {};
  window.SDX.list.reload = reloadList;
  window.SDX.list.get = getListInstance;
}

// src/modules/sdx-load.ts
var SELECTORS6 = attrSelectors("load");
var DEFAULT_NEXT = "a.w-pagination-next, [data-load-next]";
var ITEM_SELECTOR = ".w-dyn-item, [data-filter-item]";
function initLoad(root) {
  eachNew(root, SELECTORS6.join(","), "load", (el) => {
    const mode = (readAttr(el, "load") || "all").toLowerCase();
    if (mode !== "all") {
      logger.warn(`load: mode "${mode}" not supported yet \u2014 use data-sdx-load="all"`);
      return;
    }
    loadAllPages(el).catch((err) => {
      logger.warn("load: failed", err);
      dispatch2(el, "sdx-load:error", { error: err });
    });
  });
}
async function loadAllPages(listEl) {
  const nextSelector = readAttr(listEl, "load-next") || DEFAULT_NEXT;
  const maxPages = parseInt(readAttr(listEl, "load-max-pages") || "25", 10);
  const allLoadLists = Array.from(document.querySelectorAll(SELECTORS6.join(",")));
  const listIndex = allLoadLists.indexOf(listEl);
  const firstItem = listEl.querySelector(ITEM_SELECTOR);
  const itemTarget = firstItem?.parentElement || listEl;
  let nextLink = listEl.querySelector(nextSelector);
  let pages = 0;
  while (nextLink?.getAttribute("href") && pages < maxPages) {
    const url = new URL(nextLink.getAttribute("href"), window.location.href);
    const res = await fetch(url.toString(), { credentials: "same-origin" });
    if (!res.ok) throw new Error(`page fetch failed: ${res.status} ${res.statusText}`);
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const remoteLists = doc.querySelectorAll(SELECTORS6.join(","));
    const remoteList = remoteLists[listIndex];
    if (!remoteList) {
      logger.warn("load: matching list not found on fetched page", url.toString());
      break;
    }
    const remoteItems = Array.from(remoteList.querySelectorAll(ITEM_SELECTOR));
    for (const item of remoteItems) {
      itemTarget.appendChild(document.importNode(item, true));
    }
    pages++;
    dispatch2(listEl, "sdx-load:page", { page: pages, added: remoteItems.length });
    nextLink = remoteList.querySelector(nextSelector);
  }
  if (pages >= maxPages && nextLink) {
    logger.warn(`load: stopped at the ${maxPages}-page cap \u2014 raise data-sdx-load-max-pages if intentional`);
  }
  if (!readAttr(listEl, "load-keep-pagination")) {
    listEl.querySelectorAll(".w-pagination-wrapper, [data-load-pagination]").forEach((el) => {
      el.hidden = true;
    });
  }
  const instance = getListInstance(listEl);
  if (instance) await instance.reload();
  const total = listEl.querySelectorAll(ITEM_SELECTOR).length;
  dispatch2(listEl, "sdx-load:done", { pages, total });
  logger.debug(`load: merged ${pages} page(s), ${total} items total`);
}
function dispatch2(el, name, detail) {
  el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
}
register("load", initLoad, SELECTORS6);

// src/modules/sdx-export.ts
var delegated = false;
function initExport(_root) {
  if (delegated) return;
  delegated = true;
  document.addEventListener("click", (e) => {
    const btn = e.target?.closest?.("[data-sdx-export], [data-supa-export]");
    if (!btn) return;
    const scope = (readAttr(btn, "export") || "filtered").toLowerCase();
    if (scope === "csv") {
      exportList(btn, "all");
      return;
    }
    exportList(btn, scope === "all" ? "all" : "filtered");
  });
}
function exportList(btn, scope) {
  const listEl = resolveTarget(btn);
  if (!listEl) {
    logger.warn("export: no list found for", btn);
    return;
  }
  const rows = collectRows(listEl, scope);
  if (!rows.length) {
    logger.warn("export: no data to export on", listEl);
    return;
  }
  const filename = readAttr(btn, "filename") || `${readAttr(listEl, "list") || readAttr(listEl, "endpoint") || readAttr(listEl, "table") || "export"}.csv`;
  downloadCsv(rows, filename.endsWith(".csv") ? filename : `${filename}.csv`);
  listEl.dispatchEvent(new CustomEvent("sdx-export:done", {
    bubbles: true,
    detail: { count: rows.length, filename, scope }
  }));
}
function resolveTarget(btn) {
  const target = readAttr(btn, "target");
  if (target) {
    const byId = document.getElementById(target);
    if (byId) return byId;
    const byName = document.querySelector(
      `[data-supa-list="${target}"], [data-sdx-list="${target}"]`
    );
    if (byName) return byName;
  }
  return btn.closest("[data-supa-list], [data-sdx-list]") || document.querySelector("[data-supa-list], [data-sdx-list]");
}
function collectRows(listEl, scope) {
  const instance = getListInstance(listEl);
  if (instance) {
    const items = scope === "filtered" ? instance.pipeline.getResult("filter") : instance.pipeline.getResult("start");
    if (items.length) {
      return items.map(
        (item) => item.rawData ?? Object.fromEntries(Object.entries(item.fields).map(([k, f]) => [k, f.value]))
      );
    }
  }
  return listEl._supaData || [];
}
function downloadCsv(data, filename) {
  const headers = Array.from(data.reduce((set, row) => {
    Object.keys(row).forEach((k) => set.add(k));
    return set;
  }, /* @__PURE__ */ new Set()));
  const escape = (val) => {
    if (val === null || val === void 0) return "";
    let s = typeof val === "object" ? JSON.stringify(val) : String(val);
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      s = `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [
    headers.join(","),
    ...data.map((row) => headers.map((h) => escape(row[h])).join(","))
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
register("export", initExport, []);

// src/modules/supa-form.js
var STATE_ATTR2 = "data-supa-state";
function initForm(root) {
  (root || document).querySelectorAll("form[data-supa-form]:not([data-mtek-init])").forEach(setupForm4);
}
function setupForm4(form) {
  form.setAttribute("novalidate", "");
  form.setAttribute("data-mtek-init", "form");
  let submitting = false;
  const usesShield = form.hasAttribute("data-supa-shield");
  form.addEventListener("submit", async (event) => {
    if (event.defaultPrevented) return;
    if (usesShield) {
      const shieldPassed = form.dataset.supaShieldPassed === "true";
      if (!shieldPassed) {
        form.addEventListener("supa-shield:passed", () => {
          form.dataset.supaShieldPassed = "true";
        }, { once: true });
        return;
      }
      delete form.dataset.supaShieldPassed;
    }
    event.preventDefault();
    if (form.hasAttribute("data-supa-validate") && !form.checkValidity()) {
      return;
    }
    if (submitting) {
      logger.debug("form: submit ignored, already in flight");
      return;
    }
    const source = resolveSource2(form);
    if (!source) {
      logger.warn("form: no source resolvable on", form);
      return;
    }
    submitting = true;
    const submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
    const restoreBtn = swapButtonLabel(submitBtn);
    setState(form, "submitting");
    let payload;
    try {
      payload = collectPayload(form);
    } catch (err) {
      logger.warn("form: payload collection failed", err);
      submitting = false;
      restoreBtn();
      setState(form, "error");
      runActions(form, form.getAttribute("data-supa-error-action"));
      form.dispatchEvent(new CustomEvent("supa-form:error", {
        bubbles: true,
        detail: { source, payload: null, error: err }
      }));
      return;
    }
    form.dispatchEvent(new CustomEvent("supa-form:submitting", {
      bubbles: true,
      detail: { source, payload }
    }));
    try {
      const response = await submitTo(source, form, payload);
      setState(form, "success");
      restoreBtn();
      submitting = false;
      runActions(form, form.getAttribute("data-supa-success-action"));
      maybeFireToast(form.getAttribute("data-supa-success-toast"), "success");
      if (form.hasAttribute("data-supa-reset-on-success")) form.reset();
      form.dispatchEvent(new CustomEvent("supa-form:success", {
        bubbles: true,
        detail: { source, payload, response }
      }));
    } catch (err) {
      logger.warn(`form: ${source} submit failed`, err);
      setState(form, "error");
      restoreBtn();
      submitting = false;
      runActions(form, form.getAttribute("data-supa-error-action"));
      maybeFireToast(form.getAttribute("data-supa-error-toast"), "danger");
      form.dispatchEvent(new CustomEvent("supa-form:error", {
        bubbles: true,
        detail: { source, payload, error: err }
      }));
    }
  });
}
function resolveSource2(form) {
  const explicit = form.getAttribute("data-supa-source");
  if (explicit === "supabase-table" || explicit === "edge" || explicit === "webflow") {
    return explicit;
  }
  if (form.hasAttribute("data-supa-collection")) return "webflow";
  if (form.hasAttribute("data-supa-endpoint")) return "edge";
  if (form.hasAttribute("data-supa-table")) return "supabase-table";
  return null;
}
async function submitTo(source, form, payload) {
  switch (source) {
    case "edge":
      return submitToEdge(form, payload);
    case "supabase-table":
      return submitToSupabase(form, payload);
    case "webflow":
      return submitToWebflow(form, payload);
    default:
      throw new ConfigError(`unknown source: ${source}`);
  }
}
async function submitToEdge(form, payload) {
  const endpoint = form.getAttribute("data-supa-endpoint");
  if (!endpoint) throw new ConfigError("data-supa-endpoint is required for edge source");
  const id = form.getAttribute("data-supa-id");
  const method = (form.getAttribute("data-supa-method") || (id ? "PATCH" : "POST")).toUpperCase();
  const url = id && !endpoint.includes(id) ? endpoint.endsWith("/") ? `${endpoint}${id}` : `${endpoint}/${id}` : endpoint;
  switch (method) {
    case "POST":
      return apiPost(url, payload);
    case "PUT":
      return apiPut(url, payload);
    case "PATCH":
      return apiPatch(url, payload);
    case "DELETE":
      return apiDelete(url);
    case "GET":
      return apiGet(url);
    // rare but supported (e.g. server-side validation hop)
    default:
      throw new ConfigError(`unsupported method: ${method}`);
  }
}
async function submitToSupabase(form, payload) {
  const supa = typeof window !== "undefined" && window.supa;
  if (!supa) throw new ConfigError("window.supa is not initialized");
  const table = form.getAttribute("data-supa-table");
  if (!table) throw new ConfigError("data-supa-table is required for supabase-table source");
  const id = form.getAttribute("data-supa-id");
  const method = (form.getAttribute("data-supa-method") || (id ? "update" : "insert")).toLowerCase();
  let query = supa.from(table);
  switch (method) {
    case "insert":
      query = query.insert(payload);
      break;
    case "upsert":
      query = query.upsert(payload);
      break;
    case "update": {
      if (!id) throw new ConfigError("data-supa-id is required for update");
      query = query.update(payload).eq("id", id);
      break;
    }
    case "delete": {
      if (!id) throw new ConfigError("data-supa-id is required for delete");
      query = query.delete().eq("id", id);
      break;
    }
    default:
      throw new ConfigError(`unsupported method: ${method}`);
  }
  const { data, error } = await query.select();
  if (error) throw new ApiError(error.message, { body: error });
  return data;
}
async function submitToWebflow(form, payload) {
  const collectionId = form.getAttribute("data-supa-collection");
  if (!collectionId) throw new ConfigError("data-supa-collection is required for webflow source");
  const proxy = form.getAttribute("data-supa-webflow-proxy") || typeof window !== "undefined" && window.__CFG?.webflowProxyEndpoint || "webflow/cms";
  const id = form.getAttribute("data-supa-id");
  const isLive = form.getAttribute("data-supa-webflow-live") === "true";
  const isDraft = form.getAttribute("data-supa-webflow-is-draft") !== "false";
  const item = id ? { id, fieldData: payload } : { fieldData: payload, isDraft };
  const body = {
    collectionId,
    items: [item],
    ...id ? { itemId: id, isLive } : {}
  };
  if (id) {
    return apiPatch(proxy, body);
  }
  return apiPost(proxy, body);
}
function collectPayload(form) {
  const payload = {};
  Array.from(form.elements).forEach((field) => {
    if (!field.name) return;
    if (field.disabled) return;
    if (field.hasAttribute("data-supa-skip")) return;
    if (["INPUT", "SELECT", "TEXTAREA"].indexOf(field.tagName) === -1) return;
    const explicitType = field.getAttribute("data-supa-type");
    const value = readField(field, explicitType);
    if (value === void 0) return;
    payload[field.name] = value;
  });
  const formOptIn = form.hasAttribute("data-supa-attach-attribution");
  const globalOptIn = typeof window !== "undefined" && window.SupaBind?.attachAttributionToForms === true;
  if (formOptIn || globalOptIn) {
    const attr = typeof window !== "undefined" && window.SupaBind?.attribution?.get?.();
    if (attr) payload._attribution = attr;
  }
  const collectorName = form.getAttribute("data-supa-collect-fn");
  if (collectorName) {
    const fn = typeof window !== "undefined" && window.SupaBind?.formCollectors?.[collectorName];
    if (typeof fn === "function") {
      const formData = new FormData(form);
      const result = fn(payload, form, formData);
      if (result && typeof result === "object") return result;
    } else {
      logger.warn(`form: collector "${collectorName}" not registered`);
    }
  }
  return payload;
}
function readField(field, explicitType) {
  if (explicitType) {
    const raw = field.value;
    if (raw === "" || raw == null) return field.required ? "" : void 0;
    switch (explicitType) {
      case "number": {
        const n = parseFloat(raw);
        return isNaN(n) ? void 0 : n;
      }
      case "json": {
        try {
          return JSON.parse(raw);
        } catch {
          return void 0;
        }
      }
      case "csv":
        return raw.split(",").map((s) => s.trim()).filter(Boolean);
      case "date":
        return new Date(raw).toISOString();
      case "bool":
        return raw === "true" || raw === "1";
      default:
        return raw;
    }
  }
  if (field.type === "checkbox") {
    if (!field.name) return void 0;
    return field.checked;
  }
  if (field.type === "radio") {
    return field.checked ? field.value : void 0;
  }
  if (field.tagName === "SELECT" && field.multiple) {
    return Array.from(field.selectedOptions).map((o) => o.value);
  }
  if (field.type === "number") {
    if (field.value === "") return field.required ? "" : void 0;
    const n = parseFloat(field.value);
    return isNaN(n) ? void 0 : n;
  }
  if (field.type === "file") {
    return field.dataset.uploadedUrl || void 0;
  }
  if (field.value === "") {
    return field.required ? "" : void 0;
  }
  return field.value;
}
function swapButtonLabel(btn) {
  if (!btn) return () => {
  };
  const original = btn.innerHTML;
  const wasDisabled = btn.disabled;
  const newLabel = btn.getAttribute("data-supa-submit-text");
  if (newLabel) btn.innerHTML = newLabel;
  btn.disabled = true;
  return () => {
    btn.innerHTML = original;
    btn.disabled = wasDisabled;
  };
}
function setState(form, state) {
  form.setAttribute(STATE_ATTR2, state);
}
function runActions(form, directives) {
  if (!directives) return;
  directives.split(",").map((s) => s.trim()).filter(Boolean).forEach((directive) => {
    const [action, ...rest] = directive.split(":");
    const target = rest.join(":");
    switch (action) {
      case "hide":
        document.querySelectorAll(target).forEach((el) => el.hidden = true);
        break;
      case "show":
        document.querySelectorAll(target).forEach((el) => el.hidden = false);
        break;
      case "redirect":
        setTimeout(() => {
          window.location.href = target;
        }, 400);
        break;
      case "reload-list": {
        const reload = window.SupaBind?.list?.reload;
        if (typeof reload !== "function") {
          logger.warn("form: reload-list action requires SupaBind.list.reload");
          return;
        }
        document.querySelectorAll(target).forEach((el) => reload(el));
        break;
      }
      default:
        logger.warn(`form: unknown action "${action}"`);
    }
  });
}
function maybeFireToast(message, variant) {
  if (!message) return;
  const toast = window.SupaBind?.toast || window.MTek?.toast;
  if (typeof toast === "function") {
    toast({ message, variant, position: "br" });
  }
}
register("form", initForm, ["form[data-supa-form]"]);

// src/modules/sdx-icon.ts
var SPRITE_ID = "icons-sprite";
var SVG_NS = "http://www.w3.org/2000/svg";
var XLINK_NS = "http://www.w3.org/1999/xlink";
var spritePromise = null;
var warnedNoUrl = false;
function spriteUrl() {
  return document.body?.getAttribute("data-icons-sprite-url") || document.documentElement?.getAttribute("data-icons-sprite-url") || (typeof window !== "undefined" ? window.__CFG?.iconsSpriteUrl : void 0) || null;
}
function loadSprite() {
  if (spritePromise) return spritePromise;
  const existing = document.getElementById(SPRITE_ID);
  if (existing instanceof SVGSVGElement) {
    spritePromise = Promise.resolve(existing);
    return spritePromise;
  }
  const url = spriteUrl();
  if (!url) {
    if (!warnedNoUrl) {
      warnedNoUrl = true;
      logger.warn(
        "icon: elements found but no sprite configured \u2014 set __CFG.iconsSpriteUrl or data-icons-sprite-url on <body>"
      );
    }
    return Promise.resolve(null);
  }
  spritePromise = fetch(url).then((res) => {
    if (!res.ok) throw new Error(`sprite fetch failed: ${res.status}`);
    return res.text();
  }).then((svgText) => {
    const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
    if (doc.querySelector("parsererror")) throw new Error("sprite is not valid SVG");
    const sprite = doc.querySelector("svg");
    if (!sprite) throw new Error("sprite file has no <svg> root");
    sprite.id = SPRITE_ID;
    sprite.style.display = "none";
    sprite.setAttribute("aria-hidden", "true");
    const target = document.body || document.head;
    target.insertBefore(sprite, target.firstChild);
    return sprite;
  }).catch((err) => {
    logger.warn("icon: could not load sprite", err);
    spritePromise = null;
    return null;
  });
  return spritePromise;
}
function initIcon(root) {
  const selector = ["[data-icon]", ...attrSelectors("icon")].join(",");
  const pending = [];
  eachNew(root, selector, "icon", (el) => pending.push(el));
  if (!pending.length) return;
  loadSprite().then((sprite) => {
    if (!sprite) return;
    pending.forEach((el) => renderIcon(el, sprite));
  });
}
function renderIcon(el, sprite) {
  const name = readAttr(el, "icon", { bare: true });
  if (!name) return;
  const size = readAttr(el, "icon-size", { bare: true }) || "1em";
  const title = readAttr(el, "icon-title", { bare: true }) || "";
  const color = readAttr(el, "icon-color", { bare: true }) || "";
  const stroke = readAttr(el, "icon-stroke", { bare: true }) || "";
  const symbol = sprite.querySelector(`#icon-${cssEscape(name)}`);
  if (!symbol) logger.debug(`icon: #icon-${name} not found in sprite`);
  const viewBox = symbol?.getAttribute("viewBox") || "0 0 24 24";
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", title ? "false" : "true");
  svg.setAttribute("role", "img");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("class", `icon icon--${name}`);
  svg.setAttribute("viewBox", viewBox);
  if (title) {
    const titleEl = document.createElementNS(SVG_NS, "title");
    titleEl.textContent = title;
    svg.appendChild(titleEl);
  }
  const use = document.createElementNS(SVG_NS, "use");
  const href = `#icon-${name}`;
  use.setAttributeNS(XLINK_NS, "href", href);
  use.setAttribute("href", href);
  svg.appendChild(use);
  if (color) {
    svg.style.setProperty("--icon-color", color);
    svg.style.color = color;
  }
  if (stroke) {
    svg.style.setProperty("--icon-stroke", stroke);
    svg.style.stroke = stroke;
  }
  el.innerHTML = "";
  el.appendChild(svg);
}
function cssEscape(s) {
  return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(s) : s.replace(/[^\w-]/g, "");
}
register("icon", initIcon, ["[data-icon]", ...attrSelectors("icon")]);

// src/modules/sdx-mask.ts
var IMASK_CDN = "https://cdn.jsdelivr.net/npm/imask";
var SELECTORS7 = [
  "[data-mask]",
  "[data-mask-preset]",
  ...attrSelectors("mask"),
  ...attrSelectors("mask-preset")
];
var PRESETS = {
  "phone-us": { mask: "(000) 000-0000" },
  "phone-int": { mask: "+{1}(000)000-00-00" },
  "date": { mask: "00/00/0000" },
  "time": { mask: "00:00" },
  "zip": { mask: "00000" },
  "zip-extended": { mask: "00000-0000" },
  "ssn": { mask: "000-00-0000" },
  "credit-card": { mask: "0000 0000 0000 0000" }
};
function initMask(root) {
  const scope = root || document;
  if (!scope.querySelector(SELECTORS7.join(","))) return;
  const IMask = typeof window !== "undefined" && window.IMask;
  if (!IMask) {
    ensureImaskLoaded();
    return;
  }
  eachNew(root, SELECTORS7.join(","), "mask", (el) => applyMask(el, IMask));
}
var loading = false;
function ensureImaskLoaded() {
  if (loading || document.querySelector("script[data-dynamic-imask]")) return;
  loading = true;
  const script = document.createElement("script");
  script.src = IMASK_CDN;
  script.async = true;
  script.setAttribute("data-dynamic-imask", "true");
  script.onload = () => initMask();
  script.onerror = () => logger.warn("mask: failed to load IMask from CDN");
  document.head.appendChild(script);
}
function applyMask(field, IMask) {
  const preset = readAttr(field, "mask-preset", { bare: true });
  if (preset) {
    if (preset === "phone-us-optional-int") {
      IMask(field, {
        mask: [
          { mask: "+{1} (000) 000-0000", lazy: false },
          { mask: "(000) 000-0000", lazy: false }
        ],
        dispatch: (appended, dynamicMasked) => {
          const full = ((dynamicMasked.value || "") + appended).trimStart();
          const digits = full.replace(/\D/g, "");
          if (full.startsWith("+") || digits.length > 0 && digits[0] === "1") {
            return dynamicMasked.compiledMasks[0];
          }
          return dynamicMasked.compiledMasks[1];
        }
      });
      return;
    }
    if (PRESETS[preset]) {
      IMask(field, PRESETS[preset]);
      return;
    }
    logger.warn(`mask: unknown preset "${preset}"`);
  }
  const pattern = readAttr(field, "mask", { bare: true });
  if (!pattern) return;
  try {
    IMask(field, { mask: pattern });
  } catch (err) {
    logger.warn(`mask: failed to apply "${pattern}"`, err);
  }
}
register("mask", initMask, SELECTORS7);

// src/modules/sdx-select-placeholder.ts
var SELECTORS8 = ["select[data-hide-placeholder]", ...attrSelectors("hide-placeholder").map((s) => `select${s}`)];
function initSelectPlaceholder(root) {
  eachNew(root, SELECTORS8.join(","), "select-placeholder", (el) => {
    const sel = el;
    const first = sel.querySelector("option");
    if (!first) return;
    if (first.value === "") {
      first.disabled = true;
      first.hidden = true;
      if (!sel.value) sel.value = "";
    }
  });
}
register("select-placeholder", initSelectPlaceholder, SELECTORS8);

// src/core/coexist.ts
function mtekActive() {
  if (typeof window === "undefined") return false;
  const M = window.MTek;
  return !!(M && typeof M.init === "function" && !M.__sdx);
}

// src/modules/sdx-tabs.ts
function switchTab(tabsContainer, targetId) {
  if (!targetId) return;
  tabsContainer.querySelectorAll("[data-tab-target]").forEach((tab) => {
    const isActive = tab.getAttribute("data-tab-target") === targetId;
    tab.classList.toggle("is-active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
    tab.setAttribute("tabindex", isActive ? "0" : "-1");
  });
  tabsContainer.querySelectorAll("[data-tab-panel]").forEach((panel) => {
    const isActive = panel.getAttribute("data-tab-panel") === targetId;
    panel.classList.toggle("is-active", isActive);
    panel.setAttribute("aria-hidden", String(!isActive));
  });
  const syncKey = tabsContainer.getAttribute("data-tabs-sync");
  if (syncKey && window.history && window.location) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set(syncKey, targetId);
      history.replaceState(null, "", url);
    } catch (_) {
    }
  }
  if (tabsContainer.getAttribute("data-tabs-autoplay") === "true") {
    const bar = tabsContainer.querySelector(".tabs__tab.is-active .tabs__progress");
    if (bar) {
      bar.style.animation = "none";
      void bar.offsetWidth;
      bar.style.animation = "";
    }
  }
}
function advanceNextTab(tabsContainer) {
  const tabs = Array.from(tabsContainer.querySelectorAll("[data-tab-target]"));
  if (tabs.length === 0) return;
  let activeIndex = 0;
  for (let i = 0; i < tabs.length; i++) {
    if (tabs[i].classList.contains("is-active")) {
      activeIndex = i;
      break;
    }
  }
  const next = tabs[(activeIndex + 1) % tabs.length];
  if (next) switchTab(tabsContainer, next.getAttribute("data-tab-target"));
}
var mtekDelegated = false;
function initMtekDialect(root) {
  if (mtekActive()) return;
  if (!mtekDelegated) {
    mtekDelegated = true;
    document.addEventListener("click", (e) => {
      const tab = e.target.closest?.("[data-tab-target]");
      if (!tab) return;
      const container = tab.closest("[data-tabs]");
      if (!container) return;
      e.preventDefault();
      switchTab(container, tab.getAttribute("data-tab-target"));
    });
  }
  eachNew(root, "[data-tabs]", "tabs-mtek", (tabsContainer) => {
    const list2 = tabsContainer.querySelector(".tabs__list");
    if (list2) list2.setAttribute("role", "tablist");
    tabsContainer.querySelectorAll("[data-tab-target]").forEach((tab) => {
      tab.setAttribute("role", "tab");
      const targetId = tab.getAttribute("data-tab-target");
      if (targetId) tab.setAttribute("aria-controls", targetId);
    });
    tabsContainer.querySelectorAll("[data-tab-panel]").forEach((panel) => {
      panel.setAttribute("role", "tabpanel");
    });
    if (tabsContainer.getAttribute("data-tabs-autoplay") === "true") {
      const duration = tabsContainer.getAttribute("data-tabs-autoplay-duration") || "5s";
      tabsContainer.style.setProperty("--tabs-autoplay-duration", duration);
      tabsContainer.querySelectorAll("[data-tab-target]").forEach((tab) => {
        if (!tab.querySelector(".tabs__progress")) {
          const bar = document.createElement("span");
          bar.className = "tabs__progress";
          bar.setAttribute("aria-hidden", "true");
          tab.appendChild(bar);
        }
      });
      tabsContainer.addEventListener("animationend", (e) => {
        const t = e.target;
        if (t && t.classList.contains("tabs__progress")) {
          advanceNextTab(tabsContainer);
        }
      });
      const pause = () => tabsContainer.classList.add("is-paused");
      const resume = () => tabsContainer.classList.remove("is-paused");
      tabsContainer.addEventListener("mouseenter", pause);
      tabsContainer.addEventListener("mouseleave", resume);
      tabsContainer.addEventListener("focusin", pause);
      tabsContainer.addEventListener("focusout", resume);
    }
    const syncKey = tabsContainer.getAttribute("data-tabs-sync");
    let urlTarget = null;
    if (syncKey && window.location) {
      try {
        urlTarget = new URL(window.location.href).searchParams.get(syncKey);
      } catch (_) {
      }
    }
    const active2 = urlTarget && tabsContainer.querySelector(`[data-tab-target="${urlTarget}"]`) || tabsContainer.querySelector("[data-tab-target].is-active");
    const first = active2 || tabsContainer.querySelector("[data-tab-target]");
    if (first) switchTab(tabsContainer, first.getAttribute("data-tab-target"));
    tabsContainer.setAttribute("data-mtek-init", "sdx");
  });
}
var WORK_SELECTORS = ["[data-tabs-sync]", ...attrSelectors("tabs-sync")].map((s) => `${s}:not([data-tabs])`);
function initWorkDialect(root) {
  eachNew(root, WORK_SELECTORS.join(","), "tabs", (group) => {
    const paramName = readAttr(group, "tabs-sync", { bare: true }) || "tab";
    const tabs = Array.from(group.querySelectorAll("[data-tab-id]"));
    if (!tabs.length) return;
    const activeClass = readAttr(group, "tabs-active-class", { bare: true }) || "is-active";
    const setActive = (id) => {
      tabs.forEach((tab) => {
        const isActive = tab.getAttribute("data-tab-id") === id;
        tab.classList.toggle(activeClass, isActive);
        const panelSelector = tab.getAttribute("data-tab-panel");
        if (panelSelector) {
          const panel = document.querySelector(panelSelector);
          if (panel) {
            panel.hidden = !isActive;
            panel.classList.toggle(activeClass, isActive);
          }
        }
      });
    };
    const fromUrl = new URL(window.location.href).searchParams.get(paramName);
    if (fromUrl) setActive(fromUrl);
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const id = tab.getAttribute("data-tab-id");
        if (!id) return;
        setActive(id);
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.set(paramName, id);
        window.history.replaceState({}, "", newUrl.toString());
      });
    });
  });
}
function initTabs(root) {
  initMtekDialect(root);
  initWorkDialect(root);
}
register("tabs", initTabs, ["[data-tabs]", ...WORK_SELECTORS]);

// src/modules/sdx-hscroll.ts
var SELECTORS9 = ["[data-hscroll]", ...attrSelectors("hscroll")].map((s) => `${s}:not([data-mtek-init])`);
function initHscroll(root) {
  eachNew(root, SELECTORS9.join(","), "hscroll", (el) => {
    const num = (suffix, fallback) => {
      const v = parseFloat(readAttr(el, suffix, { bare: true }) || "");
      return Number.isFinite(v) ? v : fallback;
    };
    const opts = {
      speed: num("hscroll-speed", 0.12),
      decay: num("hscroll-decay", 0.92),
      minV: num("hscroll-min-v", 0.15),
      minD: num("hscroll-min-d", 0.5),
      speedLines: num("hscroll-speed-lines", 40),
      speedPx: num("hscroll-speed-px", 2),
      drag: readAttr(el, "hscroll-drag", { bare: true }) === "true"
    };
    initMomentumScroll(el, opts);
  });
}
function initMomentumScroll(el, opts) {
  const prefersReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const k = opts.speed;
  const decay = opts.decay;
  const minV = opts.minV;
  const minD = opts.minD;
  const speedLines = opts.speedLines;
  const speedPx = opts.speedPx;
  let target = el.scrollLeft;
  let v = 0;
  let raf = null;
  let max = Math.max(0, el.scrollWidth - el.clientWidth);
  const ctrl = new AbortController();
  const { signal } = ctrl;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const updateMax = () => {
    max = Math.max(0, el.scrollWidth - el.clientWidth);
    target = clamp(target, 0, max);
  };
  function animate2() {
    const cur = el.scrollLeft;
    const d = target - cur;
    if (Math.abs(d) > minD) v += d * k;
    v *= decay;
    if (Math.abs(v) < minV && Math.abs(d) < minD) {
      el.scrollLeft = Math.round(target);
      raf = null;
      return;
    }
    let next = cur + v;
    if (next < 0 || next > max) {
      next = clamp(next, 0, max);
      v = 0;
      target = next;
    }
    el.scrollLeft = next;
    raf = requestAnimationFrame(animate2);
  }
  function kick(dx) {
    if (prefersReduced) {
      el.scrollLeft = clamp(el.scrollLeft + dx, 0, max);
      target = el.scrollLeft;
      return;
    }
    target = clamp(target + dx, 0, max);
    v += dx * 0.02;
    if (!raf) raf = requestAnimationFrame(animate2);
  }
  el.addEventListener(
    "wheel",
    (e) => {
      const hasDelta = e.deltaX || e.deltaY;
      if (!hasDelta) return;
      e.preventDefault();
      const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const dx = e.deltaMode === 1 ? raw * speedLines : raw * speedPx;
      kick(dx);
    },
    { passive: false, signal }
  );
  el.addEventListener("scroll", () => {
    target = el.scrollLeft;
    updateMax();
  }, { signal });
  if (opts.drag) {
    let lastX = null;
    let lastT = 0;
    let lastDx = 0;
    el.addEventListener(
      "pointerdown",
      (e) => {
        if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
        lastX = e.clientX;
        lastT = performance.now();
        lastDx = 0;
        el.setPointerCapture(e.pointerId);
      },
      { signal }
    );
    el.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerType !== "touch" && e.pointerType !== "pen" || lastX == null) return;
        const now = performance.now();
        const dx = lastX - e.clientX;
        el.scrollLeft = clamp(el.scrollLeft + dx, 0, max);
        target = el.scrollLeft;
        lastDx = dx / Math.max(1, now - lastT);
        lastX = e.clientX;
        lastT = now;
      },
      { signal }
    );
    const lift = () => {
      if (lastX == null) return;
      v = lastDx * 16;
      lastX = null;
      if (!prefersReduced && !raf) raf = requestAnimationFrame(animate2);
    };
    el.addEventListener("pointerup", lift, { signal });
    el.addEventListener("pointercancel", lift, { signal });
  }
  el.tabIndex ?? (el.tabIndex = 0);
  el.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        kick(80);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        kick(-80);
      } else if (e.key === "Home") {
        e.preventDefault();
        target = 0;
        if (!raf) raf = requestAnimationFrame(animate2);
      } else if (e.key === "End") {
        e.preventDefault();
        target = max;
        if (!raf) raf = requestAnimationFrame(animate2);
      }
    },
    { signal }
  );
  const ro = new ResizeObserver(updateMax);
  ro.observe(el);
  const mo = new MutationObserver(updateMax);
  mo.observe(el, { subtree: true, childList: true, attributes: true });
  updateMax();
  el._disposeHorizontalScroller = () => {
    ctrl.abort();
    ro.disconnect();
    mo.disconnect();
    if (raf) cancelAnimationFrame(raf);
  };
}
register("hscroll", initHscroll, SELECTORS9);

// src/core/focus.ts
var FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "audio[controls]",
  "video[controls]",
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])'
].join(",");
function focusFirst(container) {
  const first = container.querySelector(FOCUSABLE_SELECTOR);
  if (first) first.focus();
}
function trapFocus(event, container) {
  const focusable = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
  if (focusable.length === 0) {
    event.preventDefault();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active2 = document.activeElement;
  if (event.shiftKey && active2 === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active2 === last) {
    event.preventDefault();
    first.focus();
  }
}

// src/modules/sdx-modal.ts
var lastTrigger = null;
function openModal(modal) {
  if (modal.classList.contains("is-open")) return;
  if (typeof modal.showModal === "function") {
    try {
      modal.showModal();
    } catch (_) {
    }
  } else {
    modal.setAttribute("open", "");
    modal.setAttribute("aria-hidden", "false");
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      modal.classList.add("is-open");
    });
  });
  const first = modal.querySelector(FOCUSABLE_SELECTOR);
  if (first) first.focus();
}
function closeModal(modal) {
  if (modal.classList.contains("is-closing")) return;
  if (!modal.classList.contains("is-open") && !modal.hasAttribute("open")) return;
  modal.classList.remove("is-open");
  modal.classList.add("is-closing");
  const finalize = () => {
    modal.classList.remove("is-closing");
    if (typeof modal.close === "function") {
      try {
        modal.close();
      } catch (_) {
      }
    } else {
      modal.removeAttribute("open");
      modal.setAttribute("aria-hidden", "true");
    }
    if (lastTrigger && typeof lastTrigger.focus === "function") {
      lastTrigger.focus();
      lastTrigger = null;
    }
  };
  let done = false;
  const onEnd = (e) => {
    if (done) return;
    if (e && e.target !== modal && !modal.contains(e.target)) return;
    done = true;
    modal.removeEventListener("transitionend", onEnd);
    finalize();
  };
  modal.addEventListener("transitionend", onEnd);
  setTimeout(() => {
    if (!done) {
      done = true;
      finalize();
    }
  }, 320);
}
var delegated2 = false;
function initModal(root) {
  if (mtekActive()) return;
  if (!delegated2) {
    delegated2 = true;
    document.addEventListener("click", (e) => {
      const target = e.target;
      const opener = target.closest?.("[data-modal-open]");
      if (opener) {
        e.preventDefault();
        const id = opener.getAttribute("data-modal-open");
        const modal = document.querySelector(`[data-modal="${id}"]`);
        if (modal) {
          lastTrigger = opener;
          openModal(modal);
        }
        return;
      }
      const closer = target.closest?.("[data-modal-close]");
      if (closer) {
        e.preventDefault();
        const modal = closer.closest(".modal");
        if (modal) closeModal(modal);
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal.is-open, dialog.modal[open]").forEach(closeModal);
      }
    });
  }
  eachNew(root, "[data-sdx-modal-trigger]", "modal-trigger", (modal) => {
    armTriggers(modal);
  });
  eachNew(root, ".modal", "modal", (modal) => {
    if (modal.tagName !== "DIALOG") {
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.setAttribute("aria-hidden", "true");
    }
    modal.addEventListener("click", (event) => {
      if (event.target === modal) closeModal(modal);
    });
    modal.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeModal(modal);
    });
    modal.setAttribute("data-mtek-init", "sdx");
  });
}
function armTriggers(modal) {
  const spec = modal.getAttribute("data-sdx-modal-trigger") || "";
  const frequency = modal.getAttribute("data-sdx-modal-frequency") || "";
  const id = modal.getAttribute("data-modal") || modal.id || "anon";
  const seenKey = `sdx-modal-seen:${id}`;
  if (frequencyBlocked(seenKey, frequency)) return;
  const disarmers = [];
  let fired = false;
  const fire = (trigger) => {
    if (fired) return;
    fired = true;
    disarmers.forEach((fn) => fn());
    recordSeen(seenKey, frequency);
    openModal(modal);
    modal.dispatchEvent(new CustomEvent("sdx-modal:auto-open", {
      bubbles: true,
      detail: { trigger }
    }));
  };
  for (const raw of spec.split(",")) {
    const part = raw.trim().toLowerCase();
    if (!part) continue;
    if (part === "exit") {
      const onOut = (e) => {
        if (!e.relatedTarget && e.clientY <= 0) fire("exit");
      };
      document.addEventListener("mouseout", onOut);
      disarmers.push(() => document.removeEventListener("mouseout", onOut));
    } else if (part.startsWith("scroll:")) {
      const pct = parseFloat(part.slice(7)) || 50;
      const onScroll = () => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        if (max <= 0) return;
        if (window.scrollY / max * 100 >= pct) fire(`scroll:${pct}`);
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      disarmers.push(() => window.removeEventListener("scroll", onScroll));
      onScroll();
    } else if (part.startsWith("delay:")) {
      const t = setTimeout(() => fire(part), parseDuration(part.slice(6)));
      disarmers.push(() => clearTimeout(t));
    }
  }
}
function frequencyBlocked(key, frequency) {
  if (!frequency) return false;
  try {
    if (frequency === "session") return sessionStorage.getItem(key) === "1";
    const until = parseInt(localStorage.getItem(key) || "0", 10);
    return until > 0 && Date.now() < until;
  } catch (_) {
    return false;
  }
}
function recordSeen(key, frequency) {
  if (!frequency) return;
  try {
    if (frequency === "session") {
      sessionStorage.setItem(key, "1");
    } else if (frequency === "once") {
      localStorage.setItem(key, String(Date.now() + 100 * 365 * 864e5));
    } else {
      localStorage.setItem(key, String(Date.now() + parseDuration(frequency)));
    }
  } catch (_) {
  }
}
function parseDuration(s) {
  const m = s.trim().match(/^(\d+(?:\.\d+)?)(ms|s|m|h|d)?$/);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const unit = { ms: 1, s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2] || "ms"] || 1;
  return n * unit;
}
register("modal", initModal, [".modal", "[data-sdx-modal-trigger]"]);
if (typeof window !== "undefined") {
  window.SDX = window.SDX || {};
  window.SDX.openModal = openModal;
  window.SDX.closeModal = closeModal;
}

// src/modules/sdx-toast.ts
var TOAST_ICONS = {
  success: "\u2713",
  warning: "!",
  danger: "\u2715",
  info: "i"
};
function ensureToastStack(position) {
  const pos = position || "tr";
  let stack = document.querySelector(`.toast-stack[data-position="${pos}"]`);
  if (stack) return stack;
  stack = document.createElement("div");
  stack.className = "toast-stack";
  stack.setAttribute("data-position", pos);
  stack.setAttribute("role", "region");
  stack.setAttribute("aria-label", "Notifications");
  stack.setAttribute("aria-live", "polite");
  document.body.appendChild(stack);
  return stack;
}
function showToast(opts) {
  if (!opts || !opts.message) return null;
  const stack = ensureToastStack(opts.position);
  const toast = document.createElement("div");
  toast.className = "toast";
  if (opts.variant) toast.setAttribute("data-variant", opts.variant);
  toast.setAttribute("role", opts.variant === "danger" ? "alert" : "status");
  const iconChar = opts.icon || TOAST_ICONS[opts.variant || ""] || "";
  toast.innerHTML = `<span class="toast__icon" aria-hidden="true">${iconChar}</span><span class="toast__body"></span><button class="toast__close" aria-label="Dismiss">\xD7</button>`;
  toast.querySelector(".toast__body").textContent = opts.message;
  stack.appendChild(toast);
  const duration = opts.duration != null ? opts.duration : 4e3;
  if (duration > 0) {
    toast._timeout = setTimeout(() => dismissToast(toast), duration);
  }
  return toast;
}
function dismissToast(toast) {
  if (toast._timeout) clearTimeout(toast._timeout);
  toast.classList.add("is-closing");
  const remove = () => toast.remove();
  toast.addEventListener("animationend", remove, { once: true });
  setTimeout(remove, 400);
}
function dismissAlert(alertEl) {
  if (alertEl.classList.contains("is-closing")) return;
  alertEl.classList.add("is-closing");
  const remove = () => alertEl.remove();
  alertEl.addEventListener("animationend", remove, { once: true });
  setTimeout(remove, 300);
}
function dismissBanner(banner) {
  if (banner.classList.contains("is-closing")) return;
  banner.classList.add("is-closing");
  const remove = () => banner.remove();
  banner.addEventListener("animationend", remove, { once: true });
  setTimeout(remove, 300);
}
var delegated3 = false;
function initToast(_root) {
  if (delegated3 || mtekActive()) return;
  delegated3 = true;
  document.addEventListener("click", (e) => {
    const target = e.target;
    const trigger = target.closest?.("[data-toast]");
    if (trigger) {
      showToast({
        message: trigger.getAttribute("data-toast") || "",
        variant: trigger.getAttribute("data-toast-variant") || void 0,
        duration: parseInt(trigger.getAttribute("data-toast-duration") || "", 10) || 4e3,
        position: trigger.getAttribute("data-toast-position") || void 0
      });
      return;
    }
    const toastClose = target.closest?.(".toast__close");
    if (toastClose) {
      const toast = toastClose.closest(".toast");
      if (toast) dismissToast(toast);
      return;
    }
    const alertClose = target.closest?.(".alert__close");
    if (alertClose) {
      const alertEl = alertClose.closest(".alert");
      if (alertEl) dismissAlert(alertEl);
      return;
    }
    const bannerClose = target.closest?.(".banner__close");
    if (bannerClose) {
      const bannerEl = bannerClose.closest(".banner");
      if (bannerEl) dismissBanner(bannerEl);
    }
  });
}
register("toast", initToast, []);
if (typeof window !== "undefined") {
  window.SDX = window.SDX || {};
  window.SDX.toast = showToast;
  window.SDX.dismissToast = dismissToast;
  window.SDX.dismissAlert = dismissAlert;
  window.SDX.dismissBanner = dismissBanner;
}

// src/modules/sdx-copy.ts
function copyToClipboard(trigger) {
  const text = trigger.getAttribute("data-copy") || "";
  const feedback = trigger.getAttribute("data-copy-feedback") || "Copied";
  const originalHTML = trigger.innerHTML;
  let writePromise;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    writePromise = navigator.clipboard.writeText(text);
  } else {
    writePromise = new Promise((resolve2, reject) => {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        resolve2();
      } catch (e) {
        reject(e);
      }
    });
  }
  writePromise.then(() => {
    trigger.innerHTML = feedback;
    trigger.setAttribute("data-copy-state", "success");
    setTimeout(() => {
      trigger.innerHTML = originalHTML;
      trigger.removeAttribute("data-copy-state");
    }, 1500);
  }).catch(() => {
    const toast = window.SDX?.toast;
    if (typeof toast === "function") toast({ message: "Copy failed", variant: "danger" });
  });
}
var delegated4 = false;
function initCopy(_root) {
  if (delegated4 || mtekActive()) return;
  delegated4 = true;
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest?.("[data-copy]");
    if (!trigger) return;
    e.preventDefault();
    copyToClipboard(trigger);
  });
}
register("copy", initCopy, []);

// src/modules/sdx-popover.ts
function togglePopover(popover) {
  const willOpen = !popover.classList.contains("is-open");
  document.querySelectorAll(".popover.is-open").forEach((p) => {
    if (p !== popover) p.classList.remove("is-open");
  });
  if (willOpen) {
    flipPopoverIfNeeded(popover);
    popover.classList.add("is-open");
  } else {
    popover.classList.remove("is-open");
  }
  const trigger = popover.querySelector("[data-popover-trigger]");
  if (trigger) trigger.setAttribute("aria-expanded", String(willOpen));
}
function flipPopoverIfNeeded(popover) {
  const panel = popover.querySelector(".popover__panel");
  if (!panel) return;
  if (!("_originalPlacement" in panel)) {
    panel._originalPlacement = panel.getAttribute("data-placement") || "bottom-start";
  }
  panel.setAttribute("data-placement", panel._originalPlacement);
  void panel.offsetHeight;
  const rect = panel.getBoundingClientRect();
  const triggerRect = popover.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const pad3 = 8;
  const parts = panel._originalPlacement.split("-");
  let vertical = parts[0];
  let horizontal = parts[1] || "start";
  if (vertical === "bottom" && rect.bottom > vh - pad3 && triggerRect.top - rect.height - pad3 >= 0) {
    vertical = "top";
  } else if (vertical === "top" && rect.top < pad3 && triggerRect.bottom + rect.height + pad3 <= vh) {
    vertical = "bottom";
  }
  if (horizontal === "start" && rect.right > vw - pad3) {
    horizontal = "end";
  } else if (horizontal === "end" && rect.left < pad3) {
    horizontal = "start";
  }
  panel.setAttribute("data-placement", `${vertical}-${horizontal}`);
}
var delegated5 = false;
function initPopover(root) {
  if (mtekActive()) return;
  if (!delegated5) {
    delegated5 = true;
    document.addEventListener("click", (e) => {
      const target = e.target;
      const item = target.closest?.(".popover__item");
      if (item) {
        const host = item.closest(".popover");
        if (host) host.classList.remove("is-open");
      }
      const trigger = target.closest?.("[data-popover-trigger]");
      if (trigger) {
        e.preventDefault();
        e.stopPropagation();
        const popover = trigger.closest(".popover");
        if (popover) togglePopover(popover);
        return;
      }
      if (!target.closest?.(".popover")) {
        document.querySelectorAll(".popover.is-open").forEach((p) => {
          p.classList.remove("is-open");
        });
      }
    });
  }
  eachNew(root, ".popover", "popover", (popover) => {
    const trigger = popover.querySelector("[data-popover-trigger]");
    const panel = popover.querySelector("[data-popover-panel]");
    if (trigger) {
      trigger.setAttribute("aria-expanded", "false");
      trigger.setAttribute("aria-haspopup", "menu");
    }
    if (panel && trigger) {
      const id = panel.id || trigger.getAttribute("data-popover-trigger") || "";
      if (!panel.id && id) panel.id = id;
      if (id) trigger.setAttribute("aria-controls", id);
    }
    popover.setAttribute("data-mtek-init", "sdx");
  });
}
register("popover", initPopover, [".popover"]);
if (typeof window !== "undefined") {
  window.SDX = window.SDX || {};
  window.SDX.togglePopover = togglePopover;
}

// src/modules/sdx-cmdk.ts
function openCmdk(cmdk) {
  cmdk.classList.add("is-open");
  cmdk.setAttribute("aria-hidden", "false");
  const input = cmdk.querySelector("[data-cmdk-input]");
  if (input) {
    input.value = "";
    filterCmdk(cmdk, "");
    setTimeout(() => input.focus(), 0);
  }
  const first = cmdk.querySelector(".cmdk__item:not([hidden])");
  if (first) setCmdkActive(cmdk, first);
}
function closeCmdk(cmdk) {
  cmdk.classList.remove("is-open");
  cmdk.setAttribute("aria-hidden", "true");
}
function filterCmdk(cmdk, query) {
  const q = query.trim().toLowerCase();
  const items = cmdk.querySelectorAll("[data-cmdk-item]");
  let matchCount = 0;
  items.forEach((item) => {
    const haystack = (item.getAttribute("data-cmdk-value") || item.textContent || "").toLowerCase();
    const matches2 = !q || haystack.indexOf(q) !== -1;
    item.hidden = !matches2;
    item.classList.remove("is-active");
    if (matches2) matchCount++;
  });
  cmdk.querySelectorAll("[data-cmdk-group]").forEach((group) => {
    const visible = group.querySelector("[data-cmdk-item]:not([hidden])");
    group.hidden = !visible;
  });
  const empty = cmdk.querySelector("[data-cmdk-empty]");
  if (empty) empty.hidden = matchCount > 0;
  const firstVisible = cmdk.querySelector(".cmdk__item:not([hidden])");
  if (firstVisible) setCmdkActive(cmdk, firstVisible);
}
function setCmdkActive(cmdk, item) {
  cmdk.querySelectorAll(".cmdk__item.is-active").forEach((el) => {
    el.classList.remove("is-active");
  });
  if (item) {
    item.classList.add("is-active");
    if (item.scrollIntoView) item.scrollIntoView({ block: "nearest" });
  }
}
function moveCmdkHighlight(cmdk, direction) {
  const items = Array.from(cmdk.querySelectorAll(".cmdk__item")).filter((el) => !el.hidden);
  if (items.length === 0) return;
  const currentIndex = items.findIndex((el) => el.classList.contains("is-active"));
  let nextIndex = currentIndex + direction;
  if (nextIndex < 0) nextIndex = items.length - 1;
  if (nextIndex >= items.length) nextIndex = 0;
  setCmdkActive(cmdk, items[nextIndex]);
}
var delegated6 = false;
function initCmdk(root) {
  if (mtekActive()) return;
  if (!delegated6) {
    delegated6 = true;
    document.addEventListener("click", (e) => {
      const target = e.target;
      const item = target.closest?.("[data-cmdk-item]");
      if (item) {
        const host = item.closest(".cmdk");
        if (host) closeCmdk(host);
      }
      const opener = target.closest?.("[data-cmdk-open]");
      if (opener) {
        e.preventDefault();
        const id = opener.getAttribute("data-cmdk-open");
        const cmdk = document.querySelector(`[data-cmdk="${id}"]`);
        if (cmdk) openCmdk(cmdk);
        return;
      }
      const closer = target.closest?.("[data-cmdk-close]");
      if (closer) {
        const cmdk = closer.closest(".cmdk");
        if (cmdk) closeCmdk(cmdk);
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Tab") {
        const activeCmdk = document.querySelector(".cmdk.is-open");
        if (activeCmdk) trapFocus(e, activeCmdk);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        const cmdk = document.querySelector("[data-cmdk]");
        if (cmdk) {
          e.preventDefault();
          if (cmdk.classList.contains("is-open")) closeCmdk(cmdk);
          else openCmdk(cmdk);
        }
        return;
      }
      const open = document.querySelector(".cmdk.is-open");
      if (!open) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeCmdk(open);
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        moveCmdkHighlight(open, e.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (e.key === "Enter") {
        const highlighted = open.querySelector(".cmdk__item.is-active:not([hidden])");
        if (highlighted) {
          e.preventDefault();
          highlighted.click();
        }
      }
    });
  }
  eachNew(root, "[data-cmdk]", "cmdk", (cmdk) => {
    cmdk.setAttribute("role", "dialog");
    cmdk.setAttribute("aria-modal", "true");
    cmdk.setAttribute("aria-hidden", "true");
    const input = cmdk.querySelector("[data-cmdk-input]");
    if (input) {
      input.addEventListener("input", () => filterCmdk(cmdk, input.value));
    }
    cmdk.querySelectorAll("[data-cmdk-item]").forEach(wireItemHover(cmdk));
    const indexSpec = cmdk.getAttribute("data-sdx-cmdk-index");
    if (indexSpec) {
      const sources = indexSpec.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      buildIndex(cmdk, sources);
      if (sources.includes("cms")) {
        document.addEventListener("supa-list:loaded", () => buildIndex(cmdk, ["cms"]));
      }
    }
    cmdk.setAttribute("data-mtek-init", "sdx");
  });
}
function wireItemHover(cmdk) {
  return (item) => {
    item.addEventListener("mousemove", () => {
      if (!item.classList.contains("is-active")) setCmdkActive(cmdk, item);
    });
  };
}
function buildIndex(cmdk, sources) {
  for (const source of sources) {
    let entries2 = [];
    let label = "";
    if (source === "nav") {
      label = "Pages";
      const seen = /* @__PURE__ */ new Set();
      document.querySelectorAll("header a[href], nav a[href], [data-sdx-cmdk-nav] a[href]").forEach((a) => {
        const href = a.getAttribute("href") || "";
        const text = (a.textContent || "").trim();
        if (!text || !href || href.startsWith("#") || seen.has(href) || a.closest(".cmdk")) return;
        seen.add(href);
        entries2.push({ label: text, action: () => {
          window.location.href = href;
        } });
      });
    } else if (source === "headings") {
      label = "On this page";
      document.querySelectorAll("h2[id], h3[id]").forEach((h) => {
        const text = (h.textContent || "").trim();
        if (!text) return;
        entries2.push({
          label: text,
          action: () => {
            h.scrollIntoView({ behavior: "smooth", block: "start" });
            try {
              history.replaceState(null, "", `#${h.id}`);
            } catch (_) {
            }
          }
        });
      });
    } else if (source === "cms") {
      label = "Content";
      document.querySelectorAll("[data-supa-list] , [data-sdx-list]").forEach((list2) => {
        list2.querySelectorAll(".w-dyn-item, [data-filter-item], [data-supa-row-id]").forEach((item) => {
          const title = item.querySelector("h1, h2, h3, h4, [data-supa-text]");
          const text = (title?.textContent || "").trim();
          if (!text) return;
          const link = item.querySelector("a[href]");
          entries2.push({
            label: text,
            action: link ? () => {
              window.location.href = link.getAttribute("href");
            } : () => {
              item.scrollIntoView({ behavior: "smooth", block: "center" });
            }
          });
        });
      });
    }
    cmdk.querySelector(`[data-sdx-cmdk-generated="${source}"]`)?.remove();
    if (!entries2.length) continue;
    const group = document.createElement("div");
    group.setAttribute("data-cmdk-group", "");
    group.setAttribute("data-sdx-cmdk-generated", source);
    const heading = document.createElement("div");
    heading.className = "cmdk__group-label";
    heading.textContent = label;
    group.appendChild(heading);
    for (const entry of entries2.slice(0, 50)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cmdk__item";
      btn.setAttribute("data-cmdk-item", "");
      btn.setAttribute("data-cmdk-value", entry.label);
      btn.textContent = entry.label;
      btn.addEventListener("click", entry.action);
      wireItemHover(cmdk)(btn);
      group.appendChild(btn);
    }
    const empty = cmdk.querySelector("[data-cmdk-empty]");
    if (empty && empty.parentElement) empty.parentElement.insertBefore(group, empty);
    else cmdk.appendChild(group);
  }
}
register("cmdk", initCmdk, ["[data-cmdk]"]);
if (typeof window !== "undefined") {
  window.SDX = window.SDX || {};
  window.SDX.openCmdk = openCmdk;
  window.SDX.closeCmdk = closeCmdk;
}

// src/modules/sdx-drawer.ts
function toggleDrawer(drawer, toggle2, forceState) {
  const isOpen = drawer.classList.contains("is-open");
  const willOpen = forceState !== void 0 && forceState !== null ? !!forceState : !isOpen;
  drawer.classList.toggle("is-open", willOpen);
  drawer.setAttribute("aria-hidden", String(!willOpen));
  if (toggle2) toggle2.setAttribute("aria-expanded", String(willOpen));
}
var delegated7 = false;
function initDrawer(root) {
  if (mtekActive()) return;
  if (!delegated7) {
    delegated7 = true;
    document.addEventListener("click", (e) => {
      const toggle2 = e.target.closest?.("[data-drawer-toggle]");
      if (!toggle2) return;
      e.preventDefault();
      const id = toggle2.getAttribute("data-drawer-toggle");
      const drawer = document.querySelector(`[data-drawer="${id}"]`);
      if (drawer) toggleDrawer(drawer, toggle2);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      document.querySelectorAll(".nav__drawer.is-open").forEach((drawer) => {
        const id = drawer.getAttribute("data-drawer");
        const toggle2 = id ? document.querySelector(`[data-drawer-toggle="${id}"]`) : null;
        toggleDrawer(drawer, toggle2, false);
      });
    });
  }
  eachNew(root, ".nav__drawer", "drawer", (drawer) => {
    drawer.setAttribute("aria-hidden", "true");
    drawer.setAttribute("data-mtek-init", "sdx");
  });
  eachNew(root, "[data-drawer-toggle]", "drawer-toggle", (toggle2) => {
    toggle2.setAttribute("aria-expanded", "false");
    const id = toggle2.getAttribute("data-drawer-toggle");
    if (id) toggle2.setAttribute("aria-controls", id);
    toggle2.setAttribute("data-mtek-init", "sdx");
  });
}
register("drawer", initDrawer, [".nav__drawer", "[data-drawer-toggle]"]);

// src/modules/sdx-accordion.ts
function itemForHash(accordion, hash) {
  if (!hash) return null;
  const id = decodeURIComponent(hash.slice(1));
  if (!id) return null;
  const el = accordion.querySelector(`#${CSS.escape(id)}`);
  if (!el) return null;
  return el.closest("details.accordion__item");
}
function openFromHash(accordion) {
  const item = itemForHash(accordion, window.location.hash);
  if (!item) return;
  item.open = true;
  setTimeout(() => item.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
}
function initAccordion(root) {
  if (mtekActive()) return;
  eachNew(root, ".accordion", "accordion", (accordion) => {
    const uniqueId = accordion.id || `acc-${Math.random().toString(36).slice(2, 8)}`;
    const mode = accordion.getAttribute("data-accordion");
    const search = accordion.querySelector("[data-accordion-search]");
    if (search) {
      const items = Array.from(accordion.querySelectorAll("details.accordion__item"));
      const noResults = accordion.querySelector("[data-accordion-no-results]");
      const filter = debounce2(() => {
        const q = search.value.trim().toLowerCase();
        let visible = 0;
        items.forEach((item) => {
          const match = !q || (item.textContent || "").toLowerCase().includes(q);
          item.hidden = !match;
          if (match) visible++;
          if (q && match) item.open = true;
        });
        if (noResults) noResults.hidden = visible > 0;
      }, 120);
      search.addEventListener("input", filter);
    }
    openFromHash(accordion);
    window.addEventListener("hashchange", () => openFromHash(accordion));
    accordion.querySelectorAll("details.accordion__item").forEach((item, i) => {
      const summary = item.querySelector("summary.accordion__header");
      const panelInner = item.querySelector(".accordion__panel-inner");
      const summaryId = summary && summary.id || `${uniqueId}-summary-${i}`;
      if (summary) summary.id = summaryId;
      if (panelInner) {
        const panelId = panelInner.id || `${uniqueId}-panel-${i}`;
        panelInner.id = panelId;
        panelInner.setAttribute("role", "region");
        panelInner.setAttribute("aria-labelledby", summaryId);
        if (summary) summary.setAttribute("aria-controls", panelId);
      }
      if (mode === "single") {
        item.addEventListener("toggle", () => {
          if (!item.open) return;
          accordion.querySelectorAll("details.accordion__item[open]").forEach((other) => {
            if (other !== item) other.open = false;
          });
        });
      }
    });
    accordion.setAttribute("data-mtek-init", "sdx");
  });
}
register("accordion", initAccordion, [".accordion"]);

// src/modules/sdx-carousel.ts
function initCarousel(root) {
  if (mtekActive()) return;
  eachNew(root, "[data-carousel]", "carousel", (carousel) => {
    const track = carousel.querySelector(".carousel__track");
    if (!track) return;
    ["xs", "sm", "md", "lg"].forEach((bp) => {
      const v = carousel.getAttribute(`data-slides-${bp}`);
      if (v) carousel.style.setProperty(`--slides-${bp}`, v);
    });
    const prev = carousel.querySelector("[data-carousel-prev]");
    const next = carousel.querySelector("[data-carousel-next]");
    const dotsContainer = carousel.querySelector("[data-carousel-dots]");
    const slides2 = track.querySelectorAll(".carousel__slide");
    const loop = carousel.getAttribute("data-carousel-loop") === "true";
    function slideStep() {
      if (slides2.length === 0) return track.clientWidth;
      const first = slides2[0];
      const gap = parseFloat(getComputedStyle(track).gap) || 0;
      return first.getBoundingClientRect().width + gap;
    }
    function scrollByStep(direction) {
      const step2 = slideStep();
      const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
      const atStart = track.scrollLeft <= 2;
      if (direction > 0 && atEnd && loop) {
        track.scrollTo({ left: 0, behavior: "smooth" });
      } else if (direction < 0 && atStart && loop) {
        track.scrollTo({ left: track.scrollWidth, behavior: "smooth" });
      } else {
        track.scrollBy({ left: step2 * direction, behavior: "smooth" });
      }
    }
    if (prev) prev.addEventListener("click", () => scrollByStep(-1));
    if (next) next.addEventListener("click", () => scrollByStep(1));
    const dots = [];
    if (dotsContainer && slides2.length > 1) {
      dotsContainer.innerHTML = "";
      slides2.forEach((_, i) => {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = "carousel__dot";
        dot.setAttribute("aria-label", `Go to slide ${i + 1}`);
        dot.addEventListener("click", () => {
          track.scrollTo({ left: slideStep() * i, behavior: "smooth" });
        });
        dotsContainer.appendChild(dot);
        dots.push(dot);
      });
    }
    let lastActiveDot = null;
    function updateState() {
      const step2 = slideStep();
      const idx = Math.round(track.scrollLeft / step2);
      const newActive = dots[idx] || null;
      dots.forEach((d) => {
        if (d === newActive) return;
        d.classList.remove("is-active");
        d.setAttribute("aria-current", "false");
      });
      if (newActive) {
        if (newActive !== lastActiveDot) {
          newActive.classList.remove("is-active");
          void newActive.offsetWidth;
        }
        newActive.classList.add("is-active");
        newActive.setAttribute("aria-current", "true");
        lastActiveDot = newActive;
      }
      if (prev) prev.disabled = !loop && track.scrollLeft <= 2;
      if (next) next.disabled = !loop && track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
    }
    let scrollTimer;
    track.addEventListener("scroll", () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(updateState, 80);
    });
    if (carousel.getAttribute("data-carousel-autoplay") === "true") {
      const durAttr = carousel.getAttribute("data-carousel-autoplay-duration") || "5s";
      carousel.style.setProperty("--carousel-autoplay-duration", durAttr);
      const duration = durAttr.indexOf("s") > -1 && durAttr.indexOf("ms") === -1 ? parseFloat(durAttr) * 1e3 : parseFloat(durAttr);
      let playInterval = null;
      const play = () => {
        carousel.classList.remove("is-paused");
        if (playInterval) clearInterval(playInterval);
        playInterval = setInterval(() => scrollByStep(1), duration);
      };
      const pause = () => {
        carousel.classList.add("is-paused");
        if (playInterval) {
          clearInterval(playInterval);
          playInterval = null;
        }
      };
      play();
      carousel.addEventListener("mouseenter", pause);
      carousel.addEventListener("mouseleave", play);
      carousel.addEventListener("focusin", pause);
      carousel.addEventListener("focusout", play);
    }
    if (window.ResizeObserver) {
      new ResizeObserver(updateState).observe(track);
    }
    updateState();
    carousel.setAttribute("data-mtek-init", "sdx");
  });
}
register("carousel", initCarousel, ["[data-carousel]"]);

// src/modules/sdx-range.ts
function initRange(root) {
  if (mtekActive()) return;
  eachNew(root, ".range", "range", (range) => {
    const input = range.querySelector(".range__input");
    if (!input) return;
    const output = range.querySelector(".range__value");
    let bubble = null;
    if (range.hasAttribute("data-bubble")) {
      bubble = range.querySelector(".range__bubble");
      if (!bubble) {
        bubble = document.createElement("span");
        bubble.className = "range__bubble";
        bubble.setAttribute("aria-hidden", "true");
        range.insertBefore(bubble, input);
      }
    }
    function update() {
      const min = parseFloat(input.min) || 0;
      const max = parseFloat(input.max) || 100;
      const val = parseFloat(input.value);
      const pct = max === min ? 0 : (val - min) / (max - min) * 100;
      input.style.setProperty("--range-progress", `${pct}%`);
      if (output) output.textContent = input.value;
      if (bubble) {
        bubble.textContent = input.value;
        const rect = input.getBoundingClientRect();
        const thumbW = 20;
        if (rect.width > thumbW) {
          const pxPos = pct / 100 * (rect.width - thumbW) + thumbW / 2;
          range.style.setProperty("--bubble-pos", `${pxPos}px`);
        }
      }
    }
    input.addEventListener("input", update);
    if (bubble && window.ResizeObserver) {
      new ResizeObserver(update).observe(input);
    }
    update();
    range.setAttribute("data-mtek-init", "sdx");
  });
}
register("range", initRange, [".range"]);

// src/modules/sdx-combobox.ts
function initCombobox(root) {
  if (mtekActive()) return;
  eachNew(root, "[data-combobox]", "combobox", (cb) => {
    const input = cb.querySelector(".combobox__input");
    const list2 = cb.querySelector(".combobox__list");
    if (!input || !list2) return;
    const options = list2.querySelectorAll(".combobox__option");
    const empty = cb.querySelector(".combobox__empty");
    const listId = list2.id || `cb-list-${Math.random().toString(36).slice(2, 8)}`;
    list2.id = listId;
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-controls", listId);
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-autocomplete", "list");
    list2.setAttribute("role", "listbox");
    options.forEach((o) => o.setAttribute("role", "option"));
    function open() {
      list2.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }
    function close() {
      list2.hidden = true;
      input.setAttribute("aria-expanded", "false");
      options.forEach((o) => o.classList.remove("is-active"));
    }
    function setActive(option) {
      options.forEach((o) => o.classList.remove("is-active"));
      if (option) {
        option.classList.add("is-active");
        if (option.scrollIntoView) option.scrollIntoView({ block: "nearest" });
      }
    }
    function visibleOptions() {
      return Array.from(options).filter((o) => !o.hidden);
    }
    function moveActive(direction) {
      const visible = visibleOptions();
      if (visible.length === 0) return;
      let currentIdx = -1;
      for (let i = 0; i < visible.length; i++) {
        if (visible[i].classList.contains("is-active")) {
          currentIdx = i;
          break;
        }
      }
      let nextIdx = currentIdx + direction;
      if (nextIdx < 0) nextIdx = visible.length - 1;
      if (nextIdx >= visible.length) nextIdx = 0;
      setActive(visible[nextIdx]);
    }
    function selectOption(option) {
      input.value = (option.getAttribute("data-label") || option.textContent || "").trim();
      input.setAttribute("data-value", option.getAttribute("data-value") || "");
      close();
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    function filterOptions() {
      const q = input.value.trim().toLowerCase();
      let visibleCount = 0;
      options.forEach((o) => {
        const haystack = (o.getAttribute("data-value") || o.textContent || "").toLowerCase();
        const match = !q || haystack.indexOf(q) !== -1;
        o.hidden = !match;
        if (match) visibleCount++;
      });
      if (empty) empty.hidden = visibleCount > 0;
      const first = visibleOptions()[0];
      if (first) setActive(first);
    }
    input.addEventListener("focus", open);
    input.addEventListener("input", () => {
      open();
      filterOptions();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        open();
        moveActive(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        open();
        moveActive(-1);
      } else if (e.key === "Enter") {
        const active2 = list2.querySelector(".combobox__option.is-active:not([hidden])");
        if (active2) {
          e.preventDefault();
          selectOption(active2);
        }
      } else if (e.key === "Escape") {
        if (!list2.hidden) {
          e.preventDefault();
          close();
        }
      }
    });
    options.forEach((option) => {
      option.addEventListener("mousedown", (e) => {
        e.preventDefault();
        selectOption(option);
      });
    });
    document.addEventListener("mousedown", (e) => {
      if (!cb.contains(e.target)) close();
    });
    cb.setAttribute("data-mtek-init", "sdx");
  });
}
register("combobox", initCombobox, ["[data-combobox]"]);

// src/modules/sdx-stepper.ts
function initStepper(root) {
  if (mtekActive()) return;
  eachNew(root, ".number-input", "stepper", (wrap) => {
    const input = wrap.querySelector(".number-input__input");
    const minus = wrap.querySelector('[data-number-step="-1"]');
    const plus = wrap.querySelector('[data-number-step="1"]');
    if (!input) return;
    function bounds() {
      return {
        min: input.min !== "" ? parseFloat(input.min) : -Infinity,
        max: input.max !== "" ? parseFloat(input.max) : Infinity,
        step: parseFloat(input.step) || 1
      };
    }
    function step2(direction) {
      const b = bounds();
      let current = parseFloat(input.value);
      if (isNaN(current)) current = b.min === -Infinity ? 0 : b.min;
      let next = current + b.step * direction;
      next = Math.max(b.min, Math.min(b.max, next));
      const precision = (input.step.toString().split(".")[1] || "").length;
      if (precision) next = parseFloat(next.toFixed(precision));
      input.value = String(next);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      updateButtons();
    }
    function updateButtons() {
      const b = bounds();
      const current = parseFloat(input.value);
      if (isNaN(current)) return;
      if (minus) minus.disabled = current <= b.min;
      if (plus) plus.disabled = current >= b.max;
    }
    if (minus) minus.addEventListener("click", () => step2(-1));
    if (plus) plus.addEventListener("click", () => step2(1));
    input.addEventListener("input", updateButtons);
    updateButtons();
    wrap.setAttribute("data-mtek-init", "sdx");
  });
}
register("stepper", initStepper, [".number-input"]);

// src/modules/sdx-otp.ts
function initOtp(root) {
  if (mtekActive()) return;
  eachNew(root, "[data-otp]", "otp", (otp) => {
    const digits = Array.from(otp.querySelectorAll(".otp__digit"));
    if (digits.length === 0) return;
    const collectValue = () => digits.map((d) => d.value).join("");
    const fireComplete = () => {
      otp.dispatchEvent(new CustomEvent("otp:complete", {
        bubbles: true,
        detail: { value: collectValue() }
      }));
    };
    digits.forEach((digit, i) => {
      if (!digit.placeholder) digit.placeholder = " ";
      digit.addEventListener("input", () => {
        const clean = digit.value.replace(/\D/g, "").slice(-1);
        digit.value = clean;
        if (clean && i < digits.length - 1) {
          digits[i + 1].focus();
          digits[i + 1].select();
        }
        if (i === digits.length - 1 && clean) fireComplete();
      });
      digit.addEventListener("keydown", (e) => {
        if (e.key === "Backspace" && !digit.value && i > 0) {
          e.preventDefault();
          digits[i - 1].focus();
          digits[i - 1].value = "";
        } else if (e.key === "ArrowLeft" && i > 0) {
          e.preventDefault();
          digits[i - 1].focus();
          digits[i - 1].select();
        } else if (e.key === "ArrowRight" && i < digits.length - 1) {
          e.preventDefault();
          digits[i + 1].focus();
          digits[i + 1].select();
        }
      });
      digit.addEventListener("paste", (e) => {
        e.preventDefault();
        const pasted = (e.clipboardData || window.clipboardData)?.getData("text") || "";
        const clean = pasted.replace(/\D/g, "").slice(0, digits.length - i);
        for (let j = 0; j < clean.length; j++) {
          digits[i + j].value = clean[j];
        }
        const lastIdx = Math.min(i + clean.length, digits.length - 1);
        digits[lastIdx].focus();
        digits[lastIdx].select();
        if (clean.length > 0 && i + clean.length >= digits.length) fireComplete();
      });
      digit.addEventListener("focus", () => digit.select());
    });
    otp.setAttribute("data-mtek-init", "sdx");
  });
}
register("otp", initOtp, ["[data-otp]"]);

// src/modules/sdx-dropzone.ts
function initDropzone(root) {
  if (mtekActive()) return;
  eachNew(root, ".dropzone", "dropzone", (zone) => {
    ["dragenter", "dragover"].forEach((evt) => {
      zone.addEventListener(evt, (e) => {
        e.preventDefault();
        zone.classList.add("is-dragover");
      });
    });
    ["dragleave", "dragend", "drop"].forEach((evt) => {
      zone.addEventListener(evt, () => zone.classList.remove("is-dragover"));
    });
    zone.addEventListener("drop", (e) => {
      e.preventDefault();
      const fileInput = zone.querySelector('input[type="file"]');
      if (fileInput && e.dataTransfer && e.dataTransfer.files) {
        try {
          fileInput.files = e.dataTransfer.files;
        } catch (_) {
        }
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    zone.setAttribute("data-mtek-init", "sdx");
  });
}
register("dropzone", initDropzone, [".dropzone"]);

// src/modules/sdx-date-picker.ts
var DATE_PICKER_STATE = /* @__PURE__ */ new WeakMap();
function initDatePicker(root) {
  if (mtekActive()) return;
  eachNew(root, "[data-date-picker]", "date-picker", (el) => {
    setupDatePicker(el);
    el.setAttribute("data-mtek-init", "sdx");
  });
}
function setupDatePicker(input) {
  const today = /* @__PURE__ */ new Date();
  today.setHours(0, 0, 0, 0);
  const initialFromValue = parseDate(input.value);
  const state = {
    input,
    mode: input.getAttribute("data-date-mode") === "range" ? "range" : "single",
    weekStart: parseInt(input.getAttribute("data-date-week-start") || "", 10) === 0 ? 0 : 1,
    format: input.getAttribute("data-date-format") || "short",
    min: parseDate(input.getAttribute("data-date-min")),
    max: parseDate(input.getAttribute("data-date-max")),
    targetStartId: input.getAttribute("data-date-target-start"),
    targetEndId: input.getAttribute("data-date-target-end"),
    selected: initialFromValue || null,
    rangeStart: null,
    rangeEnd: null,
    viewYear: (initialFromValue || today).getFullYear(),
    viewMonth: (initialFromValue || today).getMonth(),
    focusedDate: initialFromValue || today,
    popover: null,
    isOpen: false
  };
  DATE_PICKER_STATE.set(input, state);
  if (!input.hasAttribute("data-date-allow-typing")) {
    input.setAttribute("readonly", "");
  }
  input.addEventListener("focus", () => openDatePicker(input));
  input.addEventListener("click", (e) => {
    e.stopPropagation();
    openDatePicker(input);
  });
}
function openDatePicker(input) {
  const state = DATE_PICKER_STATE.get(input);
  if (!state || state.isOpen) return;
  document.querySelectorAll(".date-picker.is-open").forEach((el) => {
    const other = el._associatedInput;
    if (other && other !== input) closeDatePicker(other);
  });
  if (!state.popover) {
    state.popover = buildDatePickerPopover(state);
    document.body.appendChild(state.popover);
  }
  positionDatePickerPopover(state);
  renderDatePicker(state);
  state.popover.classList.add("is-open");
  state.isOpen = true;
  setTimeout(() => {
    const focusCell = state.popover.querySelector('.date-picker__cell[data-focusable="true"]');
    if (focusCell) focusCell.focus();
  }, 0);
  setTimeout(() => {
    document.addEventListener("click", function onOutside(e) {
      if (!state.isOpen) return;
      if (state.popover.contains(e.target) || e.target === input) return;
      closeDatePicker(input);
      document.removeEventListener("click", onOutside);
    });
  }, 0);
}
function closeDatePicker(input) {
  const state = DATE_PICKER_STATE.get(input);
  if (!state || !state.isOpen) return;
  state.popover.classList.remove("is-open");
  state.isOpen = false;
}
function buildDatePickerPopover(state) {
  const popover = document.createElement("div");
  popover.className = "date-picker";
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-label", "Choose a date");
  popover.innerHTML = '<div class="date-picker__header"><button type="button" class="date-picker__nav" data-action="prev-month" aria-label="Previous month"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M15.7 16.9 10.8 12l4.9-4.9-1.4-1.4L8 12l6.3 6.3z"/></svg></button><div class="date-picker__title" data-element="title"></div><button type="button" class="date-picker__nav" data-action="next-month" aria-label="Next month"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.3 7.1 13.2 12l-4.9 4.9 1.4 1.4L16 12 9.7 5.7z"/></svg></button></div><div class="date-picker__weekdays" data-element="weekdays" role="row"></div><div class="date-picker__grid" data-element="grid" role="grid"></div><div class="date-picker__footer"><button type="button" data-action="today">Today</button><button type="button" data-action="clear">Clear</button></div>';
  popover._associatedInput = state.input;
  popover.addEventListener("click", (e) => {
    const target = e.target;
    const actionEl = target.closest("[data-action]");
    if (actionEl) {
      e.preventDefault();
      e.stopPropagation();
      const action = actionEl.getAttribute("data-action");
      if (action === "prev-month") navigateDatePicker(state, 0, -1);
      else if (action === "next-month") navigateDatePicker(state, 0, 1);
      else if (action === "today") jumpToToday(state);
      else if (action === "clear") clearDatePickerSelection(state);
      return;
    }
    const cell = target.closest(".date-picker__cell");
    if (cell && !cell.disabled) {
      e.preventDefault();
      e.stopPropagation();
      const iso = cell.getAttribute("data-date");
      const parsed = parseDate(iso);
      if (parsed) selectDate(state, parsed);
    }
  });
  popover.addEventListener("keydown", (e) => {
    const moves = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: "home",
      End: "end",
      PageUp: "pageUp",
      PageDown: "pageDown"
    };
    if (e.key === "Escape") {
      e.preventDefault();
      closeDatePicker(state.input);
      state.input.focus();
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      const focusedCell = e.target.closest(".date-picker__cell");
      if (focusedCell && !focusedCell.disabled) {
        e.preventDefault();
        const parsed = parseDate(focusedCell.getAttribute("data-date"));
        if (parsed) selectDate(state, parsed);
      }
      return;
    }
    if (!(e.key in moves)) return;
    e.preventDefault();
    const move = moves[e.key];
    let d = new Date(state.focusedDate);
    if (typeof move === "number") {
      d.setDate(d.getDate() + move);
    } else if (move === "home") {
      const dow = (d.getDay() - state.weekStart + 7) % 7;
      d.setDate(d.getDate() - dow);
    } else if (move === "end") {
      const dow = (d.getDay() - state.weekStart + 7) % 7;
      d.setDate(d.getDate() + (6 - dow));
    } else if (move === "pageUp") {
      d.setMonth(d.getMonth() + (e.shiftKey ? -12 : -1));
    } else if (move === "pageDown") {
      d.setMonth(d.getMonth() + (e.shiftKey ? 12 : 1));
    }
    if (state.min && d < state.min) d = new Date(state.min);
    if (state.max && d > state.max) d = new Date(state.max);
    state.focusedDate = d;
    if (d.getFullYear() !== state.viewYear || d.getMonth() !== state.viewMonth) {
      state.viewYear = d.getFullYear();
      state.viewMonth = d.getMonth();
    }
    renderDatePicker(state);
    const newCell = state.popover.querySelector(`.date-picker__cell[data-date="${isoString(d)}"]`);
    if (newCell) newCell.focus();
  });
  return popover;
}
function positionDatePickerPopover(state) {
  const rect = state.input.getBoundingClientRect();
  const popover = state.popover;
  popover.style.top = `${window.scrollY + rect.bottom + 4}px`;
  popover.style.left = `${window.scrollX + rect.left}px`;
  popover.style.minWidth = `${Math.max(rect.width, 280)}px`;
}
function renderDatePicker(state) {
  const popover = state.popover;
  const titleEl = popover.querySelector('[data-element="title"]');
  const weekdaysEl = popover.querySelector('[data-element="weekdays"]');
  const gridEl = popover.querySelector('[data-element="grid"]');
  titleEl.textContent = new Date(state.viewYear, state.viewMonth, 1).toLocaleDateString(void 0, { month: "long", year: "numeric" });
  const weekdayLabels = [];
  const refDate = new Date(2024, 0, 7);
  for (let i = 0; i < 7; i++) {
    const dayIdx = (state.weekStart + i) % 7;
    const d = new Date(refDate);
    d.setDate(refDate.getDate() + dayIdx);
    weekdayLabels.push(d.toLocaleDateString(void 0, { weekday: "short" }).slice(0, 2).toUpperCase());
  }
  weekdaysEl.innerHTML = weekdayLabels.map((label) => `<div class="date-picker__weekday" role="columnheader">${label}</div>`).join("");
  const first = new Date(state.viewYear, state.viewMonth, 1);
  const firstWeekday = (first.getDay() - state.weekStart + 7) % 7;
  const today = /* @__PURE__ */ new Date();
  today.setHours(0, 0, 0, 0);
  const todayIso = isoString(today);
  const focusedIso = isoString(state.focusedDate);
  let rowsHtml = "";
  for (let row = 0; row < 6; row++) {
    let rowHtml = '<div class="date-picker__row" role="row">';
    for (let col = 0; col < 7; col++) {
      const cellIndex = row * 7 + col;
      const dayOffset = cellIndex - firstWeekday;
      const cellDate = new Date(state.viewYear, state.viewMonth, 1 + dayOffset);
      const iso = isoString(cellDate);
      const isCurrentMonth = cellDate.getMonth() === state.viewMonth;
      const isDisabled = !!(state.min && cellDate < state.min || state.max && cellDate > state.max);
      const classes = ["date-picker__cell"];
      if (!isCurrentMonth) classes.push("is-other-month");
      if (iso === todayIso) classes.push("is-today");
      if (state.mode === "single" && state.selected && iso === isoString(state.selected)) {
        classes.push("is-selected");
      } else if (state.mode === "range") {
        const startIso = state.rangeStart ? isoString(state.rangeStart) : null;
        const endIso = state.rangeEnd ? isoString(state.rangeEnd) : null;
        if (iso === startIso) classes.push("is-range-start");
        if (iso === endIso) classes.push("is-range-end");
        if (state.rangeStart && state.rangeEnd && cellDate > state.rangeStart && cellDate < state.rangeEnd) {
          classes.push("is-in-range");
        }
      }
      const ariaSelected = classes.indexOf("is-selected") > -1 || classes.indexOf("is-range-start") > -1 || classes.indexOf("is-range-end") > -1;
      const isFocused = iso === focusedIso;
      rowHtml += `<button type="button" class="${classes.join(" ")}" data-date="${iso}" role="gridcell" aria-selected="${ariaSelected}" aria-label="${cellDate.toLocaleDateString(void 0, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}" tabindex="${isFocused ? "0" : "-1"}" data-focusable="${isFocused ? "true" : "false"}"` + (isDisabled ? " disabled" : "") + `>${cellDate.getDate()}</button>`;
    }
    rowHtml += "</div>";
    rowsHtml += rowHtml;
  }
  gridEl.innerHTML = rowsHtml;
}
function navigateDatePicker(state, yearDelta, monthDelta) {
  state.viewMonth += monthDelta;
  state.viewYear += yearDelta;
  while (state.viewMonth < 0) {
    state.viewMonth += 12;
    state.viewYear--;
  }
  while (state.viewMonth > 11) {
    state.viewMonth -= 12;
    state.viewYear++;
  }
  state.focusedDate = new Date(state.viewYear, state.viewMonth, Math.min(state.focusedDate.getDate(), 28));
  renderDatePicker(state);
}
function selectDate(state, date) {
  if (state.mode === "single") {
    state.selected = date;
    writeDatePickerToInput(state);
    renderDatePicker(state);
    closeDatePicker(state.input);
    return;
  }
  if (!state.rangeStart || state.rangeStart && state.rangeEnd) {
    state.rangeStart = date;
    state.rangeEnd = null;
    renderDatePicker(state);
  } else {
    if (date < state.rangeStart) {
      state.rangeEnd = state.rangeStart;
      state.rangeStart = date;
    } else {
      state.rangeEnd = date;
    }
    writeDatePickerToInput(state);
    renderDatePicker(state);
    closeDatePicker(state.input);
  }
}
function jumpToToday(state) {
  const today = /* @__PURE__ */ new Date();
  today.setHours(0, 0, 0, 0);
  state.viewYear = today.getFullYear();
  state.viewMonth = today.getMonth();
  state.focusedDate = today;
  renderDatePicker(state);
}
function clearDatePickerSelection(state) {
  state.selected = null;
  state.rangeStart = null;
  state.rangeEnd = null;
  writeDatePickerToInput(state);
  renderDatePicker(state);
}
function writeDatePickerToInput(state) {
  if (state.mode === "single") {
    state.input.value = state.selected ? formatPickerDate(state.selected, state.format) : "";
  } else {
    const s = state.rangeStart ? formatPickerDate(state.rangeStart, state.format) : "";
    const e = state.rangeEnd ? formatPickerDate(state.rangeEnd, state.format) : "";
    state.input.value = s && e ? `${s} \u2013 ${e}` : "";
    if (state.targetStartId) {
      const startInput = document.getElementById(state.targetStartId);
      if (startInput) startInput.value = state.rangeStart ? isoString(state.rangeStart) : "";
    }
    if (state.targetEndId) {
      const endInput = document.getElementById(state.targetEndId);
      if (endInput) endInput.value = state.rangeEnd ? isoString(state.rangeEnd) : "";
    }
  }
  state.input.dispatchEvent(new Event("change", { bubbles: true }));
  state.input.dispatchEvent(new CustomEvent("date:change", {
    bubbles: true,
    detail: state.mode === "single" ? { value: state.selected ? isoString(state.selected) : null } : {
      start: state.rangeStart ? isoString(state.rangeStart) : null,
      end: state.rangeEnd ? isoString(state.rangeEnd) : null
    }
  }));
}
function parseDate(value) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    const parts = value.substring(0, 10).split("-");
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    d.setHours(0, 0, 0, 0);
    return isNaN(d.getTime()) ? null : d;
  }
  const fallback = new Date(value);
  if (isNaN(fallback.getTime())) return null;
  fallback.setHours(0, 0, 0, 0);
  return fallback;
}
function isoString(date) {
  if (!date) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function formatPickerDate(date, format) {
  if (!date) return "";
  if (format === "iso") return isoString(date);
  if (format === "long") {
    return date.toLocaleDateString(void 0, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  }
  return date.toLocaleDateString(void 0, { month: "short", day: "numeric", year: "numeric" });
}
register("date-picker", initDatePicker, ["[data-date-picker]"]);
if (typeof window !== "undefined") {
  window.SDX = window.SDX || {};
  window.SDX.openDatePicker = openDatePicker;
  window.SDX.closeDatePicker = closeDatePicker;
}

// src/modules/sdx-form-steps.ts
var SELECTORS10 = attrSelectors("form-steps").map((s) => `form${s}`);
var SKIP_TYPES = ["password", "file", "hidden", "submit", "button"];
function initFormSteps(root) {
  eachNew(root, SELECTORS10.join(","), "form-steps", (el) => setupWizard(el));
}
function setupWizard(form) {
  const steps = Array.from(form.querySelectorAll("[data-step]"));
  if (steps.length < 2) return;
  const paramName = readAttr(form, "form-steps") || "";
  const persist = readAttr(form, "steps-persist") !== "false";
  const draftKey = `sdx-draft:${form.id || form.getAttribute("name") || location.pathname}`;
  const prevBtns = Array.from(form.querySelectorAll("[data-step-prev]"));
  const nextBtns = Array.from(form.querySelectorAll("[data-step-next]"));
  const submitBtns = Array.from(form.querySelectorAll("[data-step-submit]"));
  const progressText = form.querySelector("[data-step-progress]");
  const progressBar = form.querySelector("[data-step-progress-bar]");
  let current = 0;
  function show(index2, focus = false) {
    current = Math.max(0, Math.min(index2, steps.length - 1));
    steps.forEach((step2, i) => {
      step2.hidden = i !== current;
    });
    const isFirst = current === 0;
    const isLast = current === steps.length - 1;
    prevBtns.forEach((b) => {
      b.hidden = isFirst;
    });
    nextBtns.forEach((b) => {
      b.hidden = isLast;
    });
    submitBtns.forEach((b) => {
      b.hidden = !isLast;
    });
    if (progressText) progressText.textContent = `${current + 1} / ${steps.length}`;
    const pct = (current + 1) / steps.length * 100;
    if (progressBar) progressBar.style.width = `${pct}%`;
    form.style.setProperty("--step-progress", `${pct}%`);
    form.setAttribute("data-step-current", String(current + 1));
    if (paramName) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set(paramName, String(current + 1));
        history.replaceState(null, "", url);
      } catch (_) {
      }
    }
    if (focus) {
      const first = steps[current].querySelector("input, select, textarea");
      if (first) first.focus();
    }
    form.dispatchEvent(new CustomEvent("sdx-steps:change", {
      bubbles: true,
      detail: { step: current + 1, total: steps.length }
    }));
  }
  function stepValid(index2) {
    const fields = Array.from(
      steps[index2].querySelectorAll("input, select, textarea")
    ).filter((f) => f.willValidate);
    let firstInvalid = null;
    for (const field of fields) {
      if (!field.checkValidity() && !firstInvalid) firstInvalid = field;
    }
    if (firstInvalid) {
      firstInvalid.focus();
      return false;
    }
    return true;
  }
  nextBtns.forEach((b) => b.addEventListener("click", () => {
    if (stepValid(current)) show(current + 1, true);
  }));
  prevBtns.forEach((b) => b.addEventListener("click", () => show(current - 1, true)));
  form.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || current === steps.length - 1) return;
    const t = e.target;
    if (t.tagName === "TEXTAREA" || t.tagName === "BUTTON") return;
    e.preventDefault();
    if (stepValid(current)) show(current + 1, true);
  });
  form.addEventListener("submit", () => {
    if (persist) clearDraft(draftKey);
  });
  if (persist) {
    const restored = restoreDraft(form, draftKey);
    if (restored > 0) {
      form.dispatchEvent(new CustomEvent("sdx-steps:draft-restored", {
        bubbles: true,
        detail: { fields: restored }
      }));
      logger.debug(`form-steps: restored ${restored} drafted field(s)`);
    }
    const save3 = debounce2(() => saveDraft(form, draftKey, readAttr(form, "steps-draft-ttl") || "7d"), 400);
    form.addEventListener("input", save3);
    form.addEventListener("change", save3);
  }
  let startAt = 0;
  if (paramName) {
    const fromUrl = parseInt(new URL(window.location.href).searchParams.get(paramName) || "", 10);
    if (fromUrl >= 1 && fromUrl <= steps.length) startAt = fromUrl - 1;
  }
  show(startAt);
}
function draftFields(form) {
  return Array.from(form.elements).filter((el) => {
    const f = el;
    if (!f.name || f.disabled) return false;
    if (SKIP_TYPES.includes(f.type)) return false;
    if (f.hasAttribute("data-honeypot") || f.closest("[data-supa-honeypot]")) return false;
    return true;
  });
}
function saveDraft(form, key, ttl) {
  const values = {};
  for (const f of draftFields(form)) {
    if (f.type === "checkbox" || f.type === "radio") {
      if (f.checked) values[`${f.name}::${f.value}`] = true;
    } else if (f.value !== "") {
      values[f.name] = f.value;
    }
  }
  try {
    localStorage.setItem(key, JSON.stringify({
      values,
      expires: Date.now() + parseTtl(ttl)
    }));
  } catch (_) {
  }
}
function restoreDraft(form, key) {
  let draft = null;
  try {
    draft = JSON.parse(localStorage.getItem(key) || "null");
  } catch (_) {
  }
  if (!draft || !draft.values) return 0;
  if (draft.expires && Date.now() > draft.expires) {
    clearDraft(key);
    return 0;
  }
  let restored = 0;
  for (const f of draftFields(form)) {
    if (f.type === "checkbox" || f.type === "radio") {
      if (draft.values[`${f.name}::${f.value}`] === true && !f.checked) {
        f.checked = true;
        restored++;
      }
    } else if (f.value === "" && typeof draft.values[f.name] === "string") {
      f.value = draft.values[f.name];
      restored++;
    }
  }
  return restored;
}
function clearDraft(key) {
  try {
    localStorage.removeItem(key);
  } catch (_) {
  }
}
function parseTtl(ttl) {
  const m = ttl.match(/^(\d+)(s|m|h|d)?$/);
  if (!m) return 7 * 864e5;
  const n = parseInt(m[1], 10);
  const unit = { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2] || "d"] || 864e5;
  return n * unit;
}
register("form-steps", initFormSteps, SELECTORS10);

// src/modules/sdx-show-when.ts
var SELECTORS11 = attrSelectors("show-when");
function parseCondition(raw) {
  let s = raw.trim();
  if (!s) return null;
  const negate = s.startsWith("!");
  if (negate) s = s.slice(1);
  const idx = s.indexOf(":");
  if (idx === -1) return { field: s, values: null, negate };
  return {
    field: s.slice(0, idx).trim(),
    values: s.slice(idx + 1).split("|").map((v) => v.trim().toLowerCase()).filter(Boolean),
    negate
  };
}
function fieldValue(el, name) {
  const scope = el.closest("form") || document;
  const fields = scope.querySelectorAll(`[name="${CSS.escape(name)}"]`);
  if (!fields.length) return "";
  const first = fields[0];
  if (first.type === "radio") {
    for (const f of Array.from(fields)) if (f.checked) return f.value;
    return "";
  }
  if (first.type === "checkbox") {
    const checked = Array.from(fields).filter((f) => f.checked);
    return checked.map((f) => f.value || "on").join(",");
  }
  return first.value;
}
function evaluate2(el) {
  const raw = readAttr(el, "show-when");
  const cond = raw && parseCondition(raw);
  if (!cond) return;
  const value = fieldValue(el, cond.field);
  let met;
  if (cond.values === null) {
    met = value !== "";
  } else {
    const parts = value.toLowerCase().split(",");
    met = cond.values.some((v) => parts.includes(v));
  }
  if (cond.negate) met = !met;
  el.hidden = !met;
  el.classList.toggle("is-condition-met", met);
  el.querySelectorAll("input, select, textarea").forEach((f) => {
    f.disabled = !met;
  });
}
var delegated8 = false;
function initShowWhen(root) {
  if (!delegated8) {
    delegated8 = true;
    const reevaluateAll2 = () => {
      document.querySelectorAll(SELECTORS11.join(",")).forEach(evaluate2);
    };
    document.addEventListener("input", reevaluateAll2);
    document.addEventListener("change", reevaluateAll2);
  }
  eachNew(root, SELECTORS11.join(","), "show-when", evaluate2);
}
register("show-when", initShowWhen, SELECTORS11);

// src/modules/sdx-prefill.ts
var SELECTORS12 = attrSelectors("prefill");
function resolve(source) {
  if (source === "referrer") return document.referrer || null;
  if (source.startsWith("attribution:")) {
    const key = source.slice("attribution:".length);
    const attr = window.SDX?.attribution?.get?.();
    const v = attr && attr[key];
    return v != null && v !== "" ? String(v) : null;
  }
  try {
    return new URL(window.location.href).searchParams.get(source);
  } catch (_) {
    return null;
  }
}
function initPrefill(root) {
  eachNew(root, SELECTORS12.join(","), "prefill", (el) => {
    const field = el;
    const source = readAttr(field, "prefill");
    if (!source || field.value !== "") return;
    const value = resolve(source.trim());
    if (value == null) return;
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
register("prefill", initPrefill, SELECTORS12);

// src/modules/sdx-form-extras.ts
var COUNT_SELECTORS = attrSelectors("count");
var GROW_SELECTORS = attrSelectors("autogrow");
var CONFIRM_SELECTORS = attrSelectors("confirm").map((s) => `form${s}`);
function initFormExtras(root) {
  eachNew(root, COUNT_SELECTORS.join(","), "count", (el) => {
    const field = el;
    if (!field.name && !field.id) return;
    const cap = parseInt(readAttr(field, "count") || field.getAttribute("maxlength") || "0", 10);
    const target = document.querySelector(
      `[data-count-for="${CSS.escape(field.name || field.id)}"]`
    );
    if (!target) return;
    const update = () => {
      const len = field.value.length;
      target.textContent = cap > 0 ? `${len} / ${cap}` : String(len);
      target.classList.toggle("is-over-limit", cap > 0 && len > cap);
    };
    field.addEventListener("input", update);
    update();
  });
  eachNew(root, GROW_SELECTORS.map((s) => `textarea${s}`).join(","), "autogrow", (el) => {
    const ta = el;
    const grow = () => {
      ta.style.height = "auto";
      ta.style.height = `${ta.scrollHeight}px`;
    };
    ta.addEventListener("input", grow);
    ta.style.overflowY = "hidden";
    ta.style.resize = "none";
    grow();
  });
  eachNew(root, CONFIRM_SELECTORS.join(","), "confirm", (form) => {
    form.addEventListener("submit", (e) => {
      const message = readAttr(form, "confirm") || "Are you sure?";
      if (e.defaultPrevented) return;
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    });
  });
}
register("form-extras", initFormExtras, [...COUNT_SELECTORS, ...GROW_SELECTORS, ...CONFIRM_SELECTORS]);

// src/modules/sdx-hotkey.ts
var SELECTORS13 = attrSelectors("hotkey");
function parseChord(spec) {
  const parts = spec.trim().toLowerCase().split("+").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const chord = { key: "", ctrl: false, meta: false, alt: false, shift: false, mod: false };
  for (const part of parts) {
    if (part === "mod") chord.mod = true;
    else if (part === "ctrl" || part === "control") chord.ctrl = true;
    else if (part === "meta" || part === "cmd") chord.meta = true;
    else if (part === "alt") chord.alt = true;
    else if (part === "shift") chord.shift = true;
    else chord.key = part;
  }
  return chord.key ? chord : null;
}
function matches(e, chord) {
  if (e.key.toLowerCase() !== chord.key) return false;
  if (chord.mod) {
    if (!e.ctrlKey && !e.metaKey) return false;
  } else {
    if (e.ctrlKey !== chord.ctrl || e.metaKey !== chord.meta) return false;
  }
  return e.altKey === chord.alt && e.shiftKey === chord.shift;
}
function isTyping(e) {
  const t = e.target;
  if (!t) return false;
  return t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable;
}
var delegated9 = false;
function initHotkey(_root) {
  if (delegated9) return;
  delegated9 = true;
  document.addEventListener("keydown", (e) => {
    const targets = document.querySelectorAll(SELECTORS13.join(","));
    for (const el of Array.from(targets)) {
      const spec = readAttr(el, "hotkey");
      const chord = spec && parseChord(spec);
      if (!chord || !matches(e, chord)) continue;
      if (isTyping(e) && !el.hasAttribute("data-sdx-hotkey-global")) continue;
      e.preventDefault();
      el.click();
      return;
    }
  });
}
register("hotkey", initHotkey, []);

// src/modules/sdx-favorites.ts
var STORAGE_KEY = "sdx-favorites";
var BTN_SELECTORS = attrSelectors("favorite");
var LIST_SELECTORS = attrSelectors("favorites-list");
var COUNT_SELECTORS2 = attrSelectors("favorites-count");
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch (_) {
    return /* @__PURE__ */ new Set();
  }
}
function save(ids) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch (_) {
  }
}
function list() {
  return [...load()];
}
function has(id) {
  return load().has(String(id));
}
function setMembership(id, on) {
  const ids = load();
  if (on) ids.add(String(id));
  else ids.delete(String(id));
  save(ids);
  syncDom();
  document.dispatchEvent(new CustomEvent("sdx-favorites:change", {
    detail: { ids: [...ids] }
  }));
}
function toggle(id) {
  const next = !has(id);
  setMembership(id, next);
  return next;
}
function clear2() {
  save(/* @__PURE__ */ new Set());
  syncDom();
  document.dispatchEvent(new CustomEvent("sdx-favorites:change", { detail: { ids: [] } }));
}
function syncDom() {
  const ids = load();
  document.querySelectorAll(BTN_SELECTORS.join(",")).forEach((btn) => {
    const id = readAttr(btn, "favorite");
    if (!id) return;
    const on = ids.has(id);
    btn.classList.toggle("is-favorited", on);
    btn.setAttribute("aria-pressed", String(on));
  });
  document.querySelectorAll(COUNT_SELECTORS2.join(",")).forEach((el) => {
    el.textContent = String(ids.size);
  });
  document.querySelectorAll(LIST_SELECTORS.join(",")).forEach((listEl) => {
    let visible = 0;
    Array.from(listEl.children).forEach((child) => {
      const el = child;
      if (el.hasAttribute("data-favorites-empty")) return;
      const btn = el.querySelector(BTN_SELECTORS.join(","));
      const id = btn && readAttr(btn, "favorite");
      if (!id) return;
      const show = ids.has(id);
      el.hidden = !show;
      if (show) visible++;
    });
    const empty = listEl.querySelector("[data-favorites-empty]");
    if (empty) empty.hidden = visible > 0;
  });
}
var delegated10 = false;
function initFavorites(root) {
  if (!delegated10) {
    delegated10 = true;
    document.addEventListener("click", (e) => {
      const btn = e.target.closest?.(BTN_SELECTORS.join(","));
      if (!btn) return;
      const id = readAttr(btn, "favorite");
      if (!id) return;
      e.preventDefault();
      toggle(id);
    });
  }
  let sawNew = false;
  eachNew(root, [...BTN_SELECTORS, ...LIST_SELECTORS, ...COUNT_SELECTORS2].join(","), "favorites", () => {
    sawNew = true;
  });
  if (sawNew) syncDom();
}
register("favorites", initFavorites, [...BTN_SELECTORS, ...LIST_SELECTORS, ...COUNT_SELECTORS2]);
if (typeof window !== "undefined") {
  window.SDX = window.SDX || {};
  window.SDX.favorites = { list, has, toggle, add: (id) => setMembership(id, true), remove: (id) => setMembership(id, false), clear: clear2 };
}

// src/modules/sdx-swap.ts
var SELECTORS14 = attrSelectors("swap");
function resolveRaw(name) {
  try {
    const fromUrl = new URL(window.location.href).searchParams.get(name);
    if (fromUrl) return { value: fromUrl, source: "param" };
  } catch (_) {
  }
  const attr = window.SDX?.attribution?.get?.();
  const fromAttr = attr && attr[name];
  if (fromAttr != null && fromAttr !== "") return { value: String(fromAttr), source: "attribution" };
  return null;
}
function parseMap(raw) {
  const map = /* @__PURE__ */ new Map();
  if (!raw) return map;
  for (const pair of raw.split(",")) {
    const idx = pair.indexOf(":");
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim().toLowerCase();
    const text = pair.slice(idx + 1).trim();
    if (key && text) map.set(key, text);
  }
  return map;
}
function initSwap(root) {
  eachNew(root, SELECTORS14.join(","), "swap", (el) => {
    const name = readAttr(el, "swap");
    if (!name) return;
    const map = parseMap(readAttr(el, "swap-map"));
    const fallback = readAttr(el, "swap-default");
    const resolved = resolveRaw(name.trim());
    if (resolved) {
      const mapped = map.get(resolved.value.toLowerCase());
      if (mapped) {
        el.textContent = mapped;
        el.setAttribute("data-sdx-swap-matched", resolved.source);
        return;
      }
      if (map.size === 0) {
        el.textContent = resolved.value.replace(/[-_+]/g, " ").trim();
        el.setAttribute("data-sdx-swap-matched", resolved.source);
        return;
      }
    }
    if (fallback !== null) el.textContent = fallback;
    el.setAttribute("data-sdx-swap-matched", "default");
  });
}
register("swap", initSwap, SELECTORS14);

// src/modules/sdx-ab.ts
var SELECTORS15 = attrSelectors("ab");
var GOAL_SELECTORS = attrSelectors("ab-goal");
var storageKey = (test) => `sdx-ab:${test}`;
function getAssignment(test) {
  try {
    return localStorage.getItem(storageKey(test));
  } catch (_) {
    return null;
  }
}
function setAssignment(test, variant) {
  try {
    localStorage.setItem(storageKey(test), variant);
  } catch (_) {
  }
}
function assign(test) {
  try {
    const forced = new URL(window.location.href).searchParams.get(`ab-${test}`);
    if (forced) {
      setAssignment(test, forced);
      return forced;
    }
  } catch (_) {
  }
  const existing = getAssignment(test);
  if (existing) return existing;
  const variants = [...new Set(
    Array.from(document.querySelectorAll(
      `[data-sdx-ab="${CSS.escape(test)}"], [data-supa-ab="${CSS.escape(test)}"]`
    )).map((el) => readAttr(el, "ab-variant")).filter((v) => !!v)
  )];
  if (!variants.length) return null;
  const pick2 = variants[Math.floor(Math.random() * variants.length)];
  setAssignment(test, pick2);
  return pick2;
}
function applyTest(test) {
  const variant = assign(test);
  if (!variant) return;
  document.querySelectorAll(
    `[data-sdx-ab="${CSS.escape(test)}"], [data-supa-ab="${CSS.escape(test)}"]`
  ).forEach((el) => {
    el.hidden = readAttr(el, "ab-variant") !== variant;
  });
  document.body.classList.add(`ab-${test}-${variant}`);
}
var delegated11 = false;
function initAb(root) {
  if (!delegated11) {
    delegated11 = true;
    document.addEventListener("click", (e) => {
      const goalEl = e.target.closest?.(GOAL_SELECTORS.join(","));
      if (!goalEl) return;
      const test = readAttr(goalEl, "ab-goal");
      if (!test) return;
      const variant = getAssignment(test);
      if (!variant) return;
      const attribution = window.SDX?.attribution?.get?.() || null;
      const detail = { test, variant, goal: goalEl.textContent?.trim() || test, attribution };
      document.dispatchEvent(new CustomEvent("sdx-ab:conversion", { detail }));
      const dl = window.dataLayer;
      if (Array.isArray(dl)) {
        dl.push({ event: "sdx-ab-conversion", abTest: test, abVariant: variant });
      }
    });
  }
  const tests = /* @__PURE__ */ new Set();
  eachNew(root, SELECTORS15.join(","), "ab", (el) => {
    const test = readAttr(el, "ab");
    if (test) tests.add(test);
  });
  tests.forEach(applyTest);
}
register("ab", initAb, [...SELECTORS15, ...GOAL_SELECTORS]);
if (typeof window !== "undefined") {
  window.SDX = window.SDX || {};
  window.SDX.ab = {
    get: getAssignment,
    reset: (test) => {
      try {
        localStorage.removeItem(storageKey(test));
      } catch (_) {
      }
    }
  };
}

// src/modules/sdx-video.ts
var SELECTORS16 = attrSelectors("video");
function parseRef(raw) {
  const s = raw.trim();
  if (/^[\w-]{11}$/.test(s)) return { provider: "youtube", id: s };
  let url;
  try {
    url = new URL(s);
  } catch (_) {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "");
  if (host === "youtu.be") {
    return { provider: "youtube", id: url.pathname.slice(1) };
  }
  if (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) {
    const v = url.searchParams.get("v");
    if (v) return { provider: "youtube", id: v };
    const m = url.pathname.match(/\/(embed|shorts)\/([\w-]{11})/);
    if (m) return { provider: "youtube", id: m[2] };
  }
  if (host.endsWith("vimeo.com")) {
    const m = url.pathname.match(/(\d{6,})/);
    if (m) return { provider: "vimeo", id: m[1] };
  }
  return null;
}
function embedUrl(ref2) {
  return ref2.provider === "youtube" ? `https://www.youtube-nocookie.com/embed/${ref2.id}?autoplay=1&rel=0` : `https://player.vimeo.com/video/${ref2.id}?autoplay=1`;
}
function initVideo(root) {
  eachNew(root, SELECTORS16.join(","), "video", (el) => {
    const raw = readAttr(el, "video");
    const ref2 = raw && parseRef(raw);
    if (!ref2) {
      logger.warn("video: unrecognized video reference", raw, el);
      return;
    }
    const title = readAttr(el, "video-title") || "Play video";
    const poster = readAttr(el, "video-poster") || (ref2.provider === "youtube" ? `https://i.ytimg.com/vi/${ref2.id}/hqdefault.jpg` : "");
    const cs = getComputedStyle(el);
    if (cs.position === "static") el.style.position = "relative";
    if (!el.style.aspectRatio && cs.aspectRatio === "auto" && !el.clientHeight) {
      el.style.aspectRatio = "16 / 9";
    }
    el.style.overflow = "hidden";
    const facade = document.createElement("button");
    facade.type = "button";
    facade.className = "sdx-video-facade";
    facade.setAttribute("aria-label", title);
    facade.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:grid;place-items:center;padding:0;border:0;cursor:pointer;background:#000 center/cover no-repeat;" + (poster ? `background-image:url("${poster}");` : "");
    facade.innerHTML = '<span class="sdx-video-play" aria-hidden="true" style="width:68px;height:48px;border-radius:12px;background:rgba(0,0,0,.72);display:grid;place-items:center;"><svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M8 5.5v13l11-6.5z"/></svg></span>';
    el.appendChild(facade);
    facade.addEventListener("click", () => {
      const iframe = document.createElement("iframe");
      iframe.src = embedUrl(ref2);
      iframe.title = title;
      iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
      iframe.allowFullscreen = true;
      iframe.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0;";
      facade.replaceWith(iframe);
      el.dispatchEvent(new CustomEvent("sdx-video:play", {
        bubbles: true,
        detail: { provider: ref2.provider, id: ref2.id }
      }));
    }, { once: true });
  });
}
register("video", initVideo, SELECTORS16);

// src/modules/sdx-inview.ts
var SELECTORS17 = attrSelectors("inview");
function initInview(root) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  eachNew(root, SELECTORS17.join(","), "inview", (el) => {
    const className = readAttr(el, "inview") || "is-inview";
    const stagger = parseInt(readAttr(el, "inview-stagger") || "0", 10);
    const threshold = parseFloat(readAttr(el, "inview-threshold") || "0.15");
    const repeat = el.hasAttribute("data-sdx-inview-repeat");
    if (stagger > 0) {
      Array.from(el.children).forEach((child, i) => {
        child.style.transitionDelay = `${i * stagger}ms`;
      });
    }
    if (reduced || typeof IntersectionObserver === "undefined") {
      el.classList.add(className);
      return;
    }
    const io = new IntersectionObserver((entries2) => {
      for (const entry of entries2) {
        if (entry.isIntersecting) {
          el.classList.add(className);
          if (!repeat) io.disconnect();
        } else if (repeat) {
          el.classList.remove(className);
        }
      }
    }, { threshold });
    io.observe(el);
  });
}
register("inview", initInview, SELECTORS17);

// src/modules/sdx-lightbox.ts
var SELECTORS18 = attrSelectors("lightbox");
var dialog = null;
var img;
var counter;
var slides = [];
var index = 0;
function ensureDialog() {
  if (dialog) return dialog;
  dialog = document.createElement("dialog");
  dialog.className = "sdx-lightbox";
  dialog.style.cssText = "padding:0;border:0;background:transparent;max-width:92vw;max-height:92vh;overflow:visible;";
  dialog.innerHTML = '<img style="display:block;max-width:92vw;max-height:86vh;border-radius:8px;object-fit:contain;" alt=""><div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.6rem .2rem;color:#fff;font:14px/1 system-ui,sans-serif;"><button data-lb-prev aria-label="Previous" style="all:unset;cursor:pointer;padding:.4rem .8rem;font-size:1.2rem;">\u2039</button><span data-lb-counter></span><button data-lb-next aria-label="Next" style="all:unset;cursor:pointer;padding:.4rem .8rem;font-size:1.2rem;">\u203A</button><button data-lb-close aria-label="Close" style="all:unset;cursor:pointer;padding:.4rem .8rem;font-size:1.2rem;">\xD7</button></div>';
  const style = document.createElement("style");
  style.textContent = ".sdx-lightbox::backdrop{background:rgba(0,0,0,.82)}";
  document.head.appendChild(style);
  document.body.appendChild(dialog);
  img = dialog.querySelector("img");
  counter = dialog.querySelector("[data-lb-counter]");
  dialog.querySelector("[data-lb-prev]").addEventListener("click", () => step(-1));
  dialog.querySelector("[data-lb-next]").addEventListener("click", () => step(1));
  dialog.querySelector("[data-lb-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      step(1);
    }
  });
  return dialog;
}
function render() {
  const slide = slides[index];
  if (!slide) return;
  img.src = slide.src;
  img.alt = slide.alt;
  counter.textContent = slides.length > 1 ? `${index + 1} / ${slides.length}` : "";
  const nav = slides.length > 1 ? "" : "none";
  dialog.querySelector("[data-lb-prev]").style.display = nav;
  dialog.querySelector("[data-lb-next]").style.display = nav;
}
function step(dir) {
  index = (index + dir + slides.length) % slides.length;
  render();
}
function slideFor(el) {
  const explicit = readAttr(el, "lightbox-full");
  const href = el.tagName === "A" ? el.getAttribute("href") : null;
  const innerImg = el.tagName === "IMG" ? el : el.querySelector("img");
  return {
    src: explicit || href || innerImg?.currentSrc || innerImg?.src || "",
    alt: innerImg?.alt || ""
  };
}
function openGallery(trigger) {
  const group = readAttr(trigger, "lightbox") || "";
  const members = Array.from(document.querySelectorAll(SELECTORS18.join(","))).filter((el) => (readAttr(el, "lightbox") || "") === group);
  slides = members.map(slideFor).filter((s) => s.src);
  index = Math.max(0, members.indexOf(trigger));
  const d = ensureDialog();
  render();
  if (!d.open) d.showModal();
  trigger.dispatchEvent(new CustomEvent("sdx-lightbox:open", {
    bubbles: true,
    detail: { group, index, total: slides.length }
  }));
}
var delegated12 = false;
function initLightbox(root) {
  if (!delegated12) {
    delegated12 = true;
    document.addEventListener("click", (e) => {
      const trigger = e.target.closest?.(SELECTORS18.join(","));
      if (!trigger) return;
      e.preventDefault();
      openGallery(trigger);
    });
  }
  eachNew(root, SELECTORS18.join(","), "lightbox", (el) => {
    el.style.cursor = "zoom-in";
  });
}
register("lightbox", initLightbox, SELECTORS18);

// src/modules/sdx-anchor.ts
var SELECTORS19 = attrSelectors("anchor-offset");
function resolveOffset(container) {
  const spec = (readAttr(container, "anchor-offset") || "").trim();
  if (spec.startsWith("auto:")) {
    const el = document.querySelector(spec.slice(5).trim());
    return el ? el.offsetHeight + 12 : 0;
  }
  return parseFloat(spec) || 0;
}
function scrollToTarget(container, target, smooth) {
  const offset = resolveOffset(container);
  const top = target.getBoundingClientRect().top + window.scrollY - offset;
  window.scrollTo({
    top,
    behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto"
  });
}
function initAnchor(root) {
  eachNew(root, SELECTORS19.join(","), "anchor", (container) => {
    container.addEventListener("click", (e) => {
      const link = e.target.closest?.('a[href^="#"]');
      if (!link || link.getAttribute("href") === "#") return;
      const target = document.getElementById(decodeURIComponent(link.hash.slice(1)));
      if (!target) return;
      e.preventDefault();
      scrollToTarget(container, target, true);
      try {
        history.replaceState(null, "", link.hash);
      } catch (_) {
      }
    });
    const offset = resolveOffset(container);
    if (offset > 0) {
      container.querySelectorAll("[id]").forEach((el) => {
        el.style.scrollMarginTop = `${offset}px`;
      });
    }
    if (window.location.hash) {
      const target = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
      if (target) setTimeout(() => scrollToTarget(container, target, false), 0);
    }
  });
}
register("anchor", initAnchor, SELECTORS19);

// src/modules/sdx-scrollspy.ts
var SELECTORS20 = attrSelectors("scrollspy");
function initScrollspy(root) {
  eachNew(root, SELECTORS20.join(","), "scrollspy", (nav) => {
    const links = Array.from(nav.querySelectorAll('a[href^="#"]'));
    if (!links.length || typeof IntersectionObserver === "undefined") return;
    const className = readAttr(nav, "scrollspy-class") || "is-active";
    const rootMargin = readAttr(nav, "scrollspy-margin") || "-20% 0px -70% 0px";
    const sections = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter((s) => !!s);
    if (!sections.length) return;
    const setActive = (id) => {
      links.forEach((a) => {
        const active2 = a.hash === `#${id}`;
        a.classList.toggle(className, active2);
        if (active2) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      });
    };
    const spy = new IntersectionObserver((entries2) => {
      entries2.forEach((e) => {
        if (e.isIntersecting) setActive(e.target.id);
      });
    }, { rootMargin });
    sections.forEach((s) => spy.observe(s));
    setActive((window.location.hash || `#${sections[0].id}`).slice(1));
  });
}
register("scrollspy", initScrollspy, SELECTORS20);

// src/modules/sdx-header.ts
var SELECTORS21 = attrSelectors("header");
function initHeader(root) {
  eachNew(root, SELECTORS21.join(","), "header", (el) => {
    const mode = (readAttr(el, "header") || "hide").toLowerCase();
    const threshold = parseFloat(readAttr(el, "header-threshold") || "80");
    let lastY = window.scrollY;
    let ticking = false;
    const update = () => {
      ticking = false;
      const y = window.scrollY;
      if (mode === "shrink") {
        el.classList.toggle("is-shrunk", y > threshold);
      } else {
        const goingDown = y > lastY;
        if (y <= threshold) {
          el.classList.remove("is-hidden");
        } else if (goingDown && y - lastY > 2) {
          el.classList.add("is-hidden");
        } else if (!goingDown && lastY - y > 2) {
          el.classList.remove("is-hidden");
        }
      }
      lastY = y;
    };
    window.addEventListener("scroll", () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    update();
  });
}
register("header", initHeader, SELECTORS21);

// src/modules/sdx-progress.ts
var SELECTORS22 = attrSelectors("progress");
function initProgress(root) {
  eachNew(root, SELECTORS22.join(","), "progress", (bar) => {
    const targetSel = readAttr(bar, "progress");
    const target = targetSel ? document.querySelector(targetSel) : null;
    let ticking = false;
    const update = () => {
      ticking = false;
      let pct;
      if (target) {
        const rect = target.getBoundingClientRect();
        const total = rect.height - window.innerHeight;
        pct = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 1;
      } else {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        pct = max > 0 ? window.scrollY / max : 0;
      }
      const v = `${(pct * 100).toFixed(2)}%`;
      bar.style.width = v;
      bar.style.setProperty("--sdx-progress", v);
    };
    window.addEventListener("scroll", () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    window.addEventListener("resize", update);
    update();
  });
}
register("progress", initProgress, SELECTORS22);

// src/modules/sdx-time.ts
var SELECTORS23 = attrSelectors("time");
var agoElements = /* @__PURE__ */ new Set();
var agoTimer = null;
function sourceDate(el) {
  const raw = el.getAttribute("datetime") || readAttr(el, "time-value") || el.textContent?.trim() || "";
  if (!raw) return null;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}
function renderAgo(el, date) {
  const diffMs = date.getTime() - Date.now();
  const abs = Math.abs(diffMs);
  const units = [
    ["year", 365 * 864e5],
    ["month", 30 * 864e5],
    ["week", 7 * 864e5],
    ["day", 864e5],
    ["hour", 36e5],
    ["minute", 6e4]
  ];
  let text = "just now";
  for (const [unit, size] of units) {
    if (abs >= size) {
      const rtf = new Intl.RelativeTimeFormat(void 0, { numeric: "auto" });
      text = rtf.format(Math.round(diffMs / size), unit);
      break;
    }
  }
  el.textContent = text;
  el.title = date.toLocaleString();
}
function initTime(root) {
  eachNew(root, SELECTORS23.join(","), "time", (el) => {
    const mode = (readAttr(el, "time") || "ago").trim();
    const date = sourceDate(el);
    if (!date) return;
    if (!el.getAttribute("datetime") && el.tagName === "TIME") {
      el.setAttribute("datetime", date.toISOString());
    }
    if (!readAttr(el, "time-value")) {
      el.setAttribute("data-sdx-time-value", date.toISOString());
    }
    if (mode === "ago") {
      renderAgo(el, date);
      agoElements.add(el);
      if (!agoTimer) {
        agoTimer = setInterval(() => {
          agoElements.forEach((e) => {
            if (!e.isConnected) {
              agoElements.delete(e);
              return;
            }
            const d = sourceDate(e);
            if (d) renderAgo(e, d);
          });
        }, 6e4);
      }
    } else if (mode.startsWith("date")) {
      const preset = mode.includes(":") ? mode.slice(mode.indexOf(":") + 1) : "short";
      el.textContent = formatDate(date.toISOString(), preset);
    }
  });
}
register("time", initTime, SELECTORS23);

// src/modules/sdx-countdown.ts
var SELECTORS24 = attrSelectors("countdown");
var entries = /* @__PURE__ */ new Set();
var timer = null;
var pad2 = (n) => String(n).padStart(2, "0");
function render2(entry) {
  const { el, target } = entry;
  const left = Math.max(0, target - Date.now());
  const days = Math.floor(left / 864e5);
  const hours = Math.floor(left % 864e5 / 36e5);
  const minutes = Math.floor(left % 36e5 / 6e4);
  const seconds = Math.floor(left % 6e4 / 1e3);
  const slots = [
    ["days", days],
    ["hours", hours],
    ["minutes", minutes],
    ["seconds", seconds]
  ];
  let hasSlots = false;
  for (const [name, value] of slots) {
    const slot = el.querySelector(`[data-countdown-${name}]`);
    if (slot) {
      hasSlots = true;
      slot.textContent = name === "days" ? String(value) : pad2(value);
    }
  }
  if (!hasSlots) {
    el.textContent = days > 0 ? `${days}d ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}` : `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  if (left === 0 && !entry.ended) {
    entry.ended = true;
    el.classList.add("is-ended");
    const running = el.querySelector("[data-countdown-running]");
    const endedSlot = el.querySelector("[data-countdown-ended]");
    if (running) running.hidden = true;
    if (endedSlot) endedSlot.hidden = false;
    el.dispatchEvent(new CustomEvent("sdx-countdown:end", { bubbles: true }));
  }
}
function initCountdown(root) {
  eachNew(root, SELECTORS24.join(","), "countdown", (el) => {
    const raw = readAttr(el, "countdown");
    const target = raw ? new Date(raw).getTime() : NaN;
    if (isNaN(target)) return;
    const entry = { el, target, ended: false };
    entries.add(entry);
    render2(entry);
    if (!timer) {
      timer = setInterval(() => {
        entries.forEach((e) => {
          if (!e.el.isConnected) {
            entries.delete(e);
            return;
          }
          if (!e.ended) render2(e);
        });
      }, 1e3);
    }
  });
}
register("countdown", initCountdown, SELECTORS24);

// src/modules/sdx-countup.ts
var SELECTORS25 = attrSelectors("countup");
function parseTarget(text) {
  const m = text.trim().match(/^([^\d-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/);
  if (!m) return null;
  const numStr = m[2];
  const value = parseFloat(numStr.replace(/,/g, ""));
  if (isNaN(value)) return null;
  return {
    prefix: m[1],
    value,
    suffix: m[3],
    decimals: (numStr.split(".")[1] || "").length,
    grouped: numStr.includes(",")
  };
}
function formatValue2(p, v) {
  const fixed = v.toFixed(p.decimals);
  const display = p.grouped ? Number(fixed).toLocaleString("en-US", {
    minimumFractionDigits: p.decimals,
    maximumFractionDigits: p.decimals
  }) : fixed;
  return `${p.prefix}${display}${p.suffix}`;
}
function animate(el, p, duration) {
  const start = performance.now();
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  let done = false;
  const tick = (now) => {
    if (done) return;
    const t = Math.min(1, (now - start) / duration);
    el.textContent = formatValue2(p, p.value * easeOutCubic(t));
    if (t < 1) requestAnimationFrame(tick);
    else done = true;
  };
  requestAnimationFrame(tick);
  setTimeout(() => {
    if (!done) {
      done = true;
      el.textContent = formatValue2(p, p.value);
    }
  }, duration + 150);
}
function initCountup(root) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  eachNew(root, SELECTORS25.join(","), "countup", (el) => {
    const parsed = parseTarget(el.textContent || "");
    if (!parsed) return;
    const duration = parseInt(readAttr(el, "countup") || "1200", 10) || 1200;
    const final = formatValue2(parsed, parsed.value);
    if (reduced || typeof IntersectionObserver === "undefined") {
      el.textContent = final;
      return;
    }
    const io = new IntersectionObserver((entriesList) => {
      for (const entry of entriesList) {
        if (!entry.isIntersecting) continue;
        io.disconnect();
        el.textContent = formatValue2(parsed, 0);
        animate(el, parsed, duration);
      }
    }, { threshold: 0.4 });
    io.observe(el);
  });
}
register("countup", initCountup, SELECTORS25);

// src/modules/sdx-share.ts
var SELECTORS26 = attrSelectors("share");
var delegated13 = false;
function initShare(_root) {
  if (delegated13) return;
  delegated13 = true;
  document.addEventListener("click", async (e) => {
    const btn = e.target.closest?.(SELECTORS26.join(","));
    if (!btn) return;
    e.preventDefault();
    const url = readAttr(btn, "share") || window.location.href;
    const title = readAttr(btn, "share-title") || document.title;
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      const original = btn.innerHTML;
      btn.innerHTML = readAttr(btn, "share-copied") || "Link copied!";
      btn.setAttribute("data-copy-state", "success");
      setTimeout(() => {
        btn.innerHTML = original;
        btn.removeAttribute("data-copy-state");
      }, 1500);
    } catch (_) {
    }
  });
}
register("share", initShare, []);

// src/modules/sdx-external-links.ts
var SELECTORS27 = attrSelectors("external");
function initExternalLinks(root) {
  eachNew(root, SELECTORS27.join(","), "external", (container) => {
    container.querySelectorAll('a[href^="http"]').forEach((a) => {
      if (a.hasAttribute("data-sdx-external-skip")) return;
      let host = "";
      try {
        host = new URL(a.href).hostname;
      } catch (_) {
        return;
      }
      if (!host || host === window.location.hostname) return;
      if (!a.target) a.target = "_blank";
      const rel = new Set((a.getAttribute("rel") || "").split(/\s+/).filter(Boolean));
      rel.add("noopener");
      rel.add("noreferrer");
      a.setAttribute("rel", [...rel].join(" "));
      a.classList.add("is-external");
    });
  });
}
register("external-links", initExternalLinks, SELECTORS27);

// src/modules/sdx-current-nav.ts
var SELECTORS28 = attrSelectors("current-nav");
var normalize = (path) => path.replace(/\/+$/, "") || "/";
function initCurrentNav(root) {
  eachNew(root, SELECTORS28.join(","), "current-nav", (nav) => {
    const partial = readAttr(nav, "current-nav") === "partial";
    const here = normalize(window.location.pathname);
    nav.querySelectorAll("a[href]").forEach((a) => {
      let url;
      try {
        url = new URL(a.href, window.location.href);
      } catch (_) {
        return;
      }
      if (url.hostname !== window.location.hostname) return;
      const path = normalize(url.pathname);
      if (url.hash && path === here) return;
      if (path === here) {
        a.setAttribute("aria-current", "page");
        a.classList.add("is-current");
      } else if (partial && path !== "/" && here.startsWith(`${path}/`)) {
        a.classList.add("is-current-parent");
      }
    });
  });
}
register("current-nav", initCurrentNav, SELECTORS28);

// src/modules/supa-realtime.ts
var SELECTORS29 = ["[data-supa-realtime]", ...attrSelectors("realtime")];
var subs = [];
var removalObserver = null;
var channelSeq = 0;
var warnedNoClient = false;
function initRealtime(root) {
  eachNew(root, SELECTORS29.join(","), "realtime", (el) => subscribe(el));
}
function subscribe(el) {
  const supa = window.supa;
  if (!supa || typeof supa.channel !== "function") {
    if (!warnedNoClient) {
      warnedNoClient = true;
      logger.warn("realtime: window.supa with Realtime support is required \u2014 module inert");
    }
    return;
  }
  const table = readAttr(el, "realtime") || readAttr(el, "table");
  if (!table) {
    logger.warn('realtime: no table resolvable (set data-supa-realtime="table" or data-supa-table)', el);
    return;
  }
  const filter = readAttr(el, "realtime-filter") || void 0;
  const debounceMs = parseInt(readAttr(el, "realtime-debounce") || "250", 10);
  let pending = null;
  const scheduleReload = () => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      const instance = getListInstance(el);
      if (instance) instance.reload();
    }, debounceMs);
  };
  const params = { event: "*", schema: "public", table };
  if (filter) params.filter = filter;
  const channel = supa.channel(`sdx-realtime-${table}-${++channelSeq}`).on("postgres_changes", params, (payload) => {
    const event = new CustomEvent("supa-realtime:change", {
      bubbles: true,
      cancelable: true,
      detail: {
        eventType: payload.eventType || payload.event,
        new: payload.new ?? null,
        old: payload.old ?? null,
        table,
        el
      }
    });
    const proceed = el.dispatchEvent(event);
    if (proceed) scheduleReload();
  }).subscribe();
  subs.push({ el, channel });
  watchRemovals();
  logger.debug(`realtime: subscribed to ${table}`, el);
}
function watchRemovals() {
  if (removalObserver || typeof MutationObserver === "undefined") return;
  let pending = null;
  removalObserver = new MutationObserver(() => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      for (let i = subs.length - 1; i >= 0; i--) {
        if (!subs[i].el.isConnected) {
          try {
            subs[i].channel.unsubscribe?.();
          } catch (_) {
          }
          logger.debug("realtime: unsubscribed (element removed)");
          subs.splice(i, 1);
        }
      }
    }, 500);
  });
  removalObserver.observe(document.body || document.documentElement, { childList: true, subtree: true });
}
register("realtime", initRealtime, SELECTORS29);

// src/modules/supa-edit.ts
var SELECTORS30 = ["[data-supa-edit]", "[data-sdx-edit]"];
var delegated14 = false;
var active = null;
function initEdit(_root) {
  if (delegated14) return;
  delegated14 = true;
  document.addEventListener("click", (e) => maybeStart(e, "click"));
  document.addEventListener("dblclick", (e) => maybeStart(e, "dblclick"));
  document.addEventListener("keydown", (e) => {
    if (!active) return;
    if (e.key === "Enter") {
      e.preventDefault();
      commit(active.el);
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  });
  document.addEventListener("focusout", (e) => {
    if (active && e.target === active.el) commit(active.el);
  });
}
function maybeStart(e, gesture) {
  const el = e.target.closest?.(SELECTORS30.join(","));
  if (!el || el === active?.el) return;
  const trigger = readAttr(el, "edit-trigger") || "dblclick";
  if (trigger !== gesture) return;
  if (!el.closest("[data-supa-row-id]")) return;
  if (active) commit(active.el);
  active = { el, original: el.textContent || "" };
  el.setAttribute("contenteditable", "true");
  el.classList.add("is-editing");
  el.classList.remove("is-edit-error");
  el.focus();
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  } catch (_) {
  }
}
function teardown(el) {
  el.removeAttribute("contenteditable");
  el.classList.remove("is-editing");
  active = null;
}
function cancel() {
  if (!active) return;
  active.el.textContent = active.original;
  teardown(active.el);
}
async function commit(el) {
  if (!active || active.el !== el) return;
  const original = active.original;
  const value = (el.textContent || "").trim();
  teardown(el);
  if (value === original.trim()) return;
  const field = readAttr(el, "edit");
  const row = el.closest("[data-supa-row-id]");
  const listEl = el.closest("[data-supa-list], [data-sdx-list]");
  const rowId = row?.getAttribute("data-supa-row-id");
  if (!field || !rowId || !listEl) {
    el.textContent = original;
    return;
  }
  const proceed = el.dispatchEvent(new CustomEvent("supa-edit:commit", {
    bubbles: true,
    cancelable: true,
    detail: { field, value, rowId, el }
  }));
  if (!proceed) return;
  try {
    await save2(listEl, field, value, rowId);
    el.dispatchEvent(new CustomEvent("supa-edit:saved", {
      bubbles: true,
      detail: { field, value, rowId, el }
    }));
    logger.debug(`edit: saved ${field}=${value} for row ${rowId}`);
  } catch (error) {
    el.textContent = original;
    el.classList.add("is-edit-error");
    el.dispatchEvent(new CustomEvent("supa-edit:error", {
      bubbles: true,
      detail: { field, value, rowId, el, error }
    }));
    logger.warn("edit: save failed", error);
  }
}
async function save2(listEl, field, value, rowId) {
  const table = readAttr(listEl, "table");
  const endpoint = readAttr(listEl, "endpoint");
  const idCol = readAttr(listEl, "realtime-key") || "id";
  if (table) {
    const supa = window.supa;
    if (!supa) throw new Error("window.supa is not initialized");
    const { error } = await supa.from(table).update({ [field]: value }).eq(idCol, rowId);
    if (error) throw new Error(error.message || "update failed");
    return;
  }
  if (endpoint) {
    await apiPatch(`${endpoint}/${rowId}`, { [field]: value });
    return;
  }
  throw new Error("edit: list has neither data-supa-table nor data-supa-endpoint");
}
register("edit", initEdit, []);

// src/modules/supa-upload.ts
var SELECTORS31 = ["[data-supa-upload]", ...attrSelectors("upload")];
function initUpload(root) {
  eachNew(root, SELECTORS31.join(","), "upload", (zone) => {
    const input = zone.querySelector('input[type="file"]');
    if (!input) {
      logger.warn('upload: no <input type="file"> inside', zone);
      return;
    }
    input.addEventListener("change", () => {
      const files = Array.from(input.files || []);
      if (files.length) uploadAll(zone, input, files);
    });
  });
}
async function uploadAll(zone, input, files) {
  for (const file of files) {
    const problem = validate(zone, file);
    if (problem) {
      fail(zone, file, new Error(problem));
      continue;
    }
    await uploadOne(zone, file);
  }
  input.value = "";
}
function validate(zone, file) {
  const accept = (readAttr(zone, "accept") || "").trim();
  if (accept && !matchesAccept(file, accept)) {
    return `File type not accepted (${file.type || file.name})`;
  }
  const maxBytes = parseSize(readAttr(zone, "max-size") || "");
  if (maxBytes > 0 && file.size > maxBytes) {
    return `File too large (${(file.size / 1048576).toFixed(1)}MB > ${(maxBytes / 1048576).toFixed(1)}MB)`;
  }
  return null;
}
function matchesAccept(file, accept) {
  return accept.split(",").some((raw) => {
    const rule = raw.trim().toLowerCase();
    if (!rule) return false;
    if (rule.startsWith(".")) return file.name.toLowerCase().endsWith(rule);
    if (rule.endsWith("/*")) return file.type.toLowerCase().startsWith(rule.slice(0, -1));
    return file.type.toLowerCase() === rule;
  });
}
function parseSize(raw) {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(kb|mb|gb)?$/i);
  if (!m) return 0;
  const unit = { kb: 1024, mb: 1048576, gb: 1073741824 }[(m[2] || "mb").toLowerCase()] || 1048576;
  return parseFloat(m[1]) * unit;
}
async function buildPath(zone, file) {
  const template = readAttr(zone, "path") || "{ts}-{name}";
  const ext = file.name.includes(".") ? file.name.split(".").pop() : "bin";
  let userId = "anon";
  if (template.includes("{user.id}")) {
    const auth = await getAuthState();
    if (auth.user?.id) userId = auth.user.id;
  }
  return template.replace(/\{name\}/g, file.name.replace(/[^\w.-]/g, "_")).replace(/\{ext\}/g, ext).replace(/\{ts\}/g, String(Date.now())).replace(/\{rand\}/g, Math.random().toString(36).slice(2, 8)).replace(/\{user\.id\}/g, userId);
}
async function uploadOne(zone, file) {
  const progressEl = zone.querySelector("progress");
  zone.classList.add("is-uploading");
  zone.classList.remove("is-done", "is-error");
  if (progressEl) {
    progressEl.hidden = false;
    progressEl.removeAttribute("value");
  }
  zone.dispatchEvent(new CustomEvent("supa:upload-start", { bubbles: true, detail: { file } }));
  try {
    const bucket = readAttr(zone, "bucket");
    const endpoint = readAttr(zone, "endpoint");
    let url;
    let path;
    if (bucket) {
      const supa = window.supa;
      if (!supa?.storage) throw new Error("window.supa with Storage is required for bucket uploads");
      path = await buildPath(zone, file);
      const { data, error } = await supa.storage.from(bucket).upload(path, file, { upsert: true });
      if (error) throw new Error(error.message || "storage upload failed");
      path = data?.path || path;
      const { data: pub } = supa.storage.from(bucket).getPublicUrl(path);
      url = pub?.publicUrl || path;
    } else if (endpoint) {
      const fd = new FormData();
      fd.append("file", file, file.name);
      const res = await apiPost(endpoint, fd);
      url = res?.url || res?.publicUrl || res?.path || "";
      path = res?.path || url;
      if (!url) throw new Error("endpoint returned no url/path");
    } else {
      throw new Error("set data-supa-bucket or data-supa-endpoint");
    }
    applyResult(zone, url);
    zone.classList.add("is-done");
    zone.dispatchEvent(new CustomEvent("supa:upload-success", {
      bubbles: true,
      detail: { url, path, size: file.size, file }
    }));
    logger.debug("upload: done", url);
  } catch (error) {
    fail(zone, file, error);
  } finally {
    zone.classList.remove("is-uploading");
    if (progressEl) progressEl.hidden = true;
  }
}
function applyResult(zone, url) {
  const result = zone.querySelector("[data-supa-upload-result], [data-sdx-upload-result]");
  if (result) {
    if (result.tagName === "IMG") result.src = url;
    else result.textContent = url;
    result.hidden = false;
  }
  const scope = zone.closest("form") || document;
  const fills = scope.querySelector("[data-supa-fills], [data-sdx-fills]");
  if (fills) {
    fills.value = url;
    fills.dispatchEvent(new Event("input", { bubbles: true }));
    fills.dispatchEvent(new Event("change", { bubbles: true }));
  }
}
function fail(zone, file, error) {
  zone.classList.add("is-error");
  zone.classList.remove("is-uploading", "is-done");
  zone.dispatchEvent(new CustomEvent("supa:upload-error", {
    bubbles: true,
    detail: { error, file }
  }));
  const toast = window.SDX?.toast;
  if (typeof toast === "function") {
    toast({ message: error?.message || "Upload failed", variant: "danger" });
  }
  logger.warn("upload: failed", error);
}
register("upload", initUpload, SELECTORS31);

// src/modules/supa-count.ts
var SELECTORS32 = ["[data-supa-count]", ...attrSelectors("count-from")];
function initCount(root) {
  eachNew(root, SELECTORS32.join(","), "supa-count", (el) => {
    load2(el);
    if (el.hasAttribute("data-supa-count-realtime") || el.hasAttribute("data-sdx-count-realtime")) {
      watch(el);
    }
  });
}
async function load2(el) {
  try {
    const count = await fetchCount(el);
    if (count == null) return;
    const plain = (readAttr(el, "count-format") || "") === "plain";
    el.textContent = plain ? String(count) : new Intl.NumberFormat().format(count);
    el.classList.add("is-loaded");
    el.dispatchEvent(new CustomEvent("supa-count:loaded", {
      bubbles: true,
      detail: { count, el }
    }));
  } catch (err) {
    logger.warn("count: fetch failed", err);
  }
}
async function fetchCount(el) {
  const endpoint = readAttr(el, "endpoint");
  if (endpoint) {
    const res = await apiGet(endpoint);
    const n = typeof res === "number" ? res : res?.count ?? res?.total;
    return typeof n === "number" ? n : null;
  }
  const table = el.getAttribute("data-supa-count") || readAttr(el, "count-from");
  if (!table) return null;
  const supa = window.supa;
  if (!supa) throw new Error("window.supa is not initialized");
  let query = supa.from(table).select("*", { count: "exact", head: true });
  const where = readAttr(el, "where") || "";
  for (const pair of where.split(",").filter(Boolean)) {
    const [col, val] = pair.split(":").map((s) => s.trim());
    if (col && val) query = query.eq(col, val);
  }
  const { count, error } = await query;
  if (error) throw new Error(error.message || "count query failed");
  return typeof count === "number" ? count : null;
}
var channelSeq2 = 0;
function watch(el) {
  const table = el.getAttribute("data-supa-count") || readAttr(el, "count-from");
  const supa = window.supa;
  if (!table || !supa || typeof supa.channel !== "function") return;
  let pending = null;
  supa.channel(`sdx-count-${table}-${++channelSeq2}`).on("postgres_changes", { event: "*", schema: "public", table }, () => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => load2(el), 400);
  }).subscribe();
}
register("supa-count", initCount, SELECTORS32);

// src/modules/supa-favorites-sync.ts
var SELECTORS33 = ["[data-supa-favorites-sync]", ...attrSelectors("favorites-sync")];
var started2 = false;
var merging = false;
function syncConfig(el) {
  const cfgOverride = window.__CFG?.favoritesSync || {};
  return {
    table: cfgOverride.table || readAttr(el, "favorites-sync") || "favorites",
    idColumn: cfgOverride.idColumn || "item_id",
    userColumn: cfgOverride.userColumn || "user_id"
  };
}
function favoritesApi() {
  return window.SDX?.favorites;
}
function initFavoritesSync(root) {
  eachNew(root, SELECTORS33.join(","), "favorites-sync", (el) => {
    if (started2) return;
    started2 = true;
    boot(syncConfig(el));
  });
}
function boot(cfg2) {
  const favorites = favoritesApi();
  if (!favorites) {
    logger.warn("favorites-sync: sdx-favorites module is required");
    return;
  }
  if (!window.supa) {
    logger.debug("favorites-sync: no window.supa \u2014 staying local-only");
    return;
  }
  const push = debounce2(() => {
    if (!merging) pushDiff(cfg2).catch((err) => logger.warn("favorites-sync: push failed", err));
  }, 600);
  document.addEventListener("sdx-favorites:change", () => push());
  onAuthChange((state) => {
    if (state.isSignedIn) merge(cfg2).catch((err) => logger.warn("favorites-sync: merge failed", err));
  });
  getAuthState().then((state) => {
    if (state.isSignedIn) return merge(cfg2);
  }).catch((err) => logger.warn("favorites-sync: initial merge failed", err));
}
async function serverSet(cfg2, userId) {
  const supa = window.supa;
  const { data, error } = await supa.from(cfg2.table).select(cfg2.idColumn).eq(cfg2.userColumn, userId);
  if (error) throw new Error(error.message || "favorites select failed");
  return new Set((data || []).map((r) => String(r[cfg2.idColumn])));
}
async function merge(cfg2) {
  const auth = await getAuthState();
  if (!auth.user?.id) return;
  const favorites = favoritesApi();
  const supa = window.supa;
  const remote = await serverSet(cfg2, auth.user.id);
  const local = new Set(favorites.list().map(String));
  const toPull = [...remote].filter((id) => !local.has(id));
  const toPush = [...local].filter((id) => !remote.has(id));
  merging = true;
  try {
    toPull.forEach((id) => favorites.add(id));
  } finally {
    merging = false;
  }
  if (toPush.length) {
    const rows = toPush.map((id) => ({ [cfg2.userColumn]: auth.user.id, [cfg2.idColumn]: id }));
    const { error } = await supa.from(cfg2.table).upsert(rows, {
      onConflict: `${cfg2.userColumn},${cfg2.idColumn}`,
      ignoreDuplicates: true
    });
    if (error) throw new Error(error.message || "favorites upsert failed");
  }
  announce(toPull.length, toPush.length, 0);
  logger.debug(`favorites-sync: merged (pulled ${toPull.length}, pushed ${toPush.length})`);
}
async function pushDiff(cfg2) {
  const auth = await getAuthState();
  if (!auth.user?.id) return;
  const favorites = favoritesApi();
  const supa = window.supa;
  const remote = await serverSet(cfg2, auth.user.id);
  const local = new Set(favorites.list().map(String));
  const additions = [...local].filter((id) => !remote.has(id));
  const removals = [...remote].filter((id) => !local.has(id));
  if (additions.length) {
    const rows = additions.map((id) => ({ [cfg2.userColumn]: auth.user.id, [cfg2.idColumn]: id }));
    const { error } = await supa.from(cfg2.table).upsert(rows, {
      onConflict: `${cfg2.userColumn},${cfg2.idColumn}`,
      ignoreDuplicates: true
    });
    if (error) throw new Error(error.message || "favorites upsert failed");
  }
  if (removals.length) {
    const { error } = await supa.from(cfg2.table).delete().eq(cfg2.userColumn, auth.user.id).in(cfg2.idColumn, removals);
    if (error) throw new Error(error.message || "favorites delete failed");
  }
  if (additions.length || removals.length) {
    announce(0, additions.length, removals.length);
    logger.debug(`favorites-sync: pushed +${additions.length} \u2212${removals.length}`);
  }
}
function announce(pulled, pushed, removed) {
  document.dispatchEvent(new CustomEvent("supa-favorites:synced", {
    detail: { pulled, pushed, removed }
  }));
}
register("favorites-sync", initFavoritesSync, SELECTORS33);
export {
  ApiError,
  AuthError,
  ConfigError,
  Emitter,
  FOCUSABLE_SELECTOR,
  Pipeline,
  Ref,
  SupaBindError,
  SupaList,
  ValidationError,
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  apiPut,
  attrSelectors,
  checkConfig,
  closeCmdk,
  closeDatePicker,
  closeModal,
  debounce2 as debounce,
  defaultUrlSyncConfig,
  deslugify,
  dismissAlert,
  dismissBanner,
  dismissToast,
  eachNew,
  focusFirst,
  formatCurrency,
  formatDate,
  formatNumber,
  formatValue,
  getApiBase,
  getAuthState,
  getDebug,
  getListInstance,
  getRegisteredModules,
  getSupabaseAnonKey,
  getSupabaseUrl,
  hasAttr,
  initAb,
  initAccordion,
  initAll,
  initAnchor,
  initAttribution,
  initAuthGate,
  initCarousel,
  initCmdk,
  initCombobox,
  initCopy,
  initCount,
  initCountdown,
  initCountup,
  initCurrentNav,
  initDatePicker,
  initDrawer,
  initDropzone,
  initEdit,
  initExport,
  initExternalLinks,
  initFavorites,
  initFavoritesSync,
  initForm,
  initFormExtras,
  initFormSteps,
  initHeader,
  initHotkey,
  initHscroll,
  initIcon,
  initInview,
  initLightbox,
  initList,
  initLoad,
  initMask,
  initModal,
  initOtp,
  initPopover,
  initPrefill,
  initProgress,
  initRange,
  initRealtime,
  initScrollspy,
  initSelectPlaceholder,
  initShare,
  initShield,
  initShowWhen,
  initStepper,
  initSwap,
  initTabs,
  initTime,
  initTimeGate,
  initToast,
  initUpload,
  initValidate,
  initVideo,
  logger,
  mountList,
  onAuthChange,
  onReady,
  openCmdk,
  openDatePicker,
  openModal,
  readAttr,
  readUrlState,
  ref,
  register,
  reloadList,
  showToast,
  signIn,
  signOut,
  slugify,
  startAutoReinit,
  stopAutoReinit,
  throttle2 as throttle,
  toggleDrawer,
  togglePopover,
  trapFocus,
  writeUrlState
};

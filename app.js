// API Studio - single-file logic (no build step)
// Focus: leigo-friendly UI + import Postman Collection v2.1
// NOTE: CORS and secret-in-browser limitations apply.

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const state = {
  collection: null,
  endpoints: [], // flat list
  selected: null,
  headers: [],
  env: {},
  auth: { type: "none", token: null, tokenExpiresAt: 0, apiKey: null, basic: null }
};

function toast(msg){
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(()=> el.classList.remove("show"), 2600);
}

function safeJsonParse(str, fallback){
  try { return JSON.parse(str); } catch { return fallback; }
}

function nowMs(){ return Date.now(); }

function saveLocal(){
  localStorage.setItem("api_studio_env", JSON.stringify(state.env || {}));
  localStorage.setItem("api_studio_auth", JSON.stringify({
    type: state.auth.type,
    token: state.auth.token,
    tokenExpiresAt: state.auth.tokenExpiresAt,
    apiKey: state.auth.apiKey,
    basic: state.auth.basic
  }));
}

function loadLocal(){
  state.env = safeJsonParse(localStorage.getItem("api_studio_env") || "{}", {});
  const a = safeJsonParse(localStorage.getItem("api_studio_auth") || "{}", {});
  if (a && typeof a === "object"){
    state.auth.type = a.type || "none";
    state.auth.token = a.token || null;
    state.auth.tokenExpiresAt = a.tokenExpiresAt || 0;
    state.auth.apiKey = a.apiKey || null;
    state.auth.basic = a.basic || null;
  }
}

function setAuthTypeUI(type){
  $("#authType").value = type;
  ["bearer","oauth2","api-key","basic"].forEach(id=>{
    const el = document.getElementById(`auth-${id}`);
    if (el) el.style.display = "none";
  });
  if (type === "bearer") $("#auth-bearer").style.display = "block";
  if (type === "oauth2_client_credentials") $("#auth-oauth2").style.display = "block";
  if (type === "api_key") $("#auth-api-key").style.display = "block";
  if (type === "basic") $("#auth-basic").style.display = "block";
  $("#tokenStatus").textContent = state.auth.token ? `Token carregado (expira ${fmtExpiry(state.auth.tokenExpiresAt)})` : "Nenhum token gerado.";
}

function fmtExpiry(ts){
  if (!ts) return "—";
  const d = new Date(ts);
  return d.toLocaleString();
}

function normalizeUrl(raw){
  // Replace {{var}} from env
  return raw.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    const v = state.env?.[k];
    return (v !== undefined && v !== null && String(v).length) ? String(v) : `{{${k}}}`;
  });
}

function joinUrl(base, path){
  if (!base) return path;
  if (!path) return base;
  const b = base.endsWith("/") ? base.slice(0, -1) : base;
  const p = path.startsWith("/") ? path : `/${path}`;
  return b + p;
}

function methodBadgeClass(m){
  const mm = (m||"").toUpperCase();
  if (mm === "GET") return "get";
  if (mm === "POST") return "post";
  if (mm === "PATCH") return "patch";
  if (mm === "PUT") return "put";
  if (mm === "DELETE") return "delete";
  return "";
}

function flattenPostmanItems(items, trail = []){
  const out = [];
  for (const it of (items || [])){
    if (it.item && Array.isArray(it.item)){
      out.push(...flattenPostmanItems(it.item, [...trail, it.name].filter(Boolean)));
    } else if (it.request){
      const req = it.request;
      const method = (req.method || "GET").toUpperCase();
      const urlObj = req.url || {};
      const raw = typeof urlObj === "string" ? urlObj : (urlObj.raw || "");
      const headers = (req.header || []).map(h => ({ key: h.key, value: h.value, disabled: !!h.disabled }));
      const body = req.body?.raw ?? null;
      const bodyMode = req.body?.mode ?? null;
      const query = (urlObj.query || []).map(q => ({ key: q.key, value: q.value, disabled: !!q.disabled, description: q.description }));
      const pathVars = (urlObj.variable || []).map(v => ({ key: v.key, value: v.value, description: v.description }));
      out.push({
        id: crypto.randomUUID(),
        name: it.name || "(sem nome)",
        trail,
        method,
        rawUrl: raw,
        headers,
        body,
        bodyMode,
        query,
        pathVars
      });
    }
  }
  return out;
}

function renderMeta(){
  if (!state.collection) return;
  const info = state.collection.info || {};
  $("#collectionMeta").innerHTML = `
    <div><b>${escapeHtml(info.name || "Collection")}</b></div>
    <div class="small">schema: ${(info.schema || "").split("/").pop() || "-"}</div>
  `;
}

function renderTree(){
  const tree = $("#tree");
  tree.innerHTML = "";
  const q = ($("#search").value || "").toLowerCase().trim();

  const filtered = state.endpoints.filter(e => {
    const hay = `${e.trail.join(" / ")} ${e.name} ${e.method} ${e.rawUrl}`.toLowerCase();
    return !q || hay.includes(q);
  });

  for (const ep of filtered){
    const node = document.createElement("div");
    node.className = "node" + (state.selected?.id === ep.id ? " active" : "");
    node.dataset.id = ep.id;

    const badge = document.createElement("span");
    badge.className = `badge ${methodBadgeClass(ep.method)}`;
    badge.textContent = ep.method;

    const text = document.createElement("div");
    text.className = "nodetext";
    const title = document.createElement("div");
    title.textContent = ep.name;
    const path = document.createElement("div");
    path.className = "nodepath";
    path.textContent = shorten(normalizeUrl(ep.rawUrl), 64);

    text.appendChild(title);
    text.appendChild(path);

    node.appendChild(badge);
    node.appendChild(text);

    node.addEventListener("click", ()=> selectEndpoint(ep.id));
    tree.appendChild(node);
  }
}

function shorten(s, n){
  s = String(s || "");
  if (s.length <= n) return s;
  return s.slice(0, n-1) + "…";
}

function escapeHtml(s){
  return String(s || "")
    .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&#39;");
}

function selectEndpoint(id){
  const ep = state.endpoints.find(e => e.id === id);
  if (!ep) return;
  state.selected = ep;

  $$("#tree .node").forEach(n => n.classList.toggle("active", n.dataset.id === id));

  const crumbs = [...ep.trail, ep.name].join("  ›  ");
  $("#crumbs").textContent = crumbs;
  $("#methodPill").textContent = ep.method;
  $("#urlPreview").value = normalizeUrl(ep.rawUrl);

  // Initialize headers with collection headers + auth headers later
  state.headers = (ep.headers || []).filter(h => !h.disabled).map(h => ({ key: h.key, value: h.value }));

  // Build params form:
  buildParamsUI(ep);

  // Raw areas:
  $("#rawBody").value = ep.body ? String(ep.body) : "";
  $("#rawQuery").value = ep.query?.length ? JSON.stringify(Object.fromEntries(ep.query.filter(q=>!q.disabled).map(q=>[q.key, q.value])), null, 2) : "";

  renderHeadersUI();
  $("#respMeta").textContent = "—";
  $("#respBox").textContent = "{}";
}

function buildParamsUI(ep){
  const area = $("#paramsArea");
  area.innerHTML = "";

  // Path variables from :param and/or url.variable
  const pathParams = extractColonParams(ep.rawUrl);
  const urlVars = (ep.pathVars || []).map(v => v.key);
  const mergedPath = Array.from(new Set([...pathParams, ...urlVars])).filter(Boolean);

  // Query params
  const qParams = (ep.query || []).filter(q => !q.disabled);

  // Body: attempt to parse JSON template to a simple form
  const bodyTemplate = (ep.body && looksLikeJson(ep.body)) ? safeJsonParse(ep.body, null) : null;

  if (mergedPath.length){
    const h = document.createElement("div");
    h.className = "field full";
    h.innerHTML = `<label>Parâmetros do caminho</label><div class="hint">Eles substituem <code>:param</code> no URL.</div>`;
    area.appendChild(h);

    for (const k of mergedPath){
      area.appendChild(makeInputField(k, getParamValue(`path.${k}`) ?? "", `path.${k}`));
    }
  }

  if (qParams.length){
    const h = document.createElement("div");
    h.className = "field full";
    h.innerHTML = `<label>Query (parâmetros do URL)</label>`;
    area.appendChild(h);

    for (const qp of qParams){
      area.appendChild(makeInputField(qp.key, getParamValue(`query.${qp.key}`) ?? (qp.value ?? ""), `query.${qp.key}`, qp.description));
    }
  }

  if (bodyTemplate && typeof bodyTemplate === "object"){
    const h = document.createElement("div");
    h.className = "field full";
    h.innerHTML = `<label>Body (campos do pedido)</label><div class="hint">Edite visualmente. Se preferir, use a aba “Raw”.</div>`;
    area.appendChild(h);

    const fields = flattenJsonToFields(bodyTemplate);
    for (const f of fields){
      area.appendChild(makeAutoField(f));
    }
  } else if (ep.body){
    const h = document.createElement("div");
    h.className = "field full";
    h.innerHTML = `<label>Body</label><div class="hint">Este endpoint possui body mas não parece JSON. Use a aba “Raw”.</div>`;
    area.appendChild(h);
  } else {
    const h = document.createElement("div");
    h.className = "field full";
    h.innerHTML = `<div class="hint">Sem campos detectáveis (talvez seja só GET). Se precisar, use “Headers” ou “Raw”.</div>`;
    area.appendChild(h);
  }
}

function extractColonParams(rawUrl){
  const m = String(rawUrl || "").match(/\/:([A-Za-z0-9_]+)/g);
  if (!m) return [];
  return m.map(x=>x.replace("/:",""));
}

function looksLikeJson(s){
  const t = String(s || "").trim();
  return (t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"));
}

// Flatten JSON template (object/array) into simple fields for UI
function flattenJsonToFields(obj, prefix="body", out=[]){
  if (Array.isArray(obj)){
    // For arrays, we expose as JSON textarea for simplicity
    out.push({ path: prefix, type: "json", value: obj });
    return out;
  }
  if (obj && typeof obj === "object"){
    for (const [k,v] of Object.entries(obj)){
      const p = `${prefix}.${k}`;
      if (v === null){
        out.push({ path: p, type: "string", value: "" });
      } else if (Array.isArray(v)){
        out.push({ path: p, type: "json", value: v });
      } else if (typeof v === "object"){
        flattenJsonToFields(v, p, out);
      } else if (typeof v === "boolean"){
        out.push({ path: p, type: "boolean", value: v });
      } else if (typeof v === "number"){
        out.push({ path: p, type: "number", value: v });
      } else {
        out.push({ path: p, type: "string", value: String(v) });
      }
    }
  }
  return out;
}

function makeInputField(labelText, value, key, description){
  const wrap = document.createElement("div");
  wrap.className = "field";
  const lbl = document.createElement("label");
  lbl.textContent = labelText + (description ? ` — ${description}` : "");
  const inp = document.createElement("input");
  inp.value = value ?? "";
  inp.placeholder = "preencha aqui";
  inp.addEventListener("input", ()=> setParamValue(key, inp.value));
  wrap.appendChild(lbl);
  wrap.appendChild(inp);
  return wrap;
}

function makeAutoField(f){
  const wrap = document.createElement("div");
  wrap.className = "field";
  const friendly = f.path.replace(/^body\./,"");
  const lbl = document.createElement("label");
  lbl.textContent = friendly;

  if (f.type === "boolean"){
    const sel = document.createElement("select");
    sel.innerHTML = `<option value="true">SIM</option><option value="false">NÃO</option>`;
    const stored = getParamValue(f.path);
    const v = stored !== undefined ? String(stored) : String(f.value);
    sel.value = (v === "false") ? "false" : "true";
    sel.addEventListener("change", ()=> setParamValue(f.path, sel.value === "true"));
    wrap.appendChild(lbl);
    wrap.appendChild(sel);
    return wrap;
  }

  if (f.type === "number"){
    const inp = document.createElement("input");
    inp.type = "number";
    const stored = getParamValue(f.path);
    inp.value = stored !== undefined ? stored : (f.value ?? "");
    inp.addEventListener("input", ()=> {
      const n = inp.value === "" ? "" : Number(inp.value);
      setParamValue(f.path, n);
    });
    wrap.appendChild(lbl);
    wrap.appendChild(inp);
    return wrap;
  }

  if (f.type === "json"){
    const ta = document.createElement("textarea");
    ta.rows = 4;
    const stored = getParamValue(f.path);
    ta.value = stored !== undefined ? JSON.stringify(stored, null, 2) : JSON.stringify(f.value, null, 2);
    ta.addEventListener("input", ()=> {
      const v = safeJsonParse(ta.value, ta.value);
      setParamValue(f.path, v);
    });
    wrap.appendChild(lbl);
    wrap.appendChild(ta);
    return wrap;
  }

  // string
  const inp = document.createElement("input");
  const stored = getParamValue(f.path);
  inp.value = stored !== undefined ? stored : (f.value ?? "");
  inp.addEventListener("input", ()=> setParamValue(f.path, inp.value));
  wrap.appendChild(lbl);
  wrap.appendChild(inp);
  return wrap;
}

// Per-endpoint working params (kept in memory) + presets in localStorage
state._params = {};
function paramsKey(){
  return state.selected ? `ep:${state.selected.id}` : "ep:none";
}
function getParamValue(k){
  const pk = paramsKey();
  return state._params?.[pk]?.[k];
}
function setParamValue(k, v){
  const pk = paramsKey();
  state._params[pk] = state._params[pk] || {};
  state._params[pk][k] = v;
  // live update URL preview
  $("#urlPreview").value = buildFinalUrl(state.selected, false);
  // also refresh raw body if body is JSON and we are changing body.* fields
  if (k.startsWith("body.")) {
    const built = buildBodyFromFields(state.selected);
    if (built !== null) $("#rawBody").value = JSON.stringify(built, null, 2);
  }
}

// Build URL with env + path/query values
function buildFinalUrl(ep, includeQuery=true){
  if (!ep) return "";
  // Parse raw url from collection:
  let raw = normalizeUrl(ep.rawUrl || "");
  // If raw uses {{baseUrl}} but env.baseUrl is not set, try using Base URL input
  const baseUrlInput = ($("#baseUrl").value || "").trim();
  if (baseUrlInput){
    state.env.baseUrl = state.env.baseUrl || baseUrlInput;
    raw = normalizeUrl(ep.rawUrl || "");
  }

  // Replace :param in path
  const colonParams = extractColonParams(raw);
  for (const p of colonParams){
    const v = getParamValue(`path.${p}`);
    if (v !== undefined && v !== null && String(v).length){
      raw = raw.replace(`:${p}`, encodeURIComponent(String(v)));
    }
  }

  // Apply query
  if (!includeQuery) return raw;

  const q = {};
  // from collection query defaults
  for (const qp of (ep.query || [])){
    if (qp.disabled) continue;
    const vv = getParamValue(`query.${qp.key}`);
    const use = (vv !== undefined) ? vv : qp.value;
    if (use !== undefined && use !== null && String(use).length){
      q[qp.key] = use;
    }
  }
  // from rawQuery textarea (override/extra)
  const rq = safeJsonParse($("#rawQuery").value || "{}", {});
  if (rq && typeof rq === "object"){
    for (const [k,v] of Object.entries(rq)){
      if (v !== undefined && v !== null && String(v).length) q[k] = v;
    }
  }

  const url = new URL(raw, window.location.origin);
  // NOTE: URL() with raw absolute keeps it; with relative, attaches origin
  // We'll rebuild manually to avoid origin pollution if raw absolute:
  let final = raw;
  const hasQuery = final.includes("?");
  const parts = final.split("?");
  final = parts[0];

  const qs = new URLSearchParams();
  for (const [k,v] of Object.entries(q)){
    qs.set(k, String(v));
  }
  const queryStr = qs.toString();
  if (queryStr){
    final = final + "?" + queryStr;
  } else if (hasQuery){
    // keep clean
  }
  return final;
}

function buildBodyFromFields(ep){
  if (!ep?.body || !looksLikeJson(ep.body)) return null;
  const template = safeJsonParse(ep.body, null);
  if (!template || typeof template !== "object") return null;

  const pk = paramsKey();
  const p = state._params?.[pk] || {};
  // Only apply body.* keys
  const bodyEntries = Object.entries(p).filter(([k,_])=>k.startsWith("body."));
  if (!bodyEntries.length) return template;

  const clone = structuredClone(template);

  for (const [path, val] of bodyEntries){
    setDeep(clone, path.replace(/^body\./,""), val);
  }
  return clone;
}

function setDeep(obj, dotted, val){
  const keys = dotted.split(".");
  let cur = obj;
  for (let i=0; i<keys.length; i++){
    const k = keys[i];
    if (i === keys.length - 1){
      cur[k] = val;
      return;
    }
    if (cur[k] === null || typeof cur[k] !== "object" || Array.isArray(cur[k])){
      cur[k] = {};
    }
    cur = cur[k];
  }
}

function renderHeadersUI(){
  const area = $("#headersArea");
  area.innerHTML = "";

  // Merge: endpoint headers + auth header(s) (auth added later on send)
  for (let i=0; i<state.headers.length; i++){
    const row = document.createElement("div");
    row.className = "kvrow";
    const k = document.createElement("input");
    k.value = state.headers[i].key || "";
    const v = document.createElement("input");
    v.value = state.headers[i].value || "";
    const del = document.createElement("button");
    del.className = "btn ghost";
    del.textContent = "✕";
    del.addEventListener("click", ()=>{
      state.headers.splice(i,1);
      renderHeadersUI();
    });

    k.addEventListener("input", ()=> state.headers[i].key = k.value);
    v.addEventListener("input", ()=> state.headers[i].value = v.value);

    row.appendChild(k); row.appendChild(v); row.appendChild(del);
    area.appendChild(row);
  }

  if (!state.headers.length){
    const empty = document.createElement("div");
    empty.className = "hint";
    empty.textContent = "Nenhum header configurado para este endpoint.";
    area.appendChild(empty);
  }
}

async function ensureTokenIfNeeded(){
  if (state.auth.type === "oauth2_client_credentials"){
    if (state.auth.token && state.auth.tokenExpiresAt && nowMs() < state.auth.tokenExpiresAt - 10_000){
      return state.auth.token;
    }
    // generate token using current UI values
    return await generateOAuth2Token();
  }
  if (state.auth.type === "bearer"){
    return state.auth.token;
  }
  return null;
}

function buildAuthHeaders(){
  const h = {};
  if (state.auth.type === "bearer" || state.auth.type === "oauth2_client_credentials"){
    if (state.auth.token){
      h["Authorization"] = `Bearer ${state.auth.token}`;
    }
  }
  if (state.auth.type === "api_key" && state.auth.apiKey){
    h[state.auth.apiKey.header] = state.auth.apiKey.value;
  }
  if (state.auth.type === "basic" && state.auth.basic){
    const token = btoa(`${state.auth.basic.user}:${state.auth.basic.pass}`);
    h["Authorization"] = `Basic ${token}`;
  }
  return h;
}

async function sendRequest(){
  const ep = state.selected;
  if (!ep) return toast("Selecione um endpoint primeiro.");

  // update url preview with current values
  const url = buildFinalUrl(ep, true);
  $("#urlPreview").value = url;

  // Token if needed
  try{
    await ensureTokenIfNeeded();
  }catch(err){
    console.error(err);
    return toast(`Falha ao gerar token: ${err?.message || err}`);
  }

  const headerObj = {};
  // from UI headers
  for (const hh of (state.headers || [])){
    if (!hh.key) continue;
    headerObj[hh.key] = hh.value ?? "";
  }
  // auth headers (override)
  Object.assign(headerObj, buildAuthHeaders());

  // Body: from fields if possible, else from raw textarea
  let body = null;
  if (["POST","PUT","PATCH","DELETE"].includes(ep.method)){
    const built = buildBodyFromFields(ep);
    if (built !== null){
      body = JSON.stringify(built);
      headerObj["Content-Type"] = headerObj["Content-Type"] || "application/json";
    } else {
      const raw = ($("#rawBody").value || "").trim();
      if (raw.length){
        body = raw;
        // set content-type if looks like json
        if (!headerObj["Content-Type"] && looksLikeJson(raw)) headerObj["Content-Type"] = "application/json";
      }
    }
  }

  const t0 = performance.now();
  $("#respMeta").textContent = "Enviando…";
  $("#respBox").textContent = "";

  try{
    const res = await fetch(url, {
      method: ep.method,
      headers: headerObj,
      body
    });

    const t1 = performance.now();
    const ms = Math.round(t1 - t0);

    const contentType = res.headers.get("content-type") || "";
    const text = await res.text();
    let pretty = text;

    if (contentType.includes("application/json")){
      const js = safeJsonParse(text, null);
      if (js !== null) pretty = JSON.stringify(js, null, 2);
    }

    $("#respMeta").innerHTML = `Status: <b>${res.status}</b> • Tempo: <b>${ms}ms</b> • Tipo: <span class="small">${escapeHtml(contentType || "-")}</span>`;
    $("#respBox").textContent = pretty || "";
    if (!res.ok) toast(`Resposta ${res.status} (veja detalhes)`);
  }catch(err){
    console.error(err);
    $("#respMeta").innerHTML = `<span style="color:rgba(239,68,68,.95)">Erro</span>`;
    $("#respBox").textContent = String(err?.stack || err);
    toast("Erro ao chamar API. Pode ser CORS ou URL inválida.");
  }
}

async function generateOAuth2Token(){
  const tokenUrl = ($("#tokenUrl").value || "").trim();
  const clientId = ($("#clientId").value || "").trim();
  const clientSecret = ($("#clientSecret").value || "").trim();
  const scope = ($("#scope").value || "").trim();
  const clientAuth = $("#clientAuth").value;

  if (!tokenUrl || !clientId || !clientSecret){
    throw new Error("Preencha Token URL, Client ID e Client Secret.");
  }

  const body = new URLSearchParams();
  body.set("grant_type", "client_credentials");
  if (scope) body.set("scope", scope);

  const headers = { "Content-Type": "application/x-www-form-urlencoded" };

  if (clientAuth === "basic"){
    headers["Authorization"] = "Basic " + btoa(`${clientId}:${clientSecret}`);
  } else {
    body.set("client_id", clientId);
    body.set("client_secret", clientSecret);
  }

  $("#tokenStatus").textContent = "Gerando token…";

  const res = await fetch(tokenUrl, { method: "POST", headers, body });
  const text = await res.text();
  const data = safeJsonParse(text, null);
  if (!res.ok){
    const msg = data?.error_description || data?.error || text || `HTTP ${res.status}`;
    $("#tokenStatus").textContent = `Falha ao gerar token: ${msg}`;
    throw new Error(msg);
  }
  if (!data?.access_token){
    $("#tokenStatus").textContent = "Token gerado, mas resposta sem access_token.";
    throw new Error("Resposta sem access_token.");
  }

  state.auth.token = data.access_token;
  const expiresIn = Number(data.expires_in || 3600);
  state.auth.tokenExpiresAt = nowMs() + expiresIn * 1000;
  $("#tokenStatus").textContent = `Token gerado ✅ (expira ${fmtExpiry(state.auth.tokenExpiresAt)})`;
  saveLocal();
  toast("Token gerado e aplicado.");
  return state.auth.token;
}

function presetKey(){
  if (!state.collection || !state.selected) return null;
  return `api_studio_preset:${state.collection.info?._postman_id || state.collection.info?.name || "collection"}:${state.selected.id}`;
}

function savePreset(){
  const k = presetKey();
  if (!k) return toast("Selecione um endpoint.");
  const pk = paramsKey();
  const data = state._params?.[pk] || {};
  localStorage.setItem(k, JSON.stringify(data));
  toast("Predefinição salva ✅");
}

function loadPreset(){
  const k = presetKey();
  if (!k) return toast("Selecione um endpoint.");
  const pk = paramsKey();
  const data = safeJsonParse(localStorage.getItem(k) || "{}", {});
  state._params[pk] = data || {};
  // rebuild UI
  buildParamsUI(state.selected);
  $("#urlPreview").value = buildFinalUrl(state.selected, true);
  const built = buildBodyFromFields(state.selected);
  if (built !== null) $("#rawBody").value = JSON.stringify(built, null, 2);
  toast("Predefinição carregada ✅");
}

function clearCurrent(){
  if (!state.selected) return;
  const pk = paramsKey();
  state._params[pk] = {};
  buildParamsUI(state.selected);
  $("#rawBody").value = state.selected.body ? String(state.selected.body) : "";
  $("#rawQuery").value = state.selected.query?.length ? JSON.stringify(Object.fromEntries(state.selected.query.filter(q=>!q.disabled).map(q=>[q.key, q.value])), null, 2) : "";
  toast("Limpo.");
}

function initTabs(){
  $$(".tab").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      $$(".tab").forEach(b=>b.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.dataset.tab;
      $$(".tabpane").forEach(p=>p.classList.remove("active"));
      $("#tab-" + tab).classList.add("active");
    });
  });

  $$(".subtab").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      $$(".subtab").forEach(b=>b.classList.remove("active"));
      btn.classList.add("active");
      const st = btn.dataset.subtab;
      $$(".subpane").forEach(p=>p.classList.remove("active"));
      $("#sub-" + st).classList.add("active");
    });
  });
}

function wireAuthButtons(){
  $("#authType").addEventListener("change", ()=>{
    const t = $("#authType").value;
    state.auth.type = t;
    setAuthTypeUI(t);
    saveLocal();
  });

  $("#useBearer").addEventListener("click", ()=>{
    const t = ($("#bearerToken").value || "").trim();
    if (!t) return toast("Cole o token.");
    state.auth.type = "bearer";
    state.auth.token = t;
    state.auth.tokenExpiresAt = 0;
    setAuthTypeUI("bearer");
    saveLocal();
    toast("Token aplicado.");
  });

  $("#getToken").addEventListener("click", async ()=>{
    state.auth.type = "oauth2_client_credentials";
    setAuthTypeUI("oauth2_client_credentials");
    try { await generateOAuth2Token(); } catch(e){ /* toast already */ }
  });

  $("#useApiKey").addEventListener("click", ()=>{
    const h = ($("#apiKeyHeader").value || "").trim() || "x-api-key";
    const v = ($("#apiKeyValue").value || "").trim();
    if (!v) return toast("Informe o valor da API Key.");
    state.auth.type = "api_key";
    state.auth.apiKey = { header: h, value: v };
    setAuthTypeUI("api_key");
    saveLocal();
    toast("API Key aplicada.");
  });

  $("#useBasic").addEventListener("click", ()=>{
    const u = ($("#basicUser").value || "").trim();
    const p = ($("#basicPass").value || "").trim();
    if (!u || !p) return toast("Informe usuário e senha.");
    state.auth.type = "basic";
    state.auth.basic = { user: u, pass: p };
    setAuthTypeUI("basic");
    saveLocal();
    toast("Basic Auth aplicado.");
  });
}

function wireEnv(){
  $("#saveEnv").addEventListener("click", ()=>{
    const base = ($("#baseUrl").value || "").trim();
    if (base) state.env.baseUrl = base;
    const extra = safeJsonParse($("#envVars").value || "{}", {});
    if (extra && typeof extra === "object"){
      state.env = { ...state.env, ...extra };
    }
    saveLocal();
    $("#envSaved").style.display = "block";
    setTimeout(()=> $("#envSaved").style.display="none", 1500);
    toast("Endereço salvo.");
    // rerender url preview
    if (state.selected) $("#urlPreview").value = buildFinalUrl(state.selected, true);
    renderTree();
  });
}

function wireCollectionImport(){
  $("#fileInput").addEventListener("change", async (ev)=>{
    const f = ev.target.files?.[0];
    if (!f) return;
    const text = await f.text();
    const data = safeJsonParse(text, null);
    if (!data?.item){
      return toast("Arquivo inválido. Precisa ser Collection do Postman (JSON).");
    }
    state.collection = data;
    state.endpoints = flattenPostmanItems(data.item || []);
    renderMeta();
    renderTree();
    toast(`Importado: ${data?.info?.name || f.name}`);
  });
}

function wireHeaders(){
  $("#addHeader").addEventListener("click", ()=>{
    state.headers.push({ key:"", value:"" });
    renderHeadersUI();
  });
}

function wireTopActions(){
  $("#send").addEventListener("click", sendRequest);
  $("#savePreset").addEventListener("click", savePreset);
  $("#loadPreset").addEventListener("click", loadPreset);
  $("#clearAll").addEventListener("click", clearCurrent);
  $("#search").addEventListener("input", renderTree);
}

function applyLoadedSettings(){
  // env
  $("#baseUrl").value = state.env.baseUrl || "";
  const envCopy = { ...state.env };
  delete envCopy.baseUrl;
  $("#envVars").value = Object.keys(envCopy).length ? JSON.stringify(envCopy, null, 2) : "";

  // auth
  setAuthTypeUI(state.auth.type || "none");
  if (state.auth.type === "bearer" && state.auth.token) $("#bearerToken").value = state.auth.token;
  if (state.auth.type === "api_key" && state.auth.apiKey){
    $("#apiKeyHeader").value = state.auth.apiKey.header || "x-api-key";
    $("#apiKeyValue").value = state.auth.apiKey.value || "";
  }
  if (state.auth.type === "basic" && state.auth.basic){
    $("#basicUser").value = state.auth.basic.user || "";
    $("#basicPass").value = state.auth.basic.pass || "";
  }
}

(function main(){
  loadLocal();
  initTabs();
  wireAuthButtons();
  wireEnv();
  wireCollectionImport();
  wireHeaders();
  wireTopActions();
  applyLoadedSettings();
  renderTree();
  renderMeta();
})();

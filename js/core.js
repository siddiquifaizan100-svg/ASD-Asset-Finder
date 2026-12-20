let qrRole = null,
  qrPage = 0,
  qrRows = [],
  qrPreviewIds = [],
  qrPrintedIds = [],
  qrBusy = false,
  qrLoadVersion = 0;
const qel = (id) => document.getElementById(id);
function qrSetAccess() {
  qel("masterButton").disabled = qrRole !== "admin";
  qel("arButton").disabled = !canReadRegister();
  for (const id of ["surveyButton", "scanButton", "mineButton", "fixButton"])
    qel(id).disabled = !["admin", "supervisor", "technician"].includes(qrRole);
  const ok = ["admin", "supervisor"].includes(qrRole);
  qel("reviewButton").disabled = !ok;
  qel("progressButton").disabled = !ok;
  qel("locationButton").disabled = ![
    "admin",
    "supervisor",
    "technician",
  ].includes(qrRole);
  qel("qrModuleButton").disabled = !ok;
  qel("qrModuleStatus").textContent = ok ? "Available" : "Restricted access";
}
function qrMsg(t) {
  qel("qrMessage").textContent = t;
}
function qrResetPreview() {
  qrPreviewIds = [];
  qrPrintedIds = [];
  qel("qrPreview").replaceChildren();
  qel("qrPrint").disabled = true;
  qel("qrConfirm").disabled = true;
}
async function qrApi(path, options = {}) {
  const r = await authorizedFetch(SUPABASE_URL + "/rest/v1/" + path, options);
  if (!r.ok) {
    let e = await r.json().catch(() => ({}));
    const failure = Error(e.message || "Request failed");
    failure.rejected = r.status >= 400 && r.status < 500 && r.status !== 408;
    throw failure;
  }
  return r;
}
function rvText(root, label, value) {
  const p = document.createElement("p");
  p.textContent = label + ": " + (value ?? "—");
  root.append(p);
}
function rvButton(root, label, fn) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.onclick = fn;
  root.append(b);
  return b;
}
function field(root, label, type = "text") {
  const l = document.createElement("label");
  l.textContent = label;
  const e = document.createElement(type === "select" ? "select" : "input");
  if (type !== "select") e.type = type;
  l.append(e);
  root.append(l);
  return e;
}
function opts(el, rows, label, value) {
  el.replaceChildren(new Option("Select", ""));
  for (const r of rows) el.add(new Option(label(r), value(r)));
}
const canSurvey = () => ["admin", "supervisor", "technician"].includes(qrRole);
// The original register is readable by all four active roles. Helpdesk cannot write surveys.
const canReadRegister = () => canSurvey() || qrRole === "helpdesk";
const labelOf = (c) =>
  c
    ? [c.asset_code, c.category_name, c.asset_name].filter(Boolean).join(" · ")
    : "Unknown category";
const textNode = (parent, tag, value) => {
  const e = document.createElement(tag);
  e.textContent = value;
  parent.append(e);
  return e;
};
const getRows = async (path) => (await qrApi(path)).json();
let identity;
async function userId() {
  const session = sessionVersion;
  if (!identity) {
    const r = await authorizedFetch(SUPABASE_URL + "/auth/v1/user");
    if (!r.ok) throw Error("Sign in again to verify your account.");
    const u = await r.json();
    if (session !== sessionVersion || !u.id) throw Error("Session changed");
    identity = u.id;
  }
  return identity;
}
function resetWorkspace() {
  for (const id of [
    "password",
    "newPassword",
    "confirmPassword",
    "email",
    "svUid",
    "arUid",
    "roomSearch",
  ])
    qel(id).value = "";
  for (const id of [
    "svLocation",
    "svFloor",
    "svSystem",
    "arBuilding",
    "arCategory",
    "arFloor",
    "arLocation",
    "arSystem",
    "qrBuilding",
    "qrCategory",
  ])
    qel(id).replaceChildren();
  identity = null;
  latestBatch = [];
  qrLoadVersion++;
  qrRows = [];
  qrBusy = false;
  for (const control of qel("qrSection").querySelectorAll(
    "button,input,select",
  ))
    control.disabled = false;
  qrResetPreview();
  svBusy = false;
  for (const id of [
    "qrRows",
    "reviewRows",
    "reviewTools",
    "results",
    "svDetails",
    "arRows",
  ])
    qel(id).replaceChildren();
  for (const id of [
    "qrCounts",
    "qrPageLabel",
    "qrMessage",
    "loggedUser",
    "message",
    "arMessage",
    "reviewMessage",
  ])
    qel(id).textContent = "";
  qel("qrBatch").hidden = true;
  qel("editor").close();
  qel("editorFields").replaceChildren();
  qel("room").value = "";
  qel("category").replaceChildren();
  arLocations = [];
  arCategories = [];
  arBuildings = [];
  systems = [];
  svClose();
}
async function qrRpc(name, body = {}) {
  const res = await qrApi("rpc/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let data;
  try {
    data = await res.json();
  } catch {
    throw Error("No confirmation received. Refresh before retrying.");
  }
  if (data == null || data === false || data === "")
    throw Error("Missing confirmation. Check status before retrying.");
  return data;
}
// The same dialog is used for location creation, reviews and master edits.
function edit(title, build, save) {
  const dlg = qel("editor"),
    root = qel("editorFields"),
    err = qel("editorError"),
    ok = qel("editorSave");
  root.replaceChildren();
  err.textContent = "";
  qel("editorHeading").textContent = title;
  ok.disabled = false;
  build(root);
  dlg.oncancel = (e) => {
    if (ok.disabled) e.preventDefault();
  };
  const version = sessionVersion;
  qel("editorForm").onsubmit = async (e) => {
    e.preventDefault();
    if (ok.disabled || sessionVersion !== version) return;
    ok.disabled = true;
    err.textContent = "Saving…";
    try {
      const after = await save();
      if (version !== sessionVersion) return;
      dlg.close();
      if (after) await after();
    } catch (e) {
      if (version === sessionVersion) err.textContent = e.message;
    } finally {
      ok.disabled = false;
    }
  };
  dlg.showModal();
}
function required(input) {
  if (!input.value.trim()) {
    input.focus();
    throw Error("Complete all required fields.");
  }
  return input.value.trim();
}
function locationEditor(building, floor, after) {
  let b, f, ref, name;
  edit(
    "Add a pending location",
    (root) => {
      b = field(root, "Building code");
      f = field(root, "Floor code");
      b.value = building;
      f.value = floor;
      b.readOnly = !!building;
      f.readOnly = !!floor;
      ref = field(root, "Room reference");
      name = field(root, "Location name");
    },
    async () => {
      const id = await qrRpc("hsms_add_location", {
        p_building_code: required(b),
        p_floor_code: required(f),
        p_location_reference: required(ref),
        p_location_name: required(name),
      });
      return () => after(id);
    },
  );
}

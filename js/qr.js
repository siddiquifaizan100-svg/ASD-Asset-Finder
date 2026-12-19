async function openQRModule() {
  if (!["admin", "supervisor"].includes(qrRole)) return;
  qel("dashboardSection").hidden = true;
  qel("finderSection").hidden = true;
  qel("qrSection").hidden = false;
  qrResetPreview();
  qel("resumeQr").hidden = !sessionStorage.getItem("qr-request");
  qel("qrBatch").hidden = !latestBatch.length;
  qrMsg("Loading master data…");
  try {
    const [b, c] = await Promise.all([
      arAll(
        "hsms_buildings?select=id,building_code&is_active=eq.true&order=building_code",
      ),
      arAll(
        "hsms_asset_categories?select=id,asset_code,asset_name,category_name&is_active=eq.true&order=asset_code",
      ),
    ]);
    for (const [id, rows, code] of [
      ["qrBuilding", b, "building_code"],
      ["qrCategory", c, "asset_code"],
    ]) {
      qel(id).replaceChildren();
      for (const row of rows) {
        const o = new Option(
          code === "asset_code" ? labelOf(row) : row[code],
          row.id,
        );
        o.dataset.code = row[code];
        qel(id).add(o);
      }
    }
    await qrLoad(0);
  } catch (e) {
    qrMsg(e.message);
  }
}
function qrScope() {
  const b = qel("qrBuilding").value,
    c = qel("qrCategory").value;
  if (!b || !c) throw Error("Select building and asset category");
  return (
    "building_id=eq." +
    encodeURIComponent(b) +
    "&asset_category_id=eq." +
    encodeURIComponent(c)
  );
}
async function qrCount(scope, extra = "") {
  const r = await qrApi("hsms_asset_tags?select=id&" + scope + extra, {
    method: "HEAD",
    headers: { Prefer: "count=exact" },
  });
  return r.headers.get("content-range")?.split("/").pop() || "Unknown";
}
async function qrLoad(page = 0, batch = false) {
  const version = ++qrLoadVersion;
  qrResetPreview();
  qel("qrRows").replaceChildren();
  qel("qrPageLabel").textContent = "Loading…";
  qel("qrSelectAll").checked = false;
  qrRows = [];
  try {
    const scope = qrScope(),
      status = qel("qrFilter").value;
    const [r, total, registered] = await Promise.all([
      qrApi(
        "hsms_asset_tags?select=asset_uid,tag_status,print_count&" +
          scope +
          (status ? "&tag_status=eq." + status : "") +
          "&order=serial_number.asc&limit=100&offset=" +
          page * 100,
        { headers: { Prefer: "count=exact" } },
      ),
      qrCount(scope),
      qrCount(scope, "&tag_status=in.(registered,verified)"),
    ]);
    const rows = batch ? await batchRows(scope, page) : await r.json();
    if (version !== qrLoadVersion) return;
    qrRows = rows;
    batchShown = batch;
    qrPage = page;
    const filtered = r.headers.get("content-range")?.split("/").pop() || "?";
    qel("qrCounts").textContent =
      "Allocated IDs: " +
      total +
      " | Registered/verified tags: " +
      registered +
      " (selected building and category)";
    qel("qrPageLabel").textContent =
      "Page " +
      (page + 1) +
      " • " +
      rows.length +
      " rows • " +
      filtered +
      " matching";
    for (const row of rows) {
      const tr = document.createElement("tr"),
        td = document.createElement("td"),
        cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = row.asset_uid;
      cb.disabled = ![
        "generated",
        "printed",
        "registered",
        "verified",
      ].includes(row.tag_status);
      cb.setAttribute("aria-label", row.asset_uid);
      cb.onchange = qrResetPreview;
      td.append(cb);
      tr.append(td);
      for (const v of [row.asset_uid, row.tag_status, row.print_count]) {
        const cell = document.createElement("td");
        cell.textContent = v;
        tr.append(cell);
      }
      qel("qrRows").append(tr);
    }
    if (batch)
      qel("qrPageLabel").textContent =
        "Batch page " +
        (page + 1) +
        " · " +
        rows.length +
        " of " +
        latestBatch.length +
        " labels";
    qel("qrPrev").disabled = !page;
    qel("qrNext").disabled =
      rows.length < 100 ||
      (page + 1) * 100 >= Number(batch ? latestBatch.length : filtered);
    qrMsg("Ready");
  } catch (e) {
    if (version === qrLoadVersion) qrMsg(e.message);
  }
}
function qrSelectPage(checked) {
  qrResetPreview();
  qel("qrRows")
    .querySelectorAll("input:not(:disabled)")
    .forEach((c) => (c.checked = checked));
}
function qrPreviewSelected() {
  qrResetPreview();
  if (typeof QRCode === "undefined") {
    qrMsg("QR library unavailable. Reload with internet connection.");
    return;
  }
  const ids = Array.from(
    qel("qrRows").querySelectorAll("input:checked:not(:disabled)"),
    (c) => c.value,
  );
  if (ids.length > 100) {
    qrMsg("Select up to 100 labels per print run.");
    return;
  }
  if (!ids.length) {
    qrMsg("Select stickers first");
    return;
  }
  try {
    for (const id of ids) {
      const label = document.createElement("div");
      label.className = "qr-label";
      const h = document.createElement("strong");
      h.textContent = "ASD HARD SERVICES";
      const code = document.createElement("div");
      const text = document.createElement("strong");
      text.textContent = id;
      label.append(h, code, text);
      qel("qrPreview").append(label);
      new QRCode(code, {
        text: id,
        width: 220,
        height: 220,
        correctLevel: QRCode.CorrectLevel.M,
      });
    }
    qrPreviewIds = ids;
    qel("qrPrint").disabled = false;
    qrMsg(ids.length + " stickers ready");
  } catch (e) {
    qrResetPreview();
    qrMsg(e.message);
  }
}
for (const id of ["qrBuilding", "qrCategory", "qrFilter"])
  qel(id).addEventListener("change", () => qrLoad(0));
let latestBatch = [],
  batchShown = false,
  batchScope = {};
async function batchRows(scope, page) {
  const chunks = [];
  const upper = Math.min(latestBatch.length, (page + 1) * 100);
  for (let i = page * 100; i < upper; i += 30) {
    const uids = latestBatch
      .slice(i, Math.min(i + 30, upper))
      .map(encodeURIComponent)
      .join(",");
    chunks.push(
      await getRows(
        "hsms_asset_tags?select=asset_uid,tag_status,print_count&" +
          scope +
          "&asset_uid=in.(" +
          uids +
          ")&order=serial_number",
      ),
    );
  }
  return chunks.flat();
}
function showBatch() {
  if (!latestBatch.length) return;
  qel("qrBuilding").value = batchScope.building;
  qel("qrCategory").value = batchScope.category;
  qel("qrFilter").value = "";
  return qrLoad(0, true);
}
async function qrOperation(task) {
  if (!reviewAdmin() || qrBusy) return;
  const v = sessionVersion;
  qrBusy = true;
  const controls = [
    ...qel("qrSection").querySelectorAll("input,button,select"),
  ];
  const nav = [qel("qrNext"), qel("qrPrev")];
  const oldNav = nav.map((el) => el.disabled);
  const version = qrLoadVersion;
  nav.forEach((el) => (el.disabled = true));
  const active = controls.filter(
    (e) => !e.disabled && !["qrPrev", "qrNext"].includes(e.id),
  );
  for (const el of active) el.disabled = true;
  try {
    await task(v);
  } catch (e) {
    if (v === sessionVersion)
      qrMsg(e.message + " • Check the list before retrying.");
  } finally {
    if (v === sessionVersion) {
      qrBusy = false;
      if (version === qrLoadVersion)
        nav.forEach((el, i) => (el.disabled = oldNav[i]));
      for (const el of active)
        if (!["qrPrint", "qrConfirm"].includes(el.id)) el.disabled = false;
      qel("qrPrint").disabled = !qrPreviewIds.length;
      qel("qrConfirm").disabled = !qrPrintedIds.length;
    }
  }
}
async function qrGenerate() {
  const n = Number(qel("qrQuantity").value),
    b = qel("qrBuilding").selectedOptions[0],
    c = qel("qrCategory").selectedOptions[0];
  if (!b || !c || !Number.isInteger(n) || n < 1 || n > 500) {
    qrMsg("Select building, category and quantity 1–500");
    return;
  }
  if (
    !confirm(
      "Allocate " +
        n +
        " permanent IDs for " +
        b.dataset.code +
        " / " +
        c.dataset.code +
        "?",
    )
  )
    return;
  return qrOperation(async (v) => {
    qrMsg("Allocating permanent positions…");
    const rows = await qrWrite("generate", {
      p_building_code: b.dataset.code,
      p_asset_code: c.dataset.code,
      p_quantity: n,
    });
    if (v !== sessionVersion) return;
    if (
      !Array.isArray(rows) ||
      rows.length !== n ||
      rows.some((x) => !x.generated_asset_uid)
    )
      throw Error("Allocation outcome uncertain");
    latestBatch = rows.map((x) => x.generated_asset_uid);
    batchScope = { building: b.value, category: c.value };
    qel("qrBatch").hidden = false;
    await showBatch();
    if (qrRows.length === Math.min(n, 100))
      qrMsg(n + " allocated: " + latestBatch[0] + " to " + latestBatch.at(-1));
  });
}
async function qrPrintSelected() {
  if (!qrPreviewIds.length || qrBusy) return;
  const ids = [...qrPreviewIds];
  await qrOperation(async (v) => {
    const area = document.createElement("div");
    area.id = "qrPrintArea";
    for (const label of qel("qrPreview").children) {
      const copy = label.cloneNode(true),
        source = label.querySelector("canvas");
      if (source) {
        const img = new Image();
        img.src = source.toDataURL();
        copy.querySelector("canvas").parentNode.replaceChildren(img);
      }
      area.append(copy);
    }
    await Promise.all([...area.querySelectorAll("img")].map((i) => i.decode()));
    if (v !== sessionVersion || !qrPreviewIds.length) return;
    document.body.append(area);
    document.body.classList.add("qr-printing");
    try {
      window.print();
      qrPrintedIds = ids;
      qrMsg(
        "Confirm only after checking all " + ids.length + " physical labels.",
      );
    } finally {
      document.body.classList.remove("qr-printing");
      area.remove();
    }
  });
}
async function qrConfirmPrinted() {
  if (
    !qrPrintedIds.length ||
    !confirm(
      "Confirm " +
        qrPrintedIds.length +
        " successful prints, including reprints?",
    )
  )
    return;
  return qrOperation(async (v) => {
    const ids = [...qrPrintedIds],
      wasBatch = batchShown;
    if (sessionStorage.getItem("qr-request"))
      throw Error("Resolve the previous QR request first.");
    qrResetPreview();
    let result;
    try {
      const rows = await qrWrite("print", { p_asset_uids: ids });
      const actual = new Set(rows.map((x) => x.asset_uid));
      const missing = ids.filter((id) => !actual.has(id));
      result = missing.length
        ? "Unconfirmed: " + missing.join(", ")
        : "Confirmed " + ids.length + " labels.";
    } catch {
      result =
        "Print status uncertain. Check print counts before another confirmation.";
    }
    if (v !== sessionVersion) return;
    await qrLoad(qrPage, wasBatch);
    qrMsg(result);
  });
}
// Hold only the request key in browser memory/storage. The server
// holds the receipt. A status check never allocates or confirms a second time.
async function qrWrite(operation, payload) {
  if (sessionStorage.getItem("qr-request"))
    throw Error("Resolve the previous QR request first.");
  const key = crypto.randomUUID();
  sessionStorage.setItem("qr-request", key);
  qel("resumeQr").hidden = false;
  let data;
  try {
    data = await qrRpc("hsms_qr_request", {
      p_request: key,
      p_operation: operation,
      p_payload: payload,
    });
  } catch (e) {
    if (e.rejected) {
      sessionStorage.removeItem("qr-request");
      qel("resumeQr").hidden = true;
    }
    throw e;
  }
  if (!Array.isArray(data)) throw Error("Unknown result");
  if (sessionStorage.getItem("qr-request") === key) {
    sessionStorage.removeItem("qr-request");
    qel("resumeQr").hidden = true;
  }
  return data;
}
function resumeQr() {
  return qrOperation(async (v) => {
    const key = sessionStorage.getItem("qr-request");
    if (!key) return;
    const receipt = await qrRpc("hsms_qr_receipt", { p_request: key });
    if (v !== sessionVersion) return;
    if (receipt.operation === "generate") {
      latestBatch = receipt.result.map((t) => t.generated_asset_uid);
      const idFor = (select, code) =>
        Array.from(qel(select).options).find((o) => o.dataset.code === code)
          ?.value;
      batchScope = {
        building: idFor("qrBuilding", receipt.payload.p_building_code),
        category: idFor("qrCategory", receipt.payload.p_asset_code),
      };
      qel("qrBatch").hidden = false;
      await showBatch();
      qrMsg(
        "Recovered " +
          latestBatch.length +
          " allocated IDs. Do not generate again.",
      );
    } else if (receipt.operation === "print") {
      await qrLoad(0);
      qrMsg("Recovered confirmation for " + receipt.result.length + " labels.");
    } else if (receipt.operation === "absent") {
      await qrLoad(0);
      qrMsg(
        "No committed receipt for this account. Check counts before retrying.",
      );
    } else throw Error("Unable to verify QR request");
    sessionStorage.removeItem("qr-request");
    qel("resumeQr").hidden = true;
  });
}

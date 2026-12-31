let svTag = null,
  svLocations = [],
  svScanner = null,
  svVersion = 0,
  svBusy = false,
  svExisting = null;
const svMsg = (t) => (qel("svMessage").textContent = t);
let cameraResize;
function stopCameraResize() {
  cameraResize?.disconnect();
  cameraResize = null;
}
async function svStop() {
  stopCameraResize();
  qel("stopCamera").hidden = true;
  const scanner = svScanner;
  svScanner = null;
  if (scanner) {
    try {
      await scanner.stop();
    } catch (e) {}
    try {
      scanner.clear();
    } catch (e) {}
  }
}
function svShowDetails(data) {
  const root = qel("svDetails");
  root.replaceChildren();
  for (const [k, v] of Object.entries(data)) {
    const p = document.createElement("p");
    p.textContent = k + ": " + (v ?? "—");
    root.append(p);
  }
}
async function svUpload(file, version) {
  const user = await authorizedFetch(SUPABASE_URL + "/auth/v1/user");
  if (!user.ok) throw Error("Cannot verify photo owner");
  const u = await user.json();
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.72),
  );
  if (!blob || blob.size > 2097152) throw Error("Photo compression failed");
  if (version !== svVersion) throw Error("Survey changed");
  const path = u.id + "/" + crypto.randomUUID() + ".jpg";
  const r = await authorizedFetch(
    SUPABASE_URL + "/storage/v1/object/hsms-asset-photos/" + path,
    { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: blob },
  );
  if (!r.ok) throw Error("Photo upload failed");
  return path;
}
let dirty = false,
  upload = null,
  pendingSave = null,
  previewUrl,
  cameraTask = null,
  roomVersion = 0;
const saveMsg = (t) => (qel("saveState").textContent = t);
function canLeave() {
  if (svBusy) {
    saveMsg("Please wait for the current operation.");
    return false;
  }
  return !dirty || confirm("Leave this survey? Unsaved edits will be lost.");
}
function clearPhoto() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  upload = null;
  qel("photoPreview").removeAttribute("src");
  qel("photoPreview").hidden = true;
}
function resetSurvey() {
  svVersion++;
  roomVersion++;
  svTag = svExisting = pendingSave = null;
  svLocations = [];
  dirty = false;
  clearPhoto();
  qel("svPosition").setCustomValidity("");
  qel("svForm").reset();
  filterRooms();
  qel("svForm").hidden = true;
  qel("svDetails").replaceChildren();
  qel("equipmentTag")?.replaceChildren();
  qel("specRows").replaceChildren();
  qel("nextScan").hidden = true;
  qel("reconcile").hidden = true;
  saveMsg("");
  for (const el of qel("svForm").elements) el.disabled = false;
}
function svClose() {
  reviewVersion++;
  qel("reviewSection").hidden = true;
  arClose();
  resetSurvey();
  svStop();
  qel("surveySection").hidden = true;
  qel("svUid").value = "";
  qel("svUid").disabled = false;
}
function openSurvey(scan, uid = "") {
  if (!canSurvey() || !canLeave()) return;
  svClose();
  for (const id of ["dashboardSection", "finderSection", "qrSection"])
    qel(id).hidden = true;
  qel("surveySection").hidden = false;
  qel("svUid").value = uid;
  svMsg("Scan a printed sticker or enter its ID.");
  if (scan) return svCamera();
  qel("svUid").scrollIntoView({ block: "center" });
  if (uid) return svLookup();
  qel("svUid").focus();
}
async function svCamera() {
  if (svScanner || cameraTask || svBusy || !canSurvey() || !canLeave()) return;
  if (typeof Html5Qrcode === "undefined") {
    svMsg("Scanner unavailable. Enter ID manually.");
    return;
  }
  resetSurvey();
  qel("svUid").value = "";
  const version = svVersion;
  svMsg("Allow camera access. Center the sticker in the frame.");
  try {
    const scanner = new Html5Qrcode("svReader");
    svScanner = scanner;
    qel("stopCamera").hidden = false;
    // The video gains its height after permission and camera startup.
    const revealCamera = () => {
      if (svScanner === scanner && version === svVersion)
        qel("stopCamera").scrollIntoView({ block: "start", behavior: "instant" });
    };
    revealCamera();
    if (typeof ResizeObserver !== "undefined") {
      cameraResize = new ResizeObserver(revealCamera);
      cameraResize.observe(qel("svReader"));
    }
    cameraTask = scanner.start(
      { facingMode: "environment" },
      {
        fps: 10,
        qrbox: (w, h) => {
          const side = Math.floor(Math.min(w, h) * 0.72);
          return { width: side, height: side };
        },
      },
      async (decoded) => {
        if (svScanner !== scanner || version !== svVersion) return;
        await svStop();
        if (version === svVersion) {
          qel("svUid").value = decoded;
          qel("svMessage").scrollIntoView({ block: "start" });
          svLookup();
        }
      },
      () => {},
    );
    await cameraTask;
    requestAnimationFrame(revealCamera);
    if (svScanner !== scanner) {
      try {
        await scanner.stop();
        scanner.clear();
      } catch {}
    }
  } catch {
    if (version === svVersion) {
      svScanner = null;
      stopCameraResize();
      qel("stopCamera").hidden = true;
      qel("svUid").scrollIntoView({ block: "center" });
      svMsg("Camera unavailable. Check permissions or enter the ID manually.");
    }
  } finally {
    cameraTask = null;
  }
}
qel("svForm").addEventListener(
  "invalid",
  () => saveMsg("Check the highlighted field."),
  true,
);
qel("svUid").oninput = () => {
  if (dirty && !canLeave()) {
    qel("svUid").value = svTag.asset_uid;
    return;
  }
  svStop();
  resetSurvey();
  svMsg("Find this ID to continue.");
};
qel("svUid").onkeydown = (e) => {
  if (e.key === "Enter") svLookup();
};
qel("svForm").oninput = () => (dirty = true);
qel("svPosition").oninput = () => qel("svPosition").setCustomValidity("");
qel("svPhoto").onchange = () => {
  clearPhoto();
  const file = qel("svPhoto").files[0];
  if (file) {
    previewUrl = URL.createObjectURL(file);
    qel("photoPreview").src = previewUrl;
    qel("photoPreview").hidden = false;
  }
};
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
window.addEventListener("pagehide", () => svStop());
function specRow(key = "", value = "", fixed = false) {
  const row = document.createElement("div");
  if (fixed) {
    const tag = key.trim().toLowerCase() === "existing equipment tag";
    row.dataset.specKey = key.trim();
    const root = tag && qel("equipmentTag");
    (root || qel("specRows")).append(row);
    const input = field(row, key);
    input.value = value;
    if (tag) input.placeholder = "Copy the old label, e.g. PAC-07";
    return;
  }
  row.className = "qr-controls";
  qel("specRows").append(row);
  const k = field(row, "Specification"),
    v = field(row, "Value and unit");
  k.value = key;
  v.value = value;
  rvButton(row, "Remove", () => {
    row.remove();
    dirty = true;
  });
}
function specs() {
  const old = svExisting?.specifications ?? {};
  if (Array.isArray(old) || typeof old !== "object")
    throw Error("Existing specifications need supervisor review.");
  const data = Object.create(null),
    seen = new Set();
  for (const row of document.querySelectorAll("#equipmentTag > div, #specRows > div")) {
    const [first, second] = row.querySelectorAll("input"),
      key = row.dataset.specKey ?? first.value.trim(),
      value = (second ?? first).value.trim();
    if (!value && !key) continue;
    if (
      !key ||
      seen.has(key.toLowerCase()) ||
      ["__proto__", "constructor", "prototype"].includes(key)
    )
      throw Error("Use a distinct name for each specification.");
    seen.add(key.toLowerCase());
    if (value) data[key] = value;
    else if (typeof old[key] === "string") data[key] = "";
  }
  return { ...old, ...data };
}
function surveyKeys(category, existing) {
  const keys = [...(category.survey_fields || [])];
  const previous = Object.keys(existing?.specifications || {});
  if (["PAC", "AHU"].includes(category.asset_code) &&
      ![...keys, ...previous].some(k => /belt.*size|size.*belt/i.test(k)))
    keys.push("Fan Motor Belt Size");
  return keys;
}
let roomStatus = "";
function filterRooms(selected = "") {
  const query = qel("roomSearch").value.trim().toLowerCase();
  const el = qel("svLocation");
  el.replaceChildren(new Option("Select location", ""));
  for (const l of svLocations) {
    const name =
      l.location_code +
      " · " +
      l.location_name +
      (l.approval_status === "pending" ? " (pending)" : "");
    if (name.toLowerCase().includes(query)) el.add(new Option(name, l.id));
  }
  if (selected) el.value = selected;
  const hint = qel("roomHint");
  if (!hint) return;
  const floor = qel("svFloor").value;
  hint.textContent = !floor ? "Select a floor first." :
    roomStatus || (el.options.length > 1 ? "" :
      query ? "Clear the search to see all locations." :
      selected ? "Location unavailable. Check with your supervisor before adding another." :
      "No locations listed. Use Add missing location for the installation area" +
      (floor === "RF" ? " (e.g. Rooftop Plant Area)." : "."));

}
async function rooms(selected = "") {
  const floor = qel("svFloor").value,
    version = ++roomVersion;
  qel("roomSearch").value = "";
  svLocations = [];
  roomStatus = "Loading locations…";
  filterRooms();
  if (!floor || !svTag) return;
  saveMsg("Loading rooms…");
  try {
    const rows = await arAll(
      "hsms_locations?select=id,location_code,location_name,floor_code,approval_status&building_id=eq." +
        svTag.building_id +
        "&floor_code=eq." +
        encodeURIComponent(floor) +
        "&is_active=eq.true&approval_status=in.(pending,approved)&order=location_code,id",
    );
    if (version !== roomVersion) return;
    roomStatus = "";
    svLocations = rows;
    filterRooms(selected);
    saveMsg(
      selected && !qel("svLocation").value
        ? "Location unavailable. Choose an active room."
        : "",
    );
  } catch (e) {
    if (version !== roomVersion) return;
    roomStatus = "Could not load locations. Select the floor again to retry before adding a location.";
    filterRooms();
    saveMsg(e.message);
  }
}
qel("svFloor").onchange = () => rooms();
qel("roomSearch").oninput = () => filterRooms();
function svAddMissing() {
  if (!svTag || svBusy || !qel("svFloor").value) {
    saveMsg("Select a floor first.");
    return;
  }
  const version = svVersion;
  locationEditor(svTag.building_code, qel("svFloor").value, async (id) => {
    if (version !== svVersion) return;
    await rooms(id);
    if (version === svVersion && qel("svLocation").value === id) {
      dirty = true;
      saveMsg("Location added. Supervisor approval required.");
    }
  });
}
async function svLookup() {
  if (!canSurvey() || svBusy || !canLeave()) return;
  resetSurvey();
  svStop();
  const version = svVersion,
    uid = qel("svUid").value.trim().toUpperCase();
  if (!/^ASD-[A-Z0-9-]+$/.test(uid)) {
    svMsg("Enter a valid ASD Asset ID.");
    return;
  }
  qel("svUid").value = uid;
  svMsg("Checking sticker…");
  try {
    const [tag] = await getRows(
      "hsms_asset_tags?select=id,asset_uid,tag_status,building_id,asset_category_id&asset_uid=eq." +
        encodeURIComponent(uid),
    );
    if (version !== svVersion) return;
    if (!tag) throw Error("Sticker not found");
    let existing = null;
    if (["registered", "verified"].includes(tag.tag_status)) {
      [existing] = await getRows(
        "hsms_asset_register?select=*,location:hsms_locations(floor_code,location_code)&tag_id=eq." +
          tag.id,
      );
      if (version !== svVersion) return;
      if (!existing) throw Error("Asset details unavailable");
      const mine = reviewAdmin() || existing.surveyed_by === (await userId());
      if (version !== svVersion) return;
      svShowDetails({
        "Asset ID": uid,
        Status: existing.approval_status,
        Location: existing.location?.location_code,
        Position: existing.asset_position,
        Brand: existing.brand,
        Model: existing.model,
        Condition: existing.asset_condition,
        "Verification notes": existing.verification_notes,
      });
      if (
        existing.approval_status !== "rejected" ||
        !mine ||
        tag.tag_status !== "registered"
      ) {
        svMsg(
          existing.approval_status === "rejected"
            ? "Only the original surveyor or a supervisor can correct this entry."
            : "Already registered. No new entry required.",
        );
        componentPanel(qel("svDetails"), {...existing,tag});
        qel("nextScan").hidden = false;
        return;
      }
    } else if (tag.tag_status !== "printed")
      throw Error("Sticker must be printed and confirmed before survey");
    const [[building], [category], floors, services] = await Promise.all([
      getRows(
        "hsms_buildings?select=building_code,building_name,is_active&id=eq." +
          tag.building_id,
      ),
      getRows(
        "hsms_asset_categories?select=asset_name,category_name,asset_code,tagging_method,survey_fields&id=eq." +
          tag.asset_category_id,
      ),
      arAll(
        "hsms_floors?select=id,floor_code,floor_name,sort_order&building_id=eq." +
          tag.building_id +
          "&is_active=eq.true&order=sort_order,floor_code,id",
      ),
      arAll(
        "hsms_systems?select=id,system_code,system_name,is_active,sort_order&order=sort_order,id",
      ),
    ]);
    if (version !== svVersion) return;
    if (
      !building?.is_active ||
      !category ||
      !floors.length ||
      !services.some((x) => x.is_active)
    )
      throw Error("Missing active master data. Contact an administrator.");
    const el = qel("svFloor");
    opts(
      el,
      floors,
      (f) => f.floor_code + " · " + f.floor_name,
      (f) => f.floor_code,
    );
    systems = services;
    fillSystems("svSystem", true, existing?.system_id);
    qel("svBuilding").value =
      building.building_code + " · " + building.building_name;
    rvText(qel("svDetails"), "Asset", labelOf(category));
    rvText(qel("svDetails"), "Tagging method", category.tagging_method);
    for (const key of surveyKeys(category, existing)) {
      const value = existing?.specifications?.[key];
      if (value == null || typeof value === "string")
        specRow(key, value || "", true);
    }
    if (existing) {
      el.value = existing.location?.floor_code || "";
      for (const [id, key] of Object.entries({
        svPosition: "asset_position",
        svCondition: "asset_condition",
        svBrand: "brand",
        svModel: "model",
        svSerial: "manufacturer_serial_number",
        svInstall: "installation_date",
        svWarranty: "warranty_expiry_date",
        svNotes: "survey_notes",
      }))
        qel(id).value = existing[key] ?? "";
      for (const [key, value] of Object.entries(existing.specifications || {}))
        if (typeof value === "string" && !category.survey_fields?.includes(key))
          specRow(key, value, true);
      if (existing.photo_path)
        photoButton(qel("svDetails"), existing.photo_path);
    }
    svTag = { ...tag, building_code: building.building_code };
    svExisting = existing;
    qel("svForm").hidden = false;
    svMsg(
      existing
        ? "Correct the rejected survey. Existing photo stays unless replaced."
        : "Printed sticker ready for survey.",
    );
    if (existing) await rooms(existing.location_id);
  } catch (e) {
    if (version === svVersion) svMsg(e.message);
  }
}
function lockForm(lock) {
  for (const el of qel("svForm").elements) el.disabled = lock;
  qel("svUid").disabled = lock;
  qel("reconcile").disabled = false;
}
function submitted(uid) {
  resetSurvey();
  svBusy = false;
  lockForm(false);
  svMsg(uid + " submitted. Pending supervisor verification.");
  qel("nextScan").hidden = false;
  qel("nextScan").focus();
}
async function checkSave() {
  if (!pendingSave || svBusy) return;
  const v = svVersion;
  svBusy = true;
  try {
    const [row] = await getRows(
      "hsms_asset_register?select=id,approval_status,surveyed_by,updated_at&tag_id=eq." +
        svTag.id,
    );
    if (v !== svVersion) return;
    if (
      row &&
      (!svExisting ||
        row.updated_at !== svExisting.updated_at ||
        row.approval_status !== "rejected")
    ) {
      dirty = false;
      svBusy = false;
      await svLookup();
      return;
    }
    lockForm(false);
    pendingSave = null;
    qel("reconcile").hidden = true;
    saveMsg("No change confirmed. Check your details before retrying.");
  } catch {
    if (v === svVersion)
      saveMsg("Still unable to verify. Reconnect and check again.");
  } finally {
    if (v === svVersion) svBusy = false;
  }
}
qel("svForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!svTag || svBusy || pendingSave || !canSurvey()) return;
  const v = svVersion,
    tag = svTag,
    existing = svExisting;
  const val = (id) => qel(id).value.trim() || null;
  try {
    if (!val("svPosition")) {
      qel("svPosition").focus();
      qel("svPosition").setCustomValidity("Enter a functional position.");
      qel("svPosition").reportValidity();
      throw Error("Enter a functional position.");
    }
    if (
      !svLocations.some((x) => x.id === val("svLocation")) ||
      !val("svCondition") ||
      !val("svSystem")
    )
      throw Error("Check location, condition and system.");
    if (
      val("svInstall") &&
      val("svWarranty") &&
      val("svInstall") > val("svWarranty")
    )
      throw Error("Warranty expiry cannot precede installation.");
    const body = {
      p_system_id: val("svSystem"),
      p_location_id: val("svLocation"),
      p_asset_position: val("svPosition"),
      p_asset_condition: val("svCondition"),
      p_brand: val("svBrand"),
      p_model: val("svModel"),
      p_serial_number: val("svSerial"),
      p_installation_date: val("svInstall"),
      p_warranty_expiry_date: val("svWarranty"),
      p_survey_notes: val("svNotes"),
      p_specifications: specs(),
      p_photo_path: null,
    };
    if (existing) body.p_asset_id = existing.id;
    else body.p_asset_uid = tag.asset_uid;
    svBusy = true;
    dirty = true;
    lockForm(true);
    const file = qel("svPhoto").files[0];
    if (file && !upload) {
      saveMsg("Compressing and uploading photo…");
      const path = await svUpload(file, v);
      if (v !== svVersion) return;
      upload = path;
    }
    body.p_photo_path = upload;
    saveMsg("Submitting survey…");
    pendingSave = tag.id;
    const id = await qrRpc(
      existing ? "hsms_resubmit_asset_v2" : "hsms_register_asset_v2",
      body,
    );
    if (typeof id !== "string" || (existing && id !== existing.id))
      throw Error("Unexpected receipt");
    if (v === svVersion) submitted(tag.asset_uid);
  } catch (e) {
    if (v !== svVersion) return;
    if (e.rejected) pendingSave = null;
    if (pendingSave) {
      qel("reconcile").hidden = false;
      saveMsg(e.message + " • Check submission status before retrying.");
    } else {
      lockForm(false);
      saveMsg(e.message);
    }
  } finally {
    if (v === svVersion) svBusy = false;
  }
};

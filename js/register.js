let arVersion = 0,
  arPage = 0,
  arLocations = [],
  arBuildings = [],
  arCategories = [];
function arClose() {
  arVersion++;
  qel("arSection").hidden = true;
  qel("arRows").replaceChildren();
  qel("arTotal").textContent = "";
}
function arOptions(id, rows, label, value) {
  const el = qel(id);
  el.replaceChildren(new Option("All", ""));
  for (const r of rows) el.add(new Option(label(r), value(r)));
}
async function arAll(path) {
  let rows = [];
  for (let offset = 0; ;) {
    const response = await qrApi(path + "&limit=500&offset=" + offset, {
      headers: { Prefer: "count=exact" },
    });
    const batch = await response.json();
    rows.push(...batch);
    offset += batch.length;
    const total = response.headers.get("content-range")?.split("/")[1];
    if (
      !batch.length ||
      offset >= Number(total) ||
      (!total && batch.length < 500)
    )
      return rows;
  }
}
function arFloors() {
  const b = qel("arBuilding").value;
  const loc = arLocations.filter((x) => !b || x.building_id === b);
  arOptions(
    "arFloor",
    [...new Set(loc.map((x) => x.floor_code))].sort(),
    (x) => x,
    (x) => x,
  );
  arRooms();
}
function arRooms() {
  const b = qel("arBuilding").value,
    f = qel("arFloor").value;
  arOptions(
    "arLocation",
    arLocations.filter(
      (x) => (!b || x.building_id === b) && (!f || x.floor_code === f),
    ),
    (x) => x.location_code + " – " + x.location_name,
    (x) => x.id,
  );
}
qel("arBuilding").onchange = arFloors;
qel("arFloor").onchange = arRooms;
let reviewVersion = 0,
  reviewMode = "",
  reviewPage = 0;
const reviewAdmin = () => ["admin", "supervisor"].includes(qrRole);
let systems = [];

function systemName(id) {
  const s = systems.find((x) => x.id === id);
  return s
    ? s.system_name + (s.is_active ? "" : " (inactive)")
    : "Not classified";
}
function fillSystems(id, required, selected) {
  const el = qel(id);
  el.replaceChildren(
    new Option(required ? "Select system" : "All systems", ""),
  );
  for (const s of systems.filter((x) => !required || x.is_active))
    el.add(new Option(s.system_code + " – " + s.system_name, s.id));
  if (selected) el.value = selected;
}
let arMode = "all";
function photoButton(root, path) {
  const btn = rvButton(root, "View photo", async () => {
    btn.disabled = true;
    try {
      const parts = path.split("/");
      if (parts.some((s) => !s || s === "." || s === "..")) throw Error();
      const r = await authorizedFetch(
        SUPABASE_URL +
          "/storage/v1/object/authenticated/hsms-asset-photos/" +
          parts.map(encodeURIComponent).join("/"),
      );
      if (!r.ok) throw Error();
      const url = URL.createObjectURL(await r.blob()),
        img = document.createElement("img");
      img.onload = img.onerror = () => URL.revokeObjectURL(url);
      img.alt = "Equipment photo";
      img.src = url;
      btn.replaceWith(img);
    } catch {
      btn.textContent = "Retry photo";
      btn.disabled = false;
    }
  });
}
const assetQuery =
  "id,approval_status,asset_position,asset_condition,asset_status,brand,model,manufacturer_serial_number,installation_date,warranty_expiry_date,surveyed_by,surveyed_at,system_id,survey_notes,verification_notes,specifications,photo_path,tag:hsms_asset_tags!inner(asset_uid,building_id,asset_category_id),location:hsms_locations!inner(id,location_code,location_name,building_id,floor_code,approval_status,is_active)";
function assetCard(root, a, review = false) {
  const card = document.createElement("article");
  root.append(card);
  textNode(card, "h3", a.tag.asset_uid);
  const cat = arCategories.find((x) => x.id === a.tag.asset_category_id),
    b = arBuildings.find((x) => x.id === a.location.building_id);
  const here = a.location;
  const missing = [];
  function detail(name, value) {
    if (value == null || String(value).trim() === "") {
      missing.push(name);
      return;
    }
    rvText(card, name, typeof value === "object" ? JSON.stringify(value) : value);
  }
  for (const [name, value] of Object.entries({
    Approval: a.approval_status,
    "Review notes": a.verification_notes,
    Category: labelOf(cat),
    System: systemName(a.system_id),
    Building: b?.building_name || b?.building_code,
    Floor: here.floor_code,
    Location: here.location_code + " · " + here.location_name,
    "Location status": here.is_active ? here.approval_status : "Inactive",
    Position: a.asset_position,
    Condition: a.asset_condition,
    Status: a.asset_status,
    Brand: a.brand,
    Model: a.model,
    "Serial number": a.manufacturer_serial_number,
    Installation: a.installation_date,
    "Warranty expiry": a.warranty_expiry_date,
    Surveyed: new Date(a.surveyed_at).toLocaleString(),
    Notes: a.survey_notes,
  }))
    if (name !== "Review notes" || value?.trim()) detail(name, value);
  const saved = Object.entries(a.specifications || {});
  const recorded = new Set(saved.map(([key]) => key.trim().toLowerCase()));
  for (const [key, value] of saved) detail(key, value);
  if (cat) {
    for (const key of surveyKeys(cat, a)) {
      const normalized = key.trim().toLowerCase();
      if (!recorded.has(normalized)) missing.push(key);
      recorded.add(normalized);
    }
  } else textNode(card, "p", "Category unavailable. Some missing fields may not be shown.");
  if (a.photo_path) photoButton(card, a.photo_path);
  else missing.push("Photo");
  if (missing.length) {
    const group = document.createElement("details");
    group.open = review;
    textNode(group, "summary", "Not recorded (" + missing.length + ") · current survey fields");
    for (const key of missing) rvText(group, key, "Not recorded");
    card.append(group);
  }
  if (review) {
    rvText(card, "Surveyor", a.surveyorLabel || "Unavailable");
    const allowed =
      here.approval_status === "approved" &&
      here.is_active &&
      here.building_id === a.tag.building_id;
    if (!allowed) {
      textNode(
        card,
        "p",
        "Review the location or reject for correction before approval.",
      );
      if (here.is_active && here.approval_status === "pending" &&
          here.building_id === a.tag.building_id && here.id && reviewAdmin()) {
        decisionButtons(card, here, true, true, true);
      } else rvButton(card, "Review locations", () => reviewOpen("location"));
    }
    decisionButtons(card, a, false, allowed);
  } else if (
    canSurvey() &&
    a.approval_status === "rejected" &&
    (reviewAdmin() || identity === a.surveyed_by)
  )
    rvButton(card, "Correct survey", () => openSurvey(false, a.tag.asset_uid));
  componentPanel(card, a);
  return card;
}
async function registerMasters(valid, includeRooms = true) {
  const [b, c, l, s] = await Promise.all([
    arAll(
      "hsms_buildings?select=id,building_code,building_name&order=building_code,id",
    ),
    arAll(
      "hsms_asset_categories?select=id,asset_code,category_name,asset_name,survey_fields&order=asset_code,id",
    ),
    includeRooms
      ? arAll(
          "hsms_locations?select=id,building_id,floor_code,location_code,location_name&order=location_code,id",
        )
      : [],
    arAll(
      "hsms_systems?select=id,system_name,system_code,is_active&order=sort_order,id",
    ),
  ]);
  if (!valid()) return false;
  arBuildings = b;
  arCategories = c;
  arLocations = l;
  systems = s;
  return true;
}
async function arOpen(mode = "all") {
  if (!canReadRegister() || (mode !== "all" && !canSurvey())) return;
  svClose();
  arMode = mode;
  for (const id of ["dashboardSection", "finderSection", "qrSection"])
    qel(id).hidden = true;
  qel("arSection").hidden = false;
  const v = ++arVersion;
  qel("arTitle").textContent = {
    mine: "My Submissions",
    fix: "My Corrections",
    all: "Asset Register",
  }[mode];
  if (qrRole === "helpdesk")
    qel("arTitle").textContent = "Asset Register · Read only";
  qel("arMessage").textContent = "Loading register…";
  for (const id of ["arCondition", "arStatus", "arUid"]) qel(id).value = "";
  qel("arApproval").disabled = mode === "fix";
  qel("arApproval").value = mode === "fix" ? "rejected" : "";
  try {
    await userId();
    if (v !== arVersion || !(await registerMasters(() => v === arVersion)))
      return;
    fillSystems("arSystem", false);
    arOptions(
      "arBuilding",
      arBuildings,
      (b) => b.building_code + " · " + b.building_name,
      (b) => b.id,
    );
    arOptions("arCategory", arCategories, labelOf, (c) => c.id);
    arFloors();
    await arLoad(0);
  } catch (e) {
    if (v === arVersion) qel("arMessage").textContent = e.message;
  }
}
async function arLoad(page) {
  if (
    !canReadRegister() ||
    (arMode !== "all" && !canSurvey()) ||
    page < 0 ||
    qel("arSection").hidden ||
    !identity
  )
    return;
  const v = ++arVersion;
  qel("arRows").replaceChildren();
  qel("arMessage").textContent = "Loading…";
  qel("arPrev").disabled = qel("arNext").disabled = true;
  try {
    const p = new URLSearchParams({
      select: assetQuery,
      order: "surveyed_at.desc,id.asc",
      limit: 50,
      offset: 50 * page,
    });
    for (const [id, key] of Object.entries({
      arSystem: "system_id",
      arBuilding: "location.building_id",
      arCategory: "tag.asset_category_id",
      arFloor: "location.floor_code",
      arLocation: "location_id",
      arCondition: "asset_condition",
      arApproval: "approval_status",
      arStatus: "asset_status",
      arUid: "tag.asset_uid",
    })) {
      let val = qel(id).value.trim();
      if (id === "arUid" && val) {
        val = val.toUpperCase();
        if (!/^ASD-[A-Z0-9-]+$/.test(val))
          throw Error("Enter a valid asset ID.");
      }
      if (val) p.set(key, "eq." + val);
    }
    if (arMode !== "all") p.set("surveyed_by", "eq." + identity);
    if (arMode === "fix") p.set("approval_status", "eq.rejected");
    const r = await qrApi("hsms_asset_register?" + p, {
      headers: { Prefer: "count=exact" },
    });
    const rows = await r.json();
    if (v !== arVersion) return;
    arPage = page;
    const n = r.headers.get("content-range")?.split("/")[1];
    qel("arTotal").textContent =
      (n || rows.length) + " matching survey records";
    qel("arMessage").textContent = rows.length
      ? "Page " + (page + 1)
      : "No matching surveys.";
    qel("arPrev").disabled = !page;
    qel("arNext").disabled = rows.length < 50 || (page + 1) * 50 >= Number(n);
    for (const a of rows) assetCard(qel("arRows"), a);
  } catch (e) {
    if (v === arVersion) qel("arMessage").textContent = e.message;
  }
}
function decisionButtons(card, a, loc, allowed, inline = false) {
  for (const decision of ["approved", "rejected"]) {
    const approve = decision === "approved";
    if (inline && !approve) continue;
    rvButton(card, inline ? "Approve location · " + a.location_code : approve ? "Approve" : "Reject", () => {
      let notes, name, ref;
      edit(
        (approve ? "Approve " : "Reject ") +
          (loc ? a.location_code : a.tag.asset_uid),
        (root) => {
          if (loc && approve) {
            name = field(root, "Location name");
            name.value = a.location_name;
            ref = field(root, "Room reference (blank keeps existing)");
            ref.value = a.room_number || "";
          }
          notes = field(
            root,
            approve ? "Review notes (optional)" : "Reason for correction",
          );
        },
        async () => {
          const body = {
            p_decision: decision,
            p_notes: approve ? notes.value.trim() || null : required(notes),
          };
          if (loc)
            Object.assign(body, {
              p_location_id: a.id,
              p_location_name: name ? required(name) : null,
              p_location_reference: ref?.value.trim() || null,
            });
          else body.p_asset_id = a.id;
          await qrRpc(loc ? "hsms_verify_location" : "hsms_verify_asset", body);
          return reviewLoad;
        },
      );
    }).disabled = approve && !allowed;
  }
}
async function reviewOpen(mode) {
  if (!reviewAdmin() && !(mode === "location" && canSurvey())) return;
  svClose();
  for (const id of ["dashboardSection", "finderSection", "qrSection"])
    qel(id).hidden = true;
  qel("reviewSection").hidden = false;
  reviewMode = mode;
  reviewPage = 0;
  qel("reviewTitle").textContent = {
    asset: "Survey Approval",
    location: "Location Management",
    progress: "Survey Progress",
  }[mode];
  await reviewLoad();
}
async function reviewLoad() {
  const v = ++reviewVersion,
    root = qel("reviewRows"),
    tools = qel("reviewTools"),
    msg = qel("reviewMessage");
  root.replaceChildren();
  tools.replaceChildren();
  msg.textContent = "Loading…";
  rvButton(tools, "Refresh", reviewLoad);
  try {
    if (reviewMode === "master") return await masterRender(v);
    if (reviewMode === "progress") {
      const report = document.createElement("article");
      tools.append(report);
      ifComponentsEnabled(report, () => rvButton(report,"Inventory by building and component",()=>inventoryReport(report)));
      const stats = await qrRpc("hsms_get_survey_progress");
      if (v !== reviewVersion) return;
      for (const [label, group] of [
        ["QR allocation", stats.stickers],
        ["Physical positions", stats.surveys],
      ]) {
        const section = document.createElement("article");
        root.append(section);
        textNode(section, "h3", label);
        for (const [name, count] of Object.entries(group))
          rvText(section, name, count);
      }
      for (const [label, rows] of [
        ["Surveyors", stats.people],
        ["Current buildings", stats.buildings],
      ]) {
        textNode(root, "h3", label);
        for (const x of rows)
          rvText(
            root,
            x.label,
            x.total +
              " registered · " +
              x.approved +
              " approved · " +
              x.pending +
              " pending · " +
              x.rejected +
              " rejected",
          );
      }
      msg.textContent =
        "Allocated stickers are not surveyed positions. Pending locations: " +
        stats.pending_locations;
      return;
    }
    const loc = reviewMode === "location";
    if (loc) {
      rvButton(tools, "Add location", () => locationEditor("", "", reviewLoad));
      if (qrRole === "admin")
        rvButton(tools, "Manage / transfer locations", locationAdminOpen);
      const [locations, buildings] = await Promise.all([
        arAll("hsms_locations?select=*&approval_status=in.(pending,rejected)&order=location_code,id"),
        arAll("hsms_buildings?select=id,building_code&order=building_code,id")
      ]);
      if (v !== reviewVersion) return;
      const search = field(tools,"Search location code or name","search");
      const building = field(tools,"Building","select"), floor = field(tools,"Floor","select");
      building.add(new Option("All buildings",""));
      floor.add(new Option("All floors",""));
      for (const b of buildings) building.add(new Option(b.building_code,b.id));
      for (const code of [...new Set(locations.map(x=>x.floor_code))].sort()) floor.add(new Option(code,code));
      function renderLocations(page = 0) {
        const query = search.value.trim().toLowerCase();
        const matches = locations.filter(a =>
          (!building.value || building.value === String(a.building_id)) &&
          (!floor.value || floor.value === a.floor_code) &&
          (a.location_code+" "+a.location_name).toLowerCase().includes(query));
        root.replaceChildren();
        msg.textContent = matches.length + " locations · Page " + (page+1);
        for (const a of matches.slice(page*50,page*50+50)) {
      const card = document.createElement("article");
      root.append(card);
      textNode(card, "h3", a.location_code);
      rvText(card, "Location", a.location_name);
      rvText(card, "Status", a.approval_status);
      rvText(card, "Notes", a.verification_notes);
      if (reviewAdmin()) decisionButtons(card, a, true, a.is_active);
    }
        rvButton(root,"Previous",()=>renderLocations(page-1)).disabled = !page;
        rvButton(root,"Next",()=>renderLocations(page+1)).disabled = (page+1)*50 >= matches.length;
      }
      search.oninput = building.onchange = floor.onchange = () => renderLocations();
      return renderLocations();
    } else if (!(await registerMasters(() => v === reviewVersion, false)))
      return;
    const path = "hsms_asset_register?select=" +
        assetQuery +
        "&approval_status=eq.pending&order=surveyed_at,id";
    const rows = await getRows(path + "&limit=51&offset=" + reviewPage * 50);
    if (v !== reviewVersion) return;
    if (!rows.length && reviewPage) {
      reviewPage--;
      return reviewLoad();
    }
    msg.textContent = rows.length
      ? "Page " + (reviewPage + 1)
      : "No outstanding reviews.";
    const labels =
      !loc && rows.length
        ? await qrRpc("hsms_review_labels", {
            p_assets: rows.slice(0, 50).map((a) => a.id),
          })
        : {};
    if (v !== reviewVersion) return;
    for (const a of rows.slice(0, 50)) {
      if (!loc) {
        a.surveyorLabel = labels[a.id];
        assetCard(root, a, true);
        continue;
      }
    }
    rvButton(root, "Previous", () => {
      reviewPage--;
      reviewLoad();
    }).disabled = !reviewPage;
    rvButton(root, "Next", () => {
      reviewPage++;
      reviewLoad();
    }).disabled = rows.length <= 50;
  } catch (e) {
    if (v === reviewVersion) msg.textContent = e.message;
  }
}

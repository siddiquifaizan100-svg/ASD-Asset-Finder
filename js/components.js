// Component positions belong to an approved register row, never to a new QR.
function componentEditor(asset, previous, kind, reload) {
  const inputs = {};
  edit(kind + " · " + asset.tag.asset_uid + " · " + (previous?.slot || "new component"), root => {
    if (!previous) {
      inputs.slot = field(root, "Position code (e.g. CMP-01, FAN-02)");
      inputs.slot.maxLength = 30;
      inputs.component_type = field(root, "Type (e.g. Compressor, Fan, Lock)");
      inputs.position_label = field(root, "Physical position or circuit");
    } else rvText(root, previous.component_type, previous.position_label);
    if (kind !== "Repair") {
      inputs.equipment = field(root, "Equipment · brand, model and specifications");
      inputs.serial_no = field(root, "Serial number (if known)");
      inputs.warranty = field(root, "Warranty expiry (if known)", "date");
    }
    inputs.work_date = field(root, kind === "Install" ? "Inventory baseline date" : "Work date", "date");
    inputs.notes = field(root, "Work details / survey notes");
  }, async () => {
    const body = {asset_id:asset.id, kind, revision:(previous?.revision || 0)+1,
      slot:previous?.slot, component_type:previous?.component_type, position_label:previous?.position_label};
    for (const [key, input] of Object.entries(inputs))
      body[key] = ["serial_no","warranty"].includes(key) ? input.value.trim() || null : required(input);
    body.slot = body.slot.toUpperCase();
    if (!/^[A-Z0-9][-A-Z0-9_]{0,29}$/.test(body.slot)) throw Error("Use letters, numbers, dash or underscore.");
    await qrApi("hsms_component_events", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    return reload;
  });
}
function componentPanel(root, asset) {
  if (asset.approval_status !== "approved" || !canReadRegister()) return;
  const panel = document.createElement("section");
  root.append(panel);
  async function load() {
    panel.textContent = "Loading components…";
    try {
      const rows = await arAll("hsms_component_events?select=*&asset_id=eq."+encodeURIComponent(asset.id)+"&order=slot,revision.desc");
      if (!panel.isConnected) return;
      panel.replaceChildren();
      const groups = new Map();
      for (const row of rows) {
        if (!groups.has(row.slot)) groups.set(row.slot, []);
        groups.get(row.slot).push(row);
      }
      textNode(panel,"h4","Component positions · "+groups.size);
      for (const [slot, events] of groups) {
        const current = events[0], d = document.createElement("details");
        panel.append(d);
        textNode(d,"summary",slot+" · "+current.component_type+" · "+current.position_label);
        for (const e of events) {
          textNode(d,"h4",e.work_date+" · "+e.kind);
          rvText(d,"Equipment",e.equipment);
          rvText(d,"Serial",e.serial_no);
          rvText(d,"Warranty expiry",e.warranty);
          rvText(d,"Notes",e.notes);
        }
        if (canSurvey()) for (const action of ["Repair","Replace"])
          rvButton(d,action,()=>componentEditor(asset,current,action,load));
      }
      if (canSurvey()) rvButton(panel,"Add component",()=>componentEditor(asset,null,"Install",load));
    } catch(e) {
      panel.textContent = "Component history unavailable. Check activation and connection.";
      rvButton(panel,"Retry",load);
    }
  }
  ifComponentsEnabled(panel, () => rvButton(panel,"Components & history",load));
}
async function inventoryReport(root) {
  root.textContent = "Loading inventory…";
  try {
    const parents = await arAll("hsms_asset_register?select=id,tag:hsms_asset_tags!inner(building_id,asset_category_id)&approval_status=eq.approved&asset_status=eq.active&order=id");
    const buildings = await arAll("hsms_buildings?select=id,building_code&order=id");
    const names = new Map(buildings.map(b=>[b.id,b.building_code]));
    const school = {parents:0,types:new Map()}, byBuilding = new Map(), byParent = new Map();
    for (const a of parents) {
      const code = names.get(a.tag.building_id) || "Unknown building";
      if (!byBuilding.has(code)) byBuilding.set(code,{parents:0,types:new Map()});
      const group = byBuilding.get(code);
      group.parents++;
      school.parents++;
      byParent.set(a.id,group);
    }
    const slots = await arAll("hsms_component_events?select=asset_id,component_type,slot&revision=eq.1&order=asset_id,slot");
    for (const row of slots) {
      const building = byParent.get(row.asset_id);
      if (!building) continue;
      const type = row.component_type.trim().toUpperCase();
      for (const group of [school,building])
        group.types.set(type,(group.types.get(type)||0)+1);
    }
    root.replaceChildren();
    for (const [label,group] of [["School total",school],...byBuilding]) {
      textNode(root,"h3",label);
      rvText(root,"Active approved assets",group.parents);
      rvText(root,"Component positions",[...group.types.values()].reduce((a,b)=>a+b,0));
      for (const [type,count] of group.types) rvText(root,type,count);
    }
  } catch(e) { root.textContent = "Inventory report unavailable. Check component activation and connection."; }
}

// Keep the existing application usable before the additive migration.
let componentProbe, probeSession;
async function ifComponentsEnabled(root, render) {
  if (!componentProbe || probeSession !== sessionVersion) {
    probeSession = sessionVersion;
    componentProbe = getRows("hsms_component_events?select=slot&limit=0").then(()=>true,()=>false);
  }
  const session = sessionVersion;
  if (await componentProbe && session === sessionVersion && root.isConnected) render();
}

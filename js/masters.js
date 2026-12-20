function adminScreen(title, mode) {
  if (qrRole !== "admin") return false;
  svClose();
  for (const id of ["dashboardSection", "finderSection", "qrSection"])
    qel(id).hidden = true;
  qel("reviewSection").hidden = false;
  reviewMode = mode;
  qel("reviewTitle").textContent = title;
  qel("reviewRows").replaceChildren();
  qel("reviewTools").replaceChildren();
  return true;
}
function masterOpen() {
  if (adminScreen("Master Management", "master")) reviewLoad();
}
let masterKind = "building";
async function masterRender(v) {
  if (qrRole !== "admin") return;
  const [buildings, floors, services, categories, methods] = await Promise.all([
    arAll("hsms_buildings?select=*&order=building_code,id"),
    arAll("hsms_floors?select=*&order=sort_order,id"),
    arAll("hsms_systems?select=*&order=sort_order,id"),
    arAll("hsms_asset_categories?select=*&order=asset_code,id"),
    qrRpc("hsms_tagging_methods"),
  ]);
  if (v !== reviewVersion) return;
  const root = qel("reviewRows"),
    tools = qel("reviewTools");
  qel("reviewMessage").textContent =
    "Codes remain permanent. Deactivate unused records instead of deleting them.";
  const kinds = {
    building: buildings,
    floor: floors,
    system: services,
    category: categories,
  };
  const kind = field(tools, "Master", "select");
  for (const name in kinds)
    kind.add(new Option(name[0].toUpperCase() + name.slice(1), name));
  kind.value = masterKind;
  rvButton(tools, "Manage locations", locationAdminOpen);
  const search = field(tools, "Filter records", "search");
  function render() {
    masterKind = kind.value;
    root.replaceChildren();
    rvButton(root, "Add " + masterKind, () => change());
    for (const x of kinds[masterKind]) {
      const b = buildings.find((y) => y.id === x.building_id);
      const label =
        masterKind === "category"
          ? labelOf(x)
          : [b?.building_code, x[masterKind + "_code"], x[masterKind + "_name"]]
              .filter(Boolean)
              .join(" · ");
      if (!label.toLowerCase().includes(search.value.toLowerCase())) continue;
      const card = document.createElement("article");
      root.append(card);
      textNode(card, "h3", label);
      rvText(card, "Status", x.is_active ? "Active" : "Inactive");
      if (x.sort_order != null) rvText(card, "Order", x.sort_order);
      if (x.tagging_method) rvText(card, "Method", x.tagging_method);
      if (x.description) rvText(card, "Description", x.description);
      rvButton(card, "Edit", () => change(x));
      rvButton(card, x.is_active ? "Deactivate" : "Activate", () =>
        edit(
          "Change status",
          (r) =>
            textNode(
              r,
              "p",
              (x.is_active ? "Deactivate " : "Activate ") +
                label +
                "? Historical records stay available.",
            ),
          async () => {
            if (masterKind === "system")
              await qrRpc("hsms_set_system_status", {
                p_system_id: x.id,
                p_is_active: !x.is_active,
              });
            else
              await qrRpc("hsms_manage_master", {
                p_kind: masterKind,
                p_id: x.id,
                p_data: { active: !x.is_active },
              });
            return reviewLoad;
          },
        ),
      );
    }
  }
  function change(x) {
    const k = masterKind;
    let b, code, name, order, description, asset, method, fields;
    edit(
      (x ? "Edit " : "Add ") + k,
      (r) => {
        if (k === "floor") {
          b = field(r, "Building", "select");
          opts(
            b,
            buildings.filter((y) => y.is_active || y.id === x?.building_id),
            (y) => y.building_code,
            (y) => y.id,
          );
          if (x) {
            b.value = x.building_id;
            b.disabled = true;
          }
        }
        code = field(r, "Permanent code");
        code.value = x?.[k === "category" ? "asset_code" : k + "_code"] || "";
        code.readOnly = !!x;
        name = field(r, "Name");
        name.value = x?.[k + "_name"] || "";
        if (k === "floor") {
          order = field(r, "Display order", "number");
          order.value = x?.sort_order ?? 0;
        }
        if (k === "system") {
          description = field(r, "Description");
          description.value = x?.description || "";
        }
        if (k === "category") {
          asset = field(r, "Asset name");
          asset.value = x?.asset_name || "";
          method = field(r, "Tagging method", "select");
          opts(
            method,
            methods,
            (y) => y,
            (y) => y,
          );
          method.value = x?.tagging_method || "";
          textNode(
            r,
            "small",
            "Both methods retain the permanent ID and QR when equipment changes.",
          );
          fields = field(r, "Survey fields, separated by commas");
          fields.value = x?.survey_fields?.join(", ") || "";
        }
      },
      async () => {
        const c = required(code).toUpperCase(),
          n = required(name);
        if (order && !Number.isInteger(Number(required(order))))
          throw Error("Enter a whole number.");
        if (k === "system") {
          const p = {
            p_system_name: n,
            p_description: description.value.trim(),
          };
          if (x) await qrRpc("hsms_edit_system", { ...p, p_system_id: x.id });
          else await qrRpc("hsms_add_system", { ...p, p_system_code: c });
        } else if (k === "building" && !x)
          await qrRpc("hsms_add_building", {
            p_building_code: c,
            p_building_name: n,
          });
        else if (k === "floor" && !x)
          await qrRpc("hsms_add_floor", {
            p_building_id: required(b),
            p_floor_code: c,
            p_floor_name: n,
            p_sort_order: Number(order.value),
          });
        else {
          const data = { name: n };
          if (order) data.sort = Number(order.value);
          if (asset)
            Object.assign(data, {
              code: c,
              asset: required(asset),
              method: required(method),
              fields: fields.value
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            });
          await qrRpc("hsms_manage_master", {
            p_kind: k,
            p_id: x?.id || null,
            p_data: data,
          });
        }
        return reviewLoad;
      },
    );
  }
  kind.onchange = render;
  search.oninput = render;
  render();
}
async function locationAdminOpen() {
  if (!adminScreen("Manage locations", "locationAdmin")) return;
  const v = ++reviewVersion,
    root = qel("reviewRows"),
    tools = qel("reviewTools"),
    msg = qel("reviewMessage");
  msg.textContent = "Loading…";
  rvButton(tools, "Location approvals", () => reviewOpen("location"));
  rvButton(tools, "Other masters", masterOpen);
  try {
    const [buildings, floors, locations] = await Promise.all([
      arAll("hsms_buildings?select=*&order=building_code,id"),
      arAll("hsms_floors?select=*&order=sort_order,id"),
      arAll("hsms_locations?select=*&order=location_code,id"),
    ]);
    if (v !== reviewVersion) return;
    const source = field(root, "Source building", "select"),
      search = field(root, "Search rooms", "search");
    opts(
      source,
      buildings,
      (x) => x.building_code,
      (x) => x.id,
    );
    const selected = new Set();
    const transfer = rvButton(root, "Transfer selected", () => {
      let dest, floor;
      edit(
        "Transfer unused locations",
        (r) => {
          textNode(
            r,
            "p",
            locations
              .filter((l) => selected.has(l.id))
              .map((l) => l.location_code)
              .join(", "),
          );
          dest = field(r, "Destination building", "select");
          floor = field(r, "Destination floor", "select");
          opts(
            dest,
            buildings.filter((x) => x.is_active),
            (x) => x.building_code,
            (x) => x.id,
          );
          dest.onchange = () =>
            opts(
              floor,
              floors.filter((f) => f.is_active && f.building_id === dest.value),
              (f) => f.floor_code,
              (f) => f.floor_code,
            );
        },
        async () => {
          const n = await qrRpc("hsms_bulk_transfer_locations", {
            p_location_ids: [...selected],
            p_destination_building_id: required(dest),
            p_destination_floor_code: required(floor),
          });
          if (n !== selected.size)
            throw Error(
              "Transfer count differs. Refresh before taking further action.",
            );
          return locationAdminOpen;
        },
      );
    });
    const list = document.createElement("div");
    root.append(list);
    function count() {
      transfer.disabled = !selected.size;
      transfer.textContent = "Transfer selected (" + selected.size + ")";
    }
    function render() {
      list.replaceChildren();
      count();
      const rows = locations.filter(
        (l) =>
          (!source.value || l.building_id === source.value) &&
          (l.location_code + " " + l.location_name)
            .toLowerCase()
            .includes(search.value.toLowerCase()),
      );
      msg.textContent =
        rows.length +
        " locations. Linked locations cannot be moved or deactivated.";
      for (const l of rows) {
        const card = document.createElement("article");
        list.append(card);
        const check = field(
          card,
          l.location_code + " · " + l.location_name,
          "checkbox",
        );
        check.disabled = !l.is_active;
        check.checked = selected.has(l.id);
        check.onchange = () => {
          if (check.checked) selected.add(l.id);
          else selected.delete(l.id);
          count();
        };
        rvText(card, "Status", l.approval_status);
        rvButton(card, "Edit name", () => {
          let name;
          edit(
            "Edit location",
            (r) => {
              name = field(r, "Location name");
              name.value = l.location_name;
            },
            async () => {
              await qrRpc("hsms_edit_location", {
                p_location_id: l.id,
                p_location_name: required(name),
              });
              return locationAdminOpen;
            },
          );
        });
        rvButton(card, l.is_active ? "Deactivate" : "Activate", () =>
          edit(
            "Change location status",
            (r) =>
              textNode(
                r,
                "p",
                (l.is_active ? "Deactivate " : "Activate ") +
                  l.location_code +
                  "?",
              ),
            async () => {
              await qrRpc("hsms_set_location_status", {
                p_location_id: l.id,
                p_is_active: !l.is_active,
              });
              return locationAdminOpen;
            },
          ),
        );
      }
    }
    source.onchange = search.oninput = () => {
      selected.clear();
      render();
    };
    render();
  } catch (e) {
    if (v === reviewVersion) msg.textContent = e.message;
  }
}

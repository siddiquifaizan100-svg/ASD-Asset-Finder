const SUPABASE_URL = "https://vywbhpdfnlprvfrmojxy.supabase.co";

/*
  IMPORTANT:
  Replace the text below with your existing
  Supabase PUBLISHABLE key only.
  Do NOT use service_role or secret key.
*/

const SUPABASE_KEY = "sb_publishable_YWvWjEPsrc5gzQk-52KMyw_vatHAgTS";

function getAccessToken() {
  return localStorage.getItem("asd_access_token");
}

function getRefreshToken() {
  return localStorage.getItem("asd_refresh_token");
}

function saveSession(session) {
  localStorage.setItem("asd_access_token", session.access_token);

  localStorage.setItem("asd_refresh_token", session.refresh_token);

  if (session.user && session.user.email) {
    localStorage.setItem("asd_user_email", session.user.email);
  }
}

function clearSession() {
  sessionVersion++;
  refreshTask = null;

  localStorage.removeItem("asd_access_token");
  localStorage.removeItem("asd_refresh_token");
  localStorage.removeItem("asd_user_email");
}

async function login() {
  const loginVersion = sessionVersion;

  const email = document.getElementById("email").value.trim();

  const password = document.getElementById("password").value;

  const loginMessage = document.getElementById("loginMessage");

  loginMessage.className = "";
  loginMessage.textContent = "";

  if (!email || !password) {
    loginMessage.className = "error";
    loginMessage.textContent = "Please enter email and password.";

    return;
  }

  loginMessage.textContent = "Signing in...";

  try {
    const response = await fetch(
      `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
      {
        method: "POST",
        headers: {
          apikey: SUPABASE_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: email,
          password: password,
        }),
      },
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error_description ||
          data.msg ||
          data.message ||
          "Invalid email or password.",
      );
    }

    if (loginVersion !== sessionVersion) return;
    saveSession(data);

    showApp();
  } catch (error) {
    loginMessage.className = "error";
    loginMessage.textContent = error.message || "Unable to sign in.";
  }
}
async function setInvitedUserPassword() {
  const newPassword = document.getElementById("newPassword").value;
  const confirmPassword = document.getElementById("confirmPassword").value;
  const message = document.getElementById("passwordMessage");

  message.className = "";
  message.textContent = "";

  if (!newPassword || !confirmPassword) {
    message.className = "error";
    message.textContent = "Please enter and confirm your password.";
    return;
  }

  if (newPassword.length < 6) {
    message.className = "error";
    message.textContent = "Password must be at least 6 characters.";
    return;
  }

  if (newPassword !== confirmPassword) {
    message.className = "error";
    message.textContent = "Passwords do not match.";
    return;
  }

  const accessToken = getAccessToken();

  if (!accessToken) {
    message.className = "error";
    message.textContent =
      "Invitation session not found. Please open the invitation link again.";
    return;
  }

  message.textContent = "Setting password...";

  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: "PUT",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        password: newPassword,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.msg ||
          data.message ||
          data.error_description ||
          "Unable to set password.",
      );
    }

    if (data.email) localStorage.setItem("asd_user_email", data.email);
    message.className = "success";
    message.textContent = "Password created successfully.";

    setTimeout(() => {
      document.getElementById("setPasswordSection").style.display = "none";
      showApp();
    }, 1000);
  } catch (error) {
    message.className = "error";
    message.textContent = error.message;
  }
}

let sessionVersion = 0,
  refreshTask = null;
function refreshSession() {
  if (!refreshTask) {
    const task = refreshOnce(sessionVersion).finally(() => {
      if (refreshTask === task) refreshTask = null;
    });
    refreshTask = task;
  }
  return refreshTask;
}
async function refreshOnce(version) {
  const refreshToken = getRefreshToken();

  if (!refreshToken) {
    return false;
  }

  try {
    const response = await fetch(
      `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
      {
        method: "POST",
        headers: {
          apikey: SUPABASE_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          refresh_token: refreshToken,
        }),
      },
    );

    if (!response.ok) {
      if (version === sessionVersion) clearSession();
      return false;
    }

    const data = await response.json();

    if (version !== sessionVersion || refreshToken !== getRefreshToken())
      return false;
    saveSession(data);

    return true;
  } catch (error) {
    if (version === sessionVersion) clearSession();
    return false;
  }
}

async function validateSession() {
  let accessToken = getAccessToken();

  if (!accessToken) {
    return false;
  }

  try {
    let response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (response.ok) {
      const user = await response.json();

      if (user.email) {
        localStorage.setItem("asd_user_email", user.email);
      }

      return true;
    }

    const refreshed = await refreshSession();

    if (!refreshed) {
      return false;
    }

    accessToken = getAccessToken();

    response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${accessToken}`,
      },
    });

    return response.ok;
  } catch (error) {
    return false;
  }
}

function showLogin() {
  resetWorkspace();
  qrRole = null;
  qrSetAccess();
  qrResetPreview();

  document.getElementById("loginSection").style.display = "block";

  document.getElementById("appSection").style.display = "none";
  document.getElementById("setPasswordSection").style.display = "none";
}

async function showApp() {
  const version = ++sessionVersion;
  resetWorkspace();

  document.getElementById("loginSection").style.display = "none";

  document.getElementById("appSection").style.display = "block";

  const email = localStorage.getItem("asd_user_email") || "";

  document.getElementById("loggedUser").textContent = email
    ? "Signed in: " + email
    : "";

  document.getElementById("setPasswordSection").style.display = "none";
  qrRole = null;
  qrSetAccess();
  openDashboard();
  const roleLabel = document.getElementById("roleLabel");
  roleLabel.textContent = "Checking role…";
  try {
    const response = await authorizedFetch(
      `${SUPABASE_URL}/rest/v1/rpc/hsms_current_role`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      },
    );
    if (!response.ok) throw new Error("Role unavailable");
    const role = await response.json();
    if (version !== sessionVersion) return;
    qrRole = role;
    qrSetAccess();
    roleLabel.textContent = role
      ? "Role: " + String(role).toUpperCase()
      : "Legacy Asset Finder access";
  } catch (error) {
    roleLabel.textContent = "HSMS role unavailable";
  }
}

function openDashboard() {
  if (!canLeave()) return;
  qrLoadVersion++;
  qrResetPreview();
  svClose();
  document.getElementById("qrSection").hidden = true;
  document.getElementById("dashboardSection").hidden = false;
  document.getElementById("finderSection").hidden = true;
}
async function openFinder() {
  svClose();
  document.getElementById("qrSection").hidden = true;
  document.getElementById("dashboardSection").hidden = true;
  document.getElementById("finderSection").hidden = false;
  document.getElementById("message").textContent = "";
  document.getElementById("results").replaceChildren();
  await loadCategories();
}

async function logout() {
  if (!canLeave()) return;

  const accessToken = getAccessToken();
  clearSession();
  showLogin();

  if (accessToken) {
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${accessToken}`,
        },
      });
    } catch (error) {
      // Local logout will still continue.
    }
  }
}

async function authorizedFetch(url, options = {}) {
  const version = sessionVersion;

  let accessToken = getAccessToken();

  if (!accessToken) {
    throw new Error("Please sign in again.");
  }

  options.headers = {
    ...(options.headers || {}),
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${accessToken}`,
  };

  if (!options.signal && typeof AbortSignal.timeout === "function")
    options.signal = AbortSignal.timeout(45000);
  let response = await fetch(url, options);

  if (version !== sessionVersion) throw Error("Session changed");
  if (response.status === 401) {
    const refreshed =
      accessToken !== getAccessToken() || (await refreshSession());
    if (version !== sessionVersion) {
      if (!getAccessToken()) showLogin();
      throw Error("Session changed");
    }

    if (!refreshed) {
      clearSession();
      showLogin();

      throw new Error("Session expired. Please sign in again.");
    }

    accessToken = getAccessToken();

    options.headers["Authorization"] = `Bearer ${accessToken}`;

    response = await fetch(url, options);
  }

  if (version !== sessionVersion) throw Error("Session changed");
  return response;
}

async function loadCategories() {
  const categorySelect = document.getElementById("category");

  const message = document.getElementById("message");

  categorySelect.innerHTML = '<option value="">Select Category</option>';

  try {
    const response = await authorizedFetch(
      `${SUPABASE_URL}/rest/v1/rpc/get_asset_categories`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: "{}",
      },
    );

    if (!response.ok) {
      throw new Error("Unable to load categories.");
    }

    const data = await response.json();

    data.forEach((item) => {
      const option = document.createElement("option");

      option.value = item.category;
      option.textContent = item.category;

      categorySelect.appendChild(option);
    });
  } catch (error) {
    message.className = "error";
    message.textContent = error.message;
  }
}

async function searchAssets() {
  const category = document.getElementById("category").value;

  const room = document.getElementById("room").value.trim();

  const message = document.getElementById("message");

  const results = document.getElementById("results");

  results.innerHTML = "";
  message.className = "";
  message.textContent = "";

  if (!category) {
    message.className = "error";
    message.textContent = "Please select a category.";

    return;
  }

  if (!room) {
    message.className = "error";
    message.textContent = "Please enter a location.";

    return;
  }

  message.textContent = "Searching...";

  try {
    const url =
      `${SUPABASE_URL}/rest/v1/assets` +
      `?select=id,category,room_number,asset_type,result_1,result_2,result_3` +
      `&category=eq.${encodeURIComponent(category)}` +
      `&room_number=ilike.${encodeURIComponent("*" + room + "*")}` +
      `&order=asset_type.asc`;

    const response = await authorizedFetch(url);

    if (!response.ok) {
      throw new Error("Unable to search assets.");
    }

    const assets = await response.json();

    if (assets.length === 0) {
      message.textContent = "No assets found for this room and category.";

      return;
    }

    message.className = "success";
    message.textContent = `${assets.length} asset(s) found`;

    assets.forEach((asset) => {
      const card = document.createElement("div");

      card.className = "asset-card";

      const title = document.createElement("h3");

      title.textContent = asset.asset_type || "Asset";

      card.appendChild(title);

      addField(card, "Location", asset.room_number);

      addField(card, "Result 1", asset.result_1);

      addField(card, "Result 2", asset.result_2);

      addField(card, "Result 3", asset.result_3);

      results.appendChild(card);
    });
  } catch (error) {
    message.className = "error";
    message.textContent = error.message || "Unable to search assets.";
  }
}

function addField(card, label, value) {
  if (value === null || value === undefined || String(value).trim() === "") {
    return;
  }

  const row = document.createElement("p");

  const strong = document.createElement("strong");

  strong.textContent = label + ": ";

  row.appendChild(strong);

  row.appendChild(document.createTextNode(value));

  card.appendChild(row);
}

document.getElementById("room").addEventListener("keydown", function (event) {
  if (event.key === "Enter") {
    searchAssets();
  }
});

document
  .getElementById("password")
  .addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      login();
    }
  });

async function initializeApp() {
  // Check if user arrived from a Supabase invitation link
  const hashParams = new URLSearchParams(window.location.hash.substring(1));

  const inviteAccessToken = hashParams.get("access_token");
  const inviteRefreshToken = hashParams.get("refresh_token");
  const linkType = hashParams.get("type");

  if (inviteAccessToken) {
    clearSession();
    localStorage.setItem("asd_access_token", inviteAccessToken);
    if (inviteRefreshToken)
      localStorage.setItem("asd_refresh_token", inviteRefreshToken);

    // Remove tokens from browser address bar
    window.history.replaceState({}, document.title, window.location.pathname);

    if (linkType === "invite" || linkType === "recovery") {
      document.getElementById("loginSection").style.display = "none";
      document.getElementById("appSection").style.display = "none";
      document.getElementById("setPasswordSection").style.display = "block";
      return;
    }
  }

  const valid = await validateSession();

  if (valid) {
    await showApp();
  } else {
    clearSession();
    showLogin();
  }
}

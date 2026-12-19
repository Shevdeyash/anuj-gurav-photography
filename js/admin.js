/**
 * Craft Creator — Production Studio Admin Console
 * Designed & Developed by Yash Shevde
 *
 * Security:
 * - Zero hardcoded passwords, hashes, private keys, or tokens in frontend code.
 * - Authenticated via server-side HttpOnly signed session cookie (/api/admin-login).
 * - ImageKit uploads signed per-request via /api/imagekit-auth.
 * - Booking enquiries stored & managed in Supabase via /api/enquiries.
 */

const IMAGEKIT_CDN_BASE = "https://ik.imagekit.io/psigw9slj/portfolio/";
const STATIC_MANIFEST_URL = "data/gallery.json";

const ENQUIRY_STATUSES = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "confirmed", label: "Confirmed" },
  { value: "completed", label: "Completed" },
  { value: "rejected", label: "Rejected" },
];

let galleryItems = [];
let enquiries = [];
let activeCategory = "all";
let selectedFile = null;
let serverConfig = {
  authConfigured: false,
  supabaseConfigured: false,
  imagekitConfigured: false,
};

/* ==========================================================================
   Helpers & Notifications
   ========================================================================== */
async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body && typeof options.body === "string"
        ? { "Content-Type": "application/json" }
        : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function showFeedback(elementId, type, message) {
  const el = document.getElementById(elementId);
  if (!el) return;
  if (!message) {
    el.className = "form-feedback";
    el.textContent = "";
    return;
  }
  el.className = `form-feedback is-visible ${
    type === "success" ? "is-success" : "is-error"
  }`;
  el.textContent = message;
}

function resolvePreviewSrc(item) {
  if (item.ikPath) {
    const clean = item.ikPath.replace(/^\/+/, "");
    return `${IMAGEKIT_CDN_BASE}${clean}?tr=w-400,q-75,f-auto`;
  }
  return item.url || item.localPath || "";
}

function formatDateTime(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

/* ==========================================================================
   Configuration Status & Statistics
   ========================================================================== */
function renderConfigStatus(config) {
  serverConfig = config || serverConfig;
  const authBadge = document.getElementById("cfg-auth");
  const dbBadge = document.getElementById("cfg-supabase");
  const ikBadge = document.getElementById("cfg-imagekit");
  const setupNotice = document.getElementById("admin-setup-notice");

  if (authBadge) {
    authBadge.textContent = serverConfig.authConfigured
      ? "Auth: Active"
      : "Auth: Missing Env";
    authBadge.className = `config-badge ${
      serverConfig.authConfigured ? "is-ok" : "is-warn"
    }`;
  }

  if (dbBadge) {
    dbBadge.textContent = serverConfig.supabaseConfigured
      ? "Database: Supabase Connected"
      : "Database: Not Configured";
    dbBadge.className = `config-badge ${
      serverConfig.supabaseConfigured ? "is-ok" : "is-warn"
    }`;
  }

  if (ikBadge) {
    ikBadge.textContent = serverConfig.imagekitConfigured
      ? "ImageKit Upload: Ready"
      : "ImageKit Upload: Missing Keys";
    ikBadge.className = `config-badge ${
      serverConfig.imagekitConfigured ? "is-ok" : "is-warn"
    }`;
  }

  const missingMessages = [];
  if (!serverConfig.supabaseConfigured) {
    missingMessages.push(
      "<strong>Supabase Database Missing:</strong> Set <code>SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> in Netlify environment variables and run <code>supabase/schema.sql</code> to enable live booking enquiry storage and DB gallery sync."
    );
  }
  if (!serverConfig.imagekitConfigured) {
    missingMessages.push(
      "<strong>ImageKit Server Keys Missing:</strong> Set <code>IMAGEKIT_URL_ENDPOINT</code>, <code>IMAGEKIT_PUBLIC_KEY</code>, and <code>IMAGEKIT_PRIVATE_KEY</code> in Netlify environment variables to enable live ImageKit uploads."
    );
  }

  if (setupNotice) {
    if (missingMessages.length) {
      setupNotice.innerHTML = missingMessages.join("<br />");
      setupNotice.hidden = false;
    } else {
      setupNotice.hidden = true;
    }
  }
}

function updateStats() {
  const byCat = { motion: 0, nature: 0, product: 0, urban: 0, instagram: 0 };
  galleryItems.forEach((item) => {
    if (Object.prototype.hasOwnProperty.call(byCat, item.category)) {
      byCat[item.category] += 1;
    }
  });

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };

  setText("stat-total-plates", galleryItems.length);
  setText("stat-motion", byCat.motion);
  setText("stat-nature", byCat.nature);
  setText("stat-product", byCat.product);
  setText("stat-urban", byCat.urban);
  setText("stat-instagram", byCat.instagram);
  setText("stat-enquiries", serverConfig.supabaseConfigured ? enquiries.length : "N/A");
}

/* ==========================================================================
   Booking Enquiries Management (Option B)
   ========================================================================== */
async function loadEnquiries() {
  const listEl = document.getElementById("enquiries-list");
  const countEl = document.getElementById("enquiry-count");
  if (!listEl) return;

  if (!serverConfig.supabaseConfigured) {
    if (countEl) countEl.textContent = "0";
    listEl.innerHTML =
      '<div class="setup-notice">Database is not configured yet. Configure <code>SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> in Netlify to view and manage booking enquiries.</div>';
    updateStats();
    return;
  }

  const search = document.getElementById("enquiry-search")?.value.trim() || "";
  const status = document.getElementById("enquiry-status-filter")?.value || "all";
  const dateFrom = document.getElementById("enquiry-date-from")?.value || "";
  const dateTo = document.getElementById("enquiry-date-to")?.value || "";

  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (status && status !== "all") params.set("status", status);
  if (dateFrom) params.set("dateFrom", dateFrom);
  if (dateTo) params.set("dateTo", dateTo);

  listEl.innerHTML = '<p class="eyebrow" style="padding: 1.5rem 0;">Loading enquiries...</p>';
  showFeedback("enquiry-feedback", "", "");

  const { ok, data } = await apiFetch(`/api/enquiries?${params.toString()}`);
  if (!ok) {
    showFeedback("enquiry-feedback", "error", data.error || "Failed to load enquiries.");
    listEl.innerHTML = "";
    return;
  }

  enquiries = Array.isArray(data.items) ? data.items : [];
  if (countEl) countEl.textContent = String(enquiries.length);
  updateStats();
  renderEnquiriesList();
}

function renderEnquiriesList() {
  const listEl = document.getElementById("enquiries-list");
  if (!listEl) return;
  listEl.innerHTML = "";

  if (!enquiries.length) {
    listEl.innerHTML =
      '<p class="eyebrow" style="padding: 2rem 0;">No booking enquiries match the current filters.</p>';
    return;
  }

  const fragment = document.createDocumentFragment();

  enquiries.forEach((item) => {
    const card = document.createElement("article");
    card.className = "enquiry-card";

    const head = document.createElement("div");
    head.className = "enquiry-head";

    const titleWrap = document.createElement("div");
    const title = document.createElement("h3");
    title.className = "enquiry-title";
    title.textContent = item.name;
    const sub = document.createElement("p");
    sub.className = "eyebrow";
    sub.textContent = `${item.service} · Submitted ${formatDateTime(item.created_at)}`;
    titleWrap.append(title, sub);

    const badge = document.createElement("span");
    badge.className = `status-badge status-${item.status || "new"}`;
    badge.textContent = item.status || "new";

    head.append(titleWrap, badge);

    const meta = document.createElement("div");
    meta.className = "enquiry-meta-grid";

    const makeMeta = (label, value, href = "") => {
      const box = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = label;
      box.appendChild(strong);
      if (href) {
        const a = document.createElement("a");
        a.href = href;
        a.textContent = value;
        box.appendChild(a);
      } else {
        const span = document.createElement("span");
        span.textContent = value || "—";
        box.appendChild(span);
      }
      return box;
    };

    meta.append(
      makeMeta("Email", item.email, `mailto:${item.email}`),
      makeMeta("Phone / WhatsApp", item.phone, `tel:${item.phone}`),
      makeMeta("Event Date", item.event_date),
      makeMeta("Location", item.location)
    );

    const msg = document.createElement("div");
    msg.className = "enquiry-message";
    msg.textContent = item.message;

    const actions = document.createElement("div");
    actions.className = "enquiry-actions";

    const statusSelect = document.createElement("select");
    statusSelect.setAttribute("aria-label", `Status for ${item.name}`);
    ENQUIRY_STATUSES.forEach((st) => {
      const opt = document.createElement("option");
      opt.value = st.value;
      opt.textContent = st.label;
      if (st.value === item.status) opt.selected = true;
      statusSelect.appendChild(opt);
    });

    const notesInput = document.createElement("input");
    notesInput.type = "text";
    notesInput.placeholder = "Internal studio notes...";
    notesInput.value = item.admin_notes || "";
    notesInput.setAttribute("aria-label", `Notes for ${item.name}`);

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-outline-dark";
    saveBtn.style.padding = "0.5rem 1rem";
    saveBtn.textContent = "Save";

    saveBtn.addEventListener("click", async () => {
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving...";
      const { ok, data } = await apiFetch("/api/enquiries", {
        method: "PATCH",
        body: JSON.stringify({
          id: item.id,
          status: statusSelect.value,
          adminNotes: notesInput.value,
        }),
      });
      saveBtn.disabled = false;
      saveBtn.textContent = "Save";
      if (!ok) {
        showFeedback("enquiry-feedback", "error", data.error || "Failed to update enquiry.");
        return;
      }
      item.status = data.item.status;
      item.admin_notes = data.item.admin_notes;
      badge.className = `status-badge status-${item.status}`;
      badge.textContent = item.status;
      showFeedback("enquiry-feedback", "success", `Updated enquiry for ${item.name}.`);
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn-danger-link";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", async () => {
      if (!window.confirm(`Delete booking enquiry from ${item.name}? This cannot be undone.`)) {
        return;
      }
      deleteBtn.disabled = true;
      const { ok, data } = await apiFetch(
        `/api/enquiries?id=${encodeURIComponent(item.id)}`,
        { method: "DELETE" }
      );
      if (!ok) {
        deleteBtn.disabled = false;
        showFeedback("enquiry-feedback", "error", data.error || "Failed to delete enquiry.");
        return;
      }
      enquiries = enquiries.filter((e) => e.id !== item.id);
      document.getElementById("enquiry-count").textContent = String(enquiries.length);
      updateStats();
      renderEnquiriesList();
      showFeedback("enquiry-feedback", "success", `Deleted enquiry from ${item.name}.`);
    });

    actions.append(statusSelect, notesInput, saveBtn, deleteBtn);
    card.append(head, meta, msg, actions);
    fragment.appendChild(card);
  });

  listEl.appendChild(fragment);
}

/* ==========================================================================
   Gallery Manifest & Media Management
   ========================================================================== */
async function loadGalleryIntoAdmin() {
  let loaded = null;
  if (serverConfig.supabaseConfigured) {
    const apiRes = await apiFetch("/api/gallery");
    if (apiRes.ok && Array.isArray(apiRes.data.items) && apiRes.data.items.length > 0) {
      loaded = apiRes.data.items;
    }
  }

  if (!loaded) {
    try {
      const res = await fetch(STATIC_MANIFEST_URL, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        loaded = Array.isArray(data.items) ? data.items : [];
      }
    } catch (err) {
      console.error("Failed to load gallery.json:", err);
    }
  }

  galleryItems = loaded || [];
  updateStats();
  renderManifestList();
}

function renderManifestList() {
  const listEl = document.getElementById("admin-items-list");
  const countEl = document.getElementById("admin-item-count");
  if (!listEl || !countEl) return;

  const filtered =
    activeCategory === "all"
      ? galleryItems
      : galleryItems.filter((item) => item.category === activeCategory);

  countEl.textContent = String(filtered.length);
  listEl.innerHTML = "";

  if (!filtered.length) {
    listEl.innerHTML =
      '<p class="eyebrow" style="grid-column: 1 / -1; padding: 1.5rem 0;">No items in this folder.</p>';
    return;
  }

  const fragment = document.createDocumentFragment();
  filtered.forEach((item) => {
    const card = document.createElement("div");
    card.className = "admin-item";

    const img = document.createElement("img");
    img.src = resolvePreviewSrc(item);
    img.alt = item.caption || item.filename;
    img.loading = "lazy";
    img.onerror = () => {
      if (item.localPath && img.src !== item.localPath) {
        img.src = item.localPath;
      }
    };

    const body = document.createElement("div");
    body.className = "admin-item-body";

    const captionInput = document.createElement("input");
    captionInput.type = "text";
    captionInput.value = item.caption || "";
    captionInput.setAttribute("aria-label", `Caption for ${item.filename}`);
    captionInput.addEventListener("input", () => {
      item.caption = captionInput.value;
    });

    captionInput.addEventListener("change", async () => {
      if (!serverConfig.supabaseConfigured) return;
      await apiFetch("/api/gallery", {
        method: "PATCH",
        body: JSON.stringify({ id: item.id, caption: captionInput.value }),
      });
    });

    const foot = document.createElement("div");
    foot.className = "admin-item-foot";

    const tag = document.createElement("span");
    tag.textContent = `${item.category} / ${item.filename}`;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn-danger-link";
    removeBtn.textContent = "Remove";
    removeBtn.addEventListener("click", async () => {
      if (serverConfig.supabaseConfigured) {
        await apiFetch(`/api/gallery?id=${encodeURIComponent(item.id)}`, {
          method: "DELETE",
        });
      }
      galleryItems = galleryItems.filter((entry) => entry.id !== item.id);
      updateStats();
      renderManifestList();
    });

    foot.append(tag, removeBtn);
    body.append(captionInput, foot);
    card.append(img, body);
    fragment.appendChild(card);
  });

  listEl.appendChild(fragment);
}

function buildManifestJson() {
  return JSON.stringify({ version: 1, items: galleryItems }, null, 2);
}

function exportGalleryJson() {
  const json = buildManifestJson();
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "gallery.json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function copyGalleryJson() {
  const copyBtn = document.getElementById("copy-json-btn");
  try {
    await navigator.clipboard.writeText(buildManifestJson());
    if (copyBtn) {
      const prev = copyBtn.textContent;
      copyBtn.textContent = "Copied";
      setTimeout(() => {
        copyBtn.textContent = prev;
      }, 1500);
    }
  } catch {
    showFeedback("upload-feedback", "error", "Clipboard write failed. Use Export gallery.json instead.");
  }
}

async function syncManifestToDb() {
  const btn = document.getElementById("sync-db-btn");
  if (!serverConfig.supabaseConfigured) {
    showFeedback("upload-feedback", "error", "Supabase is not configured.");
    return;
  }
  if (!galleryItems.length) return;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Syncing...";
  }
  const { ok, data } = await apiFetch("/api/gallery", {
    method: "POST",
    body: JSON.stringify({ items: galleryItems }),
  });
  if (btn) {
    btn.disabled = false;
    btn.textContent = "Sync to DB";
  }
  if (!ok) {
    showFeedback("upload-feedback", "error", data.error || "Database sync failed.");
    return;
  }
  showFeedback("upload-feedback", "success", `Synced ${data.synced} gallery plates to Supabase.`);
}

/* ==========================================================================
   ImageKit Authenticated Upload with Progress Bar
   ========================================================================== */
function uploadWithProgress(url, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable && typeof onProgress === "function") {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    });
    xhr.onload = () => {
      let body = {};
      try {
        body = JSON.parse(xhr.responseText || "{}");
      } catch {
        body = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body);
      } else {
        reject(new Error(body.message || `ImageKit upload failed (HTTP ${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Network error during ImageKit upload."));
    xhr.send(formData);
  });
}

function initUploadForm() {
  const form = document.getElementById("upload-form");
  const fileInput = document.getElementById("upload-file");
  const dropzone = document.getElementById("upload-dropzone");
  const previewBox = document.getElementById("upload-preview-box");
  const previewImg = document.getElementById("upload-preview-img");
  const fileMeta = document.getElementById("upload-file-meta");
  const submitBtn = document.getElementById("upload-submit-btn");
  const progressWrap = document.getElementById("upload-progress-wrap");
  const progressBar = document.getElementById("upload-progress-bar");
  const progressPct = document.getElementById("upload-progress-pct");
  if (!form || !fileInput || !dropzone) return;

  function handleFileSelection(file) {
    if (!file || !file.type.startsWith("image/")) {
      showFeedback("upload-feedback", "error", "Please select a valid image file.");
      return;
    }
    selectedFile = file;
    if (fileMeta) {
      const kb = Math.round(file.size / 1024);
      fileMeta.textContent = `${file.name} (${kb} KB)`;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      if (previewImg && previewBox) {
        previewImg.src = e.target.result;
        previewBox.classList.add("is-visible");
      }
    };
    reader.readAsDataURL(file);
  }

  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("is-dragover");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("is-dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileSelection(file);
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) handleFileSelection(file);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showFeedback("upload-feedback", "", "");

    if (!serverConfig.imagekitConfigured) {
      showFeedback(
        "upload-feedback",
        "error",
        "ImageKit server credentials are not configured in Netlify environment variables."
      );
      return;
    }

    if (!selectedFile) {
      showFeedback("upload-feedback", "error", "Please choose an image file first.");
      return;
    }

    const folder = document.getElementById("upload-folder").value;
    const caption = document.getElementById("upload-caption").value.trim();
    if (!caption) {
      showFeedback("upload-feedback", "error", "Please enter a caption for this plate.");
      return;
    }

    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Authenticating...";
    if (progressWrap) progressWrap.hidden = false;
    if (progressBar) progressBar.style.width = "0%";
    if (progressPct) progressPct.textContent = "0%";

    try {
      const authRes = await apiFetch("/api/imagekit-auth");
      if (!authRes.ok || !authRes.data.signature) {
        throw new Error(authRes.data.error || "Failed to obtain ImageKit upload signature.");
      }

      const auth = authRes.data;
      submitBtn.textContent = "Uploading...";

      const payload = new FormData();
      payload.append("file", selectedFile);
      payload.append("fileName", selectedFile.name);
      payload.append("folder", `/portfolio/${folder}`);
      payload.append("publicKey", auth.publicKey);
      payload.append("signature", auth.signature);
      payload.append("expire", String(auth.expire));
      payload.append("token", auth.token);
      payload.append("useUniqueFileName", "false");

      const uploadData = await uploadWithProgress(
        "https://upload.imagekit.io/api/v1/files/upload",
        payload,
        (pct) => {
          if (progressBar) progressBar.style.width = `${pct}%`;
          if (progressPct) progressPct.textContent = `${pct}%`;
        }
      );

      const fileName = uploadData.name || selectedFile.name;
      const newEntry = {
        id: `${folder}-${Date.now()}`,
        category: folder,
        filename: fileName,
        localPath:
          folder === "instagram"
            ? `images/instagram/${fileName}`
            : `images/gallery/${folder}/${fileName}`,
        ikPath: `${folder}/${fileName}`,
        ikFileId: uploadData.fileId || "",
        url: uploadData.url || "",
        caption,
      };

      if (serverConfig.supabaseConfigured) {
        await apiFetch("/api/gallery", {
          method: "POST",
          body: JSON.stringify(newEntry),
        });
      }

      galleryItems.unshift(newEntry);
      updateStats();
      renderManifestList();

      form.reset();
      selectedFile = null;
      if (previewBox) previewBox.classList.remove("is-visible");
      if (fileMeta) fileMeta.textContent = "JPG, JPEG, PNG, WEBP";

      showFeedback(
        "upload-feedback",
        "success",
        serverConfig.supabaseConfigured
          ? `Uploaded ${fileName} to /portfolio/${folder} and saved to database.`
          : `Uploaded ${fileName} to /portfolio/${folder}. Export gallery.json to persist.`
      );
    } catch (error) {
      showFeedback("upload-feedback", "error", error.message || "ImageKit upload failed.");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
      setTimeout(() => {
        if (progressWrap) progressWrap.hidden = true;
      }, 1200);
    }
  });
}

/* ==========================================================================
   Session Gate & Initialization
   ========================================================================== */
function showWorkspace(sessionData) {
  const gate = document.getElementById("admin-gate");
  const app = document.getElementById("admin-app");
  const logoutBtn = document.getElementById("admin-logout-btn");
  const userBadge = document.getElementById("admin-user-badge");

  if (gate) gate.hidden = true;
  if (app) app.hidden = false;
  if (logoutBtn) logoutBtn.hidden = false;
  if (userBadge && sessionData?.email) {
    userBadge.textContent = sessionData.email;
    userBadge.hidden = false;
  }

  renderConfigStatus(sessionData?.config);
  loadGalleryIntoAdmin();
  loadEnquiries();
}

function showLoginGate(authConfigured = true) {
  const gate = document.getElementById("admin-gate");
  const app = document.getElementById("admin-app");
  const logoutBtn = document.getElementById("admin-logout-btn");
  const userBadge = document.getElementById("admin-user-badge");
  const authWarn = document.getElementById("auth-config-warning");

  if (gate) gate.hidden = false;
  if (app) app.hidden = true;
  if (logoutBtn) logoutBtn.hidden = true;
  if (userBadge) userBadge.hidden = true;
  if (authWarn) authWarn.hidden = Boolean(authConfigured);
}

document.addEventListener("DOMContentLoaded", async () => {
  const loginForm = document.getElementById("admin-login-form");
  const passcodeInput = document.getElementById("admin-passcode");
  const loginSubmit = document.getElementById("admin-login-submit");
  const loginError = document.getElementById("admin-login-error");
  const logoutBtn = document.getElementById("admin-logout-btn");
  const filterTabs = document.getElementById("admin-filter-tabs");
  const exportBtn = document.getElementById("export-json-btn");
  const copyBtn = document.getElementById("copy-json-btn");
  const syncDbBtn = document.getElementById("sync-db-btn");
  const refreshEnquiriesBtn = document.getElementById("refresh-enquiries-btn");

  // Workspace tab switching
  document.querySelectorAll(".admin-tabs [data-tab]").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => {
      const target = tabBtn.dataset.tab;
      document.querySelectorAll(".admin-tabs [data-tab]").forEach((b) => {
        const active = b === tabBtn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      const enquiriesPanel = document.getElementById("tab-enquiries");
      const mediaPanel = document.getElementById("tab-media");
      if (enquiriesPanel) enquiriesPanel.hidden = target !== "enquiries";
      if (mediaPanel) mediaPanel.hidden = target !== "media";
    });
  });

  // Check existing server session
  const sessionRes = await apiFetch("/api/admin-session");
  if (sessionRes.ok && sessionRes.data.authenticated) {
    showWorkspace(sessionRes.data);
  } else {
    showLoginGate(sessionRes.data?.authConfigured ?? true);
  }

  loginForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (loginError) loginError.textContent = "";

    const password = passcodeInput?.value || "";
    if (!password) {
      if (loginError) loginError.textContent = "Please enter the studio password.";
      return;
    }

    if (loginSubmit) {
      loginSubmit.disabled = true;
      loginSubmit.textContent = "Signing in...";
    }

    const res = await apiFetch("/api/admin-login", {
      method: "POST",
      body: JSON.stringify({ password }),
    });

    if (loginSubmit) {
      loginSubmit.disabled = false;
      loginSubmit.textContent = "Sign In";
    }

    if (!res.ok || !res.data.authenticated) {
      if (loginError) {
        loginError.textContent = res.data.error || "Invalid credentials.";
      }
      return;
    }

    if (passcodeInput) passcodeInput.value = "";
    showWorkspace(res.data);
  });

  logoutBtn?.addEventListener("click", async () => {
    await apiFetch("/api/admin-logout", { method: "POST" });
    showLoginGate(true);
  });

  // Enquiry filters
  let searchTimer = null;
  document.getElementById("enquiry-search")?.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadEnquiries, 280);
  });
  document.getElementById("enquiry-status-filter")?.addEventListener("change", loadEnquiries);
  document.getElementById("enquiry-date-from")?.addEventListener("change", loadEnquiries);
  document.getElementById("enquiry-date-to")?.addEventListener("change", loadEnquiries);
  refreshEnquiriesBtn?.addEventListener("click", loadEnquiries);

  // Gallery category filters
  filterTabs?.addEventListener("click", (event) => {
    const btn = event.target.closest(".filter-btn");
    if (!btn) return;
    activeCategory = btn.dataset.category || "all";
    filterTabs.querySelectorAll(".filter-btn").forEach((el) => {
      el.classList.toggle("is-active", el === btn);
    });
    renderManifestList();
  });

  exportBtn?.addEventListener("click", exportGalleryJson);
  copyBtn?.addEventListener("click", copyGalleryJson);
  syncDbBtn?.addEventListener("click", syncManifestToDb);

  initUploadForm();
});

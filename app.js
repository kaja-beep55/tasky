// Tasky — frontend-only UI/UX demo (mock/local data via localStorage)
(function () {
  "use strict";

  /* ---------- Storage helpers ---------- */
  const LS = {
    tasks: "tasky_v3_tasks",
    users: "tasky_v3_users",
    session: "tasky_v3_session"
  };
  const load = (key, fallback) => {
    try {
      const raw = localStorage.getItem(LS[key]);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  };
  const save = (key, value) => localStorage.setItem(LS[key], JSON.stringify(value));

  /* ---------- Mock data (seeded on first run) ---------- */
  // Placeholder images are drawn on a canvas: PNG data URIs load reliably
  // everywhere, unlike SVG data URIs which some browsers refuse to decode.
  const taskImage = (label, bg) => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 360;
    const ctx = c.getContext("2d");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "rgba(0,0,0,0.30)";
    ctx.font = "700 120px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(label), 320, 180);
    return c.toDataURL("image/png");
  };

  const seedTasks = [
    {
      number: 1001,
      title: "Watch YouTube Video",
      image: taskImage("1001", "#dbeafe"),
      reward: 50,
      url: "https://www.youtube.com",
      description: "Watch the video and provide genuine feedback.",
      todo: ["Open the target link", "Watch the full video carefully", "Record your feedback and send it on WhatsApp"],
      rules: ["Watch the complete video without skipping", "Feedback must be genuine and your own", "One submission per task"]
    },
    {
      number: 1002,
      title: "Healthy Habit Survey",
      image: taskImage("1002", "#dcfce7"),
      reward: 30,
      url: "https://www.google.com",
      description: "Answer a short survey about your daily healthy habits.",
      todo: ["Open the survey link", "Answer all questions honestly", "Send a confirmation on WhatsApp"],
      rules: ["All questions must be answered", "Do not submit multiple times", "Complete within 24 hours"]
    },
    {
      number: 1003,
      title: "App Feedback Review",
      image: taskImage("1003", "#fef9c3"),
      reward: 40,
      url: "https://www.wikipedia.org",
      description: "Try the app and share an honest short review.",
      todo: ["Open the app link", "Explore the main features", "Send your review video on WhatsApp"],
      rules: ["Review must be honest", "Mention at least two features", "Send the video on WhatsApp to confirm"]
    }
  ];

  const nowStamp = () => {
    const d = new Date();
    return {
      date: d.toLocaleDateString(),
      time: d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    };
  };

  const seedUsers = [
    {
      id: "U10025",
      name: "Rahim",
      country: "India",
      state: "West Bengal",
      password: "rahim123",
      coins: 250,
      history: [
        { ...nowStamp(), action: "added", amount: 50, reason: "Task approved", balance: 300 },
        { ...nowStamp(), action: "deducted", amount: 20, reason: "Adjustment", balance: 250 }
      ]
    },
    {
      id: "U10026",
      name: "Priya",
      country: "India",
      state: "Maharashtra",
      password: "priya123",
      coins: 180,
      history: [
        { ...nowStamp(), action: "added", amount: 80, reason: "Task approved", balance: 180 }
      ]
    }
  ];

  let tasks = load("tasks", null) || seedTasks;
  let users = load("users", null) || seedUsers;
  let session = load("session", null) || { userId: null, adminUnlocked: false };

  save("tasks", tasks);
  save("users", users);

  /* ---------- State shortcuts ---------- */
  const currentUser = () => users.find(u => u.id === session.userId) || null;
  const ownProfile = () => {
    const id = load("session", {}).userId;
    return users.find(u => u.isOwn && u.id === id) || users.find(u => u.isOwn) || null;
  };

  /* ---------- Router ---------- */
  const screens = document.querySelectorAll(".screen");
  const adminScreens = new Set([
    "screen-admin-panel",
    "screen-admin-task-details",
    "screen-edit-task",
    "screen-add-task",
    "screen-add-coins",
    "screen-admin-user-profile",
    "screen-admin-coin-history"
  ]);

  let activeTask = null;
  let searchedUser = null;

  const go = id => {
    if (adminScreens.has(id) && !session.adminUnlocked) {
      id = "screen-admin-unlock";
    }
    screens.forEach(s => s.classList.remove("active"));
    const el = document.getElementById(id);
    if (el) el.classList.add("active");
    window.scrollTo(0, 0);
    if (id === "screen-home") renderHome();
    if (id === "screen-admin-task-details") renderAdminTasks();
    if (id === "screen-add-coins") clearUserSearch();
    if (id === "screen-user-profile") renderUserProfile();
    if (id === "screen-coin-history") renderCoinHistory(currentUser(), "coin-history-list");
    if (id === "screen-login") renderLogin();
    if (id === "screen-admin-coin-history") {
      renderCoinHistory(searchedUser, "admin-coin-history-list");
      document.getElementById("ach-username").textContent = searchedUser
        ? `User: ${searchedUser.name} (${searchedUser.id})`
        : "";
    }
    if (id === "screen-admin-user-profile") renderAdminUserProfile();
  };

  /* ---------- Toast & modal ---------- */
  const toastEl = document.getElementById("toast");
  let toastTimer = null;
  const toast = msg => {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2400);
  };

  const overlay = document.getElementById("modal-overlay");
  document.getElementById("modal-cancel").addEventListener("click", () => (overlay.hidden = true));
  let pendingDelete = null;
  document.getElementById("modal-confirm").addEventListener("click", () => {
    overlay.hidden = true;
    if (pendingDelete != null) {
      tasks = tasks.filter(t => t.number !== pendingDelete);
      save("tasks", tasks);
      pendingDelete = null;
      renderAdminTasks(document.getElementById("admin-task-search").value);
      toast("Task deleted.");
    }
  });
  const confirmDelete = number => {
    pendingDelete = number;
    overlay.hidden = false;
  };

  /* ---------- Home ---------- */
  const taskCard = (t, admin) => {
    const card = document.createElement("div");
    card.className = "task-card";
    const foot = admin
      ? `<div class="admin-actions">
           <button class="btn btn-primary btn-sm" data-edit="${t.number}">Edit</button>
           <button class="btn btn-danger btn-sm" data-del="${t.number}">Delete</button>
         </div>`
      : `<div class="task-card-foot">
           <span class="coin-badge">🪙 ${t.reward} Coins</span>
           <button class="btn btn-primary btn-sm" data-details="${t.number}">Details</button>
         </div>`;
    card.innerHTML = `
      <img alt="Task image">
      <div class="task-no">Task No: ${t.number}</div>
      <h3>${escapeHtml(t.title)}</h3>
      <p>${escapeHtml(t.description)}</p>
      ${foot}`;
    // data: URIs can be dropped when injected via innerHTML — set src as a property
    card.querySelector("img").src = t.image;
    return card;
  };

  const renderHome = () => {
    const list = document.getElementById("task-list");
    list.innerHTML = "";
    tasks.forEach(t => list.appendChild(taskCard(t, false)));
    if (!tasks.length) list.innerHTML = `<div class="empty-state">No tasks available right now.</div>`;

    const user = ownProfile();
    const box = document.getElementById("profile-box");
    const coinsEl = document.getElementById("home-coins");
    if (user) {
      box.textContent = user.name;
      box.classList.add("filled");
      coinsEl.textContent = user.coins;
    } else {
      box.textContent = "Create Profile";
      box.classList.remove("filled");
      coinsEl.textContent = 250;
    }
  };

  /* ---------- Task details ---------- */
  const openTaskDetails = number => {
    const t = tasks.find(x => x.number === number);
    if (!t) return;
    activeTask = t;
    document.getElementById("td-image").src = t.image;
    document.getElementById("td-number").textContent = t.number;
    document.getElementById("td-title").textContent = t.title;
    document.getElementById("td-reward").textContent = t.reward;
    document.getElementById("td-description").textContent = t.description;
    document.getElementById("td-todo").innerHTML = t.todo.map(s => `<li>${escapeHtml(s)}</li>`).join("");
    document.getElementById("td-rules").innerHTML = t.rules.map(s => `<li>${escapeHtml(s)}</li>`).join("");
    go("screen-task-details");
  };

  document.getElementById("td-open-target").addEventListener("click", () => {
    if (activeTask && activeTask.url) {
      window.open(activeTask.url, "_blank", "noopener");
    } else {
      toast("No target link set for this task.");
    }
  });

  /* ---------- WhatsApp (opens WhatsApp share, no API) ---------- */
  const openWhatsApp = task => {
    const text = task
      ? `Task #${task.number} - ${task.title}: sending my video/feedback.`
      : "Tasky submission";
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    toast("WhatsApp action started.");
  };
  document.getElementById("btn-whatsapp-home").addEventListener("click", () => openWhatsApp(null));
  document.getElementById("td-whatsapp").addEventListener("click", () => openWhatsApp(activeTask));

  /* ---------- Profile create / login / view ---------- */
  const switchProfileMode = () => {
    const own = ownProfile();
    if (!own) go("screen-create-profile");
    else if (!currentUser()) go("screen-login");
    else go("screen-user-profile");
  };
  document.getElementById("btn-profile").addEventListener("click", switchProfileMode);
  document.getElementById("profile-box").addEventListener("click", switchProfileMode);

  const genUserId = () => "U" + Math.floor(10000 + Math.random() * 90000);

  document.getElementById("form-create-profile").addEventListener("submit", e => {
    e.preventDefault();
    const err = document.getElementById("cp-error");
    const name = document.getElementById("cp-name").value.trim();
    const country = document.getElementById("cp-country").value;
    const state = document.getElementById("cp-state").value;
    const pw = document.getElementById("cp-password").value;
    const pw2 = document.getElementById("cp-password2").value;
    err.hidden = true;

    if (!name || !country || !state || !pw) {
      err.textContent = "Please fill in all fields.";
      err.hidden = false;
      return;
    }
    if (pw !== pw2) {
      err.textContent = "Passwords do not match.";
      err.hidden = false;
      return;
    }
    const user = {
      id: genUserId(),
      name, country, state,
      password: pw,
      coins: 250,
      isOwn: true,
      history: []
    };
    users = users.filter(u => !u.isOwn);
    users.push(user);
    save("users", users);
    session.userId = user.id;
    save("session", session);
    toast(`Profile created. Welcome, ${name}!`);
    go("screen-home");
  });

  const renderLogin = () => {
    const own = ownProfile();
    document.getElementById("login-username").textContent = own ? own.name : "";
    document.getElementById("li-error").hidden = true;
    document.getElementById("li-password").value = "";
  };

  document.getElementById("form-login").addEventListener("submit", e => {
    e.preventDefault();
    const err = document.getElementById("li-error");
    const own = ownProfile();
    const pw = document.getElementById("li-password").value;
    err.hidden = true;
    if (own && pw === own.password) {
      session.userId = own.id;
      save("session", session);
      toast(`Welcome back, ${own.name}!`);
      go("screen-user-profile");
    } else {
      err.textContent = "Incorrect password.";
      err.hidden = false;
    }
  });

  document.getElementById("btn-create-new-profile").addEventListener("click", () => go("screen-create-profile"));

  const renderUserProfile = () => {
    const u = currentUser();
    if (!u) return switchProfileMode();
    document.getElementById("up-name").textContent = u.name;
    document.getElementById("up-country").textContent = u.country;
    document.getElementById("up-state").textContent = u.state;
    document.getElementById("up-userid").textContent = u.id;
    document.getElementById("up-coins").textContent = u.coins;
  };

  document.getElementById("btn-coin-history").addEventListener("click", () => go("screen-coin-history"));

  /* ---------- Coin history rendering ---------- */
  const renderCoinHistory = (user, containerId) => {
    const box = document.getElementById(containerId);
    box.innerHTML = "";
    if (!user || !user.history || !user.history.length) {
      box.innerHTML = `<div class="empty-state">No coin history yet.</div>`;
      return;
    }
    [...user.history].reverse().forEach(h => {
      const sign = h.action === "added" ? "+" : h.action === "deducted" ? "−" : "";
      const cls = h.action === "added" ? "plus" : h.action === "deducted" ? "minus" : "";
      const actionLabel = h.action.charAt(0).toUpperCase() + h.action.slice(1);
      const el = document.createElement("div");
      el.className = "history-item";
      el.innerHTML = `
        <div class="history-top">
          <span class="history-amount ${cls}">${sign}${h.amount} Coins</span>
          <span class="history-date">${h.date} · ${h.time}</span>
        </div>
        <div class="history-reason">${escapeHtml(h.reason || actionLabel)} <span class="history-date">(${actionLabel})</span></div>
        <div class="history-balance">Balance: ${h.balance}</div>`;
      box.appendChild(el);
    });
  };

  /* ---------- Admin unlock ---------- */
  const ADMIN_CODE = "1234567890"; // mock demo code, never shown in the UI

  document.getElementById("btn-admin").addEventListener("click", () => {
    go(session.adminUnlocked ? "screen-admin-panel" : "screen-admin-unlock");
  });

  document.getElementById("form-admin-unlock").addEventListener("submit", e => {
    e.preventDefault();
    const err = document.getElementById("au-error");
    const code = document.getElementById("au-code").value.trim();
    err.hidden = true;
    if (!/^\d{10}$/.test(code)) {
      err.textContent = "Admin code must be exactly 10 digits.";
      err.hidden = false;
      return;
    }
    if (code === ADMIN_CODE) {
      session.adminUnlocked = true;
      save("session", session);
      document.getElementById("au-code").value = "";
      go("screen-admin-panel");
    } else {
      err.textContent = "Incorrect admin code.";
      err.hidden = false;
    }
  });

  document.getElementById("btn-lock-admin").addEventListener("click", () => {
    session.adminUnlocked = false;
    save("session", session);
    toast("Admin Panel locked.");
    go("screen-home");
  });

  /* ---------- Admin: task search / edit / delete / add ---------- */
  const renderAdminTasks = query => {
    const q = (query ?? document.getElementById("admin-task-search").value).trim().toLowerCase();
    const box = document.getElementById("admin-task-results");
    box.innerHTML = "";
    const matches = q
      ? tasks.filter(t => String(t.number).includes(q) || t.title.toLowerCase().includes(q))
      : tasks;
    if (!matches.length) {
      box.innerHTML = `<div class="empty-state">No matching task found.</div>`;
      return;
    }
    matches.forEach(t => box.appendChild(taskCard(t, true)));
  };

  document.getElementById("btn-task-search").addEventListener("click", () => renderAdminTasks());
  document.getElementById("admin-task-search").addEventListener("input", () => renderAdminTasks());

  document.addEventListener("click", e => {
    const detailsBtn = e.target.closest("[data-details]");
    if (detailsBtn) return openTaskDetails(detailsBtn.dataset.details);

    const editBtn = e.target.closest("[data-edit]");
    if (editBtn) return openEditTask(editBtn.dataset.edit);

    const delBtn = e.target.closest("[data-del]");
    if (delBtn) return confirmDelete(Number(delBtn.dataset.del));

    const navBtn = e.target.closest("[data-nav]");
    if (navBtn) {
      const map = {
        home: "screen-home",
        "admin-panel": "screen-admin-panel",
        "user-profile": "screen-user-profile",
        "admin-task-details": "screen-admin-task-details",
        "admin-add-task": "screen-add-task",
        "admin-add-coins": "screen-add-coins",
        "admin-coin-history": "screen-admin-coin-history",
        "admin-user-profile": "screen-admin-user-profile",
        "add-coins": "screen-add-coins"
      };
      return go(map[navBtn.dataset.nav] || "screen-home");
    }

    const policy = e.target.closest("[data-policy]");
    if (policy) {
      e.preventDefault();
      toast(`${policy.dataset.policy} — placeholder page (UI demo).`);
    }
  });

  let editImageData = null;
  const openEditTask = number => {
    const t = tasks.find(x => x.number === Number(number));
    if (!t) return;
    editImageData = null;
    document.getElementById("et-number").value = t.number;
    document.getElementById("et-number").dataset.orig = t.number;
    document.getElementById("et-title").value = t.title;
    document.getElementById("et-reward").value = t.reward;
    document.getElementById("et-url").value = t.url;
    document.getElementById("et-description").value = t.description;
    document.getElementById("et-todo").value = t.todo.join("\n");
    document.getElementById("et-rules").value = t.rules.join("\n");
    const prev = document.getElementById("et-image-preview");
    prev.src = t.image;
    document.getElementById("et-error").hidden = true;
    go("screen-edit-task");
  };

  const lines = v => v.split("\n").map(s => s.trim()).filter(Boolean);

  document.getElementById("form-edit-task").addEventListener("submit", e => {
    e.preventDefault();
    const err = document.getElementById("et-error");
    err.hidden = true;
    const orig = Number(document.getElementById("et-number").dataset.orig);
    const t = tasks.find(x => x.number === orig);
    if (!t) return;
    const newNumber = Number(document.getElementById("et-number").value);
    const title = document.getElementById("et-title").value.trim();
    const reward = Number(document.getElementById("et-reward").value);
    const url = document.getElementById("et-url").value.trim();
    const description = document.getElementById("et-description").value.trim();
    if (!newNumber || !title || !description) {
      err.textContent = "Task number, title and description are required.";
      err.hidden = false;
      return;
    }
    if (tasks.some(x => x.number === newNumber && x.number !== orig)) {
      err.textContent = "Task number already exists. Use a unique number.";
      err.hidden = false;
      return;
    }
    Object.assign(t, {
      number: newNumber, title, reward, url, description,
      todo: lines(document.getElementById("et-todo").value),
      rules: lines(document.getElementById("et-rules").value),
      image: editImageData || t.image
    });
    save("tasks", tasks);
    renderAdminTasks();
    toast("Task updated successfully.");
    go("screen-admin-task-details");
  });

  const readImage = (inputId, cb) => {
    const file = document.getElementById(inputId).files[0];
    if (!file) return cb(null);
    const reader = new FileReader();
    reader.onload = ev => cb(ev.target.result);
    reader.readAsDataURL(file);
  };

  document.getElementById("et-image").addEventListener("change", () => {
    readImage("et-image", data => {
      if (data) {
        editImageData = data;
        document.getElementById("et-image-preview").src = data;
      }
    });
  });

  let addImageData = null;
  document.getElementById("at-image").addEventListener("change", () => {
    readImage("at-image", data => {
      addImageData = data;
      const wrap = document.getElementById("at-image-preview-wrap");
      if (data) {
        document.getElementById("at-image-preview").src = data;
        wrap.hidden = false;
      }
    });
  });

  document.getElementById("form-add-task").addEventListener("submit", e => {
    e.preventDefault();
    const err = document.getElementById("at-error");
    err.hidden = true;
    const number = Number(document.getElementById("at-number").value);
    const title = document.getElementById("at-title").value.trim();
    const reward = Number(document.getElementById("at-reward").value) || 0;
    const url = document.getElementById("at-url").value.trim();
    const description = document.getElementById("at-description").value.trim();
    if (!number || !title || !description) {
      err.textContent = "Task number, title and description are required.";
      err.hidden = false;
      return;
    }
    if (tasks.some(x => x.number === number)) {
      err.textContent = "Task number already exists. Use a unique number.";
      err.hidden = false;
      return;
    }
    tasks.push({
      number, title, reward, url, description,
      image: addImageData || taskImage(String(number), "#e0e7ff"),
      todo: lines(document.getElementById("at-todo").value),
      rules: lines(document.getElementById("at-rules").value)
    });
    save("tasks", tasks);
    addImageData = null;
    e.target.reset();
    document.getElementById("at-image-preview-wrap").hidden = true;
    toast("Task added successfully.");
    go("screen-home");
  });

  /* ---------- Admin: user search / add coins ---------- */
  const clearUserSearch = () => {
    document.getElementById("admin-user-search").value = "";
    document.getElementById("admin-user-results").innerHTML =
      `<div class="empty-state">Search a user by User ID or Name.</div>`;
  };

  const renderUserSearch = () => {
    const q = document.getElementById("admin-user-search").value.trim().toLowerCase();
    const box = document.getElementById("admin-user-results");
    box.innerHTML = "";
    if (!q) return clearUserSearch();
    const matches = users.filter(u => u.id.toLowerCase().includes(q) || u.name.toLowerCase().includes(q));
    if (!matches.length) {
      box.innerHTML = `<div class="empty-state">No matching user found.</div>`;
      return;
    }
    matches.forEach(u => {
      const card = document.createElement("div");
      card.className = "task-card";
      card.innerHTML = `
        <h3>${escapeHtml(u.name)}</h3>
        <p>User ID: ${u.id} · ${escapeHtml(u.country || "")} ${escapeHtml(u.state || "")}</p>
        <div class="task-card-foot">
          <span class="coin-badge">🪙 ${u.coins} Coins</span>
          <button class="btn btn-primary btn-sm" data-user="${u.id}">Open Profile</button>
        </div>`;
      box.appendChild(card);
    });
  };

  document.getElementById("btn-user-search").addEventListener("click", renderUserSearch);
  document.getElementById("admin-user-search").addEventListener("input", renderUserSearch);

  document.addEventListener("click", e => {
    const userBtn = e.target.closest("[data-user]");
    if (userBtn) {
      searchedUser = users.find(u => u.id === userBtn.dataset.user) || null;
      go("screen-admin-user-profile");
    }
  });

  const renderAdminUserProfile = () => {
    if (!searchedUser) return go("screen-add-coins");
    document.getElementById("aup-name").textContent = searchedUser.name;
    document.getElementById("aup-userid").textContent = searchedUser.id;
    document.getElementById("aup-country").textContent = searchedUser.country || "-";
    document.getElementById("aup-state").textContent = searchedUser.state || "-";
    document.getElementById("aup-coins").textContent = searchedUser.coins;
  };

  document.getElementById("form-add-coins").addEventListener("submit", e => {
    e.preventDefault();
    if (!searchedUser) return;
    const err = document.getElementById("ac-error");
    err.hidden = true;
    const amount = Number(document.getElementById("ac-amount").value);
    const reason = document.getElementById("ac-reason").value.trim() || "Task approved";
    if (!amount || amount <= 0) {
      err.textContent = "Enter a valid coin amount.";
      err.hidden = false;
      return;
    }
    searchedUser.coins += amount;
    searchedUser.history.push({
      ...nowStamp(),
      action: "added",
      amount,
      reason,
      balance: searchedUser.coins
    });
    save("users", users);
    document.getElementById("aup-coins").textContent = searchedUser.coins;
    e.target.reset();
    toast("Coin added successfully.");
  });

  /* ---------- Password eye toggles ---------- */
  document.querySelectorAll(".eye-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const input = document.getElementById(btn.dataset.eye);
      input.type = input.type === "password" ? "text" : "password";
    });
  });

  /* ---------- Utils ---------- */
  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  /* ---------- Init ---------- */
  renderHome();
})();

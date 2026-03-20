let SERVER_IP = "ls.lucystudio.kr:50270";

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value || "";
}

function setInputPlaceholder(id, value) {
  const el = document.getElementById(id);
  if (el) el.placeholder = value || "";
}

function renderList(id, items) {
  const list = document.getElementById(id);
  if (!list) return;
  list.innerHTML = "";

  (Array.isArray(items) ? items : []).forEach((item) => {
    const li = document.createElement("li");
    li.textContent = item;
    list.appendChild(li);
  });
}

function copyIP() {
  navigator.clipboard.writeText(SERVER_IP)
    .then(() => alert("서버 주소가 복사되었습니다: " + SERVER_IP))
    .catch(() => alert("복사에 실패했습니다."));
}

function scrollToApply() {
  document.getElementById("apply").scrollIntoView({ behavior: "smooth" });
}

function renderAlerts(alerts) {
  const wrap = document.getElementById("top-alerts");
  if (!wrap) return;

  if (!Array.isArray(alerts) || alerts.length === 0) {
    wrap.innerHTML = "";
    wrap.style.display = "none";
    return;
  }

  wrap.style.display = "block";
  wrap.innerHTML = alerts.map((item) => {
    const type = item.status === "accepted" ? "alert-accepted" : item.status === "rejected" ? "alert-rejected" : "alert-pending";
    return `<div class="top-alert ${type}">${item.message}</div>`;
  }).join("");
}

async function loadAlerts() {
  try {
    const res = await fetch("/api/my-alerts");
    const data = await res.json();
    renderAlerts(data.alerts || []);
  } catch (error) {
    console.error(error);
  }
}

async function loadSettings() {
  const res = await fetch("/api/settings");
  const data = await res.json();

  SERVER_IP = data.serverAddress || SERVER_IP;

  document.title = data.heroTitle || "레전드야생 서버";
  setText("brand-text", data.brand);
  setText("nav-home", data.navHome);
  setText("nav-info", data.navInfo);
  setText("nav-apply", data.navApply);
  setText("badge-text", data.badge);
  setText("hero-title", data.heroTitle);
  setText("home-desc", data.homeDescription);
  setText("copy-btn", data.copyButtonText);
  setText("apply-btn", data.applyButtonText);
  setText("server-address-label", data.serverAddressLabel);
  setText("server-status-label", data.serverStatusLabel);
  setText("server-online-count-label", data.serverOnlineCountLabel);
  setText("server-pending-count-label", data.serverPendingCountLabel);
  setText("server-accepted-count-label", data.serverAcceptedCountLabel);
  setText("server-ip", data.serverAddress);
  setText("info-title", data.infoTitle);
  setText("guide-title", data.guideTitle);
  setText("join-mini-title", data.joinMiniTitle);
  setText("join-title", data.joinTitle);
  setText("apply-desc", data.applyDescription);
  setText("player-name-label", data.playerNameLabel);
  setText("submit-btn", data.submitButtonText);
  setInputPlaceholder("playerName", data.playerNamePlaceholder);

  renderList("features-list", data.features);
  renderList("guides-list", data.guides);
}

async function loadPublicStats() {
  const res = await fetch("/api/public-stats");
  const data = await res.json();

  setText("server-status", data.statusText || "확인 실패");
  setText("server-online-count", `${Number(data.onlineCount || 0)}명`);
  setText("server-pending-count", `${Number(data.pendingCount || 0)}명`);
  setText("server-accepted-count", `${Number(data.acceptedCount || 0)}명`);
}

async function submitApplication(event) {
  event.preventDefault();

  const playerName = document.getElementById("playerName").value.trim();
  const messageEl = document.getElementById("apply-message");

  if (!playerName) {
    messageEl.textContent = "닉네임을 입력해주세요.";
    return;
  }

  try {
    const res = await fetch("/api/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerName })
    });

    const data = await res.json();
    messageEl.textContent = data.message || (res.ok ? "신청이 완료되었습니다." : "신청에 실패했습니다.");

    if (res.ok) {
      document.getElementById("apply-form").reset();
      await loadPublicStats();
      await loadAlerts();
    }
  } catch {
    messageEl.textContent = "서버 연결 중 오류가 발생했습니다.";
  }
}

document.getElementById("apply-form").addEventListener("submit", submitApplication);

(async function init() {
  try {
    await loadSettings();
    await loadPublicStats();
    await loadAlerts();
  } catch (error) {
    console.error(error);
  }
})();

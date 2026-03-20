function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function statusClassName(status) {
  return status === "accepted"
    ? "accepted"
    : status === "rejected"
    ? "rejected"
    : "pending";
}

function statusText(status) {
  return status === "accepted" ? "수락" : status === "rejected" ? "거절" : "보류";
}

function getCheckedValues(name) {
  return Array.from(document.querySelectorAll(`input[name="${name}"]:checked`)).map((el) => el.value);
}

async function apiPost(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  const data = await res.json().catch(() => ({}));
  alert(data.message || (res.ok ? "완료" : "실패"));
  return { res, data };
}

async function loadApplications() {
  const wrap = document.getElementById("applications");

  try {
    const res = await fetch("/api/applications");
    const data = await res.json();

    if (!res.ok) {
      wrap.innerHTML = `<p>${escapeHtml(data.message || "불러오기 실패")}</p>`;
      return;
    }

    if (!Array.isArray(data) || data.length === 0) {
      wrap.innerHTML = "<p>아직 신청자가 없습니다.</p>";
      return;
    }

    const rows = data.map((item, index) => `
      <tr>
        <td><input type="checkbox" name="appSelect" value="${escapeHtml(item.id)}" /></td>
        <td>${index + 1}</td>
        <td>${escapeHtml(item.playerName)}</td>
        <td>
          <div class="ip-edit-wrap">
            <input id="ip-edit-${escapeHtml(item.id)}" value="${escapeHtml(item.ip)}" />
            <button onclick="updateApplicationIp('${escapeHtml(item.id)}')">IP 수정</button>
          </div>
        </td>
        <td class="${statusClassName(item.status)}">${statusText(item.status)}</td>
        <td>${new Date(item.createdAt).toLocaleString("ko-KR")}</td>
        <td>
          <div class="action-stack">
            <button onclick="updateStatus('${escapeHtml(item.id)}', 'accepted')">수락</button>
            <button onclick="updateStatus('${escapeHtml(item.id)}', 'rejected')">거절</button>
            <button onclick="banByIp('${escapeHtml(item.ip)}')">IP 차단</button>
          </div>
        </td>
      </tr>
    `).join("");

    wrap.innerHTML = `
      <div class="toolbar-row">
        <button onclick="confirmDeleteSelected()">선택 삭제</button>
      </div>
      <table>
        <thead>
          <tr>
            <th>선택</th>
            <th>번호</th>
            <th>닉네임</th>
            <th>IP / 수정</th>
            <th>상태</th>
            <th>신청 시간</th>
            <th>관리</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  } catch (error) {
    console.error(error);
    wrap.innerHTML = "<p>불러오기 실패</p>";
  }
}

async function loadTrash() {
  const wrap = document.getElementById("trashApplications");

  try {
    const res = await fetch("/api/admin/trash");
    const data = await res.json();

    if (!res.ok) {
      wrap.innerHTML = `<p>${escapeHtml(data.message || "불러오기 실패")}</p>`;
      return;
    }

    const countEl = document.getElementById("trashCount");
    if (countEl) countEl.textContent = `${Array.isArray(data) ? data.length : 0}/100`;

    if (!Array.isArray(data) || data.length === 0) {
      wrap.innerHTML = "<p>휴지통이 비어 있습니다.</p>";
      return;
    }

    const rows = data.map((item, index) => `
      <tr>
        <td><input type="checkbox" name="trashSelect" value="${escapeHtml(item.id)}" /></td>
        <td>${index + 1}</td>
        <td>${escapeHtml(item.playerName)}</td>
        <td>${escapeHtml(item.ip)}</td>
        <td class="${statusClassName(item.deletedFromStatus || item.status)}">${statusText(item.deletedFromStatus || item.status)}</td>
        <td>${item.deletedAt ? new Date(item.deletedAt).toLocaleString("ko-KR") : "-"}</td>
        <td>
          <div class="action-stack">
            <button onclick="restoreOne('${escapeHtml(item.id)}')">복원</button>
            <button onclick="deletePermanentlyOne('${escapeHtml(item.id)}')">완전 삭제</button>
          </div>
        </td>
      </tr>
    `).join("");

    wrap.innerHTML = `
      <div class="toolbar-row">
        <button onclick="restoreSelected()">선택 복원</button>
        <button onclick="deleteSelectedPermanently()">선택 완전 삭제</button>
      </div>
      <table>
        <thead>
          <tr>
            <th>선택</th>
            <th>번호</th>
            <th>닉네임</th>
            <th>IP</th>
            <th>삭제 전 상태</th>
            <th>휴지통 이동 시간</th>
            <th>관리</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  } catch (error) {
    console.error(error);
    wrap.innerHTML = "<p>불러오기 실패</p>";
  }
}

async function updateStatus(id, status) {
  await apiPost("/api/admin/application-status", { id, status });
  loadAll();
}

async function updateApplicationIp(id) {
  const input = document.getElementById(`ip-edit-${id}`);
  const ip = input ? input.value.trim() : "";
  if (!ip) return alert("수정할 IP를 입력해주세요.");

  await apiPost("/api/admin/application-ip", { id, ip });
  loadAll();
}

function confirmDeleteSelected() {
  const ids = getCheckedValues("appSelect");
  if (ids.length === 0) return alert("삭제할 신청을 선택해주세요.");
  if (!confirm("확인 후 삭제 하시겠습니까?")) return;
  deleteSelected(ids);
}

async function deleteSelected(ids) {
  await apiPost("/api/admin/delete-applications", { ids });
  loadAll();
}

async function restoreOne(id) {
  await apiPost("/api/admin/restore-applications", { ids: [id] });
  loadAll();
}

async function deletePermanentlyOne(id) {
  if (!confirm("이 항목을 완전히 삭제하시겠습니까?")) return;
  await apiPost("/api/admin/permanent-delete-applications", { ids: [id] });
  loadAll();
}

async function restoreSelected() {
  const ids = getCheckedValues("trashSelect");
  if (ids.length === 0) return alert("복원할 신청을 선택해주세요.");
  await apiPost("/api/admin/restore-applications", { ids });
  loadAll();
}

async function deleteSelectedPermanently() {
  const ids = getCheckedValues("trashSelect");
  if (ids.length === 0) return alert("완전 삭제할 신청을 선택해주세요.");
  if (!confirm("선택한 항목을 완전히 삭제하시겠습니까?")) return;
  await apiPost("/api/admin/permanent-delete-applications", { ids });
  loadAll();
}

async function banIp() {
  const ip = document.getElementById("banIpInput").value.trim();
  if (!ip) return alert("IP를 입력해주세요.");

  await apiPost("/api/admin/ban-ip", { ip });
  document.getElementById("banIpInput").value = "";
  loadBannedIps();
}

async function banByIp(ip) {
  await apiPost("/api/admin/ban-ip", { ip });
  loadBannedIps();
}

async function unbanIp(ip) {
  await apiPost("/api/admin/unban-ip", { ip });
  loadBannedIps();
}

async function loadBannedIps() {
  const wrap = document.getElementById("bannedIps");

  try {
    const res = await fetch("/api/admin/banned-ips");
    const data = await res.json();

    if (!res.ok) {
      wrap.innerHTML = `<p>${escapeHtml(data.message || "불러오기 실패")}</p>`;
      return;
    }

    if (!Array.isArray(data) || data.length === 0) {
      wrap.innerHTML = "<p>차단된 IP가 없습니다.</p>";
      return;
    }

    wrap.innerHTML = data.map((ip) => `
      <div class="ban-item">
        <span>${escapeHtml(ip)}</span>
        <button onclick="unbanIp('${escapeHtml(ip)}')">차단 해제</button>
      </div>
    `).join("");
  } catch (error) {
    console.error(error);
    wrap.innerHTML = "<p>불러오기 실패</p>";
  }
}

function setValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value ?? "";
}

async function loadSettings() {
  try {
    const res = await fetch("/api/settings");
    const data = await res.json();

    setValue("brand", data.brand);
    setValue("navHome", data.navHome);
    setValue("navInfo", data.navInfo);
    setValue("navApply", data.navApply);
    setValue("badge", data.badge);
    setValue("heroTitle", data.heroTitle);
    setValue("homeDescription", data.homeDescription);
    setValue("copyButtonText", data.copyButtonText);
    setValue("applyButtonText", data.applyButtonText);
    setValue("serverAddressLabel", data.serverAddressLabel);
    setValue("serverStatusLabel", data.serverStatusLabel);
    setValue("serverOnlineCountLabel", data.serverOnlineCountLabel);
    setValue("serverPendingCountLabel", data.serverPendingCountLabel);
    setValue("serverAcceptedCountLabel", data.serverAcceptedCountLabel);
    setValue("serverAddress", data.serverAddress);
    setValue("infoTitle", data.infoTitle);
    setValue("guideTitle", data.guideTitle);
    setValue("featuresText", (data.features || []).join("\n"));
    setValue("guidesText", (data.guides || []).join("\n"));
    setValue("joinMiniTitle", data.joinMiniTitle);
    setValue("joinTitle", data.joinTitle);
    setValue("applyDescription", data.applyDescription);
    setValue("playerNameLabel", data.playerNameLabel);
    setValue("playerNamePlaceholder", data.playerNamePlaceholder);
    setValue("submitButtonText", data.submitButtonText);
    setValue("serverStatusMode", data.serverStatusMode);
    setValue("manualOnline", String(data.manualOnline));
    setValue("manualOnlineCount", data.manualOnlineCount);
    setValue("manualMaxCount", data.manualMaxCount);
    setValue("manualPingText", data.manualPingText);
    setValue("manualStatusText", data.manualStatusText);
    setValue("pendingCountMode", data.pendingCountMode);
    setValue("manualPendingCount", data.manualPendingCount);
  } catch (error) {
    console.error(error);
  }
}

async function saveSettings() {
  const payload = {
    brand: document.getElementById("brand").value,
    navHome: document.getElementById("navHome").value,
    navInfo: document.getElementById("navInfo").value,
    navApply: document.getElementById("navApply").value,
    badge: document.getElementById("badge").value,
    heroTitle: document.getElementById("heroTitle").value,
    homeDescription: document.getElementById("homeDescription").value,
    copyButtonText: document.getElementById("copyButtonText").value,
    applyButtonText: document.getElementById("applyButtonText").value,
    serverAddressLabel: document.getElementById("serverAddressLabel").value,
    serverStatusLabel: document.getElementById("serverStatusLabel").value,
    serverOnlineCountLabel: document.getElementById("serverOnlineCountLabel").value,
    serverPendingCountLabel: document.getElementById("serverPendingCountLabel").value,
    serverAcceptedCountLabel: document.getElementById("serverAcceptedCountLabel").value,
    serverAddress: document.getElementById("serverAddress").value,
    infoTitle: document.getElementById("infoTitle").value,
    guideTitle: document.getElementById("guideTitle").value,
    featuresText: document.getElementById("featuresText").value,
    guidesText: document.getElementById("guidesText").value,
    joinMiniTitle: document.getElementById("joinMiniTitle").value,
    joinTitle: document.getElementById("joinTitle").value,
    applyDescription: document.getElementById("applyDescription").value,
    playerNameLabel: document.getElementById("playerNameLabel").value,
    playerNamePlaceholder: document.getElementById("playerNamePlaceholder").value,
    submitButtonText: document.getElementById("submitButtonText").value,
    serverStatusMode: document.getElementById("serverStatusMode").value,
    manualOnline: document.getElementById("manualOnline").value,
    manualOnlineCount: document.getElementById("manualOnlineCount").value,
    manualMaxCount: document.getElementById("manualMaxCount").value,
    manualPingText: document.getElementById("manualPingText").value,
    manualStatusText: document.getElementById("manualStatusText").value,
    pendingCountMode: document.getElementById("pendingCountMode").value,
    manualPendingCount: document.getElementById("manualPendingCount").value
  };

  const res = await fetch("/api/admin/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  const data = await res.json();
  document.getElementById("settingsMessage").textContent = data.message || "저장 완료";
}

function loadAll() {
  loadApplications();
  loadTrash();
  loadBannedIps();
  loadSettings();
}

loadAll();

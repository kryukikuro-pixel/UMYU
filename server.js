const express = require("express");
const path = require("path");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 3000;

const MAX_APPLICATIONS_PER_IP = 2;
const MAX_TRASH_ITEMS = 100;
const ALLOWED_IPS = (process.env.ALLOWED_IPS || "220.89.72.182,127.0.0.1,::1")
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean);

const DEFAULT_SETTINGS = {
  brand: "레전드야생",
  navHome: "홈",
  navInfo: "서버정보",
  navApply: "가입신청",
  badge: "KOREAN MINECRAFT SERVER",
  heroTitle: "레전드야생 서버",
  homeDescription: "깔끔한 시스템과 안정적인 운영을 목표로 하는 한국 마인크래프트 서버입니다.",
  copyButtonText: "서버 주소 복사",
  applyButtonText: "가입 신청하기",
  serverAddressLabel: "서버 주소",
  serverStatusLabel: "서버 상태",
  serverOnlineCountLabel: "현재 접속 인원",
  serverPendingCountLabel: "현재 대기 인원",
  serverAcceptedCountLabel: "접속 가능 인원",
  serverAddress: "ls.lucystudio.kr:50270",
  infoTitle: "서버 특징",
  guideTitle: "접속 안내",
  features: [
    "깔끔한 디자인",
    "안정적인 운영",
    "한국 유저 중심",
    "가입 신청 시스템 지원"
  ],
  guides: [
    "버전: 1.21.x",
    "서버 주소 복사 후 멀티플레이에서 추가",
    "닉네임 신청 후 관리자가 확인"
  ],
  joinMiniTitle: "JOIN REQUEST",
  joinTitle: "가입 신청",
  applyDescription: "아래에 마인크래프트 닉네임을 입력하면 관리자가 확인할 수 있습니다.",
  playerNameLabel: "마인크래프트 닉네임",
  playerNamePlaceholder: "예: KR_Yuki",
  submitButtonText: "신청 보내기",
  serverStatusMode: "auto",
  manualOnline: true,
  manualOnlineCount: 0,
  manualMaxCount: 100,
  manualPingText: "확인 불가",
  manualStatusText: "점검 중",
  pendingCountMode: "auto",
  manualPendingCount: 0
};

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL 환경변수가 필요합니다.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

app.set("trust proxy", true);
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

function normalizeIp(ip) {
  if (!ip) return "";
  if (ip.startsWith("::ffff:")) return ip.replace("::ffff:", "");
  return ip;
}

function isAdminIp(ip) {
  return ALLOWED_IPS.includes(normalizeIp(ip));
}

function generateId() {
  return Date.now() + "_" + Math.random().toString(36).slice(2, 10);
}

function toBool(value, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(v)) return true;
    if (["false", "0", "no", "off"].includes(v)) return false;
  }
  return fallback;
}

function toNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function cleanText(value, fallback = "") {
  return String(value ?? fallback).trim();
}

function splitLines(value, fallbackArray) {
  return String(value ?? fallbackArray.join("\n"))
    .split("\n")
    .map((v) => v.trim())
    .filter(Boolean);
}

function mapApplicationRow(row) {
  return {
    id: row.id,
    playerName: row.player_name,
    ip: row.ip,
    status: row.status,
    createdAt: row.created_at,
    processedAt: row.processed_at,
    deletedAt: row.deleted_at,
    deletedFromStatus: row.deleted_from_status
  };
}

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY,
      player_name TEXT NOT NULL,
      ip TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      processed_at TIMESTAMPTZ NULL,
      deleted_at TIMESTAMPTZ NULL,
      deleted_from_status TEXT NULL
    );
  `);

  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;`);
  await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS deleted_from_status TEXT NULL;`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS banned_ips (
      ip TEXT PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY,
      data JSONB NOT NULL
    );
  `);

  const existing = await pool.query("SELECT id FROM settings WHERE id = 1");
  if (existing.rowCount === 0) {
    await pool.query("INSERT INTO settings (id, data) VALUES (1, $1)", [DEFAULT_SETTINGS]);
  }

  await cleanupTrashOverflow();
}

async function cleanupTrashOverflow() {
  const result = await pool.query(`
    SELECT id
    FROM applications
    WHERE deleted_at IS NOT NULL
    ORDER BY deleted_at DESC, created_at DESC
    OFFSET $1
  `, [MAX_TRASH_ITEMS]);

  if (result.rowCount > 0) {
    const ids = result.rows.map((row) => row.id);
    await pool.query(`DELETE FROM applications WHERE id = ANY($1::text[])`, [ids]);
  }
}

async function getApplications({ trash = false } = {}) {
  const result = await pool.query(`
    SELECT id, player_name, ip, status, created_at, processed_at, deleted_at, deleted_from_status
    FROM applications
    WHERE deleted_at IS ${trash ? "NOT NULL" : "NULL"}
    ORDER BY ${trash ? "deleted_at DESC, created_at DESC" : "created_at DESC"}
  `);

  return result.rows.map(mapApplicationRow);
}

async function getPendingCount() {
  const result = await pool.query("SELECT COUNT(*)::int AS count FROM applications WHERE status = 'pending' AND deleted_at IS NULL");
  return result.rows[0]?.count || 0;
}

async function getAcceptedCount() {
  const result = await pool.query("SELECT COUNT(*)::int AS count FROM applications WHERE status = 'accepted' AND deleted_at IS NULL");
  return result.rows[0]?.count || 0;
}

async function getBannedIps() {
  const result = await pool.query("SELECT ip FROM banned_ips ORDER BY created_at DESC, ip ASC");
  return result.rows.map((row) => row.ip);
}

async function addBannedIp(ip) {
  await pool.query("INSERT INTO banned_ips (ip) VALUES ($1) ON CONFLICT (ip) DO NOTHING", [ip]);
}

async function removeBannedIp(ip) {
  await pool.query("DELETE FROM banned_ips WHERE ip = $1", [ip]);
}

async function getSettings() {
  const result = await pool.query("SELECT data FROM settings WHERE id = 1");
  const saved = result.rows[0]?.data || {};
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    features: Array.isArray(saved.features) ? saved.features : DEFAULT_SETTINGS.features,
    guides: Array.isArray(saved.guides) ? saved.guides : DEFAULT_SETTINGS.guides
  };
}

async function saveSettings(data) {
  await pool.query(
    `INSERT INTO settings (id, data) VALUES (1, $1)
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
    [data]
  );
}

async function fetchMinecraftStatus(address) {
  const url = `https://api.mcsrvstat.us/2/${encodeURIComponent(address)}`;
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`상태 조회 실패: ${response.status}`);
  }

  const data = await response.json();
  if (!data.online) {
    return {
      online: false,
      statusText: "오프라인",
      onlineCount: 0,
      maxCount: 0,
      pingText: "확인 불가"
    };
  }

  const onlineCount = Number(data.players?.online ?? 0);
  const maxCount = Number(data.players?.max ?? 0);
  const pingText = data.debug?.ping ? `${data.debug.ping}ms` : "확인 불가";

  return {
    online: true,
    statusText: `온라인 (${onlineCount}/${maxCount}) · 핑 ${pingText}`,
    onlineCount,
    maxCount,
    pingText
  };
}

app.get("/api/settings", async (req, res) => {
  try {
    res.json(await getSettings());
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "설정을 불러오지 못했습니다." });
  }
});

app.get("/api/public-stats", async (req, res) => {
  try {
    const settings = await getSettings();
    const autoPendingCount = await getPendingCount();
    const acceptedCount = await getAcceptedCount();

    let statusData;
    if (settings.serverStatusMode === "manual") {
      statusData = {
        online: !!settings.manualOnline,
        statusText: settings.manualStatusText || (settings.manualOnline ? "온라인" : "오프라인"),
        onlineCount: toNumber(settings.manualOnlineCount, 0),
        maxCount: toNumber(settings.manualMaxCount, 0),
        pingText: settings.manualPingText || "확인 불가"
      };
    } else {
      try {
        statusData = await fetchMinecraftStatus(settings.serverAddress);
      } catch (error) {
        console.error("자동 상태 조회 실패:", error.message);
        statusData = {
          online: !!settings.manualOnline,
          statusText: settings.manualStatusText || "확인 실패",
          onlineCount: toNumber(settings.manualOnlineCount, 0),
          maxCount: toNumber(settings.manualMaxCount, 0),
          pingText: settings.manualPingText || "확인 불가"
        };
      }
    }

    const pendingCount = settings.pendingCountMode === "manual"
      ? toNumber(settings.manualPendingCount, 0)
      : autoPendingCount;

    res.json({
      serverAddress: settings.serverAddress,
      statusText: statusData.statusText,
      online: statusData.online,
      onlineCount: statusData.onlineCount,
      maxCount: statusData.maxCount,
      pingText: statusData.pingText,
      pendingCount,
      acceptedCount
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "상태를 불러오지 못했습니다." });
  }
});

app.get("/api/my-alerts", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    const result = await pool.query(`
      SELECT id, player_name, status, processed_at, created_at
      FROM applications
      WHERE ip = $1 AND deleted_at IS NULL
      ORDER BY created_at DESC
    `, [clientIp]);

    const alerts = result.rows.map((row) => ({
      id: row.id,
      playerName: row.player_name,
      status: row.status,
      message:
        row.status === "accepted"
          ? `${row.player_name} 서버 접속이 가능합니다!`
          : row.status === "rejected"
          ? `${row.player_name} 서버 접속이 거절 되었습니다.`
          : `${row.player_name} 서버 접속이 보류 상태입니다.`,
      processedAt: row.processed_at,
      createdAt: row.created_at
    }));

    res.json({ alerts });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "알림을 불러오지 못했습니다." });
  }
});

app.post("/api/apply", async (req, res) => {
  try {
    const { playerName } = req.body;
    const clientIp = normalizeIp(req.ip);
    const bannedIps = await getBannedIps();

    if (bannedIps.includes(clientIp)) {
      return res.status(403).json({ message: "차단된 IP이므로 가입 신청을 할 수 없습니다." });
    }

    if (!playerName || typeof playerName !== "string") {
      return res.status(400).json({ message: "닉네임이 올바르지 않습니다." });
    }

    const trimmedName = playerName.trim();

    if (trimmedName.length < 2 || trimmedName.length > 16) {
      return res.status(400).json({ message: "닉네임은 2자 이상 16자 이하만 가능합니다." });
    }

    if (!/^[a-zA-Z0-9_]+$/.test(trimmedName)) {
      return res.status(400).json({ message: "닉네임은 영문, 숫자, 밑줄(_)만 사용할 수 있습니다." });
    }

    const sameIpPendingResult = await pool.query(
      "SELECT COUNT(*)::int AS count FROM applications WHERE ip = $1 AND status = 'pending' AND deleted_at IS NULL",
      [clientIp]
    );
    const sameIpPendingCount = sameIpPendingResult.rows[0]?.count || 0;

    if (sameIpPendingCount >= MAX_APPLICATIONS_PER_IP) {
      return res.status(429).json({
        message: "한 IP당 대기 중인 가입 신청은 최대 2개까지만 가능합니다."
      });
    }

    const sameNameResult = await pool.query(
      "SELECT 1 FROM applications WHERE LOWER(player_name) = LOWER($1) AND status = 'pending' AND deleted_at IS NULL LIMIT 1",
      [trimmedName]
    );

    if (sameNameResult.rowCount > 0) {
      return res.status(409).json({ message: "이미 대기 중인 같은 닉네임 신청이 있습니다." });
    }

    await pool.query(
      `INSERT INTO applications (id, player_name, ip, status, created_at)
       VALUES ($1, $2, $3, 'pending', NOW())`,
      [generateId(), trimmedName, clientIp]
    );

    return res.json({
      message: `가입 신청이 정상적으로 접수되었습니다. (${sameIpPendingCount + 1}/${MAX_APPLICATIONS_PER_IP})`
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "가입 신청 처리 중 오류가 발생했습니다." });
  }
});

app.get("/api/applications", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    return res.json(await getApplications({ trash: false }));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "신청 목록을 불러오지 못했습니다." });
  }
});

app.get("/api/admin/trash", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    return res.json(await getApplications({ trash: true }));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "휴지통을 불러오지 못했습니다." });
  }
});

app.get("/api/admin/banned-ips", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    return res.json(await getBannedIps());
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "차단 IP를 불러오지 못했습니다." });
  }
});

app.post("/api/admin/ban-ip", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    const targetIp = normalizeIp(req.body.ip);
    if (!targetIp) {
      return res.status(400).json({ message: "차단할 IP가 올바르지 않습니다." });
    }

    await addBannedIp(targetIp);
    return res.json({ message: "IP가 차단되었습니다." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "IP 차단 중 오류가 발생했습니다." });
  }
});

app.post("/api/admin/unban-ip", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    const targetIp = normalizeIp(req.body.ip);
    await removeBannedIp(targetIp);
    return res.json({ message: "IP 차단이 해제되었습니다." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "IP 차단 해제 중 오류가 발생했습니다." });
  }
});

app.post("/api/admin/application-status", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    const { id, status } = req.body;
    if (!id || !["accepted", "rejected"].includes(status)) {
      return res.status(400).json({ message: "요청 값이 올바르지 않습니다." });
    }

    const result = await pool.query(
      `UPDATE applications
       SET status = $1, processed_at = NOW()
       WHERE id = $2 AND deleted_at IS NULL
       RETURNING id`,
      [status, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "신청을 찾을 수 없습니다." });
    }

    return res.json({
      message: status === "accepted" ? "신청을 수락했습니다." : "신청을 거절했습니다."
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "신청 처리 중 오류가 발생했습니다." });
  }
});

app.post("/api/admin/application-ip", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    const { id, ip } = req.body || {};
    const nextIp = normalizeIp(ip);

    if (!id || !nextIp) {
      return res.status(400).json({ message: "수정할 항목과 IP를 확인해주세요." });
    }

    const result = await pool.query(
      `UPDATE applications
       SET ip = $1
       WHERE id = $2
       RETURNING id`,
      [nextIp, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "신청을 찾을 수 없습니다." });
    }

    return res.json({ message: "IP가 수정되었습니다." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "IP 수정 중 오류가 발생했습니다." });
  }
});

app.post("/api/admin/delete-applications", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      return res.status(400).json({ message: "삭제할 신청을 선택해주세요." });
    }

    await pool.query(
      `UPDATE applications
       SET deleted_at = NOW(),
           deleted_from_status = status
       WHERE id = ANY($1::text[]) AND deleted_at IS NULL`,
      [ids]
    );

    await cleanupTrashOverflow();
    return res.json({ message: "선택한 신청이 휴지통으로 이동되었습니다." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "삭제 처리 중 오류가 발생했습니다." });
  }
});

app.post("/api/admin/restore-applications", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      return res.status(400).json({ message: "복원할 신청을 선택해주세요." });
    }

    await pool.query(
      `UPDATE applications
       SET deleted_at = NULL,
           deleted_from_status = NULL,
           status = COALESCE(deleted_from_status, status)
       WHERE id = ANY($1::text[]) AND deleted_at IS NOT NULL`,
      [ids]
    );

    return res.json({ message: "선택한 신청이 복원되었습니다." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "복원 중 오류가 발생했습니다." });
  }
});

app.post("/api/admin/permanent-delete-applications", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      return res.status(400).json({ message: "완전 삭제할 신청을 선택해주세요." });
    }

    await pool.query(
      `DELETE FROM applications
       WHERE id = ANY($1::text[]) AND deleted_at IS NOT NULL`,
      [ids]
    );

    return res.json({ message: "선택한 신청이 완전히 삭제되었습니다." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "완전 삭제 중 오류가 발생했습니다." });
  }
});

app.post("/api/admin/settings", async (req, res) => {
  try {
    const clientIp = normalizeIp(req.ip);
    if (!isAdminIp(clientIp)) {
      return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
    }

    const current = await getSettings();
    const body = req.body || {};

    const next = {
      brand: cleanText(body.brand, current.brand),
      navHome: cleanText(body.navHome, current.navHome),
      navInfo: cleanText(body.navInfo, current.navInfo),
      navApply: cleanText(body.navApply, current.navApply),
      badge: cleanText(body.badge, current.badge),
      heroTitle: cleanText(body.heroTitle, current.heroTitle),
      homeDescription: cleanText(body.homeDescription, current.homeDescription),
      copyButtonText: cleanText(body.copyButtonText, current.copyButtonText),
      applyButtonText: cleanText(body.applyButtonText, current.applyButtonText),
      serverAddressLabel: cleanText(body.serverAddressLabel, current.serverAddressLabel),
      serverStatusLabel: cleanText(body.serverStatusLabel, current.serverStatusLabel),
      serverOnlineCountLabel: cleanText(body.serverOnlineCountLabel, current.serverOnlineCountLabel),
      serverPendingCountLabel: cleanText(body.serverPendingCountLabel, current.serverPendingCountLabel),
      serverAcceptedCountLabel: cleanText(body.serverAcceptedCountLabel, current.serverAcceptedCountLabel),
      serverAddress: cleanText(body.serverAddress, current.serverAddress),
      infoTitle: cleanText(body.infoTitle, current.infoTitle),
      guideTitle: cleanText(body.guideTitle, current.guideTitle),
      features: splitLines(body.featuresText, current.features),
      guides: splitLines(body.guidesText, current.guides),
      joinMiniTitle: cleanText(body.joinMiniTitle, current.joinMiniTitle),
      joinTitle: cleanText(body.joinTitle, current.joinTitle),
      applyDescription: cleanText(body.applyDescription, current.applyDescription),
      playerNameLabel: cleanText(body.playerNameLabel, current.playerNameLabel),
      playerNamePlaceholder: cleanText(body.playerNamePlaceholder, current.playerNamePlaceholder),
      submitButtonText: cleanText(body.submitButtonText, current.submitButtonText),
      serverStatusMode: ["auto", "manual"].includes(body.serverStatusMode) ? body.serverStatusMode : current.serverStatusMode,
      manualOnline: toBool(body.manualOnline, current.manualOnline),
      manualOnlineCount: Math.max(0, toNumber(body.manualOnlineCount, current.manualOnlineCount)),
      manualMaxCount: Math.max(0, toNumber(body.manualMaxCount, current.manualMaxCount)),
      manualPingText: cleanText(body.manualPingText, current.manualPingText),
      manualStatusText: cleanText(body.manualStatusText, current.manualStatusText),
      pendingCountMode: ["auto", "manual"].includes(body.pendingCountMode) ? body.pendingCountMode : current.pendingCountMode,
      manualPendingCount: Math.max(0, toNumber(body.manualPendingCount, current.manualPendingCount))
    };

    await saveSettings(next);
    return res.json({ message: "사이트 문구와 상태 설정이 저장되었습니다." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "설정 저장 중 오류가 발생했습니다." });
  }
});

app.get("/admin", (req, res) => {
  const clientIp = normalizeIp(req.ip);

  if (!isAdminIp(clientIp)) {
    return res.status(403).send(`
      <!DOCTYPE html>
      <html lang="ko">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>접근 불가</title>
        <link rel="stylesheet" href="/style.css" />
      </head>
      <body class="admin-page">
        <div class="admin-wrap">
          <div class="admin-card">
            <h1>접근 불가</h1>
            <p>허용된 IP에서만 관리자 페이지를 볼 수 있습니다.</p>
          </div>
        </div>
      </body>
      </html>
    `);
  }

  return res.sendFile(path.join(__dirname, "public", "admin.html"));
});

initDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log("서버 실행 중: http://localhost:" + PORT);
    });
  })
  .catch((error) => {
    console.error("DB 초기화 실패", error);
    process.exit(1);
  });

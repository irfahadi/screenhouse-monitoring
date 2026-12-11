/**
 * Kontrak MQTT model kolaborasi robot ↔ sistem monitoring melalui sink node
 * (proposal tesis, Tabel 3.3). Semua topik bisa diganti lewat env.
 *
 *   telemetry/env     sink → cloud   {h_id, n_id, seq, ts, sn, sm, ah, t, uv, n, p, k, ec, ph, st}
 *   mission/command   cloud → sink   {m_id, h_id, cmd, trays, crit_lvl, ts}
 *   mission/status    sink → cloud   {m_id, r_id, st, cur_tray, pct, bat, seq, ts}
 *   mission/result    sink → cloud   {m_id, h_id, tray_id, label, conf, h_cm, anom, seq, ts}
 *   actuator/control  sink → cloud   {h_id, act_id, action, dur_s, trig, seq, ts}
 *
 * Telemetri diterjemahkan ke bentuk internal lalu masuk jalur ingest yang sudah
 * ada (q.ingest → processing → persistence). Pesan misi & aktuasi masuk antrean
 * kerja q.collab yang dikonsumsi role `collaboration`.
 *
 * Penamaan node mengikuti konvensi repo: sink = `<h_id>-SINK`, tray = n_id apa
 * adanya (mis. "SH90-T01"), sehingga node_id di payload = node_code di DB.
 */

const TOPICS = {
  telemetry: process.env.COLLAB_TOPIC_TELEMETRY || "telemetry/env",
  command: process.env.COLLAB_TOPIC_COMMAND || "mission/command",
  status: process.env.COLLAB_TOPIC_STATUS || "mission/status",
  result: process.env.COLLAB_TOPIC_RESULT || "mission/result",
  actuator: process.env.COLLAB_TOPIC_ACTUATOR || "actuator/control",
};

const SINK_SUFFIX = process.env.COLLAB_SINK_SUFFIX ?? "-SINK";
const ENABLED = process.env.COLLAB_ENABLED !== "false";

/** Kode sink node dari house id (h_id). */
function sinkCodeOf(houseCode) {
  return `${houseCode}${SINK_SUFFIX}`;
}

/** Kebalikan sinkCodeOf: "SH90-SINK" → "SH90". */
function houseCodeOf(sinkCode) {
  const s = String(sinkCode || "");
  return SINK_SUFFIX && s.endsWith(SINK_SUFFIX) ? s.slice(0, -SINK_SUFFIX.length) : s;
}

/** Epoch detik/milidetik → milidetik; null bila tidak valid. */
function toMillis(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n < 1e11 ? n * 1000 : n;
}

/** Epoch → ISO, hanya bila masuk akal (tidak lebih dari 1 hari ke depan / 1 tahun ke belakang). */
function toIsoOrNull(ts) {
  const ms = toMillis(ts);
  if (ms == null) return null;
  const now = Date.now();
  if (ms > now + 86400e3 || ms < now - 365 * 86400e3) return null;
  return new Date(ms).toISOString();
}

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Kunci idempotensi — identik dengan spsbench (repo tesis) agar bisa dicocokkan. */
const idempKey = {
  telemetry: (m) => `${m.h_id}/${m.n_id}/tel/${m.seq}`,
  status: (m) => `${m.m_id}/${m.r_id}/st/${m.seq}`,
  result: (m) => `${m.h_id}/${m.m_id}/res/${m.seq}`,
  actuator: (m) => `${m.h_id}/${m.act_id}/act/${m.seq}`,
};

/** Normalisasi h_id perangkat ("GH01"/"gh01" → "SH90"). */
function normalizeHouseId(rawHouseId) {
  const s = String(rawHouseId).trim();
  return s.toUpperCase() === "GH01" ? "SH90" : s;
}

/** Normalisasi n_id angka (1 → "SH90-T01") ke format node_code di DB. */
function normalizeNodeId(rawNodeId, houseId) {
  if (typeof rawNodeId === "number" && Number.isInteger(rawNodeId) && rawNodeId >= 0) {
    return `${houseId}-T${String(rawNodeId).padStart(2, "0")}`;
  }
  const s = String(rawNodeId).trim();
  if (/^\d+$/.test(s)) {
    return `${houseId}-T${s.padStart(2, "0")}`;
  }
  return s;
}

/**
 * Terjemahkan telemetry/env (kunci ringkas) ke payload ingest internal.
 * sn → nutrient, sm → soil_moisture, ah → air_humidity, t/at → air_temperature, uv → uv_index.
 * n → nitrogen, p → phosphorus, k → potassium, ec → conductivity, ph → soil_ph, st → soil_temperature,
 * lux → light_intensity.
 */
function adaptTelemetry(msg) {
  if (!msg || !msg.h_id || msg.n_id == null || msg.n_id === "") return null;
  const houseId = normalizeHouseId(msg.h_id);
  const nodeId = normalizeNodeId(msg.n_id, houseId);
  return {
    node_id: nodeId,
    destination_id: sinkCodeOf(houseId),
    nutrient: num(msg.sn),
    soil_moisture: num(msg.sm),
    air_humidity: num(msg.ah),
    air_temperature: num(msg.t) ?? num(msg.at),
    uv_index: num(msg.uv),
    light_intensity: num(msg.lux),
    // Parameter tanah tambahan (NPK, EC, pH, suhu tanah)
    nitrogen: num(msg.n),
    phosphorus: num(msg.p),
    potassium: num(msg.k),
    conductivity: num(msg.ec),
    soil_ph: num(msg.ph),
    soil_temperature: num(msg.st),
    measured_at: toIsoOrNull(msg.ts),
    idemp_key: msg.seq != null ? idempKey.telemetry({ ...msg, h_id: houseId, n_id: nodeId }) : null,
  };
}

/** Topik → jenis pesan kolaborasi (atau null). Mendukung format direct maupun format ber-prefix sink node. */
function kindOf(topic) {
  if (!topic || typeof topic !== "string") return null;

  // 1. Cek exact match terhadap konfigurasi TOPICS
  for (const [kind, t] of Object.entries(TOPICS)) {
    if (t === topic) return kind;
  }

  // 2. Cek pola akhiran untuk mendukung prefix screenhouse (mis. gh01/mission/status atau gh01/agent/mission/status)
  if (topic.endsWith("/mission/command") || topic.endsWith("/command")) return "command";
  if (topic.endsWith("/mission/status") || topic.endsWith("/status")) return "status";
  if (topic.endsWith("/mission/result") || topic.endsWith("/result")) return "result";
  if (topic.endsWith("/telemetry/env") || topic.endsWith("/telemetry")) return "telemetry";
  if (topic.endsWith("/actuator/control") || topic.endsWith("/actuator")) return "actuator";

  return null;
}

module.exports = {
  TOPICS,
  ENABLED,
  sinkCodeOf,
  houseCodeOf,
  toMillis,
  toIsoOrNull,
  num,
  idempKey,
  adaptTelemetry,
  kindOf,
};

const express = require("express");
const app = express();
app.use(express.json());

const DEFAULT_LIMIT = 30;
const DEFAULT_WINDOW_SECONDS = 60;

const clientConfigs = new Map();
const requestCounters = new Map();

function nowMs() {
  return Date.now();
}

function getConfigForClient(client_id) {
  if (clientConfigs.has(client_id)) {
    return clientConfigs.get(client_id);
  }
  return { limit: DEFAULT_LIMIT, window_seconds: DEFAULT_WINDOW_SECONDS };
}

function isWindowExpired(counterEntry, window_seconds) {
  if (!counterEntry) return true;
  const windowStart = counterEntry.window_start_ms;
  return nowMs() >= windowStart + window_seconds * 1000;
}

function timeLeftInWindowSeconds(counterEntry, window_seconds) {
  if (!counterEntry) return window_seconds;
  const endMs = counterEntry.window_start_ms + window_seconds * 1000;
  const leftMs = endMs - nowMs();
  return leftMs > 0 ? Math.floor(leftMs / 1000) : 0;
}

app.post("/request/:client_id", (req, res) => {
  const client_id = req.params.client_id;
  const config = getConfigForClient(client_id);
  const { limit, window_seconds } = config;

  let counter = requestCounters.get(client_id);

  if (!counter || isWindowExpired(counter, window_seconds)) {
    counter = {
      count: 0,
      window_start_ms: nowMs(),
    };
  }

  counter.count += 1;
  requestCounters.set(client_id, counter);

  const allowed = counter.count <= limit;
  const time_left = timeLeftInWindowSeconds(counter, window_seconds);

  const response = {
    client_id,
    allowed,
    requests_in_window: counter.count,
    limit,
    window_seconds,
    time_left_in_window_seconds: time_left,
  };

  if (!allowed) {
    return res.status(429).json(response);
  }

  return res.json(response);
});

app.get("/status/:client_id", (req, res) => {
  const client_id = req.params.client_id;
  const hasConfig = clientConfigs.has(client_id);
  const counter = requestCounters.get(client_id);

  if (!counter && !hasConfig) {
    return res
      .status(404)
      .json({ message: "Client not found (no requests and not configured)" });
  }

  const config = getConfigForClient(client_id);
  const { limit, window_seconds } = config;

  if (!counter) {
    return res.json({
      client_id,
      limit,
      window_seconds,
      requests_made: 0,
      time_left_in_window_seconds: window_seconds,
    });
  }

  if (isWindowExpired(counter, window_seconds)) {
    return res.json({
      client_id,
      limit,
      window_seconds,
      requests_made: 0,
      time_left_in_window_seconds: window_seconds,
    });
  }

  return res.json({
    client_id,
    limit,
    window_seconds,
    requests_made: counter.count,
    time_left_in_window_seconds: timeLeftInWindowSeconds(
      counter,
      window_seconds
    ),
  });
});

app.post("/admin/configure", (req, res) => {
  const { client_id, limit, window_seconds } = req.body || {};

  if (!client_id || typeof client_id !== "string") {
    return res
      .status(400)
      .json({ message: "client_id is required and must be a string" });
  }

  if (!Number.isInteger(limit) || limit <= 0) {
    return res
      .status(400)
      .json({ message: "limit must be a positive integer" });
  }
  if (!Number.isInteger(window_seconds) || window_seconds <= 0) {
    return res
      .status(400)
      .json({ message: "window_seconds must be a positive integer" });
  }

  clientConfigs.set(client_id, { limit, window_seconds });

  return res.json({
    message: "Configuration updated successfully",
    client_id,
    limit,
    window_seconds,
  });
});

app.get("/admin/config/:client_id", (req, res) => {
  const client_id = req.params.client_id;
  if (!clientConfigs.has(client_id))
    return res.status(404).json({ message: "No config for client" });
  return res.json({ client_id, ...clientConfigs.get(client_id) });
});

app.get("/admin/list", (req, res) => {
  const configs = {};
  for (const [k, v] of clientConfigs.entries()) configs[k] = v;
  const counters = {};
  for (const [k, v] of requestCounters.entries()) counters[k] = v;
  return res.json({ configs, counters });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Rate limiter running on http://localhost:${PORT}`);
});

import express from "express";

const app = express();
const port = Number(process.env["PORT"]) || 3001;

app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "kelvin-api" });
});

// TODO: Fase 1 — auth, sesiones, orquestador del agente, WebSocket streaming

app.listen(port, () => {
  console.log(`Kelvin API listening on port ${String(port)}`);
});

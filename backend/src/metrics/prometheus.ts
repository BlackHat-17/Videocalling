import { Registry, Counter, Gauge, Histogram, collectDefaultMetrics } from 'prom-client';

export const registry = new Registry();
collectDefaultMetrics({ register: registry });

// ── Counters ──
export const httpRequestsTotal = new Counter({
  name: 'http_requests_total',
  help: 'Total HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [registry],
});

export const websocketConnectionsTotal = new Counter({
  name: 'websocket_connections_total',
  help: 'Total WebSocket connections',
  registers: [registry],
});

export const chatMessagesTotal = new Counter({
  name: 'chat_messages_total',
  help: 'Total chat messages sent',
  labelNames: ['session_id'],
  registers: [registry],
});

export const fileUploadsTotal = new Counter({
  name: 'file_uploads_total',
  help: 'Total files uploaded',
  registers: [registry],
});

export const webrtcTransportCreationsTotal = new Counter({
  name: 'webrtc_transport_creations_total',
  help: 'Total WebRTC transport creations',
  registers: [registry],
});

export const aiAgentInvocationsTotal = new Counter({
  name: 'ai_agent_invocations_total',
  help: 'Total AI agent invocations',
  labelNames: ['agent_name'],
  registers: [registry],
});

export const toolExecutionsTotal = new Counter({
  name: 'tool_executions_total',
  help: 'Total MCP tool executions',
  labelNames: ['tool_name', 'success'],
  registers: [registry],
});

export const errorsTotal = new Counter({
  name: 'errors_total',
  help: 'Total errors by service',
  labelNames: ['service', 'type'],
  registers: [registry],
});

// ── Gauges ──
export const activeSessionsGauge = new Gauge({
  name: 'active_sessions_count',
  help: 'Number of currently active sessions',
  registers: [registry],
});

export const connectedParticipantsGauge = new Gauge({
  name: 'connected_participants_count',
  help: 'Number of currently connected participants',
  registers: [registry],
});

// ── Histograms ──
export const messageDeliveryLatencyMs = new Histogram({
  name: 'message_delivery_latency_ms',
  help: 'Chat message delivery latency in ms',
  buckets: [5, 10, 25, 50, 100, 200, 500, 1000],
  registers: [registry],
});

export const aiAgentLatencyMs = new Histogram({
  name: 'ai_agent_latency_ms',
  help: 'AI agent response latency in ms',
  labelNames: ['agent_name'],
  buckets: [100, 500, 1000, 2000, 5000, 10000],
  registers: [registry],
});

export const toolExecutionLatencyMs = new Histogram({
  name: 'tool_execution_latency_ms',
  help: 'MCP tool execution latency in ms',
  labelNames: ['tool_name'],
  buckets: [10, 50, 100, 500, 1000, 5000, 10000],
  registers: [registry],
});

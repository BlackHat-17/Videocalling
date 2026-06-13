import winston from 'winston';

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL ?? 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: process.env.SERVICE_NAME ?? 'api' },
  transports: [new winston.transports.Console()],
});

/**
 * Create a child logger pre-populated with traceId and sessionId for
 * request-scoped structured logging.
 */
export function createRequestLogger(fields: {
  traceId?: string;
  sessionId?: string;
  service?: string;
}) {
  return logger.child(fields);
}

import pino from 'pino';
import { randomUUID as uuidv4 } from 'crypto';

export interface LogContext {
  tenant_id?: string;
  connector_type?: string;
  connector_id?: string;
  request_id?: string;
  trace_id?: string;
  [key: string]: any;
}

export class ConnectorLogger {
  private logger: pino.Logger;
  private context: LogContext;

  constructor(context: LogContext = {}) {
    this.context = {
      ...context,
      request_id: context.request_id || uuidv4(),
    };

    this.logger = pino({
      level: process.env.LOG_LEVEL || 'info',
      formatters: {
        level: (label) => ({ level: label }),
      },
      timestamp: pino.stdTimeFunctions.isoTime,
      base: this.context,
    });
  }

  child(context: LogContext): ConnectorLogger {
    return new ConnectorLogger({ ...this.context, ...context });
  }

  info(msg: string, obj?: any): void {
    this.logger.info(obj, msg);
  }

  error(msg: string, obj?: any): void {
    this.logger.error(obj, msg);
  }

  warn(msg: string, obj?: any): void {
    this.logger.warn(obj, msg);
  }

  debug(msg: string, obj?: any): void {
    this.logger.debug(obj, msg);
  }

  trace(msg: string, obj?: any): void {
    this.logger.trace(obj, msg);
  }

  // Audit events
  auditConnect(connector_type: string, tenant_id: string): void {
    this.info('Connector connected', {
      event_type: 'connector_connect',
      connector_type,
      tenant_id,
      timestamp: new Date().toISOString(),
    });
  }

  auditDisconnect(connector_type: string, tenant_id: string): void {
    this.info('Connector disconnected', {
      event_type: 'connector_disconnect',
      connector_type,
      tenant_id,
      timestamp: new Date().toISOString(),
    });
  }

  auditDataFetch(connector_type: string, tenant_id: string, records_count: number): void {
    this.info('Data fetched from connector', {
      event_type: 'data_fetch',
      connector_type,
      tenant_id,
      records_count,
      timestamp: new Date().toISOString(),
    });
  }

  auditNormalization(tenant_id: string, processed: number, quarantined: number): void {
    this.info('Data normalization completed', {
      event_type: 'data_normalization',
      tenant_id,
      processed_count: processed,
      quarantined_count: quarantined,
      timestamp: new Date().toISOString(),
    });
  }
}

export const createLogger = (context: LogContext = {}): ConnectorLogger => {
  return new ConnectorLogger(context);
};
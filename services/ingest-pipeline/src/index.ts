import { Kafka, Producer, Consumer, EachMessagePayload } from 'kafkajs';
import { z } from 'zod';
import { ConnectorLogger, NormalizedRecord } from '@aegis/connectors-sdk';

const RawEventSchema = z.object({
  tenant_id: z.string(),
  source_id: z.string(),
  source_type: z.string(),
  connector_type: z.string(),
  raw_data: z.any(),
  ingest_timestamp: z.string(),
  metadata: z.record(z.any()).optional(),
});

const NormalizedEventSchema = z.object({
  id: z.string(),
  tenant_id: z.string(),
  source_id: z.string(),
  source_type: z.string(),
  entity_type: z.enum(['asset', 'vulnerability', 'control', 'incident', 'threat_indicator']),
  raw_data: z.any(),
  normalized_data: z.any(),
  ingest_timestamp: z.string(),
  source_timestamp: z.string().optional(),
  unique_asset_id: z.string().optional(),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']).optional(),
  status: z.string().optional(),
});

export interface IngestPipelineConfig {
  kafka: {
    clientId: string;
    brokers: string[];
    groupId: string;
  };
  topics: {
    rawEvents: string;
    normalizedEvents: string;
    deadLetter: string;
  };
  batchSize?: number;
  processingTimeout?: number;
}

export class IngestPipeline {
  private kafka: Kafka;
  private producer: Producer;
  private consumer: Consumer;
  private config: IngestPipelineConfig;
  private logger: ConnectorLogger;
  private isRunning = false;

  constructor(config: IngestPipelineConfig, logger?: ConnectorLogger) {
    this.config = config;
    this.logger = logger || new ConnectorLogger({ service: 'ingest-pipeline' });

    this.kafka = new Kafka({
      clientId: config.kafka.clientId,
      brokers: config.kafka.brokers,
    });

    this.producer = this.kafka.producer();
    this.consumer = this.kafka.consumer({ 
      groupId: config.kafka.groupId,
      maxBytesPerPartition: 1024 * 1024, // 1MB
    });
  }

  async start(): Promise<void> {
    if (this.isRunning) {
      throw new Error('Ingest pipeline is already running');
    }

    this.logger.info('Starting ingest pipeline');

    try {
      // Connect producer and consumer
      await this.producer.connect();
      await this.consumer.connect();

      // Subscribe to raw events topic
      await this.consumer.subscribe({ 
        topic: this.config.topics.rawEvents,
        fromBeginning: false,
      });

      // Start consuming messages
      await this.consumer.run({
        eachMessage: this.processMessage.bind(this),
        eachBatch: undefined, // Use eachMessage for simplicity
      });

      this.isRunning = true;
      this.logger.info('Ingest pipeline started successfully');
    } catch (error: any) {
      this.logger.error('Failed to start ingest pipeline', { error: error.message });
      throw error;
    }
  }

  async stop(): Promise<void> {
    if (!this.isRunning) return;

    this.logger.info('Stopping ingest pipeline');

    try {
      await this.consumer.disconnect();
      await this.producer.disconnect();
      
      this.isRunning = false;
      this.logger.info('Ingest pipeline stopped successfully');
    } catch (error: any) {
      this.logger.error('Error stopping ingest pipeline', { error: error.message });
      throw error;
    }
  }

  async publishRawEvent(event: z.infer<typeof RawEventSchema>): Promise<void> {
    try {
      const validation = RawEventSchema.safeParse(event);
      if (!validation.success) {
        throw new Error(`Invalid raw event: ${validation.error.message}`);
      }

      await this.producer.send({
        topic: this.config.topics.rawEvents,
        messages: [{
          key: `${event.tenant_id}:${event.source_id}`,
          value: JSON.stringify(event),
          timestamp: new Date(event.ingest_timestamp).getTime().toString(),
          headers: {
            tenant_id: event.tenant_id,
            source_type: event.source_type,
            connector_type: event.connector_type,
          },
        }],
      });

      this.logger.debug('Raw event published', {
        tenant_id: event.tenant_id,
        source_id: event.source_id,
        source_type: event.source_type,
      });
    } catch (error: any) {
      this.logger.error('Failed to publish raw event', { error: error.message });
      throw error;
    }
  }

  async publishNormalizedEvent(event: NormalizedRecord): Promise<void> {
    try {
      const normalizedEvent = {
        ...event,
        ingest_timestamp: event.ingest_timestamp.toISOString(),
        source_timestamp: event.source_timestamp?.toISOString(),
      };

      const validation = NormalizedEventSchema.safeParse(normalizedEvent);
      if (!validation.success) {
        throw new Error(`Invalid normalized event: ${validation.error.message}`);
      }

      await this.producer.send({
        topic: this.config.topics.normalizedEvents,
        messages: [{
          key: `${event.tenant_id}:${event.entity_type}:${event.id}`,
          value: JSON.stringify(normalizedEvent),
          timestamp: event.ingest_timestamp.getTime().toString(),
          headers: {
            tenant_id: event.tenant_id,
            entity_type: event.entity_type,
            source_type: event.source_type,
            severity: event.severity || 'info',
          },
        }],
      });

      this.logger.debug('Normalized event published', {
        id: event.id,
        tenant_id: event.tenant_id,
        entity_type: event.entity_type,
      });
    } catch (error: any) {
      this.logger.error('Failed to publish normalized event', { error: error.message });
      throw error;
    }
  }

  private async processMessage(payload: EachMessagePayload): Promise<void> {
    const { topic, partition, message } = payload;
    
    try {
      if (!message.value) {
        this.logger.warn('Received empty message', { topic, partition });
        return;
      }

      const rawEvent = JSON.parse(message.value.toString());
      
      this.logger.debug('Processing raw event', {
        topic,
        partition,
        offset: message.offset,
        tenant_id: rawEvent.tenant_id,
        source_type: rawEvent.source_type,
      });

      // Validate raw event
      const validation = RawEventSchema.safeParse(rawEvent);
      if (!validation.success) {
        await this.sendToDeadLetter(rawEvent, `Validation failed: ${validation.error.message}`);
        return;
      }

      // Here you would typically:
      // 1. Apply any pre-processing rules
      // 2. Enrich the data
      // 3. Apply normalization
      // 4. Validate the normalized result
      // 5. Publish to normalized events topic

      // For now, we'll simulate normalization
      const normalizedEvents = await this.simulateNormalization(validation.data);
      
      for (const normalizedEvent of normalizedEvents) {
        await this.publishNormalizedEvent(normalizedEvent);
      }

      this.logger.debug('Message processed successfully', {
        raw_event_id: rawEvent.source_id,
        normalized_count: normalizedEvents.length,
      });

    } catch (error: any) {
      this.logger.error('Failed to process message', {
        error: error.message,
        topic,
        partition,
        offset: message.offset,
      });

      // Send to dead letter queue
      try {
        const rawEvent = JSON.parse(message.value?.toString() || '{}');
        await this.sendToDeadLetter(rawEvent, error.message);
      } catch (dlqError: any) {
        this.logger.error('Failed to send to dead letter queue', { error: dlqError.message });
      }
    }
  }

  private async simulateNormalization(rawEvent: z.infer<typeof RawEventSchema>): Promise<NormalizedRecord[]> {
    // This is a simplified normalization simulation
    // In a real implementation, this would use the actual connector normalizers
    
    const baseRecord: NormalizedRecord = {
      id: `${rawEvent.source_id}_${Date.now()}`,
      tenant_id: rawEvent.tenant_id,
      source_id: rawEvent.source_id,
      source_type: rawEvent.source_type,
      entity_type: 'incident', // Default entity type
      raw_data: rawEvent.raw_data,
      normalized_data: {
        incident_id: rawEvent.source_id,
        title: `Event from ${rawEvent.source_type}`,
        description: JSON.stringify(rawEvent.raw_data),
        severity: 'medium',
        status: 'open',
        category: 'security',
        created_at: new Date(rawEvent.ingest_timestamp),
        updated_at: new Date(rawEvent.ingest_timestamp),
      },
      ingest_timestamp: new Date(rawEvent.ingest_timestamp),
      severity: 'medium',
    };

    return [baseRecord];
  }

  private async sendToDeadLetter(event: any, reason: string): Promise<void> {
    try {
      const deadLetterEvent = {
        original_event: event,
        error_reason: reason,
        failed_at: new Date().toISOString(),
        retry_count: 0,
      };

      await this.producer.send({
        topic: this.config.topics.deadLetter,
        messages: [{
          key: `${event.tenant_id || 'unknown'}:${event.source_id || 'unknown'}`,
          value: JSON.stringify(deadLetterEvent),
          headers: {
            error_reason: reason,
            failed_at: deadLetterEvent.failed_at,
          },
        }],
      });

      this.logger.warn('Event sent to dead letter queue', {
        tenant_id: event.tenant_id,
        source_id: event.source_id,
        reason,
      });
    } catch (error: any) {
      this.logger.error('Failed to send to dead letter queue', { error: error.message });
    }
  }

  async getMetrics(): Promise<{
    isRunning: boolean;
    processedCount: number;
    errorCount: number;
    deadLetterCount: number;
  }> {
    // In a real implementation, these would be tracked metrics
    return {
      isRunning: this.isRunning,
      processedCount: 0,
      errorCount: 0,
      deadLetterCount: 0,
    };
  }
}

export default IngestPipeline;
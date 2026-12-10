import {
  BaseNormalizer,
  NormalizedRecord,
  NormalizationContext,
  ConnectorLogger,
} from '@aegis/connectors-sdk';
import { SplunkEvent, SplunkNotable } from './index';

export class SplunkNormalizer extends BaseNormalizer {
  constructor(logger?: ConnectorLogger) {
    super(logger);
  }

  async normalize(rawData: SplunkEvent, context: NormalizationContext): Promise<NormalizedRecord[]> {
    const records: NormalizedRecord[] = [];

    try {
      // Determine if this is a notable event or regular event
      if (this.isNotable(rawData)) {
        const notableRecord = await this.normalizeNotable(rawData as SplunkNotable, context);
        if (notableRecord) records.push(notableRecord);
      }

      // Always create a threat indicator record for events
      const threatRecord = await this.normalizeThreatIndicator(rawData, context);
      if (threatRecord) records.push(threatRecord);

      // Extract asset information if available
      const assetRecord = await this.normalizeAsset(rawData, context);
      if (assetRecord) records.push(assetRecord);

    } catch (error: any) {
      this.logger.error('Normalization failed for Splunk event', {
        error: error.message,
        event_id: rawData._time,
        source: rawData.source,
      });
    }

    return records;
  }

  private isNotable(event: SplunkEvent): boolean {
    return !!(event as any).rule_name || !!(event as any).urgency || !!(event as any).security_domain;
  }

  private async normalizeNotable(notable: SplunkNotable, context: NormalizationContext): Promise<NormalizedRecord | null> {
    try {
      const baseRecord = this.createBaseRecord(notable, context, 'incident');
      
      const normalizedData = {
        incident_id: `splunk_${notable._time}_${notable.rule_name}`,
        title: notable.rule_name || 'Splunk Notable Event',
        description: notable._raw,
        severity: this.mapSplunkSeverity(notable.severity || notable.urgency),
        status: 'open' as const,
        category: notable.security_domain || 'security',
        affected_assets: notable.asset ? [notable.asset] : undefined,
        created_at: this.parseDate(notable._time) || new Date(),
        updated_at: this.parseDate(notable._time) || new Date(),
      };

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        severity: normalizedData.severity,
        source_timestamp: this.parseDate(notable._time),
        unique_asset_id: notable.asset ? this.generateUniqueAssetId([notable.asset]) : undefined,
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize notable', { error: error.message });
      return null;
    }
  }

  private async normalizeThreatIndicator(event: SplunkEvent, context: NormalizationContext): Promise<NormalizedRecord | null> {
    try {
      const baseRecord = this.createBaseRecord(event, context, 'threat_indicator');
      
      // Extract potential indicators from the event
      const indicators = this.extractIndicators(event);
      if (indicators.length === 0) return null;

      const indicator = indicators[0]; // Use first indicator found
      
      const normalizedData = {
        indicator_id: `splunk_${event._time}_${indicator.value}`,
        indicator_type: indicator.type,
        value: indicator.value,
        threat_type: event.sourcetype,
        confidence: 75, // Default confidence for Splunk events
        first_seen: this.parseDate(event._time) || new Date(),
        last_seen: this.parseDate(event._time) || new Date(),
        source: event.source,
        tags: [event.sourcetype, event.index],
      };

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        source_timestamp: this.parseDate(event._time),
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize threat indicator', { error: error.message });
      return null;
    }
  }

  private async normalizeAsset(event: SplunkEvent, context: NormalizationContext): Promise<NormalizedRecord | null> {
    if (!event.host) return null;

    try {
      const baseRecord = this.createBaseRecord(event, context, 'asset');
      
      const normalizedData = {
        asset_id: event.host,
        asset_name: event.host,
        asset_type: 'server' as const,
        hostnames: [event.host],
        ip_addresses: this.extractIpAddresses(event._raw),
        criticality: 'medium' as const,
        tags: {
          source: event.source,
          sourcetype: event.sourcetype,
          index: event.index,
        },
      };

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        unique_asset_id: this.generateUniqueAssetId([event.host]),
        source_timestamp: this.parseDate(event._time),
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize asset', { error: error.message });
      return null;
    }
  }

  private mapSplunkSeverity(severity: string): 'critical' | 'high' | 'medium' | 'low' | 'info' {
    if (!severity) return 'medium';
    
    const sev = severity.toLowerCase();
    
    if (sev.includes('critical') || sev.includes('high')) return 'critical';
    if (sev.includes('medium') || sev.includes('moderate')) return 'medium';
    if (sev.includes('low') || sev.includes('minor')) return 'low';
    if (sev.includes('info') || sev.includes('informational')) return 'info';
    
    return 'medium';
  }

  private extractIndicators(event: SplunkEvent): Array<{ type: string; value: string }> {
    const indicators: Array<{ type: string; value: string }> = [];
    const rawText = event._raw || '';

    // Extract IP addresses
    const ipRegex = /\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b/g;
    const ips = rawText.match(ipRegex) || [];
    ips.forEach(ip => indicators.push({ type: 'ip', value: ip }));

    // Extract domains
    const domainRegex = /\b[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}\b/g;
    const domains = rawText.match(domainRegex) || [];
    domains.forEach(domain => indicators.push({ type: 'domain', value: domain }));

    // Extract URLs
    const urlRegex = /https?:\/\/[^\s]+/g;
    const urls = rawText.match(urlRegex) || [];
    urls.forEach(url => indicators.push({ type: 'url', value: url }));

    // Extract MD5/SHA hashes
    const md5Regex = /\b[a-fA-F0-9]{32}\b/g;
    const sha1Regex = /\b[a-fA-F0-9]{40}\b/g;
    const sha256Regex = /\b[a-fA-F0-9]{64}\b/g;
    
    const md5s = rawText.match(md5Regex) || [];
    const sha1s = rawText.match(sha1Regex) || [];
    const sha256s = rawText.match(sha256Regex) || [];
    
    md5s.forEach(hash => indicators.push({ type: 'hash', value: hash }));
    sha1s.forEach(hash => indicators.push({ type: 'hash', value: hash }));
    sha256s.forEach(hash => indicators.push({ type: 'hash', value: hash }));

    return indicators;
  }

  private extractIpAddresses(text: string): string[] {
    const ipRegex = /\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b/g;
    return text.match(ipRegex) || [];
  }
}
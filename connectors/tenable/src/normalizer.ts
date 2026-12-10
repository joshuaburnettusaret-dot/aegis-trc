import {
  BaseNormalizer,
  NormalizedRecord,
  NormalizationContext,
  ConnectorLogger,
} from '@aegis/connectors-sdk';
import { TenableAsset, TenableVulnerability, TenableFinding } from './index';

export class TenableNormalizer extends BaseNormalizer {
  constructor(logger?: ConnectorLogger) {
    super(logger);
  }

  async normalize(rawData: any, context: NormalizationContext): Promise<NormalizedRecord[]> {
    const records: NormalizedRecord[] = [];

    try {
      // Determine record type based on source_id and data structure
      const sourceId = context.source_id;
      
      if (sourceId.includes('assets') || this.isTenableAsset(rawData)) {
        const assetRecord = await this.normalizeAsset(rawData as TenableAsset, context);
        if (assetRecord) records.push(assetRecord);
      } else if (sourceId.includes('vulnerabilities') || this.isTenableVulnerability(rawData)) {
        const vulnRecord = await this.normalizeVulnerability(rawData as TenableVulnerability, context);
        if (vulnRecord) records.push(vulnRecord);
      } else if (sourceId.includes('findings') || this.isTenableFinding(rawData)) {
        const findingRecord = await this.normalizeFinding(rawData as TenableFinding, context);
        if (findingRecord) records.push(findingRecord);
      } else {
        // Try to normalize as generic record
        const genericRecord = await this.normalizeGeneric(rawData, context);
        if (genericRecord) records.push(genericRecord);
      }

    } catch (error: any) {
      this.logger.error('Normalization failed for Tenable record', {
        error: error.message,
        record_id: rawData.id || rawData.uuid || rawData.plugin_id,
        source_id: context.source_id,
      });
    }

    return records;
  }

  private isTenableAsset(data: any): boolean {
    return data && (data.hostname || data.fqdn || data.ipv4 || data.uuid) && data.last_seen;
  }

  private isTenableVulnerability(data: any): boolean {
    return data && data.plugin && data.asset && data.severity;
  }

  private isTenableFinding(data: any): boolean {
    return data && data.plugin_id && data.asset && data.severity !== undefined;
  }

  private async normalizeAsset(asset: TenableAsset, context: NormalizationContext): Promise<NormalizedRecord | null> {
    try {
      const baseRecord = this.createBaseRecord(asset, context, 'asset');
      
      const normalizedData = {
        asset_id: asset.uuid || asset.id,
        asset_name: asset.hostname || asset.fqdn || asset.ipv4?.[0] || 'Unknown',
        asset_type: this.mapAssetType(asset),
        ip_addresses: [...(asset.ipv4 || []), ...(asset.ipv6 || [])],
        hostnames: [asset.hostname, asset.fqdn].filter(Boolean),
        operating_system: asset.operating_system?.[0],
        criticality: this.mapAssetCriticality(asset),
        location: this.extractLocation(asset),
        tags: this.extractAssetTags(asset),
      };

      const uniqueIdentifiers = [
        asset.uuid,
        asset.hostname,
        asset.fqdn,
        ...(asset.ipv4 || []),
        ...(asset.mac_address || []),
      ].filter(Boolean);

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        unique_asset_id: this.generateUniqueAssetId(uniqueIdentifiers),
        source_timestamp: this.parseDate(asset.last_seen),
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize Tenable asset', { error: error.message });
      return null;
    }
  }

  private async normalizeVulnerability(vuln: TenableVulnerability, context: NormalizationContext): Promise<NormalizedRecord | null> {
    try {
      const baseRecord = this.createBaseRecord(vuln, context, 'vulnerability');
      
      const normalizedData = {
        vulnerability_id: `tenable_${vuln.plugin.id}_${vuln.asset.uuid}`,
        asset_id: vuln.asset.uuid || vuln.asset.id,
        cve_id: this.extractCVE(vuln.plugin.name),
        title: vuln.plugin.name,
        description: vuln.output,
        severity: this.mapTenableSeverity(vuln.severity.id),
        cvss_score: this.extractCVSSScore(vuln.output),
        first_seen: this.parseDate(vuln.first_found) || new Date(),
        last_seen: this.parseDate(vuln.last_found) || new Date(),
        status: this.mapVulnerabilityState(vuln.state),
        remediation: this.extractRemediation(vuln.output),
      };

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        severity: normalizedData.severity,
        unique_asset_id: vuln.asset.uuid ? this.generateUniqueAssetId([vuln.asset.uuid]) : undefined,
        source_timestamp: this.parseDate(vuln.last_found),
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize Tenable vulnerability', { error: error.message });
      return null;
    }
  }

  private async normalizeFinding(finding: TenableFinding, context: NormalizationContext): Promise<NormalizedRecord | null> {
    try {
      const baseRecord = this.createBaseRecord(finding, context, 'vulnerability');
      
      const normalizedData = {
        vulnerability_id: `tenable_${finding.plugin_id}_${finding.asset.uuid}`,
        asset_id: finding.asset.uuid || finding.asset.id,
        cve_id: this.extractCVE(finding.plugin_name),
        title: finding.plugin_name,
        description: finding.output,
        severity: this.mapTenableSeverity(finding.severity),
        first_seen: this.parseDate(finding.first_found) || new Date(),
        last_seen: this.parseDate(finding.last_found) || new Date(),
        status: this.mapVulnerabilityState(finding.state),
      };

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        severity: normalizedData.severity,
        unique_asset_id: finding.asset.uuid ? this.generateUniqueAssetId([finding.asset.uuid]) : undefined,
        source_timestamp: this.parseDate(finding.last_found),
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize Tenable finding', { error: error.message });
      return null;
    }
  }

  private async normalizeGeneric(record: any, context: NormalizationContext): Promise<NormalizedRecord | null> {
    try {
      // Create a generic incident record for unknown Tenable data
      const baseRecord = this.createBaseRecord(record, context, 'incident');
      
      const normalizedData = {
        incident_id: record.id || record.uuid || `tenable_${Date.now()}`,
        title: record.name || record.title || 'Tenable Security Event',
        description: JSON.stringify(record),
        severity: 'medium' as const,
        status: 'open' as const,
        category: 'security',
        created_at: this.parseDate(record.created_at || record.first_seen) || new Date(),
        updated_at: this.parseDate(record.updated_at || record.last_seen) || new Date(),
      };

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        severity: normalizedData.severity,
        source_timestamp: this.parseDate(record.last_seen || record.updated_at),
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize generic Tenable record', { error: error.message });
      return null;
    }
  }

  private mapTenableSeverity(severity: number): 'critical' | 'high' | 'medium' | 'low' | 'info' {
    // Tenable uses 0-4 scale: 0=Info, 1=Low, 2=Medium, 3=High, 4=Critical
    switch (severity) {
      case 4: return 'critical';
      case 3: return 'high';
      case 2: return 'medium';
      case 1: return 'low';
      case 0: return 'info';
      default: return 'medium';
    }
  }

  private mapVulnerabilityState(state: string): 'open' | 'fixed' | 'accepted' | 'false_positive' {
    if (!state) return 'open';
    
    const stateStr = state.toLowerCase();
    
    if (stateStr.includes('fixed') || stateStr.includes('patched')) return 'fixed';
    if (stateStr.includes('accept') || stateStr.includes('risk_accept')) return 'accepted';
    if (stateStr.includes('false') || stateStr.includes('fp')) return 'false_positive';
    
    return 'open';
  }

  private mapAssetType(asset: TenableAsset): 'server' | 'workstation' | 'network_device' | 'application' | 'database' | 'cloud_resource' {
    const systemType = (asset.system_type || '').toLowerCase();
    const hostname = (asset.hostname || '').toLowerCase();
    
    if (systemType.includes('server') || hostname.includes('srv')) return 'server';
    if (systemType.includes('workstation') || systemType.includes('desktop')) return 'workstation';
    if (systemType.includes('router') || systemType.includes('switch') || systemType.includes('firewall')) return 'network_device';
    if (hostname.includes('db') || hostname.includes('database')) return 'database';
    if (asset.aws_ec2_instance_id || asset.azure_vm_id || asset.gcp_instance_id) return 'cloud_resource';
    
    return 'server'; // Default
  }

  private mapAssetCriticality(asset: TenableAsset): 'critical' | 'high' | 'medium' | 'low' {
    // Use tags or other indicators to determine criticality
    const tags = asset.tags || [];
    
    for (const tag of tags) {
      const value = tag.value.toLowerCase();
      if (value.includes('critical') || value.includes('production')) return 'critical';
      if (value.includes('high') || value.includes('important')) return 'high';
      if (value.includes('low') || value.includes('development')) return 'low';
    }
    
    // Default based on system type
    if (asset.system_type?.toLowerCase().includes('server')) return 'high';
    
    return 'medium';
  }

  private extractLocation(asset: TenableAsset): string | undefined {
    // Extract location from tags or network information
    const tags = asset.tags || [];
    
    for (const tag of tags) {
      if (tag.key.toLowerCase().includes('location') || 
          tag.key.toLowerCase().includes('site') ||
          tag.key.toLowerCase().includes('datacenter')) {
        return tag.value;
      }
    }
    
    return undefined;
  }

  private extractAssetTags(asset: TenableAsset): Record<string, string> {
    const tags: Record<string, string> = {};
    
    if (asset.tags) {
      asset.tags.forEach(tag => {
        tags[tag.key] = tag.value;
      });
    }
    
    // Add system information as tags
    if (asset.system_type) tags.system_type = asset.system_type;
    if (asset.network_id) tags.network_id = asset.network_id;
    if (asset.agent_uuid) tags.agent_uuid = asset.agent_uuid;
    if (asset.aws_ec2_instance_id) tags.aws_instance_id = asset.aws_ec2_instance_id;
    if (asset.azure_vm_id) tags.azure_vm_id = asset.azure_vm_id;
    if (asset.gcp_instance_id) tags.gcp_instance_id = asset.gcp_instance_id;
    
    return tags;
  }

  private extractCVE(pluginName: string): string | undefined {
    const cveMatch = pluginName.match(/CVE-\d{4}-\d{4,}/);
    return cveMatch ? cveMatch[0] : undefined;
  }

  private extractCVSSScore(output: string): number | undefined {
    const cvssMatch = output.match(/CVSS[:\s]+(\d+\.?\d*)/i);
    return cvssMatch ? parseFloat(cvssMatch[1]) : undefined;
  }

  private extractRemediation(output: string): string | undefined {
    // Look for solution or remediation information in the output
    const solutionMatch = output.match(/Solution[:\s]+(.*?)(?:\n|$)/i);
    if (solutionMatch) return solutionMatch[1].trim();
    
    const remediationMatch = output.match(/Remediation[:\s]+(.*?)(?:\n|$)/i);
    if (remediationMatch) return remediationMatch[1].trim();
    
    return undefined;
  }
}
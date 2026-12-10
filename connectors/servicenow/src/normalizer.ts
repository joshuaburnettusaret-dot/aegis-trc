import {
  BaseNormalizer,
  NormalizedRecord,
  NormalizationContext,
  ConnectorLogger,
} from '@aegis/connectors-sdk';
import { ServiceNowRecord, ServiceNowIncident, ServiceNowCMDB } from './index';

export class ServiceNowNormalizer extends BaseNormalizer {
  constructor(logger?: ConnectorLogger) {
    super(logger);
  }

  async normalize(rawData: ServiceNowRecord, context: NormalizationContext): Promise<NormalizedRecord[]> {
    const records: NormalizedRecord[] = [];

    try {
      // Determine record type based on source_id
      const sourceId = context.source_id;
      
      if (sourceId.includes('incident')) {
        const incidentRecord = await this.normalizeIncident(rawData as ServiceNowIncident, context);
        if (incidentRecord) records.push(incidentRecord);
      } else if (sourceId.includes('cmdb')) {
        const assetRecord = await this.normalizeAsset(rawData as ServiceNowCMDB, context);
        if (assetRecord) records.push(assetRecord);
      } else if (sourceId.includes('change_request')) {
        const controlRecord = await this.normalizeControl(rawData, context);
        if (controlRecord) records.push(controlRecord);
      } else {
        // Generic record normalization
        const genericRecord = await this.normalizeGeneric(rawData, context);
        if (genericRecord) records.push(genericRecord);
      }

    } catch (error: any) {
      this.logger.error('Normalization failed for ServiceNow record', {
        error: error.message,
        sys_id: rawData.sys_id,
        source_id: context.source_id,
      });
    }

    return records;
  }

  private async normalizeIncident(incident: ServiceNowIncident, context: NormalizationContext): Promise<NormalizedRecord | null> {
    try {
      const baseRecord = this.createBaseRecord(incident, context, 'incident');
      
      const normalizedData = {
        incident_id: incident.number || incident.sys_id,
        title: incident.short_description || 'ServiceNow Incident',
        description: incident.description || incident.short_description,
        severity: this.mapServiceNowSeverity(incident.severity || incident.priority),
        status: this.mapServiceNowState(incident.state),
        category: incident.category || 'general',
        affected_assets: this.extractAffectedAssets(incident),
        assigned_to: incident.assigned_to,
        created_at: this.parseDate(incident.sys_created_on) || new Date(),
        updated_at: this.parseDate(incident.sys_updated_on) || new Date(),
        resolved_at: this.parseDate(incident.resolved_at),
      };

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        severity: normalizedData.severity,
        source_timestamp: this.parseDate(incident.sys_updated_on),
        status: normalizedData.status,
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize ServiceNow incident', { error: error.message });
      return null;
    }
  }

  private async normalizeAsset(cmdbItem: ServiceNowCMDB, context: NormalizationContext): Promise<NormalizedRecord | null> {
    try {
      const baseRecord = this.createBaseRecord(cmdbItem, context, 'asset');
      
      const normalizedData = {
        asset_id: cmdbItem.asset_tag || cmdbItem.sys_id,
        asset_name: cmdbItem.name,
        asset_type: this.mapAssetType(cmdbItem),
        ip_addresses: cmdbItem.ip_address ? [cmdbItem.ip_address] : undefined,
        hostnames: cmdbItem.name ? [cmdbItem.name] : undefined,
        operating_system: cmdbItem.operating_system,
        criticality: this.mapOperationalStatus(cmdbItem.operational_status),
        owner: cmdbItem.sys_created_by,
        location: cmdbItem.location,
        tags: {
          manufacturer: cmdbItem.manufacturer,
          model: cmdbItem.model_id,
          serial_number: cmdbItem.serial_number,
          install_status: cmdbItem.install_status,
          operational_status: cmdbItem.operational_status,
        },
      };

      const uniqueIdentifiers = [
        cmdbItem.asset_tag,
        cmdbItem.serial_number,
        cmdbItem.name,
        cmdbItem.ip_address,
      ].filter(Boolean);

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        unique_asset_id: this.generateUniqueAssetId(uniqueIdentifiers),
        source_timestamp: this.parseDate(cmdbItem.sys_updated_on),
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize ServiceNow CMDB item', { error: error.message });
      return null;
    }
  }

  private async normalizeControl(changeRequest: ServiceNowRecord, context: NormalizationContext): Promise<NormalizedRecord | null> {
    try {
      const baseRecord = this.createBaseRecord(changeRequest, context, 'control');
      
      const normalizedData = {
        control_id: changeRequest.number || changeRequest.sys_id,
        name: changeRequest.short_description || 'ServiceNow Change Request',
        description: changeRequest.description,
        category: changeRequest.category || 'change_management',
        framework: 'ServiceNow',
        implementation_status: this.mapChangeState(changeRequest.state),
        effectiveness: 'medium' as const,
        owner: changeRequest.sys_created_by,
        last_assessed: this.parseDate(changeRequest.sys_updated_on),
      };

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        source_timestamp: this.parseDate(changeRequest.sys_updated_on),
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize ServiceNow change request', { error: error.message });
      return null;
    }
  }

  private async normalizeGeneric(record: ServiceNowRecord, context: NormalizationContext): Promise<NormalizedRecord | null> {
    try {
      // For unknown record types, create a generic incident record
      const baseRecord = this.createBaseRecord(record, context, 'incident');
      
      const normalizedData = {
        incident_id: record.sys_id,
        title: record.short_description || record.name || 'ServiceNow Record',
        description: record.description || JSON.stringify(record),
        severity: 'medium' as const,
        status: 'open' as const,
        category: 'general',
        created_at: this.parseDate(record.sys_created_on) || new Date(),
        updated_at: this.parseDate(record.sys_updated_on) || new Date(),
      };

      return {
        ...baseRecord,
        normalized_data: normalizedData,
        severity: normalizedData.severity,
        source_timestamp: this.parseDate(record.sys_updated_on),
      } as NormalizedRecord;
    } catch (error: any) {
      this.logger.error('Failed to normalize generic ServiceNow record', { error: error.message });
      return null;
    }
  }

  private mapServiceNowSeverity(severity: string): 'critical' | 'high' | 'medium' | 'low' | 'info' {
    if (!severity) return 'medium';
    
    const sev = severity.toLowerCase();
    
    // ServiceNow uses 1-5 scale (1 = highest)
    if (sev === '1' || sev.includes('critical')) return 'critical';
    if (sev === '2' || sev.includes('high')) return 'high';
    if (sev === '3' || sev.includes('medium') || sev.includes('moderate')) return 'medium';
    if (sev === '4' || sev.includes('low')) return 'low';
    if (sev === '5' || sev.includes('planning')) return 'info';
    
    return 'medium';
  }

  private mapServiceNowState(state: string): 'open' | 'in_progress' | 'resolved' | 'closed' {
    if (!state) return 'open';
    
    const stateNum = state.toString();
    
    // ServiceNow incident states: 1=New, 2=In Progress, 3=On Hold, 6=Resolved, 7=Closed
    switch (stateNum) {
      case '1': return 'open';
      case '2': 
      case '3': return 'in_progress';
      case '6': return 'resolved';
      case '7': return 'closed';
      default: return 'open';
    }
  }

  private mapChangeState(state: string): 'implemented' | 'partial' | 'not_implemented' | 'not_applicable' {
    if (!state) return 'not_implemented';
    
    const stateNum = state.toString();
    
    // ServiceNow change states: -5=New, -4=Assess, -3=Authorize, -2=Scheduled, -1=Implement, 0=Review, 3=Closed
    switch (stateNum) {
      case '3': return 'implemented';
      case '-1':
      case '0': return 'partial';
      case '-5':
      case '-4':
      case '-3':
      case '-2': return 'not_implemented';
      default: return 'not_implemented';
    }
  }

  private mapAssetType(cmdbItem: ServiceNowCMDB): 'server' | 'workstation' | 'network_device' | 'application' | 'database' | 'cloud_resource' {
    const name = (cmdbItem.name || '').toLowerCase();
    const manufacturer = (cmdbItem.manufacturer || '').toLowerCase();
    
    if (name.includes('server') || name.includes('srv')) return 'server';
    if (name.includes('workstation') || name.includes('desktop') || name.includes('laptop')) return 'workstation';
    if (name.includes('switch') || name.includes('router') || name.includes('firewall')) return 'network_device';
    if (name.includes('database') || name.includes('db')) return 'database';
    if (name.includes('app') || name.includes('application')) return 'application';
    if (manufacturer.includes('aws') || manufacturer.includes('azure') || manufacturer.includes('gcp')) return 'cloud_resource';
    
    return 'server'; // Default
  }

  private mapOperationalStatus(status: string): 'critical' | 'high' | 'medium' | 'low' {
    if (!status) return 'medium';
    
    const stat = status.toLowerCase();
    
    if (stat.includes('operational') || stat.includes('running')) return 'high';
    if (stat.includes('non-operational') || stat.includes('down')) return 'critical';
    if (stat.includes('repair') || stat.includes('maintenance')) return 'medium';
    if (stat.includes('retired') || stat.includes('disposed')) return 'low';
    
    return 'medium';
  }

  private extractAffectedAssets(incident: ServiceNowIncident): string[] {
    const assets: string[] = [];
    
    // Extract from various fields that might contain asset information
    if (incident.caller_id) assets.push(incident.caller_id);
    if (incident.assignment_group) assets.push(incident.assignment_group);
    
    // Parse description for asset references
    const description = incident.description || incident.short_description || '';
    const assetMatches = description.match(/\b[A-Z]{2,}\d{4,}\b/g); // Common asset tag patterns
    if (assetMatches) {
      assets.push(...assetMatches);
    }
    
    return [...new Set(assets)]; // Remove duplicates
  }
}
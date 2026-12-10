/**
 * RLS Query Audit Script
 * Scans TypeScript/JavaScript code for database queries and validates tenant isolation
 */

import * as fs from 'fs';
import * as path from 'path';

interface QueryIssue {
  file: string;
  line: number;
  issue: string;
  query: string;
  severity: 'high' | 'medium' | 'low';
}

interface AuditResult {
  totalFiles: number;
  totalQueries: number;
  issues: QueryIssue[];
  summary: {
    highSeverity: number;
    mediumSeverity: number;
    lowSeverity: number;
  };
}

class RLSQueryAuditor {
  private issues: QueryIssue[] = [];
  private totalFiles = 0;
  private totalQueries = 0;

  // Tables that should have tenant_id filtering
  private tenantAwareTables = [
    'incidents', 'users', 'audit_logs', 'compliance_controls',
    'evidence', 'assessments', 'vulnerabilities', 'assets',
    'reports', 'notifications', 'settings', 'integrations'
  ];

  // SQL patterns that indicate potential RLS bypass
  private riskyPatterns = [
    /SELECT\s+.*\s+FROM\s+(\w+).*JOIN\s+(\w+)/gi,
    /UPDATE\s+(\w+)\s+.*FROM\s+(\w+)/gi,
    /DELETE\s+FROM\s+(\w+).*USING\s+(\w+)/gi,
    /WITH\s+\w+\s+AS\s*\([^)]*SELECT.*FROM\s+(\w+)/gi
  ];

  // Patterns for safe tenant filtering
  private safePatterns = [
    /WHERE.*tenant_id\s*=\s*[$:]\w+/gi,
    /AND.*tenant_id\s*=\s*[$:]\w+/gi,
    /tenant_id\s*=\s*\$\d+/gi,
    /current_setting\('app\.current_tenant_id'\)/gi
  ];

  public auditDirectory(dirPath: string): AuditResult {
    this.scanDirectory(dirPath);
    
    return {
      totalFiles: this.totalFiles,
      totalQueries: this.totalQueries,
      issues: this.issues,
      summary: {
        highSeverity: this.issues.filter(i => i.severity === 'high').length,
        mediumSeverity: this.issues.filter(i => i.severity === 'medium').length,
        lowSeverity: this.issues.filter(i => i.severity === 'low').length,
      }
    };
  }

  private scanDirectory(dirPath: string): void {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory() && !this.shouldSkipDirectory(entry.name)) {
        this.scanDirectory(fullPath);
      } else if (entry.isFile() && this.shouldScanFile(entry.name)) {
        this.scanFile(fullPath);
      }
    }
  }

  private shouldSkipDirectory(name: string): boolean {
    const skipDirs = ['node_modules', '.git', 'dist', 'build', '.next'];
    return skipDirs.includes(name);
  }

  private shouldScanFile(name: string): boolean {
    return /\.(ts|js|tsx|jsx)$/.test(name);
  }

  private scanFile(filePath: string): void {
    this.totalFiles++;
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split('\n');

    lines.forEach((line, index) => {
      this.scanLine(filePath, index + 1, line);
    });
  }

  private scanLine(filePath: string, lineNumber: number, line: string): void {
    // Skip comments and non-SQL lines
    if (line.trim().startsWith('//') || line.trim().startsWith('/*') || line.trim().startsWith('*')) {
      return;
    }

    // Look for SQL queries
    const sqlPatterns = [
      /`[^`]*SELECT[^`]*`/gi,
      /`[^`]*UPDATE[^`]*`/gi,
      /`[^`]*DELETE[^`]*`/gi,
      /`[^`]*INSERT[^`]*`/gi,
      /'[^']*SELECT[^']*'/gi,
      /'[^']*UPDATE[^']*'/gi,
      /'[^']*DELETE[^']*'/gi,
      /'[^']*INSERT[^']*'/gi,
      /sql\s*`[^`]*`/gi,
      /query\s*\([^)]*`[^`]*`/gi
    ];

    for (const pattern of sqlPatterns) {
      const matches = line.match(pattern);
      if (matches) {
        matches.forEach(match => {
          this.totalQueries++;
          this.analyzeQuery(filePath, lineNumber, match, line);
        });
      }
    }
  }

  private analyzeQuery(filePath: string, lineNumber: number, query: string, fullLine: string): void {
    const cleanQuery = query.replace(/[`'"]/g, '').trim();
    
    // Check for JOIN queries without proper tenant filtering
    this.checkJoinQueries(filePath, lineNumber, cleanQuery, fullLine);
    
    // Check for queries on tenant-aware tables without filtering
    this.checkTenantAwareTables(filePath, lineNumber, cleanQuery, fullLine);
    
    // Check for subqueries that might bypass RLS
    this.checkSubqueries(filePath, lineNumber, cleanQuery, fullLine);
    
    // Check for views that might not enforce tenant filtering
    this.checkViews(filePath, lineNumber, cleanQuery, fullLine);
  }

  private checkJoinQueries(filePath: string, lineNumber: number, query: string, fullLine: string): void {
    const joinPattern = /SELECT\s+.*\s+FROM\s+(\w+).*?JOIN\s+(\w+)/gi;
    const matches = [...query.matchAll(joinPattern)];

    for (const match of matches) {
      const table1 = match[1];
      const table2 = match[2];
      
      // Check if both tables are tenant-aware
      const table1IsTenantAware = this.tenantAwareTables.includes(table1.toLowerCase());
      const table2IsTenantAware = this.tenantAwareTables.includes(table2.toLowerCase());
      
      if (table1IsTenantAware || table2IsTenantAware) {
        // Check if query has proper tenant filtering
        const hasTenantFilter = this.hasTenantFiltering(query);
        
        if (!hasTenantFilter) {
          this.issues.push({
            file: filePath,
            line: lineNumber,
            issue: `JOIN query between ${table1} and ${table2} may not enforce tenant isolation on both tables`,
            query: query,
            severity: 'high'
          });
        }
      }
    }
  }

  private checkTenantAwareTables(filePath: string, lineNumber: number, query: string, fullLine: string): void {
    for (const table of this.tenantAwareTables) {
      const tablePattern = new RegExp(`\\b${table}\\b`, 'gi');
      
      if (tablePattern.test(query)) {
        const hasTenantFilter = this.hasTenantFiltering(query);
        const isInsert = /INSERT\s+INTO/gi.test(query);
        
        // INSERT queries should include tenant_id in values
        if (isInsert) {
          if (!query.includes('tenant_id')) {
            this.issues.push({
              file: filePath,
              line: lineNumber,
              issue: `INSERT into ${table} does not include tenant_id`,
              query: query,
              severity: 'high'
            });
          }
        } else if (!hasTenantFilter && !this.isRLSReliant(fullLine)) {
          this.issues.push({
            file: filePath,
            line: lineNumber,
            issue: `Query on tenant-aware table ${table} lacks explicit tenant filtering`,
            query: query,
            severity: 'medium'
          });
        }
      }
    }
  }

  private checkSubqueries(filePath: string, lineNumber: number, query: string, fullLine: string): void {
    const subqueryPattern = /\(\s*SELECT[^)]+\)/gi;
    const subqueries = query.match(subqueryPattern);
    
    if (subqueries) {
      subqueries.forEach(subquery => {
        for (const table of this.tenantAwareTables) {
          if (subquery.toLowerCase().includes(table)) {
            const hasTenantFilter = this.hasTenantFiltering(subquery);
            
            if (!hasTenantFilter) {
              this.issues.push({
                file: filePath,
                line: lineNumber,
                issue: `Subquery accessing ${table} may bypass tenant isolation`,
                query: subquery,
                severity: 'high'
              });
            }
          }
        }
      });
    }
  }

  private checkViews(filePath: string, lineNumber: number, query: string, fullLine: string): void {
    const viewPattern = /FROM\s+(\w*view\w*)/gi;
    const matches = [...query.matchAll(viewPattern)];
    
    for (const match of matches) {
      const viewName = match[1];
      this.issues.push({
        file: filePath,
        line: lineNumber,
        issue: `Query uses view ${viewName} - verify view enforces tenant isolation`,
        query: query,
        severity: 'low'
      });
    }
  }

  private hasTenantFiltering(query: string): boolean {
    for (const pattern of this.safePatterns) {
      if (pattern.test(query)) {
        return true;
      }
    }
    return false;
  }

  private isRLSReliant(fullLine: string): boolean {
    // Check if the line indicates reliance on RLS policies
    const rlsIndicators = [
      'RLS',
      'row level security',
      'policy enforced',
      'tenant isolation handled by database'
    ];
    
    return rlsIndicators.some(indicator => 
      fullLine.toLowerCase().includes(indicator.toLowerCase())
    );
  }
}

// CLI execution
if (require.main === module) {
  const auditor = new RLSQueryAuditor();
  const result = auditor.auditDirectory('./src');
  
  console.log('\n🔍 RLS Query Audit Results');
  console.log('==========================');
  console.log(`Files scanned: ${result.totalFiles}`);
  console.log(`Queries found: ${result.totalQueries}`);
  console.log(`Issues found: ${result.issues.length}`);
  console.log(`  - High severity: ${result.summary.highSeverity}`);
  console.log(`  - Medium severity: ${result.summary.mediumSeverity}`);
  console.log(`  - Low severity: ${result.summary.lowSeverity}`);
  
  if (result.issues.length > 0) {
    console.log('\n📋 Issues Details:');
    console.log('==================');
    
    result.issues.forEach((issue, index) => {
      console.log(`\n${index + 1}. ${issue.severity.toUpperCase()}: ${issue.issue}`);
      console.log(`   File: ${issue.file}:${issue.line}`);
      console.log(`   Query: ${issue.query.substring(0, 100)}${issue.query.length > 100 ? '...' : ''}`);
    });
    
    if (result.summary.highSeverity > 0) {
      console.log('\n❌ CRITICAL: High severity issues found that may allow lateral data access!');
      process.exit(1);
    } else {
      console.log('\n⚠️  WARNING: Issues found but no critical security vulnerabilities detected.');
      process.exit(0);
    }
  } else {
    console.log('\n✅ SUCCESS: No RLS policy issues detected!');
    process.exit(0);
  }
}

export { RLSQueryAuditor, QueryIssue, AuditResult };
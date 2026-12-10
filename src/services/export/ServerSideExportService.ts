import { chromium, Browser, Page } from 'playwright';
import sharp from 'sharp';
import crypto from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';

interface ExportOptions {
  format: 'pdf' | 'png' | 'jpeg';
  redactPII?: boolean;
  watermark?: string;
  signedUrl?: boolean;
  expiresIn?: number; // seconds
}

interface PIIRedactionRule {
  pattern: RegExp;
  replacement: string;
  selector?: string;
}

export class ServerSideExportService {
  private browser: Browser | null = null;
  private readonly exportDir = path.join(process.cwd(), 'exports');
  private readonly signedUrls = new Map<string, { expires: number; filePath: string }>();

  // PII redaction patterns
  private readonly piiPatterns: PIIRedactionRule[] = [
    {
      pattern: /\b\d{3}-\d{2}-\d{4}\b/g, // SSN
      replacement: '***-**-****'
    },
    {
      pattern: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, // Credit card
      replacement: '****-****-****-****'
    },
    {
      pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, // Email
      replacement: '***@***.***'
    },
    {
      pattern: /\b\d{3}-\d{3}-\d{4}\b/g, // Phone number
      replacement: '***-***-****'
    },
    {
      pattern: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, // IP address
      replacement: '***.***.***.***'
    }
  ];

  async initialize(): Promise<void> {
    if (!this.browser) {
      this.browser = await chromium.launch({
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--no-first-run',
          '--no-zygote',
          '--single-process'
        ]
      });
    }

    // Ensure export directory exists
    await fs.mkdir(this.exportDir, { recursive: true });
  }

  async exportReport(
    url: string,
    options: ExportOptions = { format: 'pdf' }
  ): Promise<{ filePath?: string; signedUrl?: string; error?: string }> {
    try {
      await this.initialize();
      
      if (!this.browser) {
        throw new Error('Failed to initialize browser');
      }

      const page = await this.browser.newPage({
        viewport: { width: 1920, height: 1080 }
      });

      // Security headers and authentication
      await page.setExtraHTTPHeaders({
        'User-Agent': 'AegisDashboard-ExportService/1.0',
        'X-Export-Service': 'true'
      });

      // Navigate to the report URL
      await page.goto(url, { 
        waitUntil: 'networkidle',
        timeout: 30000 
      });

      // Wait for content to load
      await page.waitForSelector('body', { timeout: 10000 });
      
      // Apply PII redaction if enabled
      if (options.redactPII) {
        await this.applyPIIRedaction(page);
      }

      // Add watermark if specified
      if (options.watermark) {
        await this.addWatermark(page, options.watermark);
      }

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filename = `report-${timestamp}.${options.format}`;
      const filePath = path.join(this.exportDir, filename);

      let buffer: Buffer;

      if (options.format === 'pdf') {
        buffer = await page.pdf({
          format: 'A4',
          printBackground: true,
          margin: {
            top: '1cm',
            right: '1cm',
            bottom: '1cm',
            left: '1cm'
          },
          displayHeaderFooter: true,
          headerTemplate: `
            <div style="font-size: 10px; width: 100%; text-align: center; color: #666;">
              Aegis Cyber Security Dashboard - Confidential
            </div>
          `,
          footerTemplate: `
            <div style="font-size: 10px; width: 100%; text-align: center; color: #666;">
              Generated: ${new Date().toISOString()} | Page <span class="pageNumber"></span> of <span class="totalPages"></span>
            </div>
          `
        });
      } else {
        // Screenshot for PNG/JPEG
        const screenshot = await page.screenshot({
          fullPage: true,
          type: options.format === 'png' ? 'png' : 'jpeg',
          quality: options.format === 'jpeg' ? 90 : undefined
        });

        // Process with sharp for additional security and optimization
        buffer = await sharp(screenshot)
          .resize(1920, null, { 
            withoutEnlargement: true,
            fit: 'inside'
          })
          .toBuffer();
      }

      await page.close();

      // Write file with secure permissions
      await fs.writeFile(filePath, buffer, { mode: 0o600 });

      // Generate signed URL if requested
      if (options.signedUrl) {
        const signedUrl = await this.generateSignedUrl(filePath, options.expiresIn || 3600);
        return { signedUrl };
      }

      return { filePath };

    } catch (error) {
      console.error('Export failed:', error);
      return { error: error instanceof Error ? error.message : 'Export failed' };
    }
  }

  private async applyPIIRedaction(page: Page): Promise<void> {
    // Inject PII redaction script
    await page.evaluate((patterns) => {
      function redactText(node: Node): void {
        if (node.nodeType === Node.TEXT_NODE) {
          let text = node.textContent || '';
          patterns.forEach(({ pattern, replacement }) => {
            text = text.replace(new RegExp(pattern.source, pattern.flags), replacement);
          });
          if (node.textContent !== text) {
            node.textContent = text;
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const element = node as Element;
          
          // Skip script and style elements
          if (element.tagName === 'SCRIPT' || element.tagName === 'STYLE') {
            return;
          }

          // Redact input values
          if (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') {
            const input = element as HTMLInputElement;
            if (input.value) {
              patterns.forEach(({ pattern, replacement }) => {
                input.value = input.value.replace(new RegExp(pattern.source, pattern.flags), replacement);
              });
            }
          }

          // Recursively process child nodes
          Array.from(node.childNodes).forEach(redactText);
        }
      }

      redactText(document.body);
    }, this.piiPatterns.map(p => ({ 
      pattern: { source: p.pattern.source, flags: p.pattern.flags }, 
      replacement: p.replacement 
    })));

    // Additional redaction for specific selectors
    await page.evaluate(() => {
      // Hide elements that commonly contain PII
      const sensitiveSelectors = [
        '[data-pii]',
        '.pii-sensitive',
        '.email',
        '.phone',
        '.ssn',
        '.credit-card'
      ];

      sensitiveSelectors.forEach(selector => {
        const elements = document.querySelectorAll(selector);
        elements.forEach(el => {
          (el as HTMLElement).style.visibility = 'hidden';
        });
      });
    });
  }

  private async addWatermark(page: Page, watermarkText: string): Promise<void> {
    await page.evaluate((text) => {
      const watermark = document.createElement('div');
      watermark.textContent = text;
      watermark.style.cssText = `
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%) rotate(-45deg);
        font-size: 48px;
        font-weight: bold;
        color: rgba(255, 0, 0, 0.1);
        pointer-events: none;
        z-index: 9999;
        white-space: nowrap;
        font-family: Arial, sans-serif;
      `;
      document.body.appendChild(watermark);
    }, watermarkText);
  }

  private async generateSignedUrl(filePath: string, expiresIn: number): Promise<string> {
    const token = crypto.randomBytes(32).toString('hex');
    const expires = Date.now() + (expiresIn * 1000);
    
    this.signedUrls.set(token, { expires, filePath });
    
    // Clean up expired URLs
    this.cleanupExpiredUrls();
    
    return `/api/export/download/${token}`;
  }

  async downloadSignedFile(token: string): Promise<{ buffer?: Buffer; filename?: string; error?: string }> {
    const urlData = this.signedUrls.get(token);
    
    if (!urlData) {
      return { error: 'Invalid or expired download token' };
    }

    if (Date.now() > urlData.expires) {
      this.signedUrls.delete(token);
      return { error: 'Download token has expired' };
    }

    try {
      const buffer = await fs.readFile(urlData.filePath);
      const filename = path.basename(urlData.filePath);
      
      // Delete the token after successful download
      this.signedUrls.delete(token);
      
      return { buffer, filename };
    } catch (error) {
      return { error: 'File not found or access denied' };
    }
  }

  private cleanupExpiredUrls(): void {
    const now = Date.now();
    for (const [token, data] of this.signedUrls.entries()) {
      if (now > data.expires) {
        this.signedUrls.delete(token);
      }
    }
  }

  async cleanup(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  // Clean up old export files
  async cleanupOldFiles(maxAgeHours: number = 24): Promise<void> {
    try {
      const files = await fs.readdir(this.exportDir);
      const cutoffTime = Date.now() - (maxAgeHours * 60 * 60 * 1000);

      for (const file of files) {
        const filePath = path.join(this.exportDir, file);
        const stats = await fs.stat(filePath);
        
        if (stats.mtime.getTime() < cutoffTime) {
          await fs.unlink(filePath);
        }
      }
    } catch (error) {
      console.error('Failed to cleanup old export files:', error);
    }
  }
}

export const serverSideExportService = new ServerSideExportService();
import fs from 'fs';
import path from 'path';
import { ReportWriter as CoreReportWriter, type ReportData } from '@qawire/core';

export type { ReportData };

export class ReportWriter {
  static generateHtml(data: ReportData): string {
    return CoreReportWriter.generateHtml(data);
  }

  static generateMarkdown(data: ReportData): string {
    return CoreReportWriter.generateMarkdown(data);
  }

  static generateJUnitXml(data: ReportData): string {
    return CoreReportWriter.generateJUnitXml(data);
  }

  static saveReport(
    data: ReportData,
    outputPath: string,
    format?: 'html' | 'markdown' | 'json' | 'junit'
  ): string {
    const resolved = path.resolve(outputPath);
    const ext = path.extname(resolved).toLowerCase();
    const targetFormat =
      format ||
      (ext === '.md'
        ? 'markdown'
        : ext === '.xml'
          ? 'junit'
          : ext === '.json'
            ? 'json'
            : 'html');

    let content = '';
    if (targetFormat === 'html') {
      content = CoreReportWriter.generateHtml(data);
    } else if (targetFormat === 'markdown') {
      content = CoreReportWriter.generateMarkdown(data);
    } else if (targetFormat === 'junit') {
      content = CoreReportWriter.generateJUnitXml(data);
    } else {
      content = JSON.stringify(data, null, 2);
    }

    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, content, 'utf-8');
    return resolved;
  }
}

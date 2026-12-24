import { ApiBlueprint } from '@qawire/shared';
import { CodeAnalyzer, SupportedFramework } from './base.js';
import { ExpressAnalyzer } from './express.js';
import { NestJSAnalyzer } from './nestjs.js';
import { FastAPIAnalyzer } from './fastapi.js';
import { AspNetAnalyzer } from './aspnet.js';
import { DjangoRestAnalyzer } from './django-rest.js';

export class CodeAnalyzerFactory {
  private readonly analyzers: CodeAnalyzer[] = [
    new NestJSAnalyzer(),
    new ExpressAnalyzer(),
    new FastAPIAnalyzer(),
    new AspNetAnalyzer(),
    new DjangoRestAnalyzer(),
  ];

  detectFramework(projectDir: string): SupportedFramework | null {
    for (const analyzer of this.analyzers) {
      if (analyzer.detect(projectDir)) {
        return analyzer.framework;
      }
    }
    return null;
  }

  getAnalyzer(framework: SupportedFramework): CodeAnalyzer {
    const found = this.analyzers.find((a) => a.framework === framework);
    if (!found) {
      throw new Error(`Unsupported framework analyzer: ${framework}`);
    }
    return found;
  }

  async analyzeDirectory(
    projectDir: string,
    options?: { framework?: SupportedFramework; baseUrl?: string }
  ): Promise<ApiBlueprint> {
    const fw = options?.framework || this.detectFramework(projectDir);
    if (!fw) {
      throw new Error(
        `Could not auto-detect supported backend framework in '${projectDir}'. Supported: express, nestjs, fastapi, aspnet, django-rest.`
      );
    }
    return this.getAnalyzer(fw).analyze(projectDir, options?.baseUrl);
  }
}

export * from './base.js';
export * from './express.js';
export * from './nestjs.js';
export * from './fastapi.js';
export * from './aspnet.js';
export * from './django-rest.js';


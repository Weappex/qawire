import {
  AiScreenEnrichmentSchema,
  type FrontendGuide,
  type FrontendScreen,
} from '@qawire/shared';
import { LLMClient } from './llm-client.js';
import { FrontendGuideBuilder } from '../reporting/frontend-guide-builder.js';

/**
 * Stage 2 Optional AI UX Architect Agent.
 * Strictly additive: enriches UX patterns, bilingual screen titles, empty-state copy,
 * and UX recommendations in bounded batches while NEVER mutating verified endpoints,
 * paths, JSONPaths, or readiness statuses.
 */
export class FrontendGuideAgent {
  constructor(private readonly llm: LLMClient) {}

  async enrich(guide: FrontendGuide): Promise<{ guide: FrontendGuide; enriched: boolean }> {
    if (!this.llm.isConfigured || guide.screens.length === 0) {
      return { guide, enriched: false };
    }

    const batchSize = 8;
    const batches: FrontendScreen[][] = [];
    for (let i = 0; i < guide.screens.length; i += batchSize) {
      batches.push(guide.screens.slice(i, i + batchSize));
    }

    const screenOverrides = new Map<string, any>();

    // Bounded concurrency = 2 to protect rate limits on large APIs (150+ endpoints)
    for (let i = 0; i < batches.length; i += 2) {
      const pair = batches.slice(i, i + 2);
      await Promise.all(
        pair.map(async (batch) => {
          const compactSummary = batch.map((s) => ({
            screenId: s.id,
            controller: s.controller,
            screenType: s.screenType,
            currentTitle: s.title,
            routePath: s.routePath,
            loadMethods: s.loadEndpoints.map((l) => `${l.method} ${l.path}`),
            fieldsCount: s.forms.reduce((acc, f) => acc + f.fields.length, 0),
            actions: s.actions.map((a) => ({
              actionId: a.id,
              label: a.label,
              method: a.method,
              path: a.path,
            })),
          }));

          const system = [
            'You are a Principal UX Architect generating concise frontend design guidance.',
            'Return ONLY valid JSON matching the requested schema.',
            'NEVER invent new screenId or actionId values, and NEVER alter API paths or endpoints.',
            `Target stack: ${guide.targetStack}. Language mode: ${guide.language}.`,
          ].join(' ');

          const prompt = `Improve UX pattern choices (table, cards, master-detail, form, modal-form, wizard, auth-card, kanban), clear UI titles (including Arabic titleAr), empty-state microcopy, up to 3 practical UX notes, and clear action button labels for these screens:\n${JSON.stringify(compactSummary)}`;

          const result = await this.llm.generateStructured({
            system,
            prompt,
            schema: AiScreenEnrichmentSchema,
            heuristicFallback: () => ({ screens: [] }),
          });

          for (const item of result.screens || []) {
            screenOverrides.set(item.screenId, item);
          }
        })
      );
    }

    if (screenOverrides.size === 0) {
      return { guide, enriched: false };
    }

    let appliedAny = false;
    const enrichedScreens = guide.screens.map((screen) => {
      const ov = screenOverrides.get(screen.id);
      if (!ov) return screen;
      appliedAny = true;

      const actionLabelMap = new Map<string, { label?: string; labelAr?: string }>();
      for (const al of ov.actionLabels || []) {
        actionLabelMap.set(al.actionId, al);
      }

      return {
        ...screen,
        title: ov.title || screen.title,
        titleAr: ov.titleAr || screen.titleAr,
        description: ov.description || screen.description,
        uxPattern: ov.uxPattern || screen.uxPattern,
        uxNotes: ov.uxNotes && ov.uxNotes.length > 0 ? ov.uxNotes : screen.uxNotes,
        states: {
          ...screen.states,
          empty: ov.emptyState || screen.states.empty,
        },
        actions: screen.actions.map((act) => {
          const al = actionLabelMap.get(act.id);
          if (!al) return act;
          return {
            ...act,
            label: al.label || act.label,
            labelAr: al.labelAr || act.labelAr,
          };
        }),
      };
    });

    if (!appliedAny) {
      return { guide, enriched: false };
    }

    const updatedGuide: FrontendGuide = {
      ...guide,
      generationMode: 'hybrid_ai',
      navigation: guide.navigation.map((grp) => ({
        ...grp,
        screens: grp.screens.map((ns) => {
          const updated = enrichedScreens.find((s) => s.id === ns.id);
          return updated
            ? { ...ns, title: updated.title, titleAr: updated.titleAr }
            : ns;
        }),
      })),
      screens: enrichedScreens,
    };

    updatedGuide.aiCodingPrompt = FrontendGuideBuilder.buildAiCodingPrompt(updatedGuide);
    return { guide: updatedGuide, enriched: true };
  }
}

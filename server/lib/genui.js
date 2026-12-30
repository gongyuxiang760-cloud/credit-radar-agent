import { z } from 'zod';

// GenUI Catalog 白名单：Agent 只能声明这些 block；客户端也只渲染这些组件。
export const BLOCK_TYPES = [
  'kpi_grid', 'maturity_timeline', 'table', 'reminder_list', 'funnel',
  'company_card', 'action_plan', 'script_card', 'callout', 'suggestion_grid',
  'upload_prompt', 'credit_extract', 'ai_insight',
];

const BlockSchema = z.object({
  type: z.string(),
  props: z.record(z.string(), z.any()),
});

export function sanitizeBlocks(blocks) {
  const accepted = [];
  const dropped = [];
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const parsed = BlockSchema.safeParse(block);
    if (!parsed.success || !BLOCK_TYPES.includes(block.type)) {
      dropped.push({ type: block?.type || 'unknown', reason: parsed.success ? 'not_in_catalog' : 'schema_mismatch' });
      continue;
    }
    accepted.push(block);
  }
  return { blocks: accepted, dropped };
}

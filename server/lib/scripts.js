import { z } from 'zod';
import { get, run } from '../db.js';
import { llmEnabled, chatJSON, plainText } from './llm.js';
import { daysBetween, todayISO, formatCnDate } from './time.js';
import { formatAmount } from './format.js';
import { stageMeta } from './opportunities.js';

export const COMPLIANCE = '合规提示：不承诺放款结果，不夸大利率优惠，不诱导客户违规挪用贷款；征信查询须取得书面授权；担保方式与费用须提前披露。';

export function buildScriptContext(opportunityId) {
  const opp = get(
    `SELECT o.*, c.name AS company_name, c.industry, c.region, c.legal_rep, c.uscc,
            l.lender, l.loan_type, l.amount AS loan_amount, l.balance, l.maturity_date,
            l.guarantee_type, l.five_class, l.status AS loan_status, l.overdue_days,
            u.name AS owner_name
     FROM opportunities o
     JOIN companies c ON c.id = o.company_id
     LEFT JOIN loans l ON l.id = o.loan_id
     LEFT JOIN users u ON u.id = o.owner_id
     WHERE o.id = ?`,
    opportunityId,
  );
  if (!opp) return null;
  const interactions = get(
    `SELECT type, note, created_at FROM interactions WHERE opportunity_id = ? ORDER BY id DESC LIMIT 3`,
    opportunityId,
  );
  const daysLeft = opp.maturity_date ? daysBetween(todayISO(), opp.maturity_date) : null;
  return {
    ...opp,
    days_left: daysLeft,
    days_text: daysLeft === null ? '到期日待补充' : daysLeft < 0 ? `${opp.loan_status === 'overdue' ? '已逾期' : '已到期'} ${Math.abs(daysLeft)} 天` : `剩 ${daysLeft} 天`,
    amount_text: formatAmount(opp.loan_amount || 0),
    balance_text: formatAmount(opp.balance || 0),
    maturity_text: formatCnDate(opp.maturity_date),
    stage_label: stageMeta(opp.stage).label,
    risk_text: [opp.five_class && opp.five_class !== '正常' ? `五级分类${opp.five_class}` : '', opp.overdue_days ? `逾期${opp.overdue_days}天` : ''].filter(Boolean).join('，') || '无重大风险',
    last_interaction: interactions ? `${interactions.type}：${interactions.note || ''}` : '暂无跟进记录',
  };
}

function tipsFor(ctx) {
  return [
    '先问后说：先确认客户是否已启动续贷、原行态度如何，再给建议。',
    '不要一上来报利率或承诺额度，先确认用途、担保方式和时间表。',
    `关键时间点：${ctx.maturity_text} 到期，${ctx.days_text}，倒排材料与审批节点。`,
    '记录客户原话与下一步时间，24 小时内二次跟进。',
  ];
}

export function templateScripts(ctx) {
  const c = ctx.company_name;
  const owner = ctx.owner_name || '客户经理';
  const lender = ctx.lender || '原贷款银行';
  const amount = ctx.amount_text || formatAmount(ctx.loan_amount);
  const maturity = ctx.maturity_text;
  const days = ctx.days_text;
  const legal = ctx.legal_rep || '负责人';
  const scripts = [
    {
      scene: 'renewal',
      scene_label: '续贷确认',
      channel: '电话',
      title: `续贷确认 · 电话首访（${days}）`,
      body: `您好，请问是${c}的${legal}总吗？我是${owner}，负责企业信贷服务。看到贵司在${lender}的${amount}贷款将在${maturity}到期，想提前跟您确认一下续贷安排：原行是否已经启动续贷？额度、利率和担保方式有没有变化？如果方便，我这边可以帮您把续贷材料和时间表梳理一遍，避免临期被动。`,
      tips: tipsFor(ctx),
    },
    {
      scene: 'renewal',
      scene_label: '续贷确认',
      channel: '微信',
      title: '续贷确认 · 微信首触',
      body: `${legal}总您好，我是${owner}。注意到贵司${lender}的${amount}贷款${maturity}到期（${days}），想提醒一下续贷窗口。您这边原行续贷启动了吗？如果额度或利率有变化，我可以帮您同步对比一下其他银行方案，先不打扰您决策。`,
      tips: tipsFor(ctx),
    },
    {
      scene: 'renewal',
      scene_label: '续贷确认',
      channel: '当面',
      title: '续贷确认 · 面访议程',
      body: `面访议程（30 分钟）：1）确认原行续贷进度、额度、利率、担保方式；2）核对未来 12 个月现金流与还款来源；3）确认材料清单与银行审批节点；4）给出“续贷 + 备选置换”双路径时间表。结束前约定下一次确认时间，并把负责人、财务、银行客户经理拉齐。`,
      tips: tipsFor(ctx),
    },
    {
      scene: 'refinance',
      scene_label: '置换方案',
      channel: '电话',
      title: '置换方案 · 电话切入',
      body: `${legal}总，如果原行这次续贷额度收紧、利率上浮，或者审批时间不确定，建议同步准备一个置换方案。我可以按抵押、担保、信用三条路径帮您对比 2-3 家银行，重点看综合成本、放款速度和抽贷风险。先不改变您原行安排，只做备选，您看要不要我整理一版对比表？`,
      tips: [
        '先确认客户对原行的真实态度，不贬低原行。',
        '对比表只写已核实的产品要素，不写“包批”“必放”。',
        '把置换的资金用途限定在合规的经营周转。',
      ],
    },
    {
      scene: 'refinance',
      scene_label: '置换方案',
      channel: '微信',
      title: '置换方案 · 微信跟进',
      body: `${legal}总，针对${maturity}到期的${amount}，我整理了两套备选：A 方案保留原行续贷、补充授信；B 方案置换到审批更快的银行。两套都标注了额度、利率区间、担保方式和预计放款时间，您先看，有疑问我随时解释。`,
      tips: [
        '微信只发要点，不刷屏；一次只推一个方案。',
        '利率写区间并注明“以银行最终审批为准”。',
        '约定 48 小时内电话解释。',
      ],
    },
    {
      scene: 'objection',
      scene_label: '异议处理',
      channel: '电话',
      title: '常见异议 · 利率太高 / 已在办 / 不需要',
      body: `利率高：理解，单看利率容易忽略综合成本；我把担保费、评估费、时间成本一起算给您看，再决定是否值得动。
已在办：那很好，我不打断原行流程，只帮您准备一个备选，万一额度或放款时点有变化，不至于被动。
不需要：没问题，那我把贵司下一个到期节点记下来，提前 90 天再提醒您；这期间如果原行抽贷或额度调整，随时找我。`,
      tips: [
        '先认同客户，再给信息，不争辩。',
        '“已在办”不要追问原行细节，尊重客户节奏。',
        '每次异议处理都要留下下一次联系时间。',
      ],
    },
    {
      scene: 'objection',
      scene_label: '异议处理',
      channel: '微信',
      title: '常见异议 · 微信简版',
      body: `理解您的顾虑。我不劝您现在换行，只做两件事：1）把${maturity}到期的${amount}续贷时间表帮您倒排；2）准备一个备选方案，原行顺利就不动，出现额度/放款变化再启用。您看我先发一版时间表？`,
      tips: [
        '微信不争论，给选择权。',
        '用“备选”替代“替换”，降低防御。',
        '结尾用一个轻问题推动回复。',
      ],
    },
  ];
  return scripts;
}

export function templateNextActions(ctx) {
  const d = ctx.days_left;
  if (ctx.loan_status === 'overdue') {
    return [
      { title: '核实逾期与还款安排', detail: '联系企业财务确认逾期原因、当前还款来源与银行处置态度。', due_in_days: 0 },
      { title: '制定化解方案', detail: '准备展期、重组、过桥或置换四类方案，标注成本与时间。', due_in_days: 1 },
      { title: '升级主管并留痕', detail: '在系统内记录风险事实，主管复核后决定是否上报。', due_in_days: 1 },
    ];
  }
  if (d !== null && d < 0) {
    return [
      { title: '确认续贷/结清状态', detail: '贷款已到期，先确认客户是否已续贷或结清，更新机会阶段。', due_in_days: 0 },
      { title: '补齐放款/还款凭证', detail: '拿到银行放款或还款凭证，避免五级分类与风险判断失真。', due_in_days: 1 },
      { title: '安排下一个到期节点', detail: '更新客户下一笔到期日，重新设置 90/60/30/7 提醒。', due_in_days: 3 },
    ];
  }
  if (d !== null && d <= 7) {
    return [
      { title: '锁定放款时点', detail: '与银行确认放款/续贷批复时点，倒排抵押登记与合同签署。', due_in_days: 1 },
      { title: '准备过桥预案', detail: '确认客户自有资金与过桥成本，避免到期日资金链断点。', due_in_days: 2 },
      { title: '确认还款来源', detail: '核对应收账款回款与订单回款，形成书面时间表。', due_in_days: 2 },
    ];
  }
  if (d !== null && d <= 30) {
    return [
      { title: '推动银行预审', detail: '提交财报、流水、征信授权与用途说明，拿到预审意见。', due_in_days: 2 },
      { title: '确认担保条件', detail: '核实抵押物评估值、抵押率与保证人意愿。', due_in_days: 3 },
      { title: '准备置换备选', detail: '同步接触 1-2 家银行，防止原行额度收紧。', due_in_days: 5 },
    ];
  }
  if (d !== null && d <= 60) {
    return [
      { title: '收集续贷资料', detail: '财报、银行流水、纳税、订单、抵押物权证。', due_in_days: 3 },
      { title: '确认续贷意愿', detail: '与负责人确认续贷金额、用途与担保安排。', due_in_days: 5 },
      { title: '预约银行沟通', detail: '约原行客户经理面谈，确认政策与时间表。', due_in_days: 7 },
    ];
  }
  return [
    { title: '建立联系', detail: '确认客户未来 12 个月融资计划与到期节点。', due_in_days: 7 },
    { title: '补齐企业信息', detail: '核对股权、关联企业、对外担保与实控人信息。', due_in_days: 10 },
    { title: '设置下次提醒', detail: '按 90/60/30/7 天节奏维护，不等临期才动作。', due_in_days: 14 },
  ];
}

const LLMSchema = z.object({
  scripts: z.array(z.object({
    scene: z.string().default('renewal'),
    scene_label: z.string().default('续贷确认'),
    channel: z.string().default('电话'),
    title: z.string().default(''),
    body: z.string().default(''),
    tips: z.array(z.string()).default([]),
  })).default([]),
  next_actions: z.array(z.object({
    title: z.string().default(''),
    detail: z.string().default(''),
    due_in_days: z.coerce.number().default(3),
  })).default([]),
}).passthrough();

export async function generateScripts(opportunityId, { force = false } = {}) {
  const ctx = buildScriptContext(opportunityId);
  if (!ctx) return null;
  if (!force) {
    const cached = get(
      `SELECT * FROM script_cache WHERE opportunity_id = ? AND created_at >= datetime('now','localtime','-1 day') ORDER BY id DESC LIMIT 1`,
      opportunityId,
    );
    if (cached) return { ...JSON.parse(cached.payload_json), cached: true };
  }

  let scripts = templateScripts(ctx);
  let nextActions = templateNextActions(ctx);
  let source = 'template';
  let model = null;

  if (llmEnabled()) {
    try {
      const system = `你是企业信贷销售教练，服务一线客户经理。根据给定的征信事实和机会阶段，生成可执行的沟通话术与下一步动作。只输出 JSON。
要求：
1. 话术必须引用真实的公司名、银行、金额、到期日、剩余天数，不得编造。
2. 不承诺放款、不承诺利率、不诱导违规挪用；涉及征信查询必须提示授权。
3. 覆盖 3 个场景：续贷确认（renewal）、置换方案（refinance）、异议处理（objection）；每个场景至少覆盖电话与微信两个渠道。
4. 语言口语化、短句、可直接照读；每条话术 80-220 字。
5. next_actions 给 3 条，按优先级排序，due_in_days 为相对今天的天数。
JSON 结构：{"scripts":[{"scene":"renewal","scene_label":"续贷确认","channel":"电话","title":"","body":"","tips":[""]}],"next_actions":[{"title":"","detail":"","due_in_days":3}]}`;
      const user = `客户与机会事实：\n${JSON.stringify(ctx, null, 2)}`;
      const out = await chatJSON({ system, user, temperature: 0.4, maxTokens: 3200 });
      const parsed = LLMSchema.parse(out.json);
      if (parsed.scripts.length >= 4) {
        scripts = parsed.scripts.map((x) => ({ ...x, title: plainText(x.title), body: plainText(x.body), tips: (x.tips || []).map(plainText) }));
        if (parsed.next_actions.length) nextActions = parsed.next_actions;
        source = 'llm';
        model = out.model;
      }
    } catch (err) {
      console.warn('[scripts] LLM fallback:', err.message);
    }
  }

  const payload = {
    scripts,
    next_actions: nextActions,
    compliance: COMPLIANCE,
    source,
    model,
    generated_at: new Date().toISOString(),
  };
  run(
    `INSERT INTO script_cache (opportunity_id, payload_json, created_by) VALUES (?, ?, ?)`,
    opportunityId, JSON.stringify(payload), ctx.owner_id || null,
  );
  return payload;
}

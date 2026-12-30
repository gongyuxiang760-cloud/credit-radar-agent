import { llmEnabled, chatText, plainText } from './llm.js';
import { daysBetween, todayISO } from './time.js';
import { formatAmount } from './format.js';

export async function generateInsight(data) {
  if (!llmEnabled()) return null;
  const loans = (data.loans || []).map((l) => ({
    lender: l.lender,
    type: l.loan_type,
    amount: formatAmount(l.amount),
    balance: formatAmount(l.balance),
    maturity: l.maturity_date,
    days_left: l.maturity_date ? daysBetween(todayISO(), l.maturity_date) : null,
    guarantee: l.guarantee_type,
    five_class: l.five_class,
    status: l.status,
  }));
  const facts = {
    company: data.company,
    summary: data.summary,
    risk_flags: (data.risk_flags || []).filter((f) => f !== 'guarantee_exposure'),
    has_guaranteed_loans: (data.loans || []).some((l) => /保证|抵押|质押/.test(l.guarantee_type || '')),
    loans,
  };
  const system = `你是企业信贷风险与续贷顾问。只依据给定事实回答，不要编造数字、企业或银行。
输出 2-3 句中文：第一句给最值得关注的 1-2 个点；第二句给下一步动作；第三句给风险/合规提醒。
不承诺放款，不承诺利率，不诱导违规挪用；不要输出列表标题，不要重复 JSON。`;
  const out = await chatText({
    system,
    user: `请基于以下事实给出简短解读：\n${JSON.stringify(facts)}`,
    temperature: 0.2,
    maxTokens: 320,
  });
  return { text: plainText(out.content.trim()), model: out.model };
}

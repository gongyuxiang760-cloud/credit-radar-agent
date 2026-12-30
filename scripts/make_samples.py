#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成演示用企业征信报告（PDF + TXT）。数据为合成数据，不构成真实征信结论。"""
import os
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = "/Library/Fonts/Arial Unicode.ttf"
pdfmetrics.registerFont(TTFont("CN", FONT))

INK = HexColor("#111827")
MUTED = HexColor("#6B7280")
ACCENT = HexColor("#0F766E")
LINE = HexColor("#D1D5DB")

COMPANIES = [
    {
        "name": "苏州恒锐精密制造有限公司",
        "uscc": "91320583MA1XK7Q23R",
        "industry": "制造业 / 精密零部件",
        "region": "江苏省昆山市",
        "capital": "5000万元人民币",
        "founded": "2012-03-18",
        "legal": "周建国",
        "report_no": "CR202611200001",
        "report_date": "2026-11-20",
        "loans": [
            {"no": 1, "lender": "中国工商银行昆山分行", "type": "流动资金贷款", "amount": "500万元", "balance": "420万元",
             "start": "2025-02-15", "maturity": "2026-12-01", "guarantee": "抵押（厂房）", "five": "正常", "rate": "3.85%", "status": "未结清"},
            {"no": 2, "lender": "中国建设银行昆山分行", "type": "抵押贷款", "amount": "300万元", "balance": "260万元",
             "start": "2025-12-24", "maturity": "2026-12-24", "guarantee": "抵押（土地）", "five": "正常", "rate": "3.70%", "status": "未结清"},
            {"no": 3, "lender": "宁波银行苏州分行", "type": "信用贷款", "amount": "200万元", "balance": "180万元",
             "start": "2026-01-23", "maturity": "2027-01-23", "guarantee": "信用", "five": "正常", "rate": "4.20%", "status": "未结清"},
            {"no": 4, "lender": "江苏银行昆山支行", "type": "设备按揭贷款", "amount": "150万元", "balance": "120万元",
             "start": "2026-02-22", "maturity": "2027-02-22", "guarantee": "抵押（设备）", "five": "正常", "rate": "4.05%", "status": "未结清"},
            {"no": 5, "lender": "中国农业银行昆山分行", "type": "流动资金贷款", "amount": "400万元", "balance": "400万元",
             "start": "2026-05-10", "maturity": "2027-05-10", "guarantee": "保证", "five": "正常", "rate": "3.95%", "status": "未结清"},
        ],
        "guarantee": "为昆山恒锐贸易有限公司提供连带责任保证，担保金额300万元，担保余额300万元。",
        "overdue": "截至报告日，无逾期记录。",
        "queries": "近6个月机构查询4次，其中贷款审批2次、贷后管理2次。",
        "risk": "无重大风险提示。",
    },
    {
        "name": "杭州云栖数字科技有限公司",
        "uscc": "91330106MA2H8YQ64K",
        "industry": "信息传输、软件和信息技术服务业",
        "region": "浙江省杭州市西湖区",
        "capital": "2000万元人民币",
        "founded": "2018-07-09",
        "legal": "林晓峰",
        "report_no": "CR202611180002",
        "report_date": "2026-11-18",
        "loans": [
            {"no": 1, "lender": "杭州银行科技支行", "type": "科技信用贷", "amount": "300万元", "balance": "300万元",
             "start": "2026-06-15", "maturity": "2027-06-15", "guarantee": "信用", "five": "正常", "rate": "4.35%", "status": "未结清"},
            {"no": 2, "lender": "招商银行杭州分行", "type": "流动资金贷款", "amount": "200万元", "balance": "150万元",
             "start": "2026-03-10", "maturity": "2027-03-10", "guarantee": "保证", "five": "正常", "rate": "4.10%", "status": "未结清"},
        ],
        "guarantee": "无。",
        "overdue": "截至报告日，无逾期记录。",
        "queries": "近6个月机构查询7次，其中贷款审批4次、贷后管理3次。",
        "risk": "信用贷占比较高，关注续贷政策变化。",
    },
    {
        "name": "宁波甬盛国际贸易有限公司",
        "uscc": "91330206MA2AF5T81N",
        "industry": "批发和零售业 / 进出口贸易",
        "region": "浙江省宁波市北仑区",
        "capital": "1000万元人民币",
        "founded": "2015-11-02",
        "legal": "陈海波",
        "report_no": "CR202611190003",
        "report_date": "2026-11-19",
        "loans": [
            {"no": 1, "lender": "中国银行宁波分行", "type": "进口押汇", "amount": "800万元", "balance": "800万元",
             "start": "2026-05-20", "maturity": "2026-12-15", "guarantee": "抵押（仓单）", "five": "正常", "rate": "4.60%", "status": "未结清"},
            {"no": 2, "lender": "宁波银行北仑支行", "type": "出口商票融资", "amount": "500万元", "balance": "500万元",
             "start": "2026-03-01", "maturity": "2027-03-01", "guarantee": "保证", "five": "正常", "rate": "4.45%", "status": "未结清"},
            {"no": 3, "lender": "中国民生银行宁波分行", "type": "流动资金贷款", "amount": "300万元", "balance": "300万元",
             "start": "2025-12-01", "maturity": "2026-11-01", "guarantee": "抵押（房产）", "five": "逾期", "rate": "5.20%", "status": "逾期", "overdue_days": 23},
        ],
        "guarantee": "为宁波甬盛物流有限公司提供连带责任保证，担保金额500万元，担保余额500万元。",
        "overdue": "截至报告日，存在1笔逾期贷款，逾期本金300万元，逾期天数23天。",
        "queries": "近6个月机构查询11次，其中贷款审批6次、担保审查2次、贷后管理3次。",
        "risk": "已发生逾期，且存在关联企业互保，建议优先处置。",
    },
    {
        "name": "合肥徽能新能源科技有限公司",
        "uscc": "91340100MA2T9K3L5P",
        "industry": "新能源 / 光伏储能",
        "region": "安徽省合肥市高新区",
        "capital": "8000万元人民币",
        "founded": "2016-05-26",
        "legal": "赵明远",
        "report_no": "CR202611170004",
        "report_date": "2026-11-17",
        "loans": [
            {"no": 1, "lender": "徽商银行合肥分行", "type": "项目贷款", "amount": "1200万元", "balance": "980万元",
             "start": "2025-09-30", "maturity": "2027-09-30", "guarantee": "抵押（在建工程）", "five": "正常", "rate": "4.15%", "status": "未结清"},
            {"no": 2, "lender": "国家开发银行安徽省分行", "type": "绿色信贷", "amount": "2000万元", "balance": "2000万元",
             "start": "2026-01-15", "maturity": "2028-01-15", "guarantee": "质押（应收账款）", "five": "正常", "rate": "3.60%", "status": "未结清"},
        ],
        "guarantee": "无。",
        "overdue": "截至报告日，无逾期记录。",
        "queries": "近6个月机构查询3次，其中贷款审批1次、贷后管理2次。",
        "risk": "项目贷集中度高，关注项目建设进度与补贴回款。",
    },
    {
        "name": "上海麦禾餐饮管理有限公司",
        "uscc": "91310115MA1K4R6X2W",
        "industry": "住宿和餐饮业 / 连锁餐饮",
        "region": "上海市浦东新区",
        "capital": "500万元人民币",
        "founded": "2019-09-12",
        "legal": "许文静",
        "report_no": "CR202611160005",
        "report_date": "2026-11-16",
        "loans": [
            {"no": 1, "lender": "上海银行浦东分行", "type": "小微经营贷", "amount": "150万元", "balance": "150万元",
             "start": "2026-08-01", "maturity": "2027-08-01", "guarantee": "抵押（房产）", "five": "关注", "rate": "4.80%", "status": "未结清"},
            {"no": 2, "lender": "上海农商银行", "type": "信用贷款", "amount": "80万元", "balance": "80万元",
             "start": "2026-09-01", "maturity": "2027-02-28", "guarantee": "信用", "five": "正常", "rate": "5.10%", "status": "未结清"},
        ],
        "guarantee": "无。",
        "overdue": "截至报告日，无逾期记录。",
        "queries": "近6个月机构查询9次，其中贷款审批5次、贷后管理4次。",
        "risk": "贷款五级分类为关注，近6个月贷款审批查询5次，多头借贷倾向明显。",
    },
]


def build_lines(c):
    lines = [("title", "企业信用报告（简版）"),
             ("meta", f"报告编号：{c['report_no']}    查询日期：{c['report_date']}"),
             ("meta", "报告类型：企业信用报告    数据来源：商业银行报送（演示样例）"),
             ("section", "一、企业基本信息"),
             ("kv", f"企业名称：{c['name']}"),
             ("kv", f"统一社会信用代码：{c['uscc']}"),
             ("kv", f"所属行业：{c['industry']}"),
             ("kv", f"注册地区：{c['region']}"),
             ("kv", f"注册资本：{c['capital']}"),
             ("kv", f"成立日期：{c['founded']}"),
             ("kv", f"法定代表人：{c['legal']}"),
             ("kv", "经营状态：存续"),
             ("section", "二、信贷信息"),
             ("sub", "（一）未结清贷款")]
    total = 0
    bal = 0
    for l in c["loans"]:
        total += int(l["amount"].replace("万元", ""))
        bal += int(l["balance"].replace("万元", ""))
        lines.append(("loan", f"{l['no']}. 贷款机构：{l['lender']}"))
        lines.append(("kv2", f"   业务种类：{l['type']}"))
        lines.append(("kv2", f"   授信金额：{l['amount']}"))
        lines.append(("kv2", f"   贷款余额：{l['balance']}"))
        lines.append(("kv2", f"   发放日期：{l['start']}"))
        lines.append(("kv2", f"   到期日期：{l['maturity']}"))
        lines.append(("kv2", f"   担保方式：{l['guarantee']}"))
        lines.append(("kv2", f"   五级分类：{l['five']}"))
        lines.append(("kv2", f"   年利率：{l['rate']}"))
        lines.append(("kv2", f"   贷款状态：{l['status']}"))
        if l.get("overdue_days"):
            lines.append(("kv2", f"   逾期天数：{l['overdue_days']}天"))
    lines.append(("kv", f"合计：未结清贷款{len(c['loans'])}笔，授信总额{total}万元，贷款余额{bal}万元。"))
    lines.append(("sub", "（二）已结清贷款"))
    lines.append(("kv2", "近24个月已结清贷款2笔，结清金额合计260万元，无展期记录。"))
    lines.append(("section", "三、担保信息"))
    lines.append(("kv", c["guarantee"]))
    lines.append(("section", "四、逾期及不良信息"))
    lines.append(("kv", c["overdue"]))
    lines.append(("section", "五、查询记录"))
    lines.append(("kv", c["queries"]))
    lines.append(("section", "六、风险提示"))
    lines.append(("kv", c["risk"]))
    lines.append(("note", "说明：本报告为演示样例，数据为合成数据，不构成真实征信结论。征信查询已取得企业书面授权。"))
    return lines


def render_pdf(c, path):
    W, H = A4
    cv = canvas.Canvas(path, pagesize=A4)
    cv.setTitle(f"{c['name']} 企业信用报告")
    left, right = 56, W - 56
    y = H - 64

    def new_page():
        nonlocal y
        cv.showPage()
        y = H - 64

    def ensure(need):
        nonlocal y
        if y - need < 56:
            new_page()

    for kind, text in build_lines(c):
        if kind == "title":
            ensure(40)
            cv.setFillColor(INK); cv.setFont("CN", 19)
            cv.drawString(left, y, text); y -= 30
        elif kind == "meta":
            ensure(16)
            cv.setFillColor(MUTED); cv.setFont("CN", 9)
            cv.drawString(left, y, text); y -= 15
        elif kind == "section":
            ensure(34)
            y -= 8
            cv.setFillColor(ACCENT); cv.setFont("CN", 12.5)
            cv.drawString(left, y, text); y -= 7
            cv.setStrokeColor(LINE); cv.setLineWidth(0.6)
            cv.line(left, y, right, y); y -= 19
        elif kind == "sub":
            ensure(22)
            cv.setFillColor(INK); cv.setFont("CN", 11)
            cv.drawString(left, y, text); y -= 18
        elif kind == "loan":
            ensure(24)
            y -= 3
            cv.setFillColor(INK); cv.setFont("CN", 10.5)
            cv.drawString(left, y, text); y -= 17
        elif kind == "kv2":
            ensure(16)
            cv.setFillColor(INK); cv.setFont("CN", 9.8)
            cv.drawString(left + 10, y, text); y -= 15.5
        elif kind == "kv":
            # 简单换行，避免超出页面
            max_chars = 46
            chunks = [text[i:i + max_chars] for i in range(0, len(text), max_chars)] or [""]
            for k, chunk in enumerate(chunks):
                ensure(16)
                cv.setFillColor(INK); cv.setFont("CN", 10)
                cv.drawString(left + (0 if k == 0 else 14), y, chunk); y -= 15.8
        else:
            ensure(18)
            cv.setFillColor(MUTED); cv.setFont("CN", 8.5)
            cv.drawString(left, y, text); y -= 15

    cv.setFillColor(MUTED); cv.setFont("CN", 8)
    cv.drawString(left, 32, "CreditRadar · 演示样例")
    cv.drawRightString(right, 32, f"{c['name']}")
    cv.save()


def main():
    pdf_dir = os.path.join(BASE, "samples", "pdf")
    txt_dir = os.path.join(BASE, "samples", "txt")
    os.makedirs(pdf_dir, exist_ok=True)
    os.makedirs(txt_dir, exist_ok=True)
    for c in COMPANIES:
        safe = c["name"]
        render_pdf(c, os.path.join(pdf_dir, f"{safe}-企业信用报告.pdf"))
        with open(os.path.join(txt_dir, f"{safe}-企业信用报告.txt"), "w", encoding="utf-8") as f:
            for kind, text in build_lines(c):
                prefix = "" if kind in ("title", "meta", "section", "sub") else ""
                f.write(prefix + text + "\n")
        print("generated", c["name"])
    print("done")


if __name__ == "__main__":
    main()

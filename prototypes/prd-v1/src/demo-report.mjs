const csv = '产品,9月,10月\nA,120,150\nB,80,100';

export function report() {
  const rows = csv.split('\n').slice(1).map(row => row.split(','));
  const previous = rows.reduce((total, row) => total + Number(row[1]), 0);
  const current = rows.reduce((total, row) => total + Number(row[2]), 0);
  return `# 经营分析报告\n\n公开合成数据，不代表客户业务。\n\n9 月合计：${previous}\n\n10 月合计：${current}\n\n环比增长：${(current / previous - 1) * 100}%\n\nA、B 两类均增长 25%。建议结合实际样本规模与成本核对结论。\n\n来源：sales.csv。`;
}

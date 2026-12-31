import type { AskSessionRequest, AuthorizedDocInput, ExecuteTaskRequest, SuperAgentRunRequest } from '../types.js';

export function buildSuperAgentPrompt(req: SuperAgentRunRequest, docs: AuthorizedDocInput[]): string {
  const langLine =
    req.language === 'en'
      ? 'Respond and write deliverables in English.'
      : '请使用简体中文汇报与生成交付产物。';
  const docSection =
    docs.length > 0
      ? [
          '工作区 `docs/` 中已放入以下参考资料（同时见 `MANIFEST.md`）：',
          ...docs.map((d) => `- 《${d.name}》 v${d.version}`),
        ].join('\n')
      : '工作区 `docs/` 暂无附加资料，可按需联网检索、编写脚本或直接生成交付文件。';

  return [
    '[Argo Super Agent 任务]',
    langLine,
    '请按以下工作流自主完成目标：',
    '1. 先调用 `todo_write` 拆解清晰的执行计划，并在推进中更新状态；',
    '2. 自主读取 `docs/` 资料、必要时联网搜索/抓网页、运行脚本做整理或分析；',
    '3. 将最终交付产物写入工作区 `output/` 目录（如 `.md` 报告、`.html` 可视化页面、`.csv` 表格等）；',
    '4. 完成后输出结构化的执行总结，并列出你在 `output/` 中产出的文件名。',
    '',
    docSection,
    '',
    `用户目标：${req.prompt}`,
  ].join('\n');
}

export function buildAskPrompt(req: AskSessionRequest, docs: AuthorizedDocInput[]): string {
  const langLine =
    req.language === 'en' ? 'Please respond in English.' : '请使用简体中文回答。';
  if (docs.length === 0) {
    return [
      `[Argo 会话]`,
      langLine,
      '如果问题需要联网调研、运行脚本或在 output/ 中生成交付文件，可以直接调用工具自主完成。',
      '',
      `用户输入：${req.question}`,
    ].join('\n');
  }
  const docList = docs.map((d) => `- 《${d.name}》 v${d.version}（已放在工作区 docs/ 目录）`).join('\n');
  return [
    `[Argo 会话]`,
    langLine,
    '请先读取工作区中的 MANIFEST.md 和 docs/ 内对应文件，依据资料作答并在结论中标明引用的文件名与版本号；如需产出报告或表格可写入 output/ 目录。',
    '本次参考资料：',
    docList,
    '',
    `用户输入：${req.question}`,
  ].join('\n');
}

export function buildTaskPrompt(req: ExecuteTaskRequest, docs: AuthorizedDocInput[]): string {
  const langLine =
    req.outputLanguage === 'en'
      ? 'Output language requirement: English (strictly follow this deliverable language).'
      : '交付语言要求：简体中文（严格遵守交付语言要求）。';
  const docList =
    docs.length > 0
      ? docs.map((d) => `- 《${d.name}》 v${d.version}（工作区 docs/ 目录）`).join('\n')
      : '- 无附加资料';

  if (req.mode === 'revision') {
    return [
      `[Argo 正式任务返工修改]`,
      `任务标题：${req.taskTitle}`,
      `事项背景：${req.goal}`,
      langLine,
      '请先阅读工作区 MANIFEST.md 与 docs/ 下的授权资料，结合以下验收退回意见与补充指令，输出完整修订后的正文（同时可将完整版本保存到 output/ 目录，并在最终回复中直接输出可交付文本）：',
      req.reviewNote ? `验收退回意见：${req.reviewNote}` : '',
      req.instruction ? `经办人补充指令：${req.instruction}` : '',
      req.previousDeliverable ? `上一版交付正文参考：\n${req.previousDeliverable}` : '',
      '授权资料列表：',
      docList,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  return [
    `[Argo 正式任务首稿起草]`,
    `任务标题：${req.taskTitle}`,
    `事项背景：${req.goal}`,
    langLine,
    '请先阅读工作区 MANIFEST.md 与 docs/ 下的授权资料，起草完整可交付正文（直接输出交付文本，标明关键依据来源）：',
    req.instruction ? `经办人说明：${req.instruction}` : '',
    '授权资料列表：',
    docList,
  ]
    .filter(Boolean)
    .join('\n\n');
}

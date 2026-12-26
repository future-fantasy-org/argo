export type StepCategory =
  | 'read'
  | 'write'
  | 'search'
  | 'analyze'
  | 'plan'
  | 'subagent'
  | 'other';

export interface HumanizedStep {
  category: StepCategory;
  /** Natural-language progress label while running (Chinese) */
  runningLabelZh: string;
  /** Natural-language progress label while running (English) */
  runningLabelEn: string;
  /** Natural-language completed label (Chinese) */
  doneLabelZh: string;
  /** Natural-language completed label (English) */
  doneLabelEn: string;
  /** Natural-language failed/denied label (Chinese) */
  errorLabelZh: string;
  /** Natural-language failed/denied label (English) */
  errorLabelEn: string;
  /** Live floating mascot action phrase (Chinese / English) */
  mascotActionZh: string;
  mascotActionEn: string;
  /** Short user-facing context (e.g. filename or query, never raw JSON or paths) */
  userDetail: string;
  /** Raw technical details preserved strictly for opt-in expansion */
  technicalDetail: string;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  return val as Record<string, unknown>;
}

/** Pure POSIX basename — keeps this module free of `node:*` imports for the embedded host. */
function basename(rawPath: string): string {
  const trimmed = rawPath.replace(/\/+$/u, '');
  const slash = trimmed.lastIndexOf('/');
  return slash === -1 ? trimmed : trimmed.slice(slash + 1);
}

function extractFriendlyFilename(rawPath: string): string {
  const base = basename(rawPath.trim());
  // Strip materialized doc prefix like "doc-schedule-v5-排期表.md" -> "《排期表》v5"
  const docMatch = base.match(/^(?:doc|platform)-[a-zA-Z0-9_-]+-v(\d+)-(.+?)\.md$/);
  if (docMatch) {
    return `《${docMatch[2]}》v${docMatch[1]}`;
  }
  return base || rawPath;
}

function safeJsonPreview(val: unknown, maxLen = 400): string {
  if (val === undefined || val === null) return '';
  const str = typeof val === 'string' ? val : JSON.stringify(val, null, 2);
  return str.length > maxLen ? str.slice(0, maxLen) + '…' : str;
}

/**
 * Translates raw DSH tool calls (read, write, bash, web_search, todo_write, subagent, etc.)
 * into calm, user-friendly natural-language descriptions while preserving exact raw details
 * in `technicalDetail` for opt-in inspection.
 */
export function humanizeToolCall(toolName: string, rawArgs: unknown): HumanizedStep {
  const lower = toolName.toLowerCase();
  const obj = asRecord(rawArgs);
  const technicalDetail = `${toolName}${rawArgs ? `\n${safeJsonPreview(rawArgs, 500)}` : ''}`;

  // 1. Planning / Todo
  if (lower.includes('todo') || lower.includes('plan')) {
    const count = Array.isArray(obj?.todos)
      ? obj.todos.length
      : Array.isArray(obj?.items)
        ? obj.items.length
        : 0;
    const detail = count > 0 ? `${count} 项步骤` : '';
    return {
      category: 'plan',
      runningLabelZh: '正在梳理执行计划',
      runningLabelEn: 'Planning steps',
      doneLabelZh: count > 0 ? `已更新执行计划（${count} 项）` : '已更新执行计划',
      doneLabelEn: count > 0 ? `Updated plan (${count} steps)` : 'Updated plan',
      errorLabelZh: '更新执行计划失败',
      errorLabelEn: 'Failed to update plan',
      mascotActionZh: '正在规划步骤',
      mascotActionEn: 'Planning steps',
      userDetail: detail,
      technicalDetail,
    };
  }

  // 2. Web search / fetch
  if (lower.includes('web') || lower.includes('search') || lower.includes('fetch')) {
    const query = String(obj?.query ?? obj?.q ?? obj?.url ?? '').trim();
    const shortQuery = query.length > 48 ? query.slice(0, 48) + '…' : query;
    const isFetch = lower.includes('fetch') || query.startsWith('http');
    return {
      category: 'search',
      runningLabelZh: isFetch ? '正在查看网页内容' : '正在联网检索资料',
      runningLabelEn: isFetch ? 'Reading web page' : 'Searching the web',
      doneLabelZh: isFetch ? '已获取网页内容' : '已完成联网检索',
      doneLabelEn: isFetch ? 'Read web page' : 'Completed web search',
      errorLabelZh: isFetch ? '网页访问未成功' : '联网检索未成功',
      errorLabelEn: isFetch ? 'Could not fetch web page' : 'Web search failed',
      mascotActionZh: isFetch ? '正在查网页' : '正在联网检索',
      mascotActionEn: isFetch ? 'Reading web' : 'Searching web',
      userDetail: shortQuery,
      technicalDetail,
    };
  }

  // 3. File write / edit
  if (lower.includes('write') || lower.includes('edit') || lower.includes('create_file')) {
    const rawPath = String(obj?.file_path ?? obj?.path ?? obj?.target_path ?? '').trim();
    const friendly = rawPath ? extractFriendlyFilename(rawPath) : '交付文件';
    return {
      category: 'write',
      runningLabelZh: `正在撰写 ${friendly}`,
      runningLabelEn: `Writing ${friendly}`,
      doneLabelZh: `已生成 ${friendly}`,
      doneLabelEn: `Saved ${friendly}`,
      errorLabelZh: `写入 ${friendly} 未成功`,
      errorLabelEn: `Failed to write ${friendly}`,
      mascotActionZh: '正在撰写文档',
      mascotActionEn: 'Writing artifact',
      userDetail: friendly,
      technicalDetail,
    };
  }

  // 4. File read / list / grep / glob
  if (
    lower.includes('read') ||
    lower.includes('glob') ||
    lower.includes('grep') ||
    lower === 'ls' ||
    lower.includes('list') ||
    lower.includes('find')
  ) {
    const rawPath = String(obj?.file_path ?? obj?.path ?? obj?.dir ?? obj?.pattern ?? '').trim();
    const isManifest = rawPath.endsWith('MANIFEST.md');
    const friendly = isManifest
      ? '工作区资料清单'
      : rawPath
        ? extractFriendlyFilename(rawPath)
        : '工作区资料';
    const isSearch = lower.includes('grep') || lower.includes('glob') || lower.includes('find');
    return {
      category: 'read',
      runningLabelZh: isSearch ? '正在查找相关资料内容' : `正在阅读 ${friendly}`,
      runningLabelEn: isSearch ? 'Searching workspace files' : `Reading ${friendly}`,
      doneLabelZh: isSearch ? '已定位相关资料' : `已阅读 ${friendly}`,
      doneLabelEn: isSearch ? 'Located relevant files' : `Read ${friendly}`,
      errorLabelZh: `读取 ${friendly} 未成功`,
      errorLabelEn: `Could not read ${friendly}`,
      mascotActionZh: '正在阅读资料',
      mascotActionEn: 'Reading sources',
      userDetail: friendly,
      technicalDetail,
    };
  }

  // 5. Shell / script execution (hide raw bash commands behind clean natural-language intent!)
  if (lower.includes('bash') || lower.includes('shell') || lower.includes('pwsh') || lower.includes('exec')) {
    const cmd = String(obj?.command ?? obj?.cmd ?? '').trim();
    const desc = String(obj?.description ?? '').trim();
    let intentZh = '整理并验证数据';
    let intentEn = 'Analyzing and processing data';
    if (desc && desc.length <= 42) {
      intentZh = desc;
      intentEn = desc;
    } else if (/python|node|jq|awk|csv/i.test(cmd)) {
      intentZh = '运行脚本整理数据与产物';
      intentEn = 'Processing data and building output';
    } else if (/ls|find|cat|head|wc/i.test(cmd)) {
      intentZh = '检查工作区文件状态';
      intentEn = 'Checking workspace files';
    } else if (/test|check|lint|build/i.test(cmd)) {
      intentZh = '校验生成结果的完整性';
      intentEn = 'Verifying generated output';
    }
    return {
      category: 'analyze',
      runningLabelZh: `正在${intentZh}`,
      runningLabelEn: intentEn,
      doneLabelZh: `已完成${intentZh}`,
      doneLabelEn: `Completed: ${intentEn}`,
      errorLabelZh: `${intentZh}时遇到问题`,
      errorLabelEn: `Issue while ${intentEn.toLowerCase()}`,
      mascotActionZh: '正在分析处理',
      mascotActionEn: 'Analyzing',
      userDetail: '',
      technicalDetail,
    };
  }

  // 6. Subagent / Team delegation
  if (lower.includes('subagent') || lower.includes('agent') || lower.includes('team')) {
    const role = String(obj?.role ?? obj?.description ?? obj?.name ?? '').trim();
    return {
      category: 'subagent',
      runningLabelZh: role ? `正在并行处理：${role}` : '正在并行委派子任务',
      runningLabelEn: role ? `Working in parallel: ${role}` : 'Delegating subtask',
      doneLabelZh: role ? `已完成子任务：${role}` : '已完成并行子任务',
      doneLabelEn: role ? `Finished subtask: ${role}` : 'Finished subtask',
      errorLabelZh: '子任务执行未完成',
      errorLabelEn: 'Subtask did not finish',
      mascotActionZh: '正在并行处理',
      mascotActionEn: 'Working in parallel',
      userDetail: role,
      technicalDetail,
    };
  }

  // Fallback
  return {
    category: 'other',
    runningLabelZh: '正在处理当前步骤',
    runningLabelEn: 'Working on step',
    doneLabelZh: '已完成处理步骤',
    doneLabelEn: 'Completed step',
    errorLabelZh: '该步骤执行未成功',
    errorLabelEn: 'Step did not succeed',
    mascotActionZh: '正在处理中',
    mascotActionEn: 'Working',
    userDetail: '',
    technicalDetail,
  };
}

export function humanizeApproval(
  toolName: string,
  rawArgs: unknown,
  scope: 'allowed_once' | 'always_allowed' | 'denied',
  denyReason?: string
): {
  title: string;
  action: string;
  target: string;
  purpose: string;
  detail: string;
  technicalDetail: string;
  kind: 'web' | 'workspace' | 'shell' | 'subagent';
} {
  const step = humanizeToolCall(toolName, rawArgs);
  const kind: 'web' | 'workspace' | 'shell' | 'subagent' =
    step.category === 'search'
      ? 'web'
      : step.category === 'analyze'
        ? 'shell'
        : step.category === 'subagent'
          ? 'subagent'
          : 'workspace';

  if (scope === 'denied') {
    const action = '拦截越权操作';
    const target = step.userDetail || '受限资源';
    const purpose = denyReason || '按当前空间安全策略已拒绝此操作。';
    return {
      title: `已拦截：${step.runningLabelZh.replace(/^正在/, '')}`,
      action,
      target,
      purpose,
      detail: purpose,
      technicalDetail: step.technicalDetail,
      kind,
    };
  }

  if (kind === 'web') {
    const target = step.userDetail || '外部公开网页';
    const purpose = '联网检索或读取公开信息以核对事实并补充依据。';
    return {
      title: `联网访问 · ${target}`,
      action: '联网访问',
      target,
      purpose,
      detail: purpose,
      technicalDetail: step.technicalDetail,
      kind,
    };
  }
  if (kind === 'shell') {
    const action = '本地数据处理';
    const target = '当前会话隔离工作区';
    const purpose = step.runningLabelZh.replace(/^正在/, '在隔离工作区内');
    return {
      title: `${action} · ${target}`,
      action,
      target,
      purpose,
      detail: purpose,
      technicalDetail: step.technicalDetail,
      kind,
    };
  }
  const target = step.userDetail || 'output/ 交付目录';
  const purpose = '将整理好的报告、表格或页面写入当前会话工作区。';
  return {
    title: `写入产物 · ${target}`,
    action: '写入产物',
    target,
    purpose,
    detail: purpose,
    technicalDetail: step.technicalDetail,
    kind,
  };
}

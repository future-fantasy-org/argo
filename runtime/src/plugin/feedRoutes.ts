import { AgentIdentityStore, type AgentFeedSourceRef } from '../identity.js';
import type { SuperAgentStateStore } from '../superagent.js';
import type { AuthorizedDocInput } from '../types.js';
import { type GatewayRoute, readJsonBody, sendJson } from '../host-node/httpGateway.js';
import type { ActiveRun, EnsureSession, StartRun } from './runTypes.js';
import { queryScope } from './queryScope.js';

interface Dependencies {
  identity: AgentIdentityStore;
  superagent: SuperAgentStateStore;
  ensureSession: EnsureSession;
  startRun: StartRun;
  runsById: ReadonlyMap<string, ActiveRun>;
}

export function createFeedRoutes(deps: Dependencies): GatewayRoute {
  const { identity, superagent, ensureSession, startRun, runsById } = deps;
  return async ({ req, res, url, pathname }) => {
    // GET/PUT /v1/agent/feed-instructions — persist scoped instructions guiding future Ideas generation
    if (pathname === '/v1/agent/feed-instructions') {
      if (req.method === 'GET') {
        const text = identity.getFeedInstructions(queryScope(url));
        sendJson(res, 200, { feedInstructions: text, instructions: text });
        return true;
      }
      if (req.method === 'PUT') {
        const body = await readJsonBody<{
          feedInstructions?: string;
          instructions?: string;
          orgId?: string;
          spaceId?: string;
          actorId?: string;
        }>(req);
        const text = body.feedInstructions ?? body.instructions ?? '';
        const saved = identity.setFeedInstructions(text, queryScope(url, body));
        sendJson(res, 200, { ...saved, instructions: saved.feedInstructions });
        return true;
      }
    }

    // GET /v1/agent/feed — list real generated Feed & Ideas items (empty until generated)
    if (req.method === 'GET' && pathname === '/v1/agent/feed') {
      const scope = queryScope(url);
      sendJson(res, 200, {
        feedInstructions: identity.getFeedInstructions(scope),
        items: identity.listFeedItems(scope),
        isolationMode: scope.orgId && scope.spaceId ? 'local_demo_isolation_no_server_auth' : 'legacy_unscoped',
      });
      return true;
    }

    // POST /v1/agent/feed/generate — run a real DSH turn to generate sourced Feed & Ideas from authorized workspace context
    if (req.method === 'POST' && pathname === '/v1/agent/feed/generate') {
      const body = await readJsonBody<{
        orgId?: string;
        spaceId?: string;
        actorId?: string;
        docs?: AuthorizedDocInput[];
      }>(req);
      const scope = queryScope(url, body);
      const spaceId = scope.spaceId || 'local';
      const actorId = scope.actorId || 'owner';
      const docs = body.docs ?? [];
      const instructions = identity.getFeedInstructions(scope);
      const scopedGoals = identity.listGoals(scope).filter((g) => g.status !== 'completed');
      const scopedRuns = superagent
        .listTickets(spaceId)
        .filter((tk) => tk.chatKind !== 'main' && (tk.responseText.trim().length > 0 || tk.artifacts.length > 0))
        .slice(0, 6);

      // Honest empty state: never fabricate Feed/Ideas when no authorized workspace sources exist
      if (docs.length === 0 && scopedGoals.length === 0 && scopedRuns.length === 0) {
        sendJson(res, 200, {
          generated: 0,
          items: [],
          allItems: identity.listFeedItems(scope),
          reason: 'no_authorized_sources',
        });
        return true;
      }

      // Build verified source registry so generated items can ONLY cite real authorized sources
      const validSources = new Map<string, AgentFeedSourceRef>();
      for (const d of docs) {
        validSources.set(`doc:${d.id}`, {
          kind: 'doc',
          id: d.id,
          label: `${d.name} v${d.version}`,
          version: d.version,
        });
      }
      for (const g of scopedGoals) {
        validSources.set(`goal:${g.id}`, {
          kind: 'goal',
          id: g.id,
          label: g.title,
          timestamp: g.updatedAt,
        });
      }
      for (const r of scopedRuns) {
        validSources.set(`run:${r.id}`, {
          kind: 'run',
          id: r.id,
          label: r.title,
          timestamp: r.updatedAt,
        });
      }

      const goalsSummary = scopedGoals
        .map((g) => `- [goal:${g.id}] [${g.category}] ${g.title}: ${g.description}`)
        .join('\n');
      const runsSummary = scopedRuns
        .map((r) => `- [run:${r.id}] ${r.title} (${r.stage}, updated ${r.updatedAt})`)
        .join('\n');
      const docsSummary = docs
        .map((d) => `- [doc:${d.id}] ${d.name} v${d.version}`)
        .join('\n');
      const feedbackSummary = identity
        .listFeedItems(scope)
        .filter((it) => it.feedback)
        .slice(0, 10)
        .map((it) => `- ${it.title}: ${it.feedback}`)
        .join('\n');

      // Note: intentionally NEVER injects personal MEMORY.md into Feed/Ideas generation
      const orgNorm = identity.getSoul(scope).content;

      const genSessionId = `FEED-${scope.orgId || 'legacy'}-${spaceId}-${actorId}`;
      const { entry, record, resumeState } = await ensureSession({
        argoSessionId: genSessionId,
        spaceId,
        ownerId: actorId,
        docs,
      });

      const prompt = [
        '请仅基于以下当前用户已授权的工作空间规范、目标、运行记录与 docs/ 资料，生成最多 3 条可执行企业建议（kind 固定为 "idea"）。不要生成泛资讯或无行动价值的 Feed 动态。',
        '严禁编造不存在的资料、指标或外部消息；如果没有足够依据，请返回空数组 []。',
        orgNorm ? `当前组织/空间规范：\n${orgNorm}` : '',
        instructions ? `用户自定义的建议生成指令（务必遵守）：\n${instructions}` : '',
        docsSummary ? `已授权文档（引用时使用 sourceIds）：\n${docsSummary}` : '',
        goalsSummary ? `当前空间活跃目标（引用时使用 sourceIds）：\n${goalsSummary}` : '',
        runsSummary ? `当前空间近期运行（引用时使用 sourceIds）：\n${runsSummary}` : '',
        feedbackSummary ? `当前用户历史偏好反馈：\n${feedbackSummary}` : '',
        '请严格输出一个纯 JSON 数组，每项必须包含字段：kind ("idea"), category (中文类别), title, summary, rationale (明确的推荐理由), sourceIds (字符串数组，每项必须严格来自上方 [doc:...] / [goal:...] / [run:...] 中的真实标识), suggestedPrompt (给用户审阅后再决定是否执行的草稿提示词)。',
      ]
        .filter(Boolean)
        .join('\n\n');

      const start = startRun({
        entry,
        record,
        resumeState,
        promptText: prompt,
        spaceId,
        actorId,
      });

      const finalText = await new Promise<string>((resolve) => {
        const run = runsById.get(start.runId);
        if (!run) return resolve('');
        const check = setInterval(() => {
          if (run.status === 'completed' || run.status === 'failed' || run.status === 'stopped' || run.status === 'uncertain') {
            clearInterval(check);
            resolve(run.accumulatedText);
          }
        }, 300);
        setTimeout(() => {
          clearInterval(check);
          resolve(run.accumulatedText);
        }, 60_000);
      });

      let parsedItems: Array<{
        kind: 'feed' | 'idea';
        category: string;
        title: string;
        summary: string;
        rationale: string;
        sources: AgentFeedSourceRef[];
        suggestedPrompt?: string;
      }> = [];
      try {
        const jsonMatch = finalText.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          const raw = JSON.parse(jsonMatch[0]) as Array<Record<string, unknown>>;
          parsedItems = raw
            .filter((r) => typeof r.title === 'string' && typeof r.summary === 'string')
            .map((r) => {
              const rawIds = Array.isArray(r.sourceIds)
                ? r.sourceIds.filter((s): s is string => typeof s === 'string')
                : [];
              const verified = rawIds
                .map((sid) => validSources.get(sid))
                .filter((ref): ref is AgentFeedSourceRef => Boolean(ref));
              const promptText =
                typeof r.suggestedPrompt === 'string'
                  ? r.suggestedPrompt
                  : typeof r.actionPrompt === 'string'
                    ? r.actionPrompt
                    : undefined;
              return {
                kind: 'idea' as const,
                category: String(r.category || '企业建议'),
                title: String(r.title),
                summary: String(r.summary),
                rationale: typeof r.rationale === 'string' && r.rationale.trim() ? r.rationale.trim() : '',
                sources: verified,
                suggestedPrompt: promptText,
              };
            })
            // Reject unsourced items to prevent fabricated cards
            .filter((item) => item.sources.length > 0 && item.rationale.length > 0);
        }
      } catch {
        // If model didn't return strict JSON, do NOT invent fake items
      }

      const saved = parsedItems.length > 0 ? identity.appendFeedItems(parsedItems, scope) : [];
      sendJson(res, 200, {
        generated: saved.length,
        items: saved,
        allItems: identity.listFeedItems(scope),
        reason: saved.length === 0 ? 'no_verified_sourced_items' : undefined,
      });
      return true;
    }

    // POST /v1/agent/feed/:id/like
    const feedLikeMatch = pathname.match(/^\/v1\/agent\/feed\/([^/]+)\/like$/);
    if (req.method === 'POST' && feedLikeMatch) {
      const body = await readJsonBody<{ orgId?: string; spaceId?: string; actorId?: string }>(req);
      const updated = identity.toggleFeedLike(decodeURIComponent(feedLikeMatch[1]), queryScope(url, body));
      if (!updated) {
        sendJson(res, 404, { error: 'Feed item not found' });
        return true;
      }
      sendJson(res, 200, updated);
      return true;
    }

    // POST /v1/agent/feed/:id/feedback
    const feedFbMatch = pathname.match(/^\/v1\/agent\/feed\/([^/]+)\/feedback$/);
    if (req.method === 'POST' && feedFbMatch) {
      const body = await readJsonBody<{
        feedback: 'more_like_this' | 'not_interested';
        orgId?: string;
        spaceId?: string;
        actorId?: string;
      }>(req);
      const updated = identity.setFeedFeedback(
        decodeURIComponent(feedFbMatch[1]),
        body.feedback,
        queryScope(url, body)
      );
      if (!updated) {
        sendJson(res, 404, { error: 'Feed item not found' });
        return true;
      }
      sendJson(res, 200, updated);
      return true;
    }

    // POST /v1/agent/feed/:id/adopt — record user-confirmed draft/adoption state (NEVER auto-executes)
    const feedAdoptMatch = pathname.match(/^\/v1\/agent\/feed\/([^/]+)\/adopt$/);
    if (req.method === 'POST' && feedAdoptMatch) {
      const body = await readJsonBody<{
        adoptionState: 'none' | 'drafted' | 'adopted';
        adoptedRunId?: string;
        orgId?: string;
        spaceId?: string;
        actorId?: string;
      }>(req);
      const updated = identity.setFeedAdoption(
        decodeURIComponent(feedAdoptMatch[1]),
        body.adoptionState ?? 'drafted',
        body.adoptedRunId,
        queryScope(url, body)
      );
      if (!updated) {
        sendJson(res, 404, { error: 'Feed item not found' });
        return true;
      }
      sendJson(res, 200, updated);
      return true;
    }

    return false;
  };
}

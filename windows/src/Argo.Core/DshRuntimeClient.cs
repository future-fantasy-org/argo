using System.Diagnostics;
using System.Net.Http.Headers;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Argo.Core;

public enum DshExecutionMode
{
    Live,
    Offline
}

public sealed record DshHealthResponse(
    [property: JsonPropertyName("ok")] bool Ok,
    [property: JsonPropertyName("mode")] string? Mode,
    [property: JsonPropertyName("runtimeMode")] string? RuntimeMode,
    [property: JsonPropertyName("dshVersion")] string? DshVersion,
    [property: JsonPropertyName("permissionMode")] string? PermissionMode,
    [property: JsonPropertyName("defaultModel")] string? DefaultModel);

public sealed record DshDocPayload(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("version")] int Version,
    [property: JsonPropertyName("body")] string Body);

public sealed record TodoPlanItem(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("content")] string Content,
    [property: JsonPropertyName("status")] string Status);

public sealed record WorkspaceArtifact(
    [property: JsonPropertyName("path")] string Path,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("sizeBytes")] long SizeBytes,
    [property: JsonPropertyName("ext")] string Ext,
    [property: JsonPropertyName("isOutput")] bool IsOutput,
    [property: JsonPropertyName("updatedAt")] string UpdatedAt);

public sealed class ToolStepCard
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("status")] public string Status { get; set; } = "in_progress";
    [JsonPropertyName("category")] public string? Category { get; set; }
    [JsonPropertyName("userLabelZh")] public string? UserLabelZh { get; set; }
    [JsonPropertyName("userLabelEn")] public string? UserLabelEn { get; set; }
    [JsonPropertyName("technicalDetail")] public string? TechnicalDetail { get; set; }
    [JsonPropertyName("errorMessage")] public string? ErrorMessage { get; set; }
    [JsonPropertyName("inputPreview")] public string InputPreview { get; set; } = "";
    [JsonPropertyName("outputPreview")] public string OutputPreview { get; set; } = "";
    [JsonPropertyName("timestamp")] public string Timestamp { get; set; } = "";

    public string DisplayLabel(AppLanguage lang)
    {
        if (lang == AppLanguage.En && !string.IsNullOrWhiteSpace(UserLabelEn)) return UserLabelEn!;
        if (lang == AppLanguage.Zh && !string.IsNullOrWhiteSpace(UserLabelZh)) return UserLabelZh!;
        var lower = Name.ToLowerInvariant();
        var done = Status == "completed";
        var err = Status == "denied";
        var interrupted = Status == "interrupted";
        if (interrupted) return lang.T("该步骤已中断", "Step interrupted");
        if (lower.Contains("todo") || lower.Contains("plan")) return lang.T(done ? "已更新执行计划" : "正在梳理执行计划", done ? "Updated plan" : "Planning steps");
        if (lower.Contains("web") || lower.Contains("search") || lower.Contains("fetch")) return lang.T(err ? "联网访问未成功" : done ? "已完成联网检索" : "正在联网检索资料", err ? "Web access failed" : done ? "Completed web search" : "Searching web");
        if (lower.Contains("write") || lower.Contains("edit")) return lang.T(err ? "写入交付文件未成功" : done ? "已生成交付文件" : "正在撰写交付文件", err ? "Write failed" : done ? "Saved deliverable" : "Writing deliverable");
        if (lower.Contains("read") || lower.Contains("glob") || lower.Contains("grep") || lower == "ls") return lang.T(err ? "读取资料未成功" : done ? "已阅读工作区资料" : "正在阅读工作区资料", err ? "Read failed" : done ? "Read source" : "Reading source");
        if (lower.Contains("bash") || lower.Contains("shell") || lower.Contains("pwsh")) return lang.T(err ? "本地分析遇到问题" : done ? "已完成数据整理与验证" : "正在整理并验证数据", err ? "Analysis issue" : done ? "Completed analysis" : "Analyzing data");
        return lang.T(err ? "该步骤未成功" : done ? "已完成处理步骤" : "正在处理当前步骤", err ? "Step failed" : done ? "Completed step" : "Working on step");
    }

    [JsonIgnore]
    public string ResolvedTechnicalDetail =>
        !string.IsNullOrWhiteSpace(TechnicalDetail)
            ? TechnicalDetail!
            : string.IsNullOrWhiteSpace(InputPreview) ? Name : $"{Name}\n{InputPreview}";
}

public sealed record SuperAgentPolicy(
    [property: JsonPropertyName("version")] int Version,
    [property: JsonPropertyName("acceptMode")] string AcceptMode,
    [property: JsonPropertyName("maxConcurrency")] int MaxConcurrency,
    [property: JsonPropertyName("routerModel")] string RouterModel,
    [property: JsonPropertyName("workerModel")] string WorkerModel);

public sealed record TicketMandate(
    [property: JsonPropertyName("policyVersion")] int PolicyVersion,
    [property: JsonPropertyName("acceptMode")] string AcceptMode,
    [property: JsonPropertyName("scope")] string Scope,
    [property: JsonPropertyName("sourceKind")] string SourceKind,
    [property: JsonPropertyName("actorId")] string ActorId,
    [property: JsonPropertyName("matchedRule")] string MatchedRule,
    [property: JsonPropertyName("grantedAt")] string GrantedAt,
    [property: JsonPropertyName("withdrawnAt")] string? WithdrawnAt);

public sealed record EvalDecision(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("triggerId")] string TriggerId,
    [property: JsonPropertyName("sourceKind")] string SourceKind,
    [property: JsonPropertyName("actorId")] string ActorId,
    [property: JsonPropertyName("summary")] string Summary,
    [property: JsonPropertyName("decision")] string Decision,
    [property: JsonPropertyName("reason")] string Reason,
    [property: JsonPropertyName("policyVersion")] int PolicyVersion,
    [property: JsonPropertyName("ticketId")] string? TicketId,
    [property: JsonPropertyName("createdAt")] string CreatedAt);

public sealed record TicketMessage(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("role")] string Role,
    [property: JsonPropertyName("actorId")] string ActorId,
    [property: JsonPropertyName("text")] string Text,
    [property: JsonPropertyName("timestamp")] string Timestamp);

public sealed class SuperAgentTicket
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("chatKind")] public string? ChatKind { get; set; }
    [JsonPropertyName("spaceId")] public string SpaceId { get; set; } = "";
    [JsonPropertyName("argoSessionId")] public string ArgoSessionId { get; set; } = "";
    [JsonPropertyName("title")] public string Title { get; set; } = "";
    [JsonPropertyName("prompt")] public string Prompt { get; set; } = "";
    [JsonPropertyName("stage")] public string Stage { get; set; } = "working";
    [JsonPropertyName("outcome")] public string? Outcome { get; set; }
    [JsonPropertyName("mandate")] public TicketMandate? Mandate { get; set; }
    [JsonPropertyName("evalDecisionId")] public string EvalDecisionId { get; set; } = "";
    [JsonPropertyName("dshSessionId")] public string? DshSessionId { get; set; }
    [JsonPropertyName("dshFingerprint")] public string? DshFingerprint { get; set; }
    [JsonPropertyName("workspacePath")] public string? WorkspacePath { get; set; }
    [JsonPropertyName("modelLabel")] public string? ModelLabel { get; set; }
    [JsonPropertyName("activeRunId")] public string? ActiveRunId { get; set; }
    [JsonPropertyName("planItems")] public List<TodoPlanItem> PlanItems { get; set; } = [];
    [JsonPropertyName("toolSteps")] public List<ToolStepCard> ToolSteps { get; set; } = [];
    [JsonPropertyName("thinkingText")] public string ThinkingText { get; set; } = "";
    [JsonPropertyName("responseText")] public string ResponseText { get; set; } = "";
    [JsonPropertyName("messages")] public List<TicketMessage> Messages { get; set; } = [];
    [JsonPropertyName("artifacts")] public List<WorkspaceArtifact> Artifacts { get; set; } = [];
    [JsonPropertyName("errorDetail")] public string? ErrorDetail { get; set; }
    // Runtime-projected ARGO_RUN_ERROR_CODES; authoritative over ErrorDetail text.
    [JsonPropertyName("errorCode")] public string? ErrorCode { get; set; }
    [JsonPropertyName("createdAt")] public string CreatedAt { get; set; } = "";
    [JsonPropertyName("updatedAt")] public string UpdatedAt { get; set; } = "";

    [JsonIgnore]
    public bool IsMainChat =>
        string.Equals(ChatKind, "main", StringComparison.OrdinalIgnoreCase)
        || Id.StartsWith("MAIN-", StringComparison.OrdinalIgnoreCase);

    [JsonIgnore]
    public bool HasConversationContent =>
        !string.IsNullOrWhiteSpace(Prompt)
        || Messages.Count > 0
        || !string.IsNullOrWhiteSpace(ResponseText);

    [JsonIgnore]
    public List<WorkspaceArtifact> OutputArtifacts =>
        Artifacts
            .Where(a => a.IsOutput && !string.Equals(a.Name, "MANIFEST.md", StringComparison.OrdinalIgnoreCase))
            .ToList();

    [JsonIgnore]
    public bool NeedsAttention => Stage is "awaiting_review" or "awaiting_answer" or "blocked";

    public string StageLabel(AppLanguage lang) => Stage switch
    {
        "awaiting_review" => lang.T("待验收", "Awaiting review"),
        "awaiting_answer" => lang.T("待回答", "Awaiting answer"),
        "blocked" => lang.T("受阻 / 失败", "Blocked"),
        "working" => lang.T("执行中", "Working"),
        "queued" => lang.T("排队中", "Queued"),
        "waiting" => lang.T("等待触发", "Waiting"),
        "ended" => Outcome == "stopped_by_person" ? lang.T("已中止", "Stopped") : lang.T("已完成", "Completed"),
        _ => Stage
    };
}

public sealed record WorkerSlotsInfo(
    [property: JsonPropertyName("used")] int Used,
    [property: JsonPropertyName("max")] int Max,
    [property: JsonPropertyName("humanPrioritySlotFree")] bool HumanPrioritySlotFree);

public sealed record SuperAgentOverviewResponse(
    [property: JsonPropertyName("policy")] SuperAgentPolicy Policy,
    [property: JsonPropertyName("slots")] WorkerSlotsInfo Slots,
    [property: JsonPropertyName("tickets")] List<SuperAgentTicket> Tickets,
    [property: JsonPropertyName("recentEvals")] List<EvalDecision> RecentEvals,
    [property: JsonPropertyName("defaultModel")] string? DefaultModel,
    [property: JsonPropertyName("runtimeMode")] string? RuntimeMode);

public sealed record DshRunStartResponse(
    [property: JsonPropertyName("runId")] string RunId,
    [property: JsonPropertyName("traceId")] string TraceId,
    [property: JsonPropertyName("argoSessionId")] string ArgoSessionId,
    [property: JsonPropertyName("dshSessionId")] string DshSessionId,
    [property: JsonPropertyName("dshFingerprint")] string DshFingerprint,
    [property: JsonPropertyName("resumeState")] string ResumeState,
    [property: JsonPropertyName("workspacePath")] string WorkspacePath,
    [property: JsonPropertyName("modelLabel")] string ModelLabel);

public sealed record CreateTicketResponse(
    [property: JsonPropertyName("accepted")] bool Accepted,
    [property: JsonPropertyName("evalDecision")] EvalDecision EvalDecision,
    [property: JsonPropertyName("ticket")] SuperAgentTicket? Ticket,
    [property: JsonPropertyName("run")] DshRunStartResponse? Run);

public sealed record ReplyTicketResponse(
    [property: JsonPropertyName("ticket")] SuperAgentTicket Ticket,
    [property: JsonPropertyName("run")] DshRunStartResponse Run);

public sealed record ArtifactContentResponse(
    [property: JsonPropertyName("path")] string Path,
    [property: JsonPropertyName("content")] string Content,
    [property: JsonPropertyName("sizeBytes")] long SizeBytes,
    [property: JsonPropertyName("truncated")] bool Truncated);

public sealed record AgentActivityItem(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("subtitle")] string Subtitle,
    [property: JsonPropertyName("status")] string Status,
    [property: JsonPropertyName("timestamp")] string Timestamp,
    [property: JsonPropertyName("chatId")] string? ChatId);

public sealed record AgentApprovalItem(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("action")] string? Action,
    [property: JsonPropertyName("target")] string? Target,
    [property: JsonPropertyName("purpose")] string? Purpose,
    [property: JsonPropertyName("detail")] string Detail,
    [property: JsonPropertyName("technicalDetail")] string? TechnicalDetail,
    [property: JsonPropertyName("scope")] string Scope,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("timestamp")] string Timestamp);

public sealed record AgentGoalDocLink(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("path")] string Path,
    [property: JsonPropertyName("status")] string Status);

public sealed record AgentGoalItem(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("description")] string Description,
    [property: JsonPropertyName("category")] string Category,
    [property: JsonPropertyName("status")] string Status,
    [property: JsonPropertyName("linkedDocs")] List<AgentGoalDocLink> LinkedDocs,
    [property: JsonPropertyName("updatedAt")] string UpdatedAt);

public sealed record AgentDocumentBlob(
    [property: JsonPropertyName("content")] string Content,
    [property: JsonPropertyName("updatedAt")] string UpdatedAt);

public sealed record AgentFeedItem(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("category")] string Category,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("summary")] string Summary,
    [property: JsonPropertyName("suggestedPrompt")] string? SuggestedPrompt,
    [property: JsonPropertyName("actionPrompt")] string? ActionPrompt,
    [property: JsonPropertyName("liked")] bool Liked,
    [property: JsonPropertyName("feedback")] string? Feedback,
    [property: JsonPropertyName("createdAt")] string CreatedAt)
{
    [JsonIgnore]
    public string? EffectivePrompt => !string.IsNullOrWhiteSpace(SuggestedPrompt) ? SuggestedPrompt : ActionPrompt;
}

public sealed record GenerateFeedResponse(
    [property: JsonPropertyName("generated")] int Generated,
    [property: JsonPropertyName("items")] List<AgentFeedItem> Items);

public sealed record AgentProfileState(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("inboxEnabled")] bool InboxEnabled,
    [property: JsonPropertyName("feedInstructions")] string? FeedInstructions,
    [property: JsonPropertyName("feedItems")] List<AgentFeedItem>? FeedItems,
    [property: JsonPropertyName("soul")] AgentDocumentBlob Soul,
    [property: JsonPropertyName("memory")] AgentDocumentBlob Memory,
    [property: JsonPropertyName("activities")] List<AgentActivityItem> Activities,
    [property: JsonPropertyName("approvals")] List<AgentApprovalItem> Approvals,
    [property: JsonPropertyName("goals")] List<AgentGoalItem>? Goals);

public sealed record DshStreamEvent(string Type, JsonElement Payload);

public sealed class DshRuntimeClient : IArgoRuntimeTransport
{
    public RuntimeExecutionMode Mode => RuntimeExecutionMode.Embedded;

    public async Task<RuntimeVersionInfo> GetVersionInfoAsync(CancellationToken ct = default)
    {
        var h = await HealthAsync(ct);
        return new RuntimeVersionInfo(
            "0.2.2",
            h?.DshVersion ?? "0.3.0-rc.4",
            "1.0",
            "node",
            "bundled");
    }

    public Task<IReadOnlyList<RuntimePluginRecord>> ListPluginsAsync(CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<RuntimePluginRecord>>(Array.Empty<RuntimePluginRecord>());

    public Task<IReadOnlyList<RuntimeMcpServerRecord>> ListMcpServersAsync(CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<RuntimeMcpServerRecord>>(Array.Empty<RuntimeMcpServerRecord>());

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private readonly HttpClient _http;
    public string BaseUrl { get; }
    public string Token { get; }

    public DshRuntimeClient(string baseUrl = "http://127.0.0.1:4310", string token = "")
    {
        BaseUrl = baseUrl.TrimEnd('/');
        Token = token;
        _http = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
        if (!string.IsNullOrEmpty(token))
        {
            _http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }
    }

    public async Task<DshHealthResponse?> HealthAsync(CancellationToken ct = default)
    {
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(TimeSpan.FromSeconds(3));
            var resp = await _http.GetAsync($"{BaseUrl}/v1/health", cts.Token);
            if (!resp.IsSuccessStatusCode) return null;
            var json = await resp.Content.ReadAsStringAsync(cts.Token);
            return JsonSerializer.Deserialize<DshHealthResponse>(json, JsonOpts);
        }
        catch
        {
            return null;
        }
    }

    private static async Task EnsureSuccessOrThrowAsync(HttpResponseMessage resp, CancellationToken ct)
    {
        if (resp.IsSuccessStatusCode) return;
        string? errorCode = null;
        string? serverMessage = null;
        try
        {
            var raw = await resp.Content.ReadAsStringAsync(ct);
            if (!string.IsNullOrWhiteSpace(raw))
            {
                using var doc = JsonDocument.Parse(raw);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    if (doc.RootElement.TryGetProperty("code", out var c) && c.ValueKind == JsonValueKind.String)
                        errorCode = c.GetString();
                    if (doc.RootElement.TryGetProperty("error", out var e))
                    {
                        if (e.ValueKind == JsonValueKind.String)
                            serverMessage = e.GetString();
                        else if (e.ValueKind == JsonValueKind.Object)
                        {
                            if (e.TryGetProperty("code", out var ec) && ec.ValueKind == JsonValueKind.String)
                                errorCode ??= ec.GetString();
                            if (e.TryGetProperty("message", out var em) && em.ValueKind == JsonValueKind.String)
                                serverMessage = em.GetString();
                        }
                    }
                    if (string.IsNullOrWhiteSpace(serverMessage)
                        && doc.RootElement.TryGetProperty("message", out var m)
                        && m.ValueKind == JsonValueKind.String)
                    {
                        serverMessage = m.GetString();
                    }
                }
            }
        }
        catch
        {
            // Non-JSON error response; fall back to status code classification
        }
        throw new DshHttpException(resp.StatusCode, errorCode, serverMessage);
    }

    public async Task<ArgoProviderConfigView> GetProviderConfigAsync(CancellationToken ct = default)
    {
        var resp = await _http.GetAsync($"{BaseUrl}/v1/config", ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<ArgoProviderConfigView>(json, JsonOpts)!;
    }

    public async Task<ArgoProviderConfigView> SaveProviderConfigAsync(string baseUrl, string? apiKey = null, string? model = null, string? protocol = null, CancellationToken ct = default)
    {
        var payload = new Dictionary<string, object?> { ["baseUrl"] = baseUrl };
        if (apiKey is not null) payload["apiKey"] = apiKey;
        if (!string.IsNullOrWhiteSpace(model)) payload["model"] = model;
        if (!string.IsNullOrWhiteSpace(protocol)) payload["protocol"] = protocol;
        using var content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
        var resp = await _http.PutAsync($"{BaseUrl}/v1/config", content, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<ArgoProviderConfigView>(json, JsonOpts)!;
    }

    public async Task<ArgoProviderTestResult> TestProviderConfigAsync(string? baseUrl = null, string? apiKey = null, CancellationToken ct = default)
    {
        var payload = new Dictionary<string, object?>();
        if (!string.IsNullOrWhiteSpace(baseUrl)) payload["baseUrl"] = baseUrl;
        if (!string.IsNullOrWhiteSpace(apiKey)) payload["apiKey"] = apiKey;
        using var content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
        var resp = await _http.PostAsync($"{BaseUrl}/v1/config/test", content, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<ArgoProviderTestResult>(json, JsonOpts)!;
    }

    public async Task<ArgoPoolSnapshot> FetchPoolOverviewAsync(string? spaceId = null, CancellationToken ct = default)
    {
        var qs = string.IsNullOrWhiteSpace(spaceId) ? "" : $"?spaceId={Uri.EscapeDataString(spaceId)}";
        var resp = await _http.GetAsync($"{BaseUrl}/v1/pool/overview{qs}", ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<ArgoPoolSnapshot>(json, JsonOpts)!;
    }

    public async Task<SuperAgentOverviewResponse> GetOverviewAsync(string spaceId, CancellationToken ct = default)
    {
        var resp = await _http.GetAsync($"{BaseUrl}/v1/superagent/overview?spaceId={Uri.EscapeDataString(spaceId)}", ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<SuperAgentOverviewResponse>(json, JsonOpts)!;
    }

    public async Task<SuperAgentPolicy> UpdatePolicyAsync(string acceptMode, int maxConcurrency = 3, CancellationToken ct = default)
    {
        var body = JsonSerializer.Serialize(new { acceptMode, maxConcurrency });
        using var content = new StringContent(body, Encoding.UTF8, "application/json");
        var resp = await _http.PostAsync($"{BaseUrl}/v1/superagent/policy", content, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<SuperAgentPolicy>(json, JsonOpts)!;
    }

    public async Task<CreateTicketResponse> CreateTicketAsync(
        string spaceId,
        string actorId,
        string prompt,
        IReadOnlyList<DshDocPayload>? docs = null,
        AppLanguage language = AppLanguage.Zh,
        CancellationToken ct = default)
    {
        var body = JsonSerializer.Serialize(new
        {
            spaceId,
            actorId,
            prompt,
            sourceKind = "workbench",
            explicitMention = true,
            docs = docs ?? Array.Empty<DshDocPayload>(),
            language = language == AppLanguage.En ? "en" : "zh"
        });
        using var content = new StringContent(body, Encoding.UTF8, "application/json");
        var resp = await _http.PostAsync($"{BaseUrl}/v1/superagent/tickets", content, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<CreateTicketResponse>(json, JsonOpts)!;
    }

    public async Task<ReplyTicketResponse> ReplyTicketAsync(
        string ticketId,
        string actorId,
        string message,
        IReadOnlyList<DshDocPayload>? docs = null,
        CancellationToken ct = default)
    {
        var body = JsonSerializer.Serialize(new
        {
            actorId,
            message,
            docs = docs ?? Array.Empty<DshDocPayload>()
        });
        using var content = new StringContent(body, Encoding.UTF8, "application/json");
        var resp = await _http.PostAsync($"{BaseUrl}/v1/superagent/tickets/{Uri.EscapeDataString(ticketId)}/reply", content, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<ReplyTicketResponse>(json, JsonOpts)!;
    }

    public async Task DeleteTicketAsync(string ticketId, CancellationToken ct = default)
    {
        var resp = await _http.DeleteAsync($"{BaseUrl}/v1/superagent/tickets/{Uri.EscapeDataString(ticketId)}", ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
    }

    public async Task<SuperAgentTicket> ApproveTicketAsync(string ticketId, CancellationToken ct = default)
    {
        var resp = await _http.PostAsync($"{BaseUrl}/v1/superagent/tickets/{Uri.EscapeDataString(ticketId)}/approve", null, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<SuperAgentTicket>(json, JsonOpts)!;
    }

    public async Task<SuperAgentTicket> StopTicketAsync(string ticketId, CancellationToken ct = default)
    {
        var resp = await _http.PostAsync($"{BaseUrl}/v1/superagent/tickets/{Uri.EscapeDataString(ticketId)}/stop", null, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<SuperAgentTicket>(json, JsonOpts)!;
    }

    public async Task<ArtifactContentResponse> ReadArtifactAsync(string argoSessionId, string relPath, CancellationToken ct = default)
    {
        var url = $"{BaseUrl}/v1/sessions/{Uri.EscapeDataString(argoSessionId)}/files/content?path={Uri.EscapeDataString(relPath)}";
        var resp = await _http.GetAsync(url, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<ArtifactContentResponse>(json, JsonOpts)!;
    }

    public async Task SaveArtifactAsync(string argoSessionId, string relPath, string content, CancellationToken ct = default)
    {
        var url = $"{BaseUrl}/v1/sessions/{Uri.EscapeDataString(argoSessionId)}/files/content?path={Uri.EscapeDataString(relPath)}";
        var body = JsonSerializer.Serialize(new { content });
        using var httpContent = new StringContent(body, Encoding.UTF8, "application/json");
        var resp = await _http.PutAsync(url, httpContent, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
    }

    public async Task<AgentProfileState> GetAgentProfileAsync(CancellationToken ct = default)
    {
        var resp = await _http.GetAsync($"{BaseUrl}/v1/agent/profile", ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<AgentProfileState>(json, JsonOpts)!;
    }

    public async Task SaveSoulAsync(string content, CancellationToken ct = default)
    {
        using var httpContent = new StringContent(JsonSerializer.Serialize(new { content }), Encoding.UTF8, "application/json");
        var resp = await _http.PutAsync($"{BaseUrl}/v1/agent/soul", httpContent, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
    }

    public async Task SaveMemoryAsync(string content, CancellationToken ct = default)
    {
        using var httpContent = new StringContent(JsonSerializer.Serialize(new { content }), Encoding.UTF8, "application/json");
        var resp = await _http.PutAsync($"{BaseUrl}/v1/agent/memory", httpContent, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
    }

    public async Task<AgentGoalItem> CreateGoalAsync(string title, string description, string category, CancellationToken ct = default)
    {
        using var httpContent = new StringContent(JsonSerializer.Serialize(new { title, description, category }), Encoding.UTF8, "application/json");
        var resp = await _http.PostAsync($"{BaseUrl}/v1/agent/goals", httpContent, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<AgentGoalItem>(json, JsonOpts)!;
    }

    public async Task SaveFeedInstructionsAsync(string instructions, CancellationToken ct = default)
    {
        using var httpContent = new StringContent(JsonSerializer.Serialize(new { instructions }), Encoding.UTF8, "application/json");
        var resp = await _http.PutAsync($"{BaseUrl}/v1/agent/feed-instructions", httpContent, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
    }

    public async Task<GenerateFeedResponse> GenerateFeedAndIdeasAsync(string spaceId, string actorId, AppLanguage lang, CancellationToken ct = default)
    {
        var payload = new { spaceId, actorId, language = lang == AppLanguage.En ? "en" : "zh" };
        using var httpContent = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
        var resp = await _http.PostAsync($"{BaseUrl}/v1/agent/feed/generate", httpContent, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<GenerateFeedResponse>(json, JsonOpts)!;
    }

    public async Task<AgentFeedItem> ToggleFeedLikeAsync(string id, CancellationToken ct = default)
    {
        var resp = await _http.PostAsync($"{BaseUrl}/v1/agent/feed/{Uri.EscapeDataString(id)}/like", null, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<AgentFeedItem>(json, JsonOpts)!;
    }

    public async Task<AgentFeedItem> SetFeedFeedbackAsync(string id, string feedback, CancellationToken ct = default)
    {
        using var httpContent = new StringContent(JsonSerializer.Serialize(new { feedback }), Encoding.UTF8, "application/json");
        var resp = await _http.PostAsync($"{BaseUrl}/v1/agent/feed/{Uri.EscapeDataString(id)}/feedback", httpContent, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);
        var json = await resp.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<AgentFeedItem>(json, JsonOpts)!;
    }

    public async IAsyncEnumerable<DshStreamEvent> StreamRunEventsAsync(
        string runId,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, $"{BaseUrl}/v1/runs/{Uri.EscapeDataString(runId)}/events");
        using var resp = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        await EnsureSuccessOrThrowAsync(resp, ct);

        await using var stream = await resp.Content.ReadAsStreamAsync(ct);
        using var reader = new StreamReader(stream, Encoding.UTF8);

        while (!reader.EndOfStream && !ct.IsCancellationRequested)
        {
            var line = await reader.ReadLineAsync(ct);
            if (line is null) break;
            if (!line.StartsWith("data: ", StringComparison.Ordinal)) continue;
            var raw = line[6..];
            DshStreamEvent? parsed = null;
            try
            {
                using var doc = JsonDocument.Parse(raw);
                var root = doc.RootElement;
                var type = root.TryGetProperty("type", out var tProp) ? tProp.GetString() ?? "" : "";
                var payload = root.TryGetProperty("payload", out var pProp) ? pProp.Clone() : default;
                parsed = new DshStreamEvent(type, payload);
            }
            catch
            {
                // skip malformed frame
            }
            if (parsed is not null)
            {
                yield return parsed;
            }
        }
    }
}

/// <summary>
/// Manages the embedded single-process DSH Super-Agent runtime on Windows (portable node.exe + runtime/).
/// Falls back to an already-running http://127.0.0.1:4310 gateway during local development.
/// Serialized so only one portable node.exe process is ever spawned per Argo.Windows process.
/// </summary>
public sealed class DshRuntimeSupervisor : IDisposable
{
    public static DshRuntimeSupervisor Shared { get; } = new();

    private readonly SemaphoreSlim _startLock = new(1, 1);
    private Process? _process;
    public DshRuntimeClient? Client { get; private set; }
    public string? LastError { get; private set; }

    public async Task<(DshRuntimeClient Client, DshHealthResponse Health)?> EnsureStartedAsync(CancellationToken ct = default)
    {
        await _startLock.WaitAsync(ct);
        try
        {
            LastError = null;
            if (Client is not null)
            {
                var h = await Client.HealthAsync(ct);
                if (h?.Ok == true) return (Client, h);
            }

            // 1. Probe already-running local gateway (127.0.0.1:4310) unless isolated acceptance disables it.
            if (Environment.GetEnvironmentVariable("ARGO_SKIP_DEV_GATEWAY") != "1")
            {
                var devClient = new DshRuntimeClient("http://127.0.0.1:4310");
                var devHealth = await devClient.HealthAsync(ct);
                if (devHealth?.Ok == true)
                {
                    Client = devClient;
                    return (devClient, devHealth);
                }
            }

            // 2. Locate bundled runtime/bin/node.exe or dev sibling ../runtime/dist/launcher.js
            var resolved = ResolveRuntimePaths();
            if (resolved is null)
            {
                LastError = "未找到内置 DSH 运行时（runtime/dist/launcher.js）。";
                return null;
            }

            // Clean up an exited handle before launching; never spawn a second live node process.
            if (_process is not null && !_process.HasExited)
            {
                try { _process.Kill(entireProcessTree: true); } catch { }
                _process.Dispose();
                _process = null;
            }

            var token = $"argo-{Guid.NewGuid():N}"[..20];
            var psi = new ProcessStartInfo
            {
                FileName = resolved.Value.NodeExe,
                Arguments = $"\"{resolved.Value.LauncherJs}\"",
                WorkingDirectory = resolved.Value.RuntimeDir,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            psi.Environment["ARGO_RUNTIME_HOST"] = "127.0.0.1";
            psi.Environment["ARGO_RUNTIME_PORT"] = "0";
            psi.Environment["ARGO_RUNTIME_TOKEN"] = token;
            psi.Environment["ARGO_RUNTIME_MODE"] = "superagent";

            _process = Process.Start(psi);
            if (_process is null)
            {
                LastError = "无法启动本机 DSH 运行时进程。";
                return null;
            }

            // Drain stderr asynchronously so the child process never blocks on a full pipe buffer.
            var stderrTail = new System.Text.StringBuilder();
            _process.ErrorDataReceived += (_, e) =>
            {
                if (!string.IsNullOrEmpty(e.Data) && stderrTail.Length < 1024)
                    stderrTail.AppendLine(e.Data);
            };
            _process.BeginErrorReadLine();

            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(TimeSpan.FromSeconds(95));

            try
            {
                while (!timeoutCts.IsCancellationRequested && !_process.HasExited)
                {
                    var line = await _process.StandardOutput.ReadLineAsync(timeoutCts.Token);
                    if (line is null) break;
                    if (string.IsNullOrWhiteSpace(line)) continue;
                    try
                    {
                        using var doc = JsonDocument.Parse(line);
                        if (doc.RootElement.TryGetProperty("type", out var tp) && tp.GetString() == "argo-runtime-ready")
                        {
                            var host = doc.RootElement.GetProperty("host").GetString() ?? "127.0.0.1";
                            var port = doc.RootElement.GetProperty("port").GetInt32();
                            var tok = doc.RootElement.TryGetProperty("token", out var tk) ? tk.GetString() ?? token : token;
                            var client = new DshRuntimeClient($"http://{host}:{port}", tok);
                            var health = await client.HealthAsync(timeoutCts.Token);
                            if (health?.Ok == true)
                            {
                                Client = client;
                                return (client, health);
                            }
                        }
                    }
                    catch
                    {
                        // ignore non-JSON line
                    }
                }
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                LastError = "本机 DSH 运行时启动超时（95s），请点击重新连接或检查端口/杀毒软件拦截。";
                return null;
            }

            LastError = stderrTail.Length > 0
                ? $"本机 DSH 运行时提前退出：{stderrTail.ToString().Trim()}"
                : "本机 DSH 运行时未就绪，请检查打包目录或重试。";
            return null;
        }
        finally
        {
            _startLock.Release();
        }
    }

    private static (string NodeExe, string LauncherJs, string RuntimeDir)? ResolveRuntimePaths()
    {
        var baseDir = AppContext.BaseDirectory;
        var candidates = new List<string>();
        try
        {
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!string.IsNullOrWhiteSpace(localAppData))
            {
                var managedRoot = Path.Combine(localAppData, "Argo", "runtime");
                var resolver = new RuntimeBundleResolver(managedRoot, Path.Combine(baseDir, "runtime"));
                var resolved = resolver.Resolve();
                if (resolved.Source != RuntimeBundleSource.Bundled)
                    candidates.Add(resolved.RuntimeDirectory);
            }
        }
        catch { }

        candidates.Add(Path.Combine(baseDir, "runtime"));
        var dir = new DirectoryInfo(baseDir);
        for (var i = 0; i < 6 && dir is not null; i++)
        {
            candidates.Add(Path.Combine(dir.FullName, "runtime"));
            dir = dir.Parent;
        }

        foreach (var rtDir in candidates)
        {
            var launcher = Path.Combine(rtDir, "dist", "launcher.js");
            if (!File.Exists(launcher)) continue;
            var bundledNode = Path.Combine(rtDir, "bin", OperatingSystem.IsWindows() ? "node.exe" : "node");
            if (File.Exists(bundledNode)) return (bundledNode, launcher, rtDir);
            return (OperatingSystem.IsWindows() ? "node.exe" : "node", launcher, rtDir);
        }
        return null;
    }

    public void Dispose()
    {
        try
        {
            if (_process is not null && !_process.HasExited) _process.Kill(entireProcessTree: true);
        }
        catch { }
        _process = null;
        Client = null;
    }
}

public sealed record ArgoProviderConfigView(
    [property: JsonPropertyName("configured")] bool Configured,
    [property: JsonPropertyName("baseUrl")] string BaseUrl,
    [property: JsonPropertyName("protocol")] string Protocol,
    [property: JsonPropertyName("model")] string Model,
    [property: JsonPropertyName("apiKeySet")] bool ApiKeySet,
    [property: JsonPropertyName("apiKeyMasked")] string ApiKeyMasked,
    [property: JsonPropertyName("availableModels")] List<string>? AvailableModels,
    [property: JsonPropertyName("source")] string Source);

public sealed record ArgoProviderTestResult(
    [property: JsonPropertyName("ok")] bool Ok,
    [property: JsonPropertyName("status")] int? Status,
    [property: JsonPropertyName("latencyMs")] int LatencyMs,
    [property: JsonPropertyName("resolvedProtocol")] string ResolvedProtocol,
    [property: JsonPropertyName("endpoint")] string Endpoint,
    [property: JsonPropertyName("models")] List<string>? Models,
    [property: JsonPropertyName("error")] string? Error);

public sealed record ArgoStarboatAggregate(
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("activeCount")] int ActiveCount,
    [property: JsonPropertyName("queuedCount")] int QueuedCount,
    [property: JsonPropertyName("pendingReviewCount")] int PendingReviewCount,
    [property: JsonPropertyName("pendingAnswerCount")] int PendingAnswerCount,
    [property: JsonPropertyName("pendingApprovalCount")] int PendingApprovalCount,
    [property: JsonPropertyName("blockedCount")] int BlockedCount);

public sealed record ArgoPoolSnapshot(
    [property: JsonPropertyName("supervisorId")] string SupervisorId,
    [property: JsonPropertyName("maxWorkers")] int MaxWorkers,
    [property: JsonPropertyName("activeCount")] int ActiveCount,
    [property: JsonPropertyName("queuedCount")] int QueuedCount,
    [property: JsonPropertyName("attentionCount")] int AttentionCount,
    [property: JsonPropertyName("idleCapacity")] int IdleCapacity,
    [property: JsonPropertyName("starboat")] ArgoStarboatAggregate Starboat);

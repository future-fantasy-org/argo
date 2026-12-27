using System.Net;
using System.Text.Json;

namespace Argo.Core;

public enum RuntimeErrorKind
{
    MissingCredentials,
    InvalidCredentials,
    QuotaOrRateLimit,
    ModelOrConfig,
    NetworkUnavailable,
    ServerError,
    ExecutionBlocked
}

public sealed class DshHttpException : Exception
{
    public HttpStatusCode StatusCode { get; }
    public string? ErrorCode { get; }
    public string? ServerMessage { get; }

    public DshHttpException(HttpStatusCode statusCode, string? errorCode, string? serverMessage)
        : base(string.IsNullOrWhiteSpace(serverMessage) ? $"HTTP {(int)statusCode}" : serverMessage)
    {
        StatusCode = statusCode;
        ErrorCode = string.IsNullOrWhiteSpace(errorCode) ? null : errorCode.Trim();
        ServerMessage = string.IsNullOrWhiteSpace(serverMessage) ? null : serverMessage.Trim();
    }
}

public sealed record ClassifiedRuntimeError(
    RuntimeErrorKind Kind,
    string TitleZh,
    string TitleEn,
    string SummaryZh,
    string SummaryEn,
    string? DetailCode,
    bool SuggestOpenSettings)
{
    public string Title(AppLanguage lang) => lang.T(TitleZh, TitleEn);

    public string Summary(AppLanguage lang)
    {
        var baseText = lang.T(SummaryZh, SummaryEn);
        return string.IsNullOrWhiteSpace(DetailCode) ? baseText : $"{baseText} ({DetailCode})";
    }
}

/// <summary>
/// Maps runtime / transport failures to one of a small set of user-facing kinds.
///
/// The runtime classifies once and projects a stable <c>errorCode</c> on tickets and run events
/// (<c>ARGO_RUN_ERROR_CODES</c> in runtime/src/protocol.ts). Upstream text is often localized
/// ("令牌已过期或验证不正确"), so the typed code is authoritative; text matching is only a
/// fallback for payloads without one.
/// </summary>
public static class RuntimeErrorClassifier
{
    public static ClassifiedRuntimeError RuntimeDisconnected() => new(
        RuntimeErrorKind.NetworkUnavailable,
        "本机运行时未连接",
        "Local runtime disconnected",
        "当前无法连接本机 DSH 运行时，请点击重新连接或稍后重试。",
        "Cannot reach the local DSH runtime. Reconnect or try again.",
        "RUNTIME_OFFLINE",
        SuggestOpenSettings: false);

    public static ClassifiedRuntimeError ClassifyException(Exception ex)
    {
        if (ex is DshHttpException httpEx)
        {
            return ClassifyHttpError(httpEx.StatusCode, httpEx.ErrorCode, httpEx.ServerMessage);
        }

        if (ex is TaskCanceledException or TimeoutException)
        {
            return new ClassifiedRuntimeError(
                RuntimeErrorKind.NetworkUnavailable,
                "请求超时",
                "Request timed out",
                "等待运行时或模型响应超时，请检查网络连接后重试。",
                "Timed out waiting for the runtime or model response. Check your network and retry.",
                "TIMEOUT",
                SuggestOpenSettings: false);
        }

        if (ex is HttpRequestException reqEx)
        {
            if (reqEx.StatusCode is HttpStatusCode statusCode)
            {
                return ClassifyHttpError(statusCode, null, null);
            }
            return new ClassifiedRuntimeError(
                RuntimeErrorKind.NetworkUnavailable,
                "网络连接异常",
                "Network unavailable",
                "无法连接本机运行时或上游模型接口，请检查网络或重新连接后重试。",
                "Unable to reach the local runtime or model endpoint. Check connectivity and retry.",
                "NETWORK_ERROR",
                SuggestOpenSettings: false);
        }

        return ClassifyErrorDetail(ex.Message);
    }

    public static ClassifiedRuntimeError ClassifyHttpError(
        HttpStatusCode statusCode,
        string? errorCode,
        string? serverMessage)
    {
        var code = (errorCode ?? string.Empty).Trim().ToUpperInvariant();
        var msg = (serverMessage ?? string.Empty).Trim();
        var statusInt = (int)statusCode;

        var typed = FromRunErrorCode(code);
        if (typed is not null)
        {
            return typed;
        }

        if (IsMissingCredentialSignal(code, msg))
        {
            return MissingCredentials("MISSING_CREDENTIAL");
        }

        if (statusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden || IsInvalidCredentialSignal(code, msg))
        {
            return InvalidCredentials(string.IsNullOrWhiteSpace(code) ? $"HTTP {statusInt}" : code);
        }

        if (statusCode == HttpStatusCode.TooManyRequests || IsRateLimitSignal(code, msg))
        {
            return QuotaOrRateLimit(string.IsNullOrWhiteSpace(code) ? $"HTTP {statusInt}" : code);
        }

        if (statusCode is HttpStatusCode.BadRequest or HttpStatusCode.NotFound or HttpStatusCode.UnprocessableEntity
            || IsConfigSignal(code, msg))
        {
            return ModelOrConfig(string.IsNullOrWhiteSpace(code) ? $"HTTP {statusInt}" : code);
        }

        if (statusInt >= 500)
        {
            return ServerError(string.IsNullOrWhiteSpace(code) ? $"HTTP {statusInt}" : $"{code} / HTTP {statusInt}");
        }

        return ExecutionBlocked(string.IsNullOrWhiteSpace(code) ? $"HTTP {statusInt}" : code);
    }

    /// <param name="detail">Projected <c>errorDetail</c> text (already credential-free).</param>
    /// <param name="errorCode">Projected runtime <c>errorCode</c>; authoritative when recognized.</param>
    public static ClassifiedRuntimeError ClassifyErrorDetail(string? detail, string? errorCode = null)
    {
        var typed = FromRunErrorCode(errorCode);
        if (typed is not null)
        {
            return typed;
        }

        var raw = (detail ?? string.Empty).Trim();
        if (string.IsNullOrEmpty(raw))
        {
            return ExecutionBlocked(null);
        }

        if (IsMissingCredentialSignal(raw, raw))
        {
            return MissingCredentials("MISSING_CREDENTIAL");
        }

        if (IsInvalidCredentialSignal(raw, raw))
        {
            return InvalidCredentials("INVALID_CREDENTIAL");
        }

        if (IsRateLimitSignal(raw, raw))
        {
            return QuotaOrRateLimit("RATE_LIMIT");
        }

        if (IsConfigSignal(raw, raw))
        {
            return ModelOrConfig("CONFIG_ERROR");
        }

        if (IsNetworkSignal(raw))
        {
            return NetworkUnavailable("NETWORK_ERROR");
        }

        if (IsServerSignal(raw))
        {
            return ServerError("SERVER_ERROR");
        }

        return ExecutionBlocked("EXECUTION_ERROR");
    }

    /// <summary>Mirrors the runtime's <c>ARGO_RUN_ERROR_CODES</c>; null for unknown codes.</summary>
    public static ClassifiedRuntimeError? FromRunErrorCode(string? errorCode)
    {
        var code = (errorCode ?? string.Empty).Trim().ToUpperInvariant();
        return code switch
        {
            "MISSING_CREDENTIAL" => MissingCredentials(code),
            "INVALID_CREDENTIAL" => InvalidCredentials(code),
            "QUOTA_OR_RATE_LIMIT" => QuotaOrRateLimit(code),
            "MODEL_OR_CONFIG" => ModelOrConfig(code),
            "NETWORK_UNAVAILABLE" => NetworkUnavailable(code),
            "SERVER_ERROR" => ServerError(code),
            "EXECUTION_ERROR" => ExecutionBlocked(code),
            _ => null
        };
    }

    /// <summary>
    /// Classifies a run-event <c>failed</c> payload. Returns null when the event carries no
    /// failure facts, so callers wait for the ticket's projected error instead of recording
    /// a generic banner that would shadow it.
    /// </summary>
    public static ClassifiedRuntimeError? FromRunEventPayload(JsonElement payload)
    {
        if (payload.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        string? errorCode = null;
        if (payload.TryGetProperty("errorCode", out var codeEl) && codeEl.ValueKind == JsonValueKind.String)
        {
            errorCode = codeEl.GetString();
        }

        string? detail = null;
        foreach (var key in new[] { "error", "message" })
        {
            if (payload.TryGetProperty(key, out var detailEl)
                && detailEl.ValueKind == JsonValueKind.String
                && !string.IsNullOrWhiteSpace(detailEl.GetString()))
            {
                detail = detailEl.GetString();
                break;
            }
        }

        if (string.IsNullOrWhiteSpace(errorCode) && detail is null)
        {
            return null;
        }

        return ClassifyErrorDetail(detail, errorCode);
    }

    private static ClassifiedRuntimeError MissingCredentials(string code) => new(
        RuntimeErrorKind.MissingCredentials,
        "尚未配置模型 API Key",
        "Model API key required",
        "当前未检测到可用的模型 API Key，请前往「设置 → DSH 运行时与模型」保存后重试。",
        "No model API key is configured. Save your API key in Settings -> DSH Runtime & Model and retry.",
        code,
        SuggestOpenSettings: true);

    private static ClassifiedRuntimeError InvalidCredentials(string code) => new(
        RuntimeErrorKind.InvalidCredentials,
        "模型鉴权失败",
        "Authentication failed",
        "模型接口拒绝了当前凭据，请核对 API Key、协议类型与 Base URL 后重试。",
        "The model endpoint rejected your credentials. Verify your API key, protocol, and Base URL, then retry.",
        code,
        SuggestOpenSettings: true);

    private static ClassifiedRuntimeError QuotaOrRateLimit(string code) => new(
        RuntimeErrorKind.QuotaOrRateLimit,
        "额度或请求频率受限",
        "Quota or rate limit reached",
        "模型服务的请求频率或账户额度已用尽，请稍后重试，或在设置中更换 API Key。",
        "The model provider's rate limit or account quota is exhausted. Retry later or switch the API key in Settings.",
        code,
        SuggestOpenSettings: true);

    private static ClassifiedRuntimeError ModelOrConfig(string code) => new(
        RuntimeErrorKind.ModelOrConfig,
        "模型或请求配置有误",
        "Invalid model or configuration",
        "请求参数、模型名称或接口地址不受支持，请检查模型配置后重试。",
        "The request parameters, model name, or endpoint URL were rejected. Check model settings and retry.",
        code,
        SuggestOpenSettings: true);

    private static ClassifiedRuntimeError NetworkUnavailable(string code) => new(
        RuntimeErrorKind.NetworkUnavailable,
        "网络连接异常",
        "Network unavailable",
        "无法连接模型接口或请求中途断开，请检查网络后重试。",
        "Unable to reach the model endpoint or the connection dropped. Check your network and retry.",
        code,
        SuggestOpenSettings: false);

    private static ClassifiedRuntimeError ServerError(string code) => new(
        RuntimeErrorKind.ServerError,
        "运行时服务内部错误",
        "Runtime server error",
        "本机运行时或上游服务返回服务端错误（并非缺少 API Key），请稍后点击重试；若持续出现请检查运行时日志。",
        "The local runtime or upstream service returned a server error. Retry shortly or inspect runtime logs.",
        code,
        SuggestOpenSettings: false);

    private static ClassifiedRuntimeError ExecutionBlocked(string? code) => new(
        RuntimeErrorKind.ExecutionBlocked,
        "任务执行未完成",
        "Execution blocked",
        "任务在执行阶段中止，请点击重试。",
        "The task could not complete. Click Retry to run again.",
        code,
        SuggestOpenSettings: false);

    private static bool IsMissingCredentialSignal(string code, string message) =>
        code.Contains("MISSING_CREDENTIAL", StringComparison.OrdinalIgnoreCase)
        || message.Contains("no API key", StringComparison.OrdinalIgnoreCase)
        || message.Contains("API key is not configured", StringComparison.OrdinalIgnoreCase)
        || message.Contains("apiKey is required", StringComparison.OrdinalIgnoreCase);

    private static bool IsInvalidCredentialSignal(string code, string message) =>
        code.Contains("INVALID_CREDENTIAL", StringComparison.OrdinalIgnoreCase)
        || message.Contains("authentication_error", StringComparison.OrdinalIgnoreCase)
        || message.Contains("invalid api key", StringComparison.OrdinalIgnoreCase)
        || message.Contains("invalid x-api-key", StringComparison.OrdinalIgnoreCase)
        || message.Contains("unauthorized", StringComparison.OrdinalIgnoreCase);

    private static bool IsRateLimitSignal(string code, string message) =>
        code.Contains("RATE_LIMIT", StringComparison.OrdinalIgnoreCase)
        || code.Contains("QUOTA", StringComparison.OrdinalIgnoreCase)
        || message.Contains("rate limit", StringComparison.OrdinalIgnoreCase)
        || message.Contains("too many requests", StringComparison.OrdinalIgnoreCase)
        || message.Contains("quota", StringComparison.OrdinalIgnoreCase);

    private static bool IsConfigSignal(string code, string message) =>
        code.Contains("CONFIG_INVALID", StringComparison.OrdinalIgnoreCase)
        || code.Contains("UNKNOWN_MODEL", StringComparison.OrdinalIgnoreCase)
        || message.Contains("invalid model", StringComparison.OrdinalIgnoreCase)
        || message.Contains("model not found", StringComparison.OrdinalIgnoreCase)
        || message.Contains("baseUrl", StringComparison.OrdinalIgnoreCase);

    private static bool IsNetworkSignal(string text) =>
        text.Contains("ECONNREFUSED", StringComparison.OrdinalIgnoreCase)
        || text.Contains("ETIMEDOUT", StringComparison.OrdinalIgnoreCase)
        || text.Contains("ENOTFOUND", StringComparison.OrdinalIgnoreCase)
        || text.Contains("fetch failed", StringComparison.OrdinalIgnoreCase)
        || text.Contains("TIMEOUT", StringComparison.OrdinalIgnoreCase)
        || text.Contains("TRANSPORT", StringComparison.OrdinalIgnoreCase);

    private static bool IsServerSignal(string text) =>
        text.Contains("HTTP 500", StringComparison.OrdinalIgnoreCase)
        || text.Contains("HTTP_500", StringComparison.OrdinalIgnoreCase)
        || text.Contains("HTTP 502", StringComparison.OrdinalIgnoreCase)
        || text.Contains("HTTP 503", StringComparison.OrdinalIgnoreCase)
        || text.Contains("internal server error", StringComparison.OrdinalIgnoreCase)
        || text.Contains("service unavailable", StringComparison.OrdinalIgnoreCase);
}

public sealed record SessionFailureState(ClassifiedRuntimeError Error, string? RetryPrompt);

/// <summary>
/// Per-session failure and retry-prompt store. Prevents errors and retry prompts from
/// bleeding across Main / Side sessions when switching conversations.
/// </summary>
public sealed class WorkbenchFailureStore
{
    private readonly Dictionary<string, SessionFailureState> _failures = new(StringComparer.Ordinal);

    public void RecordFailure(string? ticketId, bool creatingNewSideChat, ClassifiedRuntimeError error, string? retryPrompt)
    {
        var key = WorkbenchDraftStore.ResolveKey(ticketId, creatingNewSideChat);
        _failures[key] = new SessionFailureState(error, string.IsNullOrWhiteSpace(retryPrompt) ? null : retryPrompt.Trim());
    }

    public void ClearFailure(string? ticketId, bool creatingNewSideChat)
    {
        var key = WorkbenchDraftStore.ResolveKey(ticketId, creatingNewSideChat);
        _failures.Remove(key);
    }

    public SessionFailureState? ResolveDisplayFailure(SuperAgentTicket? activeTicket, bool creatingNewSideChat)
    {
        var key = WorkbenchDraftStore.ResolveKey(activeTicket?.Id, creatingNewSideChat);
        if (_failures.TryGetValue(key, out var recorded))
        {
            var retry = ResolveSessionRetryPrompt(activeTicket, recorded.RetryPrompt);
            return new SessionFailureState(recorded.Error, retry);
        }

        if (!creatingNewSideChat && activeTicket is not null &&
            (activeTicket.Stage == "blocked" || !string.IsNullOrWhiteSpace(activeTicket.ErrorDetail)))
        {
            var error = RuntimeErrorClassifier.ClassifyErrorDetail(activeTicket.ErrorDetail, activeTicket.ErrorCode);
            var retry = ResolveSessionRetryPrompt(activeTicket, null);
            return new SessionFailureState(error, retry);
        }

        return null;
    }

    private static string? ResolveSessionRetryPrompt(SuperAgentTicket? activeTicket, string? recordedPrompt)
    {
        if (activeTicket is not null)
        {
            var lastUser = activeTicket.Messages.LastOrDefault(m =>
                string.Equals(m.Role, "user", StringComparison.OrdinalIgnoreCase) &&
                !string.IsNullOrWhiteSpace(m.Text))?.Text;
            if (!string.IsNullOrWhiteSpace(lastUser)) return lastUser!.Trim();
            if (!string.IsNullOrWhiteSpace(activeTicket.Prompt)) return activeTicket.Prompt.Trim();
        }
        return string.IsNullOrWhiteSpace(recordedPrompt) ? null : recordedPrompt.Trim();
    }
}

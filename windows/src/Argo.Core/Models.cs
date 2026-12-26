namespace Argo.Core;

public enum AppLanguage
{
    Zh,
    En
}

public static class LanguageExtensions
{
    public static string T(this AppLanguage lang, string zh, string en) => lang == AppLanguage.En ? en : zh;
    public static string DisplayName(this AppLanguage lang) => lang == AppLanguage.En ? "English" : "简体中文";
}

public enum AppTheme
{
    Light,
    Dark
}

public static class ThemeExtensions
{
    public static string Label(this AppTheme theme, AppLanguage lang) =>
        theme == AppTheme.Dark ? lang.T("夜间", "Dark") : lang.T("明亮", "Light");
}

public enum NavDestination
{
    Today,
    Panorama,
    Work,
    Sessions,
    Automations,
    Platforms,
    Library,
    Messages,
    Members,
    Admin
}

public enum DocKind
{
    Pdf,
    Sheet,
    Doc,
    Text
}

public enum TaskStage
{
    WaitingStart,
    Running,
    PendingReview,
    NeedsRevision,
    Approved,
    Stopped,
    Canceled
}

public static class TaskStageExtensions
{
    public static string Label(this TaskStage stage, AppLanguage lang) => stage switch
    {
        TaskStage.WaitingStart => lang.T("待确认", "Pending start"),
        TaskStage.Running => lang.T("执行中", "Running"),
        TaskStage.PendingReview => lang.T("待验收", "In review"),
        TaskStage.NeedsRevision => lang.T("待修改", "Changes requested"),
        TaskStage.Approved => lang.T("已验收", "Approved"),
        TaskStage.Stopped => lang.T("已停止", "Stopped"),
        TaskStage.Canceled => lang.T("已取消", "Canceled"),
        _ => stage.ToString()
    };
}

public enum WorkStatus
{
    Active,
    Completed,
    Archived
}

public enum ChatRoomKind
{
    Assistant,
    Direct,
    Channel
}

public sealed record Person(
    string Id,
    string Name,
    string RoleZh,
    string RoleEn,
    string TeamZh,
    string TeamEn,
    bool IsAdmin = false)
{
    public string Role(AppLanguage lang) => lang.T(RoleZh, RoleEn);
    public string Team(AppLanguage lang) => lang.T(TeamZh, TeamEn);
}

public sealed class WorkspaceSpace
{
    public required string Id { get; init; }
    public required string OrgId { get; init; }
    public required string OrgName { get; init; }
    public required string Name { get; init; }
    public required string AdminId { get; init; }
    public List<string> MemberIds { get; init; } = [];
}

public sealed class LibraryDoc
{
    public required string Id { get; init; }
    public required string SpaceId { get; init; }
    public required string Name { get; init; }
    public required DocKind Kind { get; init; }
    public int Version { get; set; } = 1;
    public required string Body { get; set; }
    public required string SizeLabel { get; set; }
    public required string OwnerId { get; init; }
    public List<string> RestrictedTo { get; init; } = [];

    public bool CanRead(string userId) => !RestrictedTo.Contains(userId);
}

public sealed class DeliverableVersion
{
    public required int Version { get; init; }
    public required string Text { get; init; }
    public DateTimeOffset CreatedAt { get; init; } = DateTimeOffset.Now;
    public required string SessionId { get; init; }
    public required string TraceId { get; init; }
    public string? ReviewNote { get; set; }
    public string? ReviewExcerpt { get; set; }
    public DateTimeOffset? ApprovedAt { get; set; }
    public Dictionary<string, int> SourceVersions { get; init; } = [];
}

public sealed record TaskActivity(
    string Id,
    string Type,
    string ActorId,
    DateTimeOffset Timestamp,
    int? Version = null,
    string? Note = null);

public sealed class WorkTask
{
    public required string Id { get; init; }
    public required string Title { get; set; }
    public required string AssigneeId { get; set; }
    public required string ReviewerId { get; set; }
    public List<string> FileIds { get; init; } = [];
    public TaskStage Stage { get; set; }
    public string DueLabel { get; set; } = "周五 18:00";
    public string? PrerequisiteTaskId { get; set; }
    public required string SessionId { get; init; }
    public AppLanguage OutputLanguage { get; set; } = AppLanguage.Zh;
    public List<DeliverableVersion> Versions { get; init; } = [];
    public List<TaskActivity> History { get; init; } = [];
    public bool NeedsRecheck { get; set; }

    public DeliverableVersion? LatestVersion => Versions.Count > 0 ? Versions[^1] : null;
}

public sealed class WorkItem
{
    public required string Id { get; init; }
    public required string SpaceId { get; init; }
    public required string Title { get; set; }
    public required string Goal { get; set; }
    public required string OwnerId { get; set; }
    public WorkStatus Status { get; set; } = WorkStatus.Active;
    public List<WorkTask> Tasks { get; init; } = [];
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.Now;

    public int ApprovedCount => Tasks.Count(t => t.Stage == TaskStage.Approved && !t.NeedsRecheck);
    public bool AllTasksApproved => Tasks.Count > 0 && ApprovedCount == Tasks.Count;
}

public sealed record ChatRoom(
    string Id,
    string SpaceId,
    ChatRoomKind Kind,
    string Title,
    string Subtitle,
    List<string> ParticipantIds);

public sealed record ThreadReply(
    string Id,
    string SenderId,
    string Text,
    DateTimeOffset Timestamp);

public sealed class ChatMessage
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N");
    public required string RoomId { get; init; }
    public required string SenderId { get; init; }
    public required string Text { get; init; }
    public DateTimeOffset Timestamp { get; init; } = DateTimeOffset.Now;
    public string? WorkId { get; init; }
    public string? TaskId { get; init; }
    public int? Version { get; init; }
    public List<ThreadReply> ThreadReplies { get; init; } = [];
}

public sealed record SessionTurn(
    string Id,
    string Question,
    string Answer,
    List<string> FileIds,
    DateTimeOffset Timestamp);

public sealed class PersonalSession
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N");
    public required string SpaceId { get; init; }
    public required string OwnerId { get; init; }
    public required string Title { get; set; }
    public List<SessionTurn> Turns { get; init; } = [];
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.Now;
}

public sealed record DraftTaskInput(
    string Title,
    string AssigneeId,
    string ReviewerId,
    List<string>? FileIds = null,
    string DueLabel = "周五 18:00",
    AppLanguage OutputLanguage = AppLanguage.Zh);

public sealed record InboxItem(
    string Id,
    string WorkId,
    string WorkTitle,
    string TaskId,
    string TaskTitle,
    TaskStage Stage,
    int? Version,
    string ActionLabelZh,
    string ActionLabelEn)
{
    public string ActionLabel(AppLanguage lang) => lang.T(ActionLabelZh, ActionLabelEn);
}

public enum WorkflowErrorCode
{
    SelfReviewNotAllowed,
    UnauthorizedAction,
    StaleVersion,
    PrerequisiteNotApproved,
    MissingReason,
    EmptyTasks,
    WorkNotReadyToComplete,
    InvalidState
}

public sealed class WorkflowException(WorkflowErrorCode code, string message) : Exception(message)
{
    public WorkflowErrorCode Code { get; } = code;
}

public enum RunStatus
{
    Running,
    Completed,
    Paused,
    Archived
}

public static class RunStatusExtensions
{
    public static string Label(this RunStatus status, AppLanguage lang) => status switch
    {
        RunStatus.Running => lang.T("执行中", "Running"),
        RunStatus.Completed => lang.T("已完成", "Completed"),
        RunStatus.Paused => lang.T("已暂停", "Paused"),
        RunStatus.Archived => lang.T("已归档", "Archived"),
        _ => status.ToString()
    };
}

public sealed class PlatformConnector
{
    public required string Id { get; init; }
    public required string SpaceId { get; init; }
    public required string Name { get; init; }
    public required string NameEn { get; init; }
    public required string CategoryZh { get; init; }
    public required string CategoryEn { get; init; }
    public required string ScopeLabel { get; init; }
    public bool Connected { get; set; }
    public int SnapshotVersion { get; set; } = 1;
    public required string SampleText { get; init; }
}

public sealed class AgentRun
{
    public required string Id { get; init; }
    public required string SpaceId { get; init; }
    public required string OwnerId { get; init; }
    public required string Title { get; set; }
    public required string Prompt { get; set; }
    public List<string> PlatformIds { get; init; } = [];
    public RunStatus Status { get; set; } = RunStatus.Completed;
    public required string DurationLabel { get; set; }
    public required string SummaryLine { get; set; }
    public required string ResultBody { get; set; }
    public DateTimeOffset CreatedAt { get; init; } = DateTimeOffset.Now;
    public string TriggerLabel { get; set; } = "手动";
}

public sealed class AutomationPlan
{
    public required string Id { get; init; }
    public required string SpaceId { get; init; }
    public required string OwnerId { get; init; }
    public required string Title { get; set; }
    public required string Prompt { get; set; }
    public required string ScheduleLabel { get; set; }
    public List<string> NextRuns { get; init; } = [];
    public List<string> PlatformIds { get; init; } = [];
    public bool Enabled { get; set; }
    public required string LastRunLabel { get; set; }
}

public sealed class AdminPolicy
{
    public bool AllowChannels { get; set; } = true;
    public bool AllowControlledWrite { get; set; }
    public bool AllowExternalRehearsal { get; set; }
    public bool PausedAllRuns { get; set; }
    public int DailyRunLimitPerUser { get; set; } = 20;
}

public sealed record AuditEvent(
    string Id,
    string SpaceId,
    string ActorId,
    string Action,
    string Target,
    DateTimeOffset Timestamp);

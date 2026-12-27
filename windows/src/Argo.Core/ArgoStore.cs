using System.Text;

namespace Argo.Core;

public sealed class ArgoStore
{
    public event Action? StateChanged;

    public AppLanguage Language { get; set; } = AppLanguage.Zh;
    public AppTheme Theme { get; set; } = AppTheme.Light;
    public string CurrentUserId { get; private set; } = "owner";
    public string ActiveSpaceId { get; private set; } = "local";
    public NavDestination SelectedDestination { get; set; } = NavDestination.Today;
    public bool IsLocked { get; set; }

    public string QuickAskDraft { get; set; } = "";
    public string QuickNewWorkDraft { get; set; } = "";
    public List<string> QuickAttachedFileIds { get; } = [];

    public string? SelectedWorkId { get; set; }
    public string? SelectedTaskId { get; set; }
    public string? SelectedRoomId { get; set; }
    public string? SelectedSessionId { get; set; }
    public string? SelectedDocId { get; set; }

    public List<Person> People { get; }
    public List<WorkspaceSpace> Spaces { get; }
    public List<LibraryDoc> Docs { get; }
    public List<WorkItem> Works { get; }
    public List<ChatRoom> Rooms { get; }
    public List<ChatMessage> Messages { get; }
    public List<PersonalSession> Sessions { get; }
    public List<PlatformConnector> Platforms { get; }
    public List<AgentRun> Runs { get; }
    public List<AutomationPlan> Automations { get; }
    public List<AuditEvent> AuditEvents { get; }
    public AdminPolicy AdminPolicy { get; } = new();

    private readonly Dictionary<string, Dictionary<string, int>> _unreadCounts;

    public ArgoStore()
        : this(
            currentUserId: "owner",
            activeSpaceId: "local",
            people: [new("owner", "我", "本机用户", "Local user", "个人", "Personal", IsAdmin: true)],
            spaces:
            [
                new()
                {
                    Id = "local",
                    OrgId = "local",
                    OrgName = "本机",
                    Name = "个人空间",
                    AdminId = "owner",
                    MemberIds = ["owner"]
                }
            ])
    {
    }

    public ArgoStore(
        string currentUserId,
        string activeSpaceId,
        List<Person> people,
        List<WorkspaceSpace> spaces,
        List<LibraryDoc>? docs = null,
        List<WorkItem>? works = null,
        List<ChatRoom>? rooms = null,
        List<ChatMessage>? messages = null,
        List<PersonalSession>? sessions = null,
        List<PlatformConnector>? platforms = null,
        List<AgentRun>? runs = null,
        List<AutomationPlan>? automations = null,
        List<AuditEvent>? auditEvents = null,
        Dictionary<string, Dictionary<string, int>>? unreadCounts = null)
    {
        CurrentUserId = currentUserId;
        ActiveSpaceId = activeSpaceId;
        People = people;
        Spaces = spaces;
        Docs = docs ?? [];
        Works = works ?? [];
        Rooms = rooms ?? [];
        Messages = messages ?? [];
        Sessions = sessions ?? [];
        Platforms = platforms ?? [];
        Runs = runs ?? [];
        Automations = automations ?? [];
        AuditEvents = auditEvents ?? [];
        _unreadCounts = unreadCounts ?? new();
    }

    public Person CurrentUser => People.First(p => p.Id == CurrentUserId);
    public WorkspaceSpace ActiveSpace => Spaces.First(s => s.Id == ActiveSpaceId);
    public IReadOnlyList<Person> SpaceMembers => People.Where(p => ActiveSpace.MemberIds.Contains(p.Id)).ToList();
    public IReadOnlyList<LibraryDoc> SpaceDocs => Docs.Where(d => d.SpaceId == ActiveSpaceId).ToList();
    public IReadOnlyList<WorkItem> SpaceWorks => Works.Where(w => w.SpaceId == ActiveSpaceId).ToList();
    public IReadOnlyList<PersonalSession> SpaceSessions => Sessions.Where(s => s.SpaceId == ActiveSpaceId && s.OwnerId == CurrentUserId).ToList();
    public IReadOnlyList<PlatformConnector> SpacePlatforms => Platforms.Where(p => p.SpaceId == ActiveSpaceId).ToList();
    public IReadOnlyList<AgentRun> SpaceRuns => Runs.Where(r => r.SpaceId == ActiveSpaceId).ToList();
    public IReadOnlyList<AutomationPlan> SpaceAutomations => Automations.Where(a => a.SpaceId == ActiveSpaceId).ToList();
    public IReadOnlyList<AuditEvent> SpaceAuditEvents => AuditEvents.Where(e => e.SpaceId == ActiveSpaceId).ToList();

    public IReadOnlyList<ChatRoom> VisibleRooms => Rooms.Where(r =>
        r.SpaceId == ActiveSpaceId &&
        (r.Kind == ChatRoomKind.Channel ||
         (r.Kind == ChatRoomKind.Assistant && r.Id == $"bot:{CurrentUserId}") ||
         (r.Kind == ChatRoomKind.Direct && r.ParticipantIds.Contains(CurrentUserId)))).ToList();

    public string PersonName(string id) => id == "argo"
        ? Language.T("Argo 助手", "Argo Assistant")
        : People.FirstOrDefault(p => p.Id == id)?.Name ?? id;

    public void SwitchUser(string userId)
    {
        if (People.All(p => p.Id != userId)) return;
        CurrentUserId = userId;
        if (SelectedRoomId?.StartsWith("bot:") == true)
            SelectedRoomId = $"bot:{userId}";
        SelectedSessionId = SpaceSessions.FirstOrDefault()?.Id;
        Notify();
    }

    public void SwitchSpace(string spaceId)
    {
        if (Spaces.All(s => s.Id != spaceId)) return;
        ActiveSpaceId = spaceId;
        QuickAskDraft = "";
        QuickNewWorkDraft = "";
        QuickAttachedFileIds.Clear();
        SelectedWorkId = SpaceWorks.FirstOrDefault()?.Id;
        SelectedTaskId = SpaceWorks.FirstOrDefault()?.Tasks.FirstOrDefault()?.Id;
        SelectedRoomId = VisibleRooms.FirstOrDefault()?.Id;
        SelectedSessionId = SpaceSessions.FirstOrDefault()?.Id;
        SelectedDocId = SpaceDocs.FirstOrDefault()?.Id;
        Notify();
    }

    public int UnreadCount(string roomId) =>
        _unreadCounts.TryGetValue(CurrentUserId, out var map) && map.TryGetValue(roomId, out var c) ? c : 0;

    public int TotalUnreadCount => VisibleRooms.Sum(r => UnreadCount(r.Id));

    public void MarkRoomRead(string roomId)
    {
        if (!_unreadCounts.TryGetValue(CurrentUserId, out var map))
            _unreadCounts[CurrentUserId] = map = new();
        map[roomId] = 0;
        Notify();
    }

    public IReadOnlyList<InboxItem> PendingInboxItems
    {
        get
        {
            var items = new List<InboxItem>();
            foreach (var work in SpaceWorks.Where(w => w.Status == WorkStatus.Active))
            {
                foreach (var task in work.Tasks)
                {
                    if (task.AssigneeId == CurrentUserId && task.Stage == TaskStage.NeedsRevision)
                    {
                        items.Add(new($"{work.Id}:{task.Id}:revise", work.Id, work.Title, task.Id, task.Title, task.Stage, task.LatestVersion?.Version, "确认修改", "Confirm revision"));
                    }
                    else if (task.AssigneeId == CurrentUserId && task.Stage == TaskStage.WaitingStart)
                    {
                        items.Add(new($"{work.Id}:{task.Id}:start", work.Id, work.Title, task.Id, task.Title, task.Stage, null, "确认开始", "Accept & start"));
                    }
                    else if (task.ReviewerId == CurrentUserId && (task.Stage == TaskStage.PendingReview || (task.Stage == TaskStage.Approved && task.NeedsRecheck)))
                    {
                        items.Add(new($"{work.Id}:{task.Id}:review", work.Id, work.Title, task.Id, task.Title, task.Stage, task.LatestVersion?.Version,
                            task.NeedsRecheck ? "复核验收" : "查看并验收",
                            task.NeedsRecheck ? "Re-verify" : "Review"));
                    }
                }
                if (work.OwnerId == CurrentUserId && work.AllTasksApproved)
                {
                    items.Add(new($"{work.Id}:complete", work.Id, work.Title, "", Language.T("全部任务已验收", "All tasks approved"), TaskStage.Approved, null, "完成事项", "Complete work item"));
                }
            }
            return items;
        }
    }

    public WorkItem CreateWorkItem(string title, string goal, IReadOnlyList<DraftTaskInput> draftTasks)
    {
        var trimmedGoal = goal.Trim();
        if (string.IsNullOrEmpty(trimmedGoal))
            throw new WorkflowException(WorkflowErrorCode.InvalidState, "Goal is required.");
        if (draftTasks.Count == 0)
            throw new WorkflowException(WorkflowErrorCode.EmptyTasks, "At least one task is required.");
        if (draftTasks.Any(t => t.AssigneeId == t.ReviewerId))
            throw new WorkflowException(WorkflowErrorCode.SelfReviewNotAllowed, "Assignee and reviewer cannot be the same person.");

        var workNum = Works.Count + 8;
        var workId = $"M-{workNum:00}";
        var finalTitle = string.IsNullOrWhiteSpace(title)
            ? (trimmedGoal.Length > 24 ? trimmedGoal[..24] : trimmedGoal)
            : title.Trim();

        var tasks = new List<WorkTask>();
        for (var i = 0; i < draftTasks.Count; i++)
        {
            var d = draftTasks[i];
            var taskId = $"T-{i + 1}";
            var sessionId = $"S-{workNum * 2 + i:00}";
            var selfAssigned = d.AssigneeId == CurrentUserId;
            var files = d.FileIds ?? [];
            var versions = new List<DeliverableVersion>();
            var history = new List<TaskActivity> { new(Guid.NewGuid().ToString("N"), "assigned", CurrentUserId, DateTimeOffset.Now, null, finalTitle) };
            if (selfAssigned)
            {
                versions.Add(new DeliverableVersion
                {
                    Version = 1,
                    Text = $"【{d.Title}】\n目标：{trimmedGoal}\n\n以上为 Argo 生成的初稿，请验收人核对。",
                    SessionId = sessionId,
                    TraceId = $"TR-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}"
                });
                history.Add(new(Guid.NewGuid().ToString("N"), "delivered", CurrentUserId, DateTimeOffset.Now, 1));
            }
            tasks.Add(new WorkTask
            {
                Id = taskId,
                Title = string.IsNullOrWhiteSpace(d.Title) ? finalTitle : d.Title.Trim(),
                AssigneeId = d.AssigneeId,
                ReviewerId = d.ReviewerId,
                FileIds = [.. files],
                Stage = selfAssigned ? TaskStage.PendingReview : TaskStage.WaitingStart,
                DueLabel = d.DueLabel,
                SessionId = sessionId,
                OutputLanguage = d.OutputLanguage,
                Versions = versions,
                History = history
            });
        }

        var work = new WorkItem
        {
            Id = workId,
            SpaceId = ActiveSpaceId,
            Title = finalTitle,
            Goal = trimmedGoal,
            OwnerId = CurrentUserId,
            Tasks = tasks
        };
        Works.Insert(0, work);
        SelectedWorkId = work.Id;
        SelectedTaskId = tasks[0].Id;
        Notify();
        return work;
    }

    public DeliverableVersion ConfirmRevision(string workId, string taskId, string extraInstruction = "")
    {
        var (work, task) = FindTask(workId, taskId);
        if (task.AssigneeId != CurrentUserId)
            throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only the assignee can revise.");
        if (task.Stage != TaskStage.NeedsRevision)
            throw new WorkflowException(WorkflowErrorCode.InvalidState, "Task is not awaiting revision.");

        var nextV = (task.LatestVersion?.Version ?? 0) + 1;
        var extra = string.IsNullOrWhiteSpace(extraInstruction) ? "" : $"\n补充说明：{extraInstruction.Trim()}";
        var sourceLines = task.FileIds
            .Select(fid => Docs.FirstOrDefault(d => d.Id == fid && d.CanRead(CurrentUserId)))
            .Where(d => d is not null)
            .Select(d => $"[{d!.Name} v{d.Version}] {d.Body}")
            .ToList();
        var sourcesBlock = sourceLines.Count > 0 ? $"\n依据授权资料：\n{string.Join("\n", sourceLines)}" : "";
        var text = $"{task.LatestVersion?.Text}\n\n[v{nextV} 修订] 已按验收人修改意见更新。{sourcesBlock}{extra}";

        var ver = new DeliverableVersion
        {
            Version = nextV,
            Text = text,
            SessionId = task.SessionId,
            TraceId = $"TR-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}"
        };
        task.Versions.Add(ver);
        task.Stage = TaskStage.PendingReview;
        task.NeedsRecheck = false;
        task.History.Add(new(Guid.NewGuid().ToString("N"), "revised", CurrentUserId, DateTimeOffset.Now, nextV, string.IsNullOrWhiteSpace(extraInstruction) ? null : extraInstruction.Trim()));
        work.UpdatedAt = DateTimeOffset.Now;

        PostAssistantCard(task.ReviewerId, $"{workId} · {task.Id} v{nextV} 已回传，请对比 v{nextV - 1} 并验收。", workId, taskId, nextV);
        Notify();
        return ver;
    }

    public void RequestChanges(string workId, string taskId, int version, string excerpt, string note)
    {
        var (work, task) = FindTask(workId, taskId);
        if (task.ReviewerId != CurrentUserId)
            throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only reviewer can request changes.");
        if (task.AssigneeId == CurrentUserId)
            throw new WorkflowException(WorkflowErrorCode.SelfReviewNotAllowed, "Self-review is blocked.");
        var latest = task.LatestVersion ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "No deliverable.");
        if (latest.Version != version)
            throw new WorkflowException(WorkflowErrorCode.StaleVersion, $"Stale version {version}; latest is {latest.Version}.");
        if (string.IsNullOrWhiteSpace(note))
            throw new WorkflowException(WorkflowErrorCode.MissingReason, "Feedback note is required.");

        latest.ReviewNote = note.Trim();
        latest.ReviewExcerpt = string.IsNullOrWhiteSpace(excerpt) ? null : excerpt.Trim();
        task.Stage = TaskStage.NeedsRevision;
        task.History.Add(new(Guid.NewGuid().ToString("N"), "returned", CurrentUserId, DateTimeOffset.Now, version, note.Trim()));
        work.UpdatedAt = DateTimeOffset.Now;

        PostAssistantCard(task.AssigneeId, $"{PersonName(CurrentUserId)} 退回了 {workId} · {task.Id} v{version}：{note.Trim()}", workId, taskId, version);
        Notify();
    }

    public void ApproveDeliverable(string workId, string taskId, int version)
    {
        var (work, task) = FindTask(workId, taskId);
        if (task.ReviewerId != CurrentUserId)
            throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only reviewer can approve.");
        if (task.AssigneeId == CurrentUserId)
            throw new WorkflowException(WorkflowErrorCode.SelfReviewNotAllowed, "Self-review is blocked.");
        var latest = task.LatestVersion ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "No deliverable.");
        if (latest.Version != version)
            throw new WorkflowException(WorkflowErrorCode.StaleVersion, $"Stale version {version}; latest is {latest.Version}.");

        if (task.PrerequisiteTaskId is not null)
        {
            var prereq = work.Tasks.FirstOrDefault(t => t.Id == task.PrerequisiteTaskId);
            if (prereq is not null && (prereq.Stage != TaskStage.Approved || prereq.NeedsRecheck))
                throw new WorkflowException(WorkflowErrorCode.PrerequisiteNotApproved, $"Prerequisite {prereq.Id} is not approved.");
        }

        latest.ApprovedAt = DateTimeOffset.Now;
        task.Stage = TaskStage.Approved;
        task.NeedsRecheck = false;
        task.History.Add(new(Guid.NewGuid().ToString("N"), "approved", CurrentUserId, DateTimeOffset.Now, version));
        work.UpdatedAt = DateTimeOffset.Now;

        PostAssistantCard(work.OwnerId, $"{PersonName(CurrentUserId)} 已验收通过 {workId} · {task.Id} v{version}。", workId, taskId, version);
        Notify();
    }

    public void CompleteWork(string workId)
    {
        var work = Works.FirstOrDefault(w => w.Id == workId) ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "Work not found.");
        if (work.OwnerId != CurrentUserId) throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only owner can complete.");
        if (!work.AllTasksApproved) throw new WorkflowException(WorkflowErrorCode.WorkNotReadyToComplete, "Not all tasks approved.");
        work.Status = WorkStatus.Completed;
        work.UpdatedAt = DateTimeOffset.Now;
        Notify();
    }

    public void ArchiveWork(string workId)
    {
        var work = Works.FirstOrDefault(w => w.Id == workId) ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "Work not found.");
        if (work.OwnerId != CurrentUserId) throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only owner can archive.");
        if (work.Status != WorkStatus.Completed) throw new WorkflowException(WorkflowErrorCode.InvalidState, "Must complete before archiving.");
        work.Status = WorkStatus.Archived;
        work.UpdatedAt = DateTimeOffset.Now;
        Notify();
    }

    public void UnarchiveWork(string workId)
    {
        var work = Works.FirstOrDefault(w => w.Id == workId) ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "Work not found.");
        if (work.OwnerId != CurrentUserId) throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only owner can unarchive.");
        if (work.Status != WorkStatus.Archived) throw new WorkflowException(WorkflowErrorCode.InvalidState, "Work is not archived.");
        work.Status = WorkStatus.Completed;
        work.UpdatedAt = DateTimeOffset.Now;
        Notify();
    }

    public void ReopenTask(string workId, string taskId, string reason)
    {
        if (string.IsNullOrWhiteSpace(reason))
            throw new WorkflowException(WorkflowErrorCode.MissingReason, "Reason is required.");
        var (work, task) = FindTask(workId, taskId);
        if (work.OwnerId != CurrentUserId) throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only owner can reopen.");

        work.Status = WorkStatus.Active;
        task.Stage = TaskStage.NeedsRevision;
        task.History.Add(new(Guid.NewGuid().ToString("N"), "reopened", CurrentUserId, DateTimeOffset.Now, null, reason.Trim()));

        foreach (var dep in work.Tasks.Where(t => t.PrerequisiteTaskId == taskId))
        {
            dep.NeedsRecheck = true;
            dep.History.Add(new(Guid.NewGuid().ToString("N"), "recheck", CurrentUserId, DateTimeOffset.Now, null, $"前置 {taskId} 已重开"));
        }
        work.UpdatedAt = DateTimeOffset.Now;
        Notify();
    }

    public void SendMessage(string roomId, string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return;
        Messages.Add(new ChatMessage { RoomId = roomId, SenderId = CurrentUserId, Text = text.Trim() });
        Notify();
    }

    public PersonalSession AskAssistant(string question, IReadOnlyList<string> fileIds, string? sessionId = null)
    {
        var trimmed = question.Trim();
        var allowed = fileIds.Select(fid => SpaceDocs.FirstOrDefault(d => d.Id == fid && d.CanRead(CurrentUserId)))
            .Where(d => d is not null)
            .Cast<LibraryDoc>()
            .ToList();

        var answer = allowed.Count == 0
            ? Language.T($"已记录你的问题：「{trimmed}」。未附带项目资料，仅保留在个人会话中。", $"Recorded: \"{trimmed}\". Attach an authorized document to cite exact excerpts.")
            : Language.T("根据已授权资料核对结果：\n", "Verified against authorized sources:\n") +
              string.Join("\n", allowed.Select(d => $"[{d.Name} v{d.Version}] {d.Body.Split('\n')[0]}"));

        var turn = new SessionTurn(Guid.NewGuid().ToString("N"), trimmed, answer, allowed.Select(d => d.Id).ToList(), DateTimeOffset.Now);
        var existing = sessionId is null ? null : Sessions.FirstOrDefault(s => s.Id == sessionId && s.OwnerId == CurrentUserId);
        if (existing is not null)
        {
            existing.Turns.Add(turn);
            existing.UpdatedAt = DateTimeOffset.Now;
            SelectedSessionId = existing.Id;
            Notify();
            return existing;
        }

        var created = new PersonalSession
        {
            SpaceId = ActiveSpaceId,
            OwnerId = CurrentUserId,
            Title = trimmed.Length > 24 ? trimmed[..24] : trimmed,
            Turns = [turn]
        };
        Sessions.Insert(0, created);
        SelectedSessionId = created.Id;
        Notify();
        return created;
    }

    public LibraryDoc ImportLocalText(string name, string body)
    {
        if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(body))
            throw new WorkflowException(WorkflowErrorCode.InvalidState, "File name and body are required.");
        if (Encoding.UTF8.GetByteCount(body) > 65_536)
            throw new WorkflowException(WorkflowErrorCode.InvalidState, "File exceeds 64 KB limit.");

        var kb = Math.Max(1, (Encoding.UTF8.GetByteCount(body) + 1023) / 1024);
        var doc = new LibraryDoc
        {
            Id = $"doc-{Guid.NewGuid().ToString("N")[..6]}",
            SpaceId = ActiveSpaceId,
            Name = name.Trim(),
            Kind = DocKind.Text,
            Version = 1,
            Body = body,
            SizeLabel = $"{kb} KB",
            OwnerId = CurrentUserId
        };
        Docs.Insert(0, doc);
        SelectedDocId = doc.Id;
        Notify();
        return doc;
    }

    private (WorkItem, WorkTask) FindTask(string workId, string taskId)
    {
        var work = Works.FirstOrDefault(w => w.Id == workId)
            ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "Work item not found.");
        var task = work.Tasks.FirstOrDefault(t => t.Id == taskId)
            ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "Task not found.");
        return (work, task);
    }

    private void PostAssistantCard(string userId, string text, string workId, string taskId, int? version)
    {
        var roomId = $"bot:{userId}";
        Messages.Add(new ChatMessage { RoomId = roomId, SenderId = "argo", Text = text, WorkId = workId, TaskId = taskId, Version = version });
        if (!_unreadCounts.TryGetValue(userId, out var map))
            _unreadCounts[userId] = map = new();
        map[roomId] = map.GetValueOrDefault(roomId) + 1;
    }

    public AgentRun RunCrossPlatformGoal(string prompt, string? title = null, IReadOnlyList<string>? platformIds = null, string? trigger = null)
    {
        var trimmed = prompt.Trim();
        var connectedIds = (platformIds is { Count: > 0 }
                ? platformIds.ToList()
                : SpacePlatforms.Where(p => p.Connected).Take(3).Select(p => p.Id).ToList());
        if (connectedIds.Count == 0) connectedIds = ["github", "jira", "feishu"];

        var summary = SpacePlatforms.FirstOrDefault(p => connectedIds.Contains(p.Id))?.SampleText.Split('\n')[0]
            ?? Language.T("已完成跨平台只读资料汇总。", "Cross-platform read-only summary generated.");

        var bodyLines = connectedIds
            .Select((pid, idx) =>
            {
                var p = SpacePlatforms.FirstOrDefault(x => x.Id == pid);
                return p is null ? $"• {pid} 快照已核对 [{idx + 1}]" : $"• [{p.Name}] {p.SampleText.Split('\n')[0]} [{idx + 1}]";
            });

        var run = new AgentRun
        {
            Id = $"run-{Guid.NewGuid().ToString("N")[..6]}",
            SpaceId = ActiveSpaceId,
            OwnerId = CurrentUserId,
            Title = string.IsNullOrWhiteSpace(title) ? (trimmed.Length > 18 ? trimmed[..18] : trimmed) : title,
            Prompt = trimmed,
            PlatformIds = connectedIds,
            Status = RunStatus.Completed,
            DurationLabel = "4.2 s",
            SummaryLine = summary,
            ResultBody = Language.T("跨平台汇总结果\n", "Cross-platform summary\n") + string.Join("\n", bodyLines),
            CreatedAt = DateTimeOffset.Now,
            TriggerLabel = trigger ?? Language.T("手动", "Manual")
        };
        Runs.Insert(0, run);
        AuditEvents.Insert(0, new(Guid.NewGuid().ToString("N"), ActiveSpaceId, CurrentUserId, Language.T("发起平台调度", "Started run"), run.Title, DateTimeOffset.Now));
        Notify();
        return run;
    }

    public void ToggleAutomation(string id)
    {
        var plan = Automations.FirstOrDefault(a => a.Id == id);
        if (plan is null) return;
        plan.Enabled = !plan.Enabled;
        AuditEvents.Insert(0, new(Guid.NewGuid().ToString("N"), ActiveSpaceId, CurrentUserId,
            plan.Enabled ? Language.T("启用定时计划", "Enabled automation") : Language.T("暂停定时计划", "Paused automation"),
            plan.Title, DateTimeOffset.Now));
        Notify();
    }

    public void TogglePlatformConnection(string id)
    {
        var conn = Platforms.FirstOrDefault(p => p.Id == id);
        if (conn is null) return;
        conn.Connected = !conn.Connected;
        if (!conn.Connected)
        {
            foreach (var plan in Automations.Where(a => a.SpaceId == conn.SpaceId && a.PlatformIds.Contains(conn.Id)))
                plan.Enabled = false;
        }
        AuditEvents.Insert(0, new(Guid.NewGuid().ToString("N"), ActiveSpaceId, CurrentUserId,
            conn.Connected ? Language.T("连接只读快照", "Connected platform") : Language.T("断开平台连接", "Disconnected platform"),
            conn.Name, DateTimeOffset.Now));
        Notify();
    }

    private void Notify() => StateChanged?.Invoke();
}

namespace Argo.Core;

/// <summary>
/// Pure, platform-agnostic state helpers for the Super-Agent workbench:
/// per-session draft isolation, deliverable filtering (never MANIFEST.md),
/// and responsive desktop layout decisions (1280x650, 1366x768, 1440x900).
/// </summary>
public sealed class WorkbenchDraftStore
{
    public const string MainChatFallbackKey = "__main__";
    public const string NewSideChatKey = "__new_side__";
    private readonly Dictionary<string, string> _drafts = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<string>> _attachments = new(StringComparer.Ordinal);

    public string GetDraft(string? ticketId, bool creatingNewSideChat)
    {
        var key = ResolveKey(ticketId, creatingNewSideChat);
        return _drafts.TryGetValue(key, out var val) ? val : "";
    }

    public void SetDraft(string? ticketId, bool creatingNewSideChat, string text)
    {
        var key = ResolveKey(ticketId, creatingNewSideChat);
        if (string.IsNullOrEmpty(text))
            _drafts.Remove(key);
        else
            _drafts[key] = text;
    }

    public void ClearDraft(string? ticketId, bool creatingNewSideChat)
    {
        var key = ResolveKey(ticketId, creatingNewSideChat);
        _drafts.Remove(key);
        _attachments.Remove(key);
    }

    public List<string> GetAttachments(string? ticketId, bool creatingNewSideChat)
    {
        var key = ResolveKey(ticketId, creatingNewSideChat);
        return _attachments.TryGetValue(key, out var list) ? [.. list] : [];
    }

    public void ToggleAttachment(string? ticketId, bool creatingNewSideChat, string docId)
    {
        var key = ResolveKey(ticketId, creatingNewSideChat);
        if (!_attachments.TryGetValue(key, out var list))
        {
            list = [];
            _attachments[key] = list;
        }
        if (!list.Remove(docId))
            list.Add(docId);
    }

    public void RemoveAttachment(string? ticketId, bool creatingNewSideChat, string docId)
    {
        var key = ResolveKey(ticketId, creatingNewSideChat);
        if (_attachments.TryGetValue(key, out var list))
            list.Remove(docId);
    }

    public static string ResolveKey(string? ticketId, bool creatingNewSideChat) =>
        creatingNewSideChat
            ? NewSideChatKey
            : string.IsNullOrWhiteSpace(ticketId) ? MainChatFallbackKey : ticketId!;
}

public static class WorkbenchLayoutHelper
{
    /// <summary>
    /// Returns only genuine deliverable output artifacts — never MANIFEST.md and never docs/ references.
    /// </summary>
    public static WorkspaceArtifact? PreferredDeliverable(SuperAgentTicket? ticket)
    {
        if (ticket is null) return null;
        var outputs = ticket.OutputArtifacts;
        if (outputs.Count == 0) return null;
        return outputs.FirstOrDefault(a => a.Ext.Equals("md", StringComparison.OrdinalIgnoreCase))
               ?? outputs.FirstOrDefault(a => a.Ext.Equals("html", StringComparison.OrdinalIgnoreCase) || a.Ext.Equals("htm", StringComparison.OrdinalIgnoreCase))
               ?? outputs[0];
    }

    /// <summary>
    /// Computes responsive desktop pane widths matching macOS MainShellView (232) & SuperAgentChatView (224):
    /// - Artifact preview explicitly collapses the chat list (matching macOS openArtifactPreview).
    /// - Nautical Chart inspector keeps the chat list when horizontal space allows, contracting on tighter widths.
    /// </summary>
    public static (bool EffectiveShowChatList, double ChatListWidth, double RightPaneWidth) ComputePaneMetrics(
        double availableContentWidth,
        bool userShowChatList,
        bool showRightPane,
        bool isInspector)
    {
        var chatListW = availableContentWidth > 0 && availableContentWidth < 1020 ? 204 : 224;
        var rightW = isInspector
            ? (availableContentWidth > 0 && availableContentWidth < 1120 ? 320 : 356)
            : Math.Max(360, Math.Min(660, availableContentWidth * (availableContentWidth < 1120 ? 0.50 : 0.54)));

        var effectiveChatList = userShowChatList;
        if (showRightPane)
        {
            if (!isInspector)
            {
                // Artifact canvas explicitly collapses chat list (exact macOS behavior)
                effectiveChatList = false;
            }
            else if (availableContentWidth > 0 && availableContentWidth < (chatListW + rightW + 340))
            {
                effectiveChatList = false;
            }
        }
        return (effectiveChatList, chatListW, rightW);
    }
}

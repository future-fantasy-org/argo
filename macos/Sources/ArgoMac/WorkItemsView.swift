import SwiftUI
import ArgoCore

struct WorkItemsView: View {
    @Bindable var store: ArgoStore
    let onNewWork: () -> Void

    @State private var statusFilter: WorkStatus? = nil
    @State private var extraRevisionNote: String = ""
    @State private var showRequestChangesSheet = false
    @State private var changeExcerpt: String = ""
    @State private var changeNote: String = ""
    @State private var showApproveConfirm = false
    @State private var showReopenSheet = false
    @State private var reopenReason: String = ""
    @State private var compareVersions = false
    @State private var alertMessage: String?

    private var lang: AppLanguage { store.language }

    private var filteredWorks: [WorkItem] {
        store.spaceWorks.filter { statusFilter == nil || $0.status == statusFilter }
    }

    private var currentWork: WorkItem? {
        store.spaceWorks.first(where: { $0.id == store.selectedWorkId }) ?? filteredWorks.first
    }

    private var currentTask: WorkTask? {
        guard let work = currentWork else { return nil }
        return work.tasks.first(where: { $0.id == store.selectedTaskId }) ?? work.tasks.first
    }

    var body: some View {
        HStack(spacing: 0) {
            // Left: Work items list
            VStack(spacing: 0) {
                HStack(spacing: 8) {
                    Text(lang.t("事项", "Work items"))
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(ArgoPalette.ink)
                    Spacer()
                    Button(action: onNewWork) {
                        HStack(spacing: 4) {
                            Image(systemName: "plus")
                            Text(lang.t("新建", "New"))
                        }
                    }
                    .buttonStyle(ArgoPrimaryButtonStyle())
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 12)

                HStack(spacing: 4) {
                    filterChip(nil, lang.t("全部", "All"))
                    filterChip(.active, lang.t("进行中", "Active"))
                    filterChip(.completed, lang.t("已完成", "Done"))
                    filterChip(.archived, lang.t("归档", "Archived"))
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 10)

                Rectangle().fill(ArgoPalette.line).frame(height: 1)

                ScrollView {
                    VStack(spacing: 6) {
                        ForEach(filteredWorks) { work in
                            let selected = work.id == currentWork?.id
                            Button {
                                store.selectedWorkId = work.id
                                store.selectedTaskId = work.tasks.first?.id
                                alertMessage = nil
                            } label: {
                                VStack(alignment: .leading, spacing: 6) {
                                    HStack {
                                        ArgoTagPill(text: work.id)
                                        Spacer()
                                        Text("\(work.approvedCount)/\(work.tasks.count)")
                                            .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                                            .foregroundStyle(work.allTasksApproved ? ArgoPalette.good : ArgoPalette.accent)
                                    }
                                    Text(work.title)
                                        .font(.system(size: 13.5, weight: .semibold))
                                        .foregroundStyle(selected ? ArgoPalette.accent : ArgoPalette.ink)
                                    Text("\(lang.t("负责人", "Owner")) \(store.personName(work.ownerId)) · \(work.status.label(lang))")
                                        .font(.system(size: 11.5))
                                        .foregroundStyle(ArgoPalette.muted)
                                }
                                .padding(12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(selected ? ArgoPalette.accentBg : ArgoPalette.paper)
                                .overlay(RoundedRectangle(cornerRadius: 11).stroke(selected ? ArgoPalette.accent.opacity(0.35) : ArgoPalette.line, lineWidth: 1))
                                .clipShape(RoundedRectangle(cornerRadius: 11))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(10)
                }
            }
            .frame(width: 254)
            .background(ArgoPalette.surface)

            Rectangle().fill(ArgoPalette.line).frame(width: 1)

            // Center: Work overview + Tasks
            if let work = currentWork {
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        HStack(alignment: .top, spacing: 12) {
                            VStack(alignment: .leading, spacing: 6) {
                                HStack(spacing: 8) {
                                    ArgoTagPill(text: work.id)
                                    ArgoStatusBadge(
                                        text: work.status.label(lang),
                                        color: work.status == .completed ? ArgoPalette.good : ArgoPalette.accent,
                                        systemImage: work.status == .completed ? "checkmark.circle.fill" : "clock"
                                    )
                                }
                                Text(work.title)
                                    .font(.system(size: 22, weight: .bold))
                                    .foregroundStyle(ArgoPalette.ink)
                                Text(work.goal)
                                    .font(.system(size: 13.5))
                                    .foregroundStyle(ArgoPalette.secondary)
                                    .lineSpacing(3)
                            }
                            Spacer()
                            workLifecycleButtons(work)
                        }

                        if let alertMessage {
                            HStack(spacing: 8) {
                                Image(systemName: "exclamationmark.triangle.fill")
                                Text(alertMessage)
                            }
                            .font(.system(size: 13))
                            .foregroundStyle(ArgoPalette.bad)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(ArgoPalette.badBg)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                        }

                        VStack(alignment: .leading, spacing: 10) {
                            Text(lang.t("任务清单（\(work.approvedCount)/\(work.tasks.count) 已验收）", "Tasks (\(work.approvedCount)/\(work.tasks.count) approved)"))
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(ArgoPalette.ink)

                            ForEach(work.tasks) { task in
                                let isSelected = currentTask?.id == task.id
                                Button {
                                    store.selectedTaskId = task.id
                                    alertMessage = nil
                                } label: {
                                    HStack(spacing: 12) {
                                        VStack(alignment: .leading, spacing: 5) {
                                            HStack(spacing: 7) {
                                                ArgoTagPill(text: task.id)
                                                Text(task.title)
                                                    .font(.system(size: 14, weight: .semibold))
                                                    .foregroundStyle(ArgoPalette.ink)
                                                if let v = task.latestVersion {
                                                    ArgoTagPill(text: "v\(v.version)")
                                                }
                                                if task.needsRecheck {
                                                    ArgoStatusBadge(text: lang.t("待复核", "Recheck"), color: ArgoPalette.warn, systemImage: "exclamationmark.circle")
                                                }
                                            }
                                            Text("\(lang.t("经办", "Assignee")): \(store.personName(task.assigneeId)) · \(lang.t("验收", "Reviewer")): \(store.personName(task.reviewerId)) · \(task.sessionId)")
                                                .font(.system(size: 12))
                                                .foregroundStyle(ArgoPalette.muted)
                                        }
                                        Spacer()
                                        ArgoStatusBadge(
                                            text: task.stage.label(lang),
                                            color: stageColor(task.stage),
                                            systemImage: stageIcon(task.stage)
                                        )
                                    }
                                    .padding(14)
                                    .background(isSelected ? ArgoPalette.accentBg : ArgoPalette.paper)
                                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(isSelected ? ArgoPalette.accent : ArgoPalette.line, lineWidth: isSelected ? 1.5 : 1))
                                    .clipShape(RoundedRectangle(cornerRadius: 12))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    .padding(22)
                }
                .frame(maxWidth: .infinity)
                .background(ArgoPalette.paper)

                // Right: Deliverable Inspector (styled like Argo-执行结果.png)
                if let task = currentTask {
                    Rectangle().fill(ArgoPalette.line).frame(width: 1)
                    taskInspector(work: work, task: task)
                        .frame(width: 420)
                }
            } else {
                VStack(spacing: 12) {
                    Image(systemName: "checkmark.square")
                        .font(.system(size: 32))
                        .foregroundStyle(ArgoPalette.muted)
                    Text(lang.t("当前空间暂无事项", "No work items in this space"))
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(ArgoPalette.ink)
                    Button(lang.t("新建事项", "New work item"), action: onNewWork)
                        .buttonStyle(ArgoPrimaryButtonStyle())
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(ArgoPalette.paper)
            }
        }
    }

    private func filterChip(_ status: WorkStatus?, _ title: String) -> some View {
        let active = statusFilter == status
        return Button {
            statusFilter = status
        } label: {
            Text(title)
                .font(.system(size: 11.5, weight: active ? .semibold : .medium))
                .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .background(active ? ArgoPalette.accentBg : Color.clear)
                .clipShape(RoundedRectangle(cornerRadius: 7))
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func workLifecycleButtons(_ work: WorkItem) -> some View {
        if work.ownerId == store.currentUserId {
            if work.status == .active && work.allTasksApproved {
                Button(lang.t("完成事项", "Complete work item")) {
                    runAction { try store.completeWork(workId: work.id) }
                }
                .buttonStyle(ArgoPrimaryButtonStyle())
            } else if work.status == .completed {
                Button(lang.t("归档", "Archive")) {
                    runAction { try store.archiveWork(workId: work.id) }
                }
                .buttonStyle(ArgoSecondaryButtonStyle())
            } else if work.status == .archived {
                Button(lang.t("取消归档", "Unarchive")) {
                    runAction { try store.unarchiveWork(workId: work.id) }
                }
                .buttonStyle(ArgoSecondaryButtonStyle())
            }
        }
    }

    private func taskInspector(work: WorkItem, task: WorkTask) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text("\(task.id) · \(task.title)")
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(ArgoPalette.ink)
                    Spacer()
                    ArgoStatusBadge(text: task.stage.label(lang), color: stageColor(task.stage), systemImage: stageIcon(task.stage))
                }

                // Clean metadata card
                VStack(alignment: .leading, spacing: 7) {
                    metaRow(lang.t("经办人", "Assignee"), store.personName(task.assigneeId))
                    metaRow(lang.t("验收人", "Reviewer"), store.personName(task.reviewerId))
                    metaRow(lang.t("执行会话", "Session"), task.sessionId)
                    metaRow(lang.t("交付语言", "Language"), task.outputLanguage.displayName)
                    if let prereqId = task.prerequisiteTaskId,
                       let prereq = work.tasks.first(where: { $0.id == prereqId }) {
                        let ok = prereq.stage == .approved && !prereq.needsRecheck
                        HStack {
                            Text(lang.t("前置依据", "Prerequisite"))
                                .font(.system(size: 12))
                                .foregroundStyle(ArgoPalette.muted)
                            Spacer()
                            ArgoStatusBadge(
                                text: "\(prereq.id) \(ok ? lang.t("已签收", "Approved") : lang.t("待复核", "Pending"))",
                                color: ok ? ArgoPalette.good : ArgoPalette.warn,
                                systemImage: ok ? "checkmark.seal.fill" : "exclamationmark.circle.fill"
                            )
                        }
                    }

                    // Source chat back-link (Workbench -> WorkItem provenance)
                    if let sourceTicketId = work.source?.ticketId {
                        HStack {
                            Text(lang.t("来源对话", "Source chat"))
                                .font(.system(size: 12))
                                .foregroundStyle(ArgoPalette.muted)
                            Spacer()
                            Button {
                                store.selectedTicketId = sourceTicketId
                                store.selectedDestination = .today
                            } label: {
                                HStack(spacing: 4) {
                                    Text(lang.t("返回原对话 (\(sourceTicketId))", "Open source chat (\(sourceTicketId))"))
                                    Image(systemName: "arrow.up.right")
                                }
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(ArgoPalette.accent)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(14)
                .background(ArgoPalette.paper)
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 12))

                // Referenced materials & artifacts (with version pinning and permission/missing feedback)
                if !task.fileIds.isEmpty || !task.sourceArtifacts.isEmpty {
                    let resolvedDocs = store.resolveSourceDocs(
                        fileIds: task.fileIds,
                        pinnedVersions: task.sourceDocVersions.isEmpty ? (task.latestVersion?.sourceVersions ?? [:]) : task.sourceDocVersions
                    )
                    VStack(alignment: .leading, spacing: 8) {
                        Text(lang.t("引用材料与产物", "Referenced sources & artifacts"))
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.secondary)

                        ForEach(Array(resolvedDocs.enumerated()), id: \.offset) { _, status in
                            switch status {
                            case .available(let doc, let pinned):
                                HStack(spacing: 6) {
                                    Image(systemName: doc.kind.symbolName)
                                        .font(.system(size: 11))
                                        .foregroundStyle(ArgoPalette.accent)
                                    Text("\(doc.name) v\(pinned ?? doc.version)")
                                        .font(.system(size: 12, weight: .medium))
                                        .foregroundStyle(ArgoPalette.ink)
                                    if let pinned, pinned != doc.version {
                                        ArgoTagPill(text: lang.t("当前最新 v\(doc.version)", "Latest v\(doc.version)"))
                                    }
                                    Spacer()
                                }
                            case .unauthorized:
                                HStack(spacing: 6) {
                                    Image(systemName: "lock.fill")
                                        .font(.system(size: 11))
                                        .foregroundStyle(ArgoPalette.warn)
                                    Text(lang.t("1 份引用资料无权限查看（已隐藏标题与正文）", "1 referenced doc restricted (hidden)"))
                                        .font(.system(size: 12))
                                        .foregroundStyle(ArgoPalette.warn)
                                }
                            case .missing(let missingId):
                                HStack(spacing: 6) {
                                    Image(systemName: "exclamationmark.triangle.fill")
                                        .font(.system(size: 11))
                                        .foregroundStyle(ArgoPalette.bad)
                                    Text(lang.t("引用资料已失效或被移除（\(missingId)）", "Referenced doc unavailable (\(missingId))"))
                                        .font(.system(size: 12))
                                        .foregroundStyle(ArgoPalette.bad)
                                }
                            }
                        }

                        ForEach(task.sourceArtifacts) { art in
                            HStack(spacing: 6) {
                                Image(systemName: "doc.badge.gearshape")
                                    .font(.system(size: 11))
                                    .foregroundStyle(ArgoPalette.secondary)
                                Text(art.path)
                                    .font(.system(size: 12, design: .monospaced))
                                    .foregroundStyle(ArgoPalette.ink)
                                Spacer()
                                Text(lang.t("产物引用", "Artifact ref"))
                                    .font(.system(size: 10.5))
                                    .foregroundStyle(ArgoPalette.muted)
                            }
                        }
                    }
                    .padding(12)
                    .background(ArgoPalette.paper)
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                }

                // Deliverable article card (matching Argo-执行结果.png right card)
                if let latest = task.latestVersion {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text(lang.t("交付稿 v\(latest.version)", "Deliverable v\(latest.version)"))
                                .font(.system(size: 13.5, weight: .semibold))
                                .foregroundStyle(ArgoPalette.ink)
                            ArgoTagPill(text: latest.traceId)
                            ArgoStatusBadge(
                                text: latest.origin.label(lang),
                                color: latest.origin == .localDraftTemplate ? ArgoPalette.warn : ArgoPalette.good,
                                systemImage: latest.origin == .localDraftTemplate ? "doc.plaintext" : "checkmark.seal"
                            )
                            Spacer()
                            if task.versions.count > 1 {
                                Toggle(lang.t("对比上一版", "Compare"), isOn: $compareVersions)
                                    .toggleStyle(.checkbox)
                                    .font(.system(size: 12))
                            }
                        }

                        if compareVersions, task.versions.count > 1 {
                            let prev = task.versions[task.versions.count - 2]
                            VStack(alignment: .leading, spacing: 6) {
                                Text(lang.t("上一稿 v\(prev.version)", "Previous v\(prev.version)"))
                                    .font(.system(size: 11.5, weight: .semibold))
                                    .foregroundStyle(ArgoPalette.muted)
                                Text(prev.text)
                                    .font(.system(size: 12.5))
                                    .foregroundStyle(ArgoPalette.secondary)
                                    .lineSpacing(4)
                                    .textSelection(.enabled)
                                    .padding(12)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(ArgoPalette.soft)
                                    .clipShape(RoundedRectangle(cornerRadius: 10))
                            }
                        }

                        Text(latest.text)
                            .font(.system(size: 13.5))
                            .foregroundStyle(ArgoPalette.ink)
                            .lineSpacing(5)
                            .textSelection(.enabled)
                            .padding(16)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(ArgoPalette.paper)
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                            .shadow(color: ArgoPalette.cardShadow, radius: 10, y: 3)

                        if let note = latest.reviewNote {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 5) {
                                    Image(systemName: "exclamationmark.bubble.fill")
                                    Text(lang.t("验收人修改意见", "Reviewer feedback"))
                                }
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(ArgoPalette.warn)
                                if let excerpt = latest.reviewExcerpt {
                                    Text("「\(excerpt)」")
                                        .font(.system(size: 12))
                                        .italic()
                                        .foregroundStyle(ArgoPalette.secondary)
                                }
                                Text(note)
                                    .font(.system(size: 13))
                                    .foregroundStyle(ArgoPalette.ink)
                            }
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(ArgoPalette.warnBg)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                        }
                    }
                }

                // Role-based Action Area
                actionPanel(work: work, task: task)

                // Activity history
                VStack(alignment: .leading, spacing: 6) {
                    Text(lang.t("任务动态", "Activity"))
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(ArgoPalette.secondary)
                    ForEach(task.history.reversed()) { act in
                        HStack(alignment: .top, spacing: 6) {
                            Text(act.timestamp, style: .time)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(ArgoPalette.muted)
                            Text("\(store.personName(act.actorId)) · \(act.type)" + (act.version.map { " v\($0)" } ?? "") + (act.note.map { " — \($0)" } ?? ""))
                                .font(.system(size: 12))
                                .foregroundStyle(ArgoPalette.secondary)
                        }
                    }
                }
                .padding(.top, 4)
            }
            .padding(18)
        }
        .background(ArgoPalette.surface)
        .sheet(isPresented: $showRequestChangesSheet) {
            requestChangesSheet(work: work, task: task)
        }
        .sheet(isPresented: $showApproveConfirm) {
            approveConfirmSheet(work: work, task: task)
        }
        .sheet(isPresented: $showReopenSheet) {
            reopenSheet(work: work, task: task)
        }
    }

    private func metaRow(_ label: String, _ value: String) -> some View {
        HStack {
            Text(label)
                .font(.system(size: 12))
                .foregroundStyle(ArgoPalette.muted)
            Spacer()
            Text(value)
                .font(.system(size: 12.5, weight: .medium))
                .foregroundStyle(ArgoPalette.ink)
        }
    }

    @ViewBuilder
    private func actionPanel(work: WorkItem, task: WorkTask) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if task.assigneeId == store.currentUserId && task.stage == .waitingStart {
                Button(lang.t("确认开始并起草 v1", "Accept & draft v1")) {
                    runAction { try store.acceptAssignment(workId: work.id, taskId: task.id) }
                }
                .buttonStyle(ArgoPrimaryButtonStyle(fullWidth: true))
            }

            if task.stage == .running {
                let draftKey = "\(work.id):\(task.id)"
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        ProgressView().controlSize(.small)
                        Text(lang.t("真实 DSH 正在执行（会话 \(task.sessionId)）…", "DSH running (\(task.sessionId))…"))
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.accent)
                        Spacer()
                        if store.activeRunIds[task.sessionId] != nil {
                            Button(lang.t("停止", "Stop")) {
                                Task { await store.cancelActiveRun(argoSessionId: task.sessionId) }
                            }
                            .buttonStyle(ArgoSecondaryButtonStyle())
                        }
                    }
                    if let tool = store.liveToolStatus[task.sessionId] {
                        Text(tool)
                            .font(.system(size: 11.5))
                            .foregroundStyle(ArgoPalette.secondary)
                    }
                    if let preview = store.liveTaskDrafts[draftKey], !preview.isEmpty {
                        Text(preview)
                            .font(.system(size: 12.5))
                            .foregroundStyle(ArgoPalette.ink)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(10)
                            .background(ArgoPalette.paper)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                }
                .padding(14)
                .background(ArgoPalette.accentBg)
                .clipShape(RoundedRectangle(cornerRadius: 12))
            }

            if task.assigneeId == store.currentUserId && (task.stage == .needsRevision || task.stage == .failed) {
                VStack(alignment: .leading, spacing: 8) {
                    if task.stage == .failed, let err = task.lastError, !err.isEmpty {
                        HStack(spacing: 6) {
                            Image(systemName: "exclamationmark.octagon.fill")
                            Text(err)
                        }
                        .font(.system(size: 12))
                        .foregroundStyle(ArgoPalette.bad)
                        .padding(8)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(ArgoPalette.badBg)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                    HStack {
                        Text(task.stage == .failed
                             ? lang.t("上次执行失败，可补充说明后重试（会话 \(task.sessionId)）", "Last run failed; retry revision (\(task.sessionId))")
                             : lang.t("确认修改（沿用原会话 \(task.sessionId) 生成下一版）", "Confirm revision (continues \(task.sessionId))"))
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(ArgoPalette.accent)
                        if let binding = store.dshBindings[task.sessionId] {
                            Text("\(binding.dshFingerprint) · \(binding.resumeLabel(lang))")
                                .font(.system(size: 11))
                                .foregroundStyle(ArgoPalette.muted)
                        }
                    }
                    TextField(lang.t("补充要求（可选）…", "Additional instruction (optional)…"), text: $extraRevisionNote)
                        .textFieldStyle(.plain)
                        .padding(9)
                        .background(ArgoPalette.paper)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ArgoPalette.border, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    Button(lang.t("确认修改并生成新版", "Submit revision")) {
                        let note = extraRevisionNote
                        extraRevisionNote = ""
                        Task {
                            do {
                                _ = try await store.confirmRevisionLive(workId: work.id, taskId: task.id, extraInstruction: note)
                                alertMessage = nil
                            } catch {
                                alertMessage = error.localizedDescription
                            }
                        }
                    }
                    .buttonStyle(ArgoPrimaryButtonStyle(fullWidth: true))
                }
                .padding(14)
                .background(ArgoPalette.accentBg)
                .clipShape(RoundedRectangle(cornerRadius: 12))
            }

            if task.reviewerId == store.currentUserId && (task.stage == .pendingReview || (task.stage == .approved && task.needsRecheck)),
               let latest = task.latestVersion {
                HStack(spacing: 10) {
                    Button(lang.t("要求修改", "Request changes")) {
                        changeExcerpt = ""
                        changeNote = ""
                        showRequestChangesSheet = true
                    }
                    .buttonStyle(ArgoSecondaryButtonStyle())

                    Button(lang.t("验收通过 v\(latest.version)", "Approve v\(latest.version)")) {
                        showApproveConfirm = true
                    }
                    .buttonStyle(ArgoPrimaryButtonStyle(fullWidth: true))
                }
            }

            if work.ownerId == store.currentUserId && task.stage == .approved && work.status != .archived {
                Button(lang.t("重新打开此任务…", "Reopen task…")) {
                    reopenReason = ""
                    showReopenSheet = true
                }
                .buttonStyle(ArgoSecondaryButtonStyle())
            }
        }
    }

    private func requestChangesSheet(work: WorkItem, task: WorkTask) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(lang.t("要求修改 \(task.id) v\(task.latestVersion?.version ?? 1)", "Request changes on \(task.id) v\(task.latestVersion?.version ?? 1)"))
                .font(.system(size: 16, weight: .bold))
            TextField(lang.t("引用原文片段（可选）", "Quoted excerpt (optional)"), text: $changeExcerpt)
                .textFieldStyle(.roundedBorder)
            TextField(lang.t("修改意见（必填）", "Required feedback"), text: $changeNote, axis: .vertical)
                .lineLimit(3...5)
                .textFieldStyle(.roundedBorder)
            HStack {
                Button(lang.t("取消", "Cancel")) { showRequestChangesSheet = false }
                    .buttonStyle(ArgoSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                Spacer()
                Button(lang.t("确认退回修改", "Send change request")) {
                    guard let v = task.latestVersion?.version else { return }
                    runAction {
                        try store.requestChanges(workId: work.id, taskId: task.id, version: v, excerpt: changeExcerpt, note: changeNote)
                        showRequestChangesSheet = false
                    }
                }
                .buttonStyle(ArgoPrimaryButtonStyle())
                .disabled(changeNote.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20)
        .background(ArgoPalette.paper)
        .frame(width: 440)
    }

    private func approveConfirmSheet(work: WorkItem, task: WorkTask) -> some View {
        let v = task.latestVersion?.version ?? 1
        return VStack(alignment: .leading, spacing: 12) {
            Text(lang.t("确认验收通过", "Confirm approval"))
                .font(.system(size: 16, weight: .bold))
            Text(lang.t(
                "即将签收 \(work.id) · \(task.id) \(task.title) v\(v)。内部验收通过不会自动把稿件发送给外部客户。",
                "You are approving \(work.id) · \(task.id) \(task.title) v\(v). Internal approval never sends deliverables externally."
            ))
            .font(.system(size: 13))
            .foregroundStyle(ArgoPalette.secondary)
            HStack {
                Button(lang.t("取消", "Cancel")) { showApproveConfirm = false }
                    .buttonStyle(ArgoSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                Spacer()
                Button(lang.t("确认验收 \(task.id) v\(v)", "Approve \(task.id) v\(v)")) {
                    runAction {
                        try store.approveDeliverable(workId: work.id, taskId: task.id, version: v)
                        showApproveConfirm = false
                    }
                }
                .buttonStyle(ArgoPrimaryButtonStyle())
            }
        }
        .padding(20)
        .background(ArgoPalette.paper)
        .frame(width: 440)
    }

    private func reopenSheet(work: WorkItem, task: WorkTask) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(lang.t("重新打开 \(task.id)", "Reopen \(task.id)"))
                .font(.system(size: 16, weight: .bold))
            Text(lang.t("重开前置任务会使依赖它的下游任务标记为「待复核」，同时保留已有版本。", "Reopening a prerequisite marks dependent tasks as needing recheck while keeping existing versions."))
                .font(.system(size: 12.5))
                .foregroundStyle(ArgoPalette.secondary)
            TextField(lang.t("请填写重开原因（必填）", "Reason for reopening (required)"), text: $reopenReason)
                .textFieldStyle(.roundedBorder)
            HStack {
                Button(lang.t("取消", "Cancel")) { showReopenSheet = false }
                    .buttonStyle(ArgoSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                Spacer()
                Button(lang.t("确认重开", "Confirm reopen")) {
                    runAction {
                        try store.reopenTask(workId: work.id, taskId: task.id, reason: reopenReason)
                        showReopenSheet = false
                    }
                }
                .buttonStyle(ArgoPrimaryButtonStyle())
                .disabled(reopenReason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20)
        .background(ArgoPalette.paper)
        .frame(width: 420)
    }

    private func runAction(_ block: () throws -> Void) {
        alertMessage = nil
        do {
            try block()
        } catch WorkflowError.prerequisiteNotApproved(let pid) {
            alertMessage = lang.t("前置任务 \(pid) 尚未签收或待复核，无法通过。", "Prerequisite \(pid) must be approved before approving this task.")
        } catch WorkflowError.selfReviewNotAllowed {
            alertMessage = lang.t("不能由经办人自行验收。", "Self-review is not allowed.")
        } catch WorkflowError.staleVersion(let expected, let actual) {
            alertMessage = lang.t("版本已更新（当前 v\(expected)，界面为 v\(actual)），请刷新后核对。", "Stale version (latest is v\(expected), saw v\(actual)).")
        } catch {
            alertMessage = lang.t("操作未能完成：\(error.localizedDescription)", "Action failed: \(error.localizedDescription)")
        }
    }

    private func stageColor(_ stage: TaskStage) -> Color {
        switch stage {
        case .approved: return ArgoPalette.good
        case .needsRevision, .pendingReview, .awaitingClarification: return ArgoPalette.warn
        case .failed: return ArgoPalette.bad
        case .running, .waitingStart: return ArgoPalette.accent
        case .stopped, .canceled: return ArgoPalette.muted
        }
    }

    private func stageIcon(_ stage: TaskStage) -> String {
        switch stage {
        case .approved: return "checkmark.circle.fill"
        case .needsRevision: return "circle.dotted"
        case .awaitingClarification: return "questionmark.circle"
        case .failed: return "exclamationmark.octagon.fill"
        case .pendingReview: return "eye.circle"
        case .running, .waitingStart: return "clock"
        case .stopped, .canceled: return "xmark.circle"
        }
    }
}

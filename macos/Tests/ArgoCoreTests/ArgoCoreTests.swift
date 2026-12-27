import Foundation
import ArgoCore

private func assertEqual<T: Equatable>(_ lhs: T, _ rhs: T, _ message: String, line: Int = #line) throws {
    guard lhs == rhs else {
        throw TestFailure("Line \(line): \(message) (got \(lhs), expected \(rhs))")
    }
}

private func assertTrue(_ cond: Bool, _ message: String, line: Int = #line) throws {
    guard cond else {
        throw TestFailure("Line \(line): \(message)")
    }
}

private func assertThrows<E: Error & Equatable>(_ expected: E, _ message: String, line: Int = #line, _ block: () throws -> Void) throws {
    do {
        try block()
        throw TestFailure("Line \(line): \(message) (did not throw)")
    } catch let err as E {
        guard err == expected else {
            throw TestFailure("Line \(line): \(message) (threw \(err), expected \(expected))")
        }
    }
}

private struct TestFailure: Error, CustomStringConvertible {
    let description: String
    init(_ description: String) { self.description = description }
}

@main
struct ArgoCoreTestRunner {
    @MainActor
    static func main() {
        let cases: [(String, @MainActor () throws -> Void)] = [
            ("Default ArgoStore starts clean with local owner only and zero fabricated demo data", testDefaultCleanStore),
            ("M-07 end-to-end: Lin revises T-2 v1 -> v2, Zhou approves, Lin completes/archives/unarchives", testM07EndToEnd),
            ("Reopening prerequisite T-1 marks T-2 as needsRecheck and gates approval", testReopenPrerequisite),
            ("Creating work item blocks self-review and isolates spaces", testCreateWorkAndSpaceIsolation),
            ("Personal Q&A cites authorized docs and never creates work items", testPersonalQA),
            ("RuntimeBundleResolver verifies SHA-256, activates upgrades, rolls back, and isolates caller tags", testRuntimeBundleResolverAndCallerTag),
            ("Humanized step labels hide raw bash/read by default and preserve opt-in technical details", testHumanizedStepsAndLegacyFallback),
            ("Workbench to WorkItem preserves request, versioned docs, artifacts, and source back-link", testWorkbenchToWorkItemProvenance),
            ("Unauthorized or deleted source docs produce explicit feedback without leaking content", testSourceDocPermissionsAndMissing),
            ("Dual-ticket clarification isolation syncs inbox and source chat without affecting sibling ticket", testDualTicketClarificationAndInboxSync)
        ]

        var passed = 0
        for (name, fn) in cases {
            do {
                try fn()
                print("✔ \(name)")
                passed += 1
            } catch {
                fputs("✘ \(name)\n  \(error)\n", stderr)
                exit(1)
            }
        }
        print("\nPassed \(passed)/\(cases.count) ArgoCore invariant checks.")
    }

    @MainActor
    static func testDefaultCleanStore() throws {
        let store = ArgoStore()
        try assertEqual(store.currentUserId, "owner", "default user should be owner")
        try assertEqual(store.activeSpaceId, "local", "default space should be local")
        try assertEqual(store.activeOrgId, "local", "default org should be local")
        try assertTrue(store.works.isEmpty, "default works should be empty")
        try assertTrue(store.docs.isEmpty, "default docs should be empty")
        try assertTrue(store.messages.isEmpty, "default messages should be empty")
        try assertTrue(store.platforms.isEmpty, "default platforms should be empty")
        try assertTrue(store.runs.isEmpty, "default runs should be empty")
        try assertTrue(store.automations.isEmpty, "default automations should be empty")
    }

    @MainActor
    static func testM07EndToEnd() throws {
        let store = TestSeedData.makeSeededStore()
        try assertEqual(store.currentUserId, "lin", "initial user should be lin")
        try assertTrue(store.pendingInboxItems.contains { $0.workId == "M-07" && $0.taskId == "T-2" }, "T-2 revision should be pending for lin")

        // Reading assistant chat clears unread badge ONLY, not pending inbox
        store.markRoomRead("bot:lin")
        try assertEqual(store.unreadCount(for: "bot:lin"), 0, "unread count cleared")
        try assertTrue(store.pendingInboxItems.contains { $0.workId == "M-07" && $0.taskId == "T-2" }, "pending inbox unaffected by read")

        // Lin confirms revision -> v2 in same session S-02
        let v2 = try store.confirmRevision(workId: "M-07", taskId: "T-2", extraInstruction: "注明每周同步进展")
        try assertEqual(v2.version, 2, "v2 generated")
        try assertEqual(v2.sessionId, "S-02", "S-02 preserved")
        try assertTrue(v2.text.contains("6 月 12 日"), "includes original date")
        try assertTrue(v2.text.contains("书面确认"), "includes written confirmation clause")

        // Lin cannot self-approve T-2 v2
        try assertThrows(WorkflowError.unauthorizedAction, "assignee cannot approve") {
            try store.approveDeliverable(workId: "M-07", taskId: "T-2", version: 2)
        }

        // Zhou: stale v1 rejected
        store.switchUser(to: "zhou")
        try assertTrue(store.pendingInboxItems.contains { $0.workId == "M-07" && $0.taskId == "T-2" && $0.version == 2 }, "Zhou sees T-2 v2 pending")
        try assertThrows(WorkflowError.staleVersion(expected: 2, actual: 1), "stale version rejected") {
            try store.approveDeliverable(workId: "M-07", taskId: "T-2", version: 1)
        }

        // Zhou approves v2
        try store.approveDeliverable(workId: "M-07", taskId: "T-2", version: 2)
        try assertTrue(!store.pendingInboxItems.contains { $0.workId == "M-07" && $0.taskId == "T-2" }, "Zhou inbox cleared")

        // Lin completes, archives, unarchives
        store.switchUser(to: "lin")
        try store.completeWork(workId: "M-07")
        try assertEqual(store.works.first(where: { $0.id == "M-07" })?.status, .completed, "work completed")

        try store.archiveWork(workId: "M-07")
        try assertEqual(store.works.first(where: { $0.id == "M-07" })?.status, .archived, "work archived")

        try store.unarchiveWork(workId: "M-07")
        let restored = store.works.first(where: { $0.id == "M-07" })
        try assertEqual(restored?.status, .completed, "unarchive restores completed status")
        try assertEqual(restored?.allTasksApproved, true, "approvals preserved on unarchive")
    }

    @MainActor
    static func testReopenPrerequisite() throws {
        let store = TestSeedData.makeSeededStore()
        _ = try store.confirmRevision(workId: "M-07", taskId: "T-2")
        store.switchUser(to: "zhou")
        try store.approveDeliverable(workId: "M-07", taskId: "T-2", version: 2)

        store.switchUser(to: "lin")
        try store.reopenTask(workId: "M-07", taskId: "T-1", reason: "补充第 4.4 条违约金说明")

        let work = store.works.first(where: { $0.id == "M-07" })!
        let t1 = work.tasks.first(where: { $0.id == "T-1" })!
        let t2 = work.tasks.first(where: { $0.id == "T-2" })!
        try assertEqual(t1.stage, .needsRevision, "T-1 reopened")
        try assertEqual(t2.needsRecheck, true, "T-2 marked needsRecheck")
        try assertEqual(t2.latestVersion?.version, 2, "T-2 keeps v2")

        store.switchUser(to: "zhou")
        try assertThrows(WorkflowError.prerequisiteNotApproved(taskId: "T-1"), "blocks T-2 approval while T-1 unapproved") {
            try store.approveDeliverable(workId: "M-07", taskId: "T-2", version: 2)
        }
    }

    @MainActor
    static func testCreateWorkAndSpaceIsolation() throws {
        let store = TestSeedData.makeSeededStore()
        try assertThrows(WorkflowError.selfReviewNotAllowed, "blocks self review") {
            _ = try store.createWorkItem(
                title: "自审测试",
                goal: "测试禁止自审",
                tasks: [DraftTaskInput(title: "T1", assigneeId: "lin", reviewerId: "lin")]
            )
        }

        let created = try store.createWorkItem(
            title: "季度评审准备",
            goal: "整理数据并校对摘要",
            tasks: [
                DraftTaskInput(title: "数据汇总", assigneeId: "lin", reviewerId: "zhou", fileIds: ["doc-schedule"]),
                DraftTaskInput(title: "设计校对", assigneeId: "su", reviewerId: "lin")
            ]
        )
        try assertEqual(created.tasks.count, 2, "2 tasks created")
        try assertEqual(created.tasks[0].stage, .pendingReview, "self-assigned starts immediately")
        try assertEqual(created.tasks[1].stage, .waitingStart, "colleague task awaits acceptance")

        store.quickAskDraft = "青屿机密草稿"
        store.switchSpace(to: "yunqi-empty")
        try assertTrue(store.quickAskDraft.isEmpty, "draft cleared across space switch")
        try assertTrue(store.spaceWorks.isEmpty, "blank space has no works")
    }

    @MainActor
    static func testPersonalQA() throws {
        let store = TestSeedData.makeSeededStore()
        let before = store.works.count
        let session = store.askAssistant(question: "原交付日是哪天？", fileIds: ["doc-schedule"])
        try assertEqual(store.works.count, before, "personal QA never creates work items")
        try assertTrue(session.turns.last?.answer.contains("排期表.xlsx v5") == true, "cites authorized doc version")
    }

    @MainActor
    static func testHumanizedStepsAndLegacyFallback() throws {
        // 1. New server-humanized event
        let fresh = ToolStepCard(
            id: "s1",
            name: "bash",
            status: "completed",
            userLabelZh: "已完成运行脚本整理数据与产物",
            userLabelEn: "Completed: Processing data",
            technicalDetail: "bash\n{\"command\":\"python3 analyze.py\"}"
        )
        try assertTrue(!fresh.displayLabel(.zh).lowercased().contains("bash"), "fresh label must not expose bash")
        try assertTrue(fresh.resolvedTechnicalDetail.contains("python3 analyze.py"), "technical detail must preserve command")

        // 2. Legacy historical event without userLabelZh/userLabelEn
        let legacy = ToolStepCard(
            id: "s2",
            name: "bash",
            status: "completed",
            inputPreview: "{\"command\":\"ls -la\"}"
        )
        try assertTrue(!legacy.displayLabel(.zh).lowercased().contains("bash"), "legacy fallback must hide raw bash")
        try assertTrue(!legacy.displayLabel(.en).lowercased().contains("bash"), "legacy EN fallback must hide raw bash")
        try assertTrue(legacy.resolvedTechnicalDetail.contains("ls -la"), "legacy technical detail preserved")

        let legacyDenied = ToolStepCard(
            id: "s3",
            name: "read",
            status: "denied",
            errorMessage: "Access outside workspace denied"
        )
        try assertTrue(legacyDenied.displayLabel(.zh).contains("未成功"), "denied step must honestly show failure")
    }

    @MainActor
    static func testWorkbenchToWorkItemProvenance() throws {
        let store = TestSeedData.makeSeededStore()
        let ticket = try makeMockTicket(
            id: "TK-WB01",
            title: "延期说明与风险看板",
            prompt: "核对排期表与合同，生成延期说明和风险看板",
            stage: "awaiting_review",
            responseText: "原定交付日为 6 月 12 日，拟调整至 6 月 19 日，须双方书面确认后生效。",
            artifacts: [
                WorkspaceArtifact(path: "output/notice.md", name: "notice.md", sizeBytes: 1024, ext: ".md", isOutput: true, updatedAt: "2026-12-26T00:00:00Z"),
                WorkspaceArtifact(path: "output/board.html", name: "board.html", sizeBytes: 2048, ext: ".html", isOutput: true, updatedAt: "2026-12-26T00:00:00Z")
            ]
        )
        store.superagentTickets.append(ticket)
        store.recordTicketDocs(ticketId: ticket.id, docIds: ["doc-schedule", "doc-contract"])

        let prefill = store.makeWorkDraftPrefill(from: ticket)
        try assertEqual(prefill.title, "延期说明与风险看板", "prefill preserves ticket title")
        try assertEqual(prefill.goal, ticket.prompt, "prefill preserves original request")
        try assertEqual(prefill.fileIds, ["doc-schedule", "doc-contract"], "prefill carries attached doc IDs")
        try assertEqual(prefill.source?.ticketId, "TK-WB01", "prefill carries source ticket back-link")
        try assertEqual(prefill.source?.artifacts.count, 2, "prefill carries artifact references")

        let work = try store.createWorkItem(
            title: prefill.title,
            goal: prefill.goal,
            tasks: [DraftTaskInput(title: prefill.title, assigneeId: "lin", reviewerId: "zhou", fileIds: prefill.fileIds)],
            source: prefill.source,
            sourceResponseText: prefill.sourceResponseText
        )
        let t1 = work.tasks[0]
        try assertEqual(work.source?.ticketId, "TK-WB01", "work item links back to source chat")
        try assertEqual(t1.fileIds, ["doc-schedule", "doc-contract"], "task preserves doc IDs")
        try assertEqual(t1.sourceDocVersions["doc-schedule"], 5, "pinned schedule v5")
        try assertEqual(t1.sourceDocVersions["doc-contract"], 2, "pinned contract v2")
        try assertEqual(t1.sourceArtifacts.map(\.path), ["output/notice.md", "output/board.html"], "task preserves artifact refs")
        try assertEqual(t1.latestVersion?.origin, .workbenchHandoff, "workbench handoff origin preserved")
        try assertEqual(t1.latestVersion?.text, ticket.responseText, "real workbench text not overwritten by template")

        // Manual work item without workbench handoff must be explicitly tagged as localDraftTemplate
        let manual = try store.createWorkItem(
            title: "纯手工草稿",
            goal: "验证本地模板草稿不会冒充真实执行",
            tasks: [DraftTaskInput(title: "草稿", assigneeId: "lin", reviewerId: "zhou", fileIds: ["doc-schedule"])]
        )
        try assertEqual(manual.tasks[0].latestVersion?.origin, .localDraftTemplate, "manual draft explicitly tagged")
    }

    @MainActor
    static func testSourceDocPermissionsAndMissing() throws {
        let store = TestSeedData.makeSeededStore()
        if let idx = store.docs.firstIndex(where: { $0.id == "doc-contract" }) {
            store.docs[idx].restrictedTo.append("chen")
        }
        store.switchUser(to: "chen")

        let resolved = store.resolveSourceDocs(
            fileIds: ["doc-schedule", "doc-contract", "doc-removed"],
            pinnedVersions: ["doc-schedule": 5, "doc-contract": 2]
        )
        try assertEqual(resolved.count, 3, "resolves all 3 refs")
        if case .available(let doc, let pinned) = resolved[0] {
            try assertEqual(doc.id, "doc-schedule", "schedule readable")
            try assertEqual(pinned, 5, "schedule pinned version preserved")
        } else {
            throw TestFailure("Expected doc-schedule to be available")
        }
        try assertEqual(resolved[1], .unauthorized(docId: "doc-contract"), "restricted doc must report unauthorized")
        try assertEqual(resolved[2], .missing(docId: "doc-removed"), "deleted doc must report missing")
    }

    @MainActor
    static func testDualTicketClarificationAndInboxSync() throws {
        let store = TestSeedData.makeSeededStore()
        let ticketA = try makeMockTicket(
            id: "TK-A",
            title: "A 事项：待澄清汇报对象",
            prompt: "整理本季度项目汇报",
            stage: "awaiting_answer",
            responseText: "请问本次汇报主要面向管理层还是研发团队？",
            attentionQuestion: "面向管理层还是研发团队？"
        )
        let ticketB = try makeMockTicket(
            id: "TK-B",
            title: "B 事项：独立交付看板",
            prompt: "生成联调状态看板",
            stage: "awaiting_review",
            responseText: "已完成联调状态看板输出。"
        )
        store.superagentTickets = [ticketA, ticketB]

        let inboxBefore = store.pendingInboxItems.filter { $0.sourceKind == .superagentTicket }
        try assertEqual(inboxBefore.count, 2, "both attention tickets appear in unified inbox")
        try assertTrue(inboxBefore.contains { $0.ticketId == "TK-A" && $0.stage == .awaitingClarification }, "TK-A awaiting clarification in inbox")
        try assertTrue(inboxBefore.contains { $0.ticketId == "TK-B" && $0.stage == .pendingReview }, "TK-B awaiting review in inbox")

        // Reading assistant room must NOT clear pending inbox items
        store.markRoomRead("bot:lin")
        try assertEqual(store.pendingInboxItems.filter { $0.sourceKind == .superagentTicket }.count, 2, "reading chat does not clear pending tickets")

        // Answer Ticket A -> only A clears awaiting_answer and moves to working; B stays untouched
        store.applyTicketAnswerLocally(ticketId: "TK-A", answer: "管理层")
        let updatedA = store.superagentTickets.first(where: { $0.id == "TK-A" })!
        let updatedB = store.superagentTickets.first(where: { $0.id == "TK-B" })!
        try assertEqual(updatedA.stage, "working", "TK-A resumes working after answer")
        try assertEqual(updatedA.attentionQuestion, nil, "TK-A clarification question cleared")
        try assertEqual(updatedA.messages.last?.text, "管理层", "TK-A records user answer in original chat")
        try assertEqual(updatedB.stage, "awaiting_review", "TK-B completely unaffected")

        let inboxAfter = store.pendingInboxItems.filter { $0.sourceKind == .superagentTicket }
        try assertEqual(inboxAfter.count, 1, "only TK-B remains in attention inbox")
        try assertEqual(inboxAfter[0].ticketId, "TK-B", "TK-B preserved in inbox")
    }

    private static func makeMockTicket(
        id: String,
        title: String,
        prompt: String,
        stage: String,
        responseText: String,
        artifacts: [WorkspaceArtifact] = [],
        attentionQuestion: String? = nil
    ) throws -> SuperAgentTicket {
        var dict: [String: Any] = [
            "id": id,
            "chatKind": "side",
            "spaceId": "qingyu",
            "argoSessionId": "worker-\(id)",
            "title": title,
            "prompt": prompt,
            "stage": stage,
            "mandate": [
                "policyVersion": 1,
                "acceptMode": "auto",
                "scope": "workspace-write",
                "sourceKind": "workbench",
                "actorId": "lin",
                "matchedRule": "test",
                "grantedAt": "2026-12-26T00:00:00Z"
            ],
            "evalDecisionId": "EV-TEST",
            "dshSessionId": "dsh-\(id)",
            "dshFingerprint": "fp-\(id)",
            "workspacePath": "/tmp/\(id)",
            "modelLabel": "deepseek-flash",
            "lastTraceId": "TR-\(id)",
            "planItems": [],
            "toolSteps": [],
            "thinkingText": "",
            "responseText": responseText,
            "messages": [
                ["id": "m1-\(id)", "role": "user", "actorId": "lin", "text": prompt, "timestamp": "2026-12-26T00:00:00Z"]
            ],
            "artifacts": artifacts.map { [
                "path": $0.path,
                "name": $0.name,
                "sizeBytes": $0.sizeBytes,
                "ext": $0.ext,
                "isOutput": $0.isOutput,
                "updatedAt": $0.updatedAt
            ] },
            "createdAt": "2026-12-26T00:00:00Z",
            "updatedAt": "2026-12-26T00:00:00Z"
        ]
        if let attentionQuestion {
            dict["attentionQuestion"] = attentionQuestion
        }
        let data = try JSONSerialization.data(withJSONObject: dict)
        return try JSONDecoder().decode(SuperAgentTicket.self, from: data)
    }

    @MainActor
    static func testRuntimeBundleResolverAndCallerTag() throws {
        let tmpRoot = FileManager.default.temporaryDirectory.appendingPathComponent("argo-macos-resolver-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: tmpRoot) }
        let bundledDir = tmpRoot.appendingPathComponent("bundled/runtime", isDirectory: true)
        let bundledDist = bundledDir.appendingPathComponent("dist", isDirectory: true)
        try FileManager.default.createDirectory(at: bundledDist, withIntermediateDirectories: true)
        try Data("console.log('bundled');".utf8).write(to: bundledDist.appendingPathComponent("launcher.js"))

        let resolver = RuntimeBundleResolver(
            runtimeRootURL: tmpRoot.appendingPathComponent("managed", isDirectory: true),
            bundledRuntimeDirectoryURL: bundledDir
        )
        let initial = try resolver.resolve()
        try assertEqual(initial.source, .bundled, "Initial resolve should use bundled runtime")

        let v2Data = Data("console.log('v2');".utf8)
        let v2Manifest = RuntimeBundleManifest(
            runtimeVersion: "0.3.0",
            dshVersion: "0.3.1",
            sha256: RuntimeBundleResolver.sha256Hex(of: v2Data)
        )
        let active = try resolver.stageAndActivate(entryData: v2Data, manifest: v2Manifest)
        try assertEqual(active.source, .active, "Activated runtime should report active source")
        try assertEqual(try resolver.resolve().runtimeVersion, "0.3.0", "Resolve should prefer active runtime")

        let rolled = try resolver.rollback()
        try assertEqual(rolled.source, .bundled, "Rollback without previous should return bundled")

        try assertTrue(RuntimeCallerTag(rawValue: "kernel").isKernel, "kernel caller recognized")
        try assertTrue(!RuntimeCallerTag(rawValue: "plugin:jira").isKernel, "plugin caller isolated from kernel")
    }
}

import Foundation
import ArgoIOSCore

func expect(_ condition: Bool, _ message: String) {
    if !condition {
        fputs("FAIL: \(message)\n", stderr)
        exit(1)
    }
}

func checkRemoteEndpoints() {
    func parsedDisplay(_ raw: String) -> String? {
        (try? ArgoNodeEndpoint.parse(raw).get())?.displayString
    }
    func isInsecureRemote(_ raw: String) -> Bool {
        if case .failure(.insecureRemoteHost) = ArgoNodeEndpoint.parse(raw) { return true }
        return false
    }
    expect(parsedDisplay("https://argo.example.com/") == "https://argo.example.com", "strips root slash")
    expect(parsedDisplay("https://argo.example.com/a%2Fb/v1///") == "https://argo.example.com/a%2Fb/v1", "keeps encoded path prefix")
    expect(parsedDisplay("http://localhost:8080/api/") == "http://localhost:8080/api", "allows http localhost")
    expect(parsedDisplay("http://[::1]:8080/api/") == "http://[::1]:8080/api", "allows http IPv6 loopback")
    expect(parsedDisplay("http://127.0.1.2:8080/api/") == "http://127.0.1.2:8080/api", "allows non-.1 127/8 loopback")
    expect(isInsecureRemote("http://127.example.invalid"), "rejects 127-prefixed hostname")
    expect(isInsecureRemote("http://127.0.0.1.example.invalid"), "rejects IPv4-prefixed hostname")
    expect(isInsecureRemote("http://127.0.0.01:8080"), "rejects non-canonical leading-zero IPv4")
    expect(isInsecureRemote("http://localhost.example.invalid"), "rejects localhost-prefixed hostname")
}

@MainActor
func runAll() async {
    checkRemoteEndpoints()
    let clean = ArgoMobileStore()
    expect(clean.docs.isEmpty && clean.platforms.isEmpty && clean.automations.isEmpty && clean.activeSpaceId == "local", "First run is empty")
    let store = TestSeedData.makeSeededStore()

    // 1. Honest isolation notice & initial empty state for Goals / Ideas
    expect(store.isolationNotice.contains("本地空间"), "Must honestly state local demo isolation")
    expect(store.scopedGoals.isEmpty, "Goals must start honestly empty")
    expect(store.scopedIdeas.isEmpty, "Ideas must start honestly empty")
    expect(store.currentPersonalMemory.isEmpty, "Personal memory must start empty")

    // 2. Goals full lifecycle without Work Item dependency + authorized doc filtering
    let goal = store.createGoal(
        title: "青屿 6 月里程碑交付",
        description: "直接关联运行与授权合同，不强制建事项",
        category: "项目交付",
        docIds: ["contract", "plan"],
        linkedRunIds: ["TK-IOS001"]
    )
    expect(goal != nil, "Should create scoped goal")
    let gid = goal!.id
    expect(goal!.linkedDocs.count == 2, "Lin can attach both contract and plan")
    expect(goal!.linkedRunIds == ["TK-IOS001"], "Goal links directly to Agent run")

    store.addSubGoal(goalId: gid, title: "核对客户书面延期确认")
    expect(store.scopedGoals[0].subGoals.count == 1, "Sub-goal added")
    let sgId = store.scopedGoals[0].subGoals[0].id
    store.toggleSubGoal(goalId: gid, subGoalId: sgId)
    expect(store.scopedGoals[0].subGoals[0].done == true, "Sub-goal toggled done")

    store.addGoalDiscussion(goalId: gid, text: "已对齐周四评审窗口")
    expect(store.scopedGoals[0].discussions.count == 1, "Discussion added")

    store.updateGoalStatus(goalId: gid, status: "paused")
    expect(store.scopedGoals[0].status == "paused", "Goal paused")
    store.updateGoalStatus(goalId: gid, status: "active")
    expect(store.scopedGoals[0].status == "active", "Goal reopened")

    // 3. Restricted doc hidden for Chen (who is restricted on `contract`)
    store.switchUser("chen")
    let docVis = store.visibleLinkedDocs(for: store.scopedGoals[0])
    expect(docVis.visible.count == 1 && docVis.hiddenCount == 1, "Restricted doc must be hidden for Chen")
    expect(store.authorizedDocs.count == 1, "Chen only sees authorized plan doc")

    // 4. Org/Space/Actor isolation + Separated Org Soul vs Personal Memory
    store.switchUser("lin")
    store.saveOrgSoul("# Yuanfan Qingyu Norm")
    store.savePersonalMemory("# Lin private secret note")
    store.switchUser("chen")
    expect(store.currentPersonalMemory.isEmpty, "Lin personal memory MUST NOT leak to Chen")
    store.savePersonalMemory("# Chen private note")

    store.switchOrganization("yunqi")
    expect(store.scopedGoals.isEmpty, "Yuanfan goals MUST NOT leak to Yunqi org")
    expect(store.currentPersonalMemory.isEmpty, "Personal memory isolates across orgs")
    expect(store.generateSourcedIdeasLocally().isEmpty, "Empty org/space with no docs/goals/runs must return honest empty ideas")

    // 5. Sourced Ideas + reviewable draft gate (0 side effects before confirmation) + feedback
    store.switchOrganization("yuanfan")
    store.switchUser("lin")
    let generated = store.generateSourcedIdeasLocally()
    expect(generated.count == 1, "Should generate sourced idea when authorized docs & goals exist")
    let idea = generated[0]
    expect(idea.kind == "idea", "Enterprise suggestions must only be kind=idea (no Feed)")
    expect(!idea.sources.isEmpty && !idea.rationale.isEmpty, "Idea must carry verified sources and rationale")
    expect(idea.suggestedPrompt == idea.actionPrompt && idea.effectivePrompt != nil, "suggestedPrompt and actionPrompt must stay synced")

    let runsBefore = store.scopedRuns.count
    store.openIdeaDraft(id: idea.id)
    expect(store.reviewingIdea?.id == idea.id, "Opening draft shows reviewable gate")
    expect(store.scopedRuns.count == runsBefore, "Opening draft MUST create ZERO runs (no side effects)")
    expect(store.scopedIdeas[0].adoptionState == "drafted", "Idea state recorded as drafted")

    store.cancelIdeaDraft()
    expect(store.reviewingIdea == nil && store.scopedRuns.count == runsBefore, "Canceling draft has ZERO side effects")

    store.openIdeaDraft(id: idea.id)
    let createdRun = store.confirmIdeaDraft()
    expect(createdRun != nil && store.scopedRuns.count == runsBefore + 1, "Confirming draft creates exactly 1 run")
    expect(store.scopedIdeas[0].adoptionState == "adopted", "Idea marked adopted after explicit confirmation")

    store.toggleIdeaLike(id: idea.id)
    expect(store.scopedIdeas[0].liked == true, "Idea like persisted")
    store.setIdeaFeedback(id: idea.id, feedback: "not_interested")
    expect(store.scopedIdeas.isEmpty, "Not interested hides idea from active list")

    // 6. RuntimeBundleResolver (two-tier active -> previous -> bundled, SHA-256 & rollback) + CallerTag
    let tmpRoot = FileManager.default.temporaryDirectory.appendingPathComponent("argo-ios-resolver-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: tmpRoot) }
    try! FileManager.default.createDirectory(at: tmpRoot, withIntermediateDirectories: true)
    let bundledFile = tmpRoot.appendingPathComponent("bundled-argo-embedded.js")
    let bundledData = Data("console.log('bundled');".utf8)
    try! bundledData.write(to: bundledFile)

    let resolver = RuntimeBundleResolver(runtimeRootURL: tmpRoot.appendingPathComponent("runtime"), bundledFallbackURL: bundledFile)
    let initial = try! resolver.resolve()
    expect(initial.source == .bundled, "Initial resolution falls back to bundled")

    let v2Data = Data("console.log('v2');".utf8)
    let v2Manifest = RuntimeBundleManifest(runtimeVersion: "0.3.0", dshVersion: "0.3.1", sha256: RuntimeBundleResolver.sha256Hex(of: v2Data))
    let activated = try! resolver.stageAndActivate(bundleData: v2Data, manifest: v2Manifest)
    expect(activated.source == .active && activated.runtimeVersion == "0.3.0", "Stage and activate promotes v2 to active")

    let v3Data = Data("console.log('v3');".utf8)
    let badManifest = RuntimeBundleManifest(runtimeVersion: "0.4.0", dshVersion: "0.3.2", sha256: "0000deadbeef")
    var caughtMismatch = false
    do { _ = try resolver.stageAndActivate(bundleData: v3Data, manifest: badManifest) } catch { caughtMismatch = true }
    expect(caughtMismatch, "Checksum mismatch must be rejected")

    let rolled = try! resolver.rollback()
    expect(rolled.source == .bundled, "Rollback without previous falls back to bundled")

    expect(RuntimeCallerTag(rawValue: "kernel").isKernel, "kernel caller tag recognized")
    expect(!RuntimeCallerTag(rawValue: "plugin:github").isKernel, "plugin caller tag isolated from kernel")
    expect(store.runtimeMode == .gateway, "iOS starts with the remote node connection")

    print("✔ 1. Honest local isolation & empty initial state")
    print("✔ 2. Goals full lifecycle without Work Item dependency")
    print("✔ 3. Restricted document hiding per user")
    print("✔ 4. Org/Space/Actor isolation & Org Soul vs Personal Memory separation")
    print("✔ 5. Sourced Ideas (zero Feed), reviewable draft gate (0 side effects), and feedback")
    print("✔ 6. RuntimeBundleResolver (SHA-256, active/previous/bundled rollback) & CallerTag isolation")
    print("✔ 7. Remote endpoint validation and encoded gateway prefix")
    checkByteLineSplitter()
    print("✔ 8. Byte-level SSE framing (blank lines, LF/CRLF/CR, chunked UTF-8)")
    do {
        try await checkRealEventStreamRead()
    } catch {
        expect(false, "real event stream read: \(error)")
    }
    print("✔ 9. Real URLSession read of handshake + fromSeq replay (regression for dropped blank lines)")
    print("\nPassed 9/9 ArgoIOSCore invariant checks.")
}

await runAll()

import Foundation
import ArgoIOSCore

enum TestSeedData {
    @MainActor
    static func makeSeededStore() -> ArgoMobileStore {
        ArgoMobileStore(
            organizations: [
                EnterpriseOrg(id: "yuanfan", name: "远帆科技", domain: "yuanfan.example", defaultSpaceId: "qingyu"),
                EnterpriseOrg(id: "yunqi", name: "云栖设计", domain: "yunqi.example", defaultSpaceId: "design")
            ],
            spaces: [
                EnterpriseSpace(id: "qingyu", orgId: "yuanfan", name: "青屿项目", adminId: "lin", memberIds: ["lin", "zhou", "chen", "su", "xu"]),
                EnterpriseSpace(id: "studio", orgId: "yuanfan", name: "产品与设计", adminId: "lin", memberIds: ["lin", "zhou", "su"]),
                EnterpriseSpace(id: "design", orgId: "yunqi", name: "设计协作", adminId: "lin", memberIds: ["lin", "su", "zhou"])
            ],
            people: [
                EnterprisePerson(id: "lin", name: "林澄", roleZh: "项目经理", roleEn: "Project Manager"),
                EnterprisePerson(id: "zhou", name: "周宁", roleZh: "交付负责人", roleEn: "Delivery Lead"),
                EnterprisePerson(id: "chen", name: "陈嘉", roleZh: "产品经理", roleEn: "Product Manager"),
                EnterprisePerson(id: "su", name: "苏晴", roleZh: "产品设计师", roleEn: "Product Designer")
            ],
            activeOrgId: "yuanfan",
            activeSpaceId: "qingyu",
            currentUserId: "lin",
            docs: [
                EnterpriseDoc(
                    id: "contract",
                    orgId: "yuanfan",
                    spaceId: "qingyu",
                    name: "青屿项目合同节选.pdf",
                    kind: "pdf",
                    version: 3,
                    sizeLabel: "1.2 MB",
                    body: "第四条 交付与验收：原定交付日期为 6 月 12 日；交付时间变更需双方书面确认。",
                    ownerId: "lin",
                    restrictedUserIds: ["chen"]
                ),
                EnterpriseDoc(
                    id: "plan",
                    orgId: "yuanfan",
                    spaceId: "qingyu",
                    name: "项目排期表.xlsx",
                    kind: "sheet",
                    version: 5,
                    sizeLabel: "428 KB",
                    body: "联调阶段增加两轮安全核验，拟顺延至 6 月 19 日（待客户书面确认）。",
                    ownerId: "lin"
                )
            ],
            platforms: [
                PlatformSnapshot(id: "feishu", orgId: "yuanfan", nameZh: "飞书", nameEn: "Feishu", scopeZh: "项目群 · 本地只读快照", scopeEn: "Project · Local read-only snapshot", enabled: true),
                PlatformSnapshot(id: "github", orgId: "yuanfan", nameZh: "GitHub", nameEn: "GitHub", scopeZh: "argo-team/workspace · 本地快照", scopeEn: "argo-team/workspace · Local snapshot", enabled: true),
                PlatformSnapshot(id: "jira", orgId: "yuanfan", nameZh: "Jira", nameEn: "Jira", scopeZh: "ARGO Sprint 24 · 本地快照", scopeEn: "ARGO Sprint 24 · Local snapshot", enabled: true),
                PlatformSnapshot(id: "notion", orgId: "yuanfan", nameZh: "Notion", nameEn: "Notion", scopeZh: "产品空间 · 本地快照", scopeEn: "Product · Local snapshot", enabled: false)
            ],
            automations: [
                AutomationTask(id: "auto-1", orgId: "yuanfan", spaceId: "qingyu", title: "跨平台进展周报", cadence: "每周五 15:30", nextRunLabel: "Fri 15:30", sourceSummary: "GitHub · Jira · 飞书（快照）", enabled: true),
                AutomationTask(id: "auto-2", orgId: "yuanfan", spaceId: "qingyu", title: "合同与排期风险巡检", cadence: "每日 09:30", nextRunLabel: "Tomorrow 09:30", sourceSummary: "项目排期表 v5", enabled: true)
            ]
        )
    }
}

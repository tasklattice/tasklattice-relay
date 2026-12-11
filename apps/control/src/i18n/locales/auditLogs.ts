export const auditLogs = {
  "en-US": {
    title: "Audit Logs",
    views: "Audit log views",
    controlPlane: "Control Plane",
    sandboxRuntime: "Sandbox Runtime",
    restricted: {
      title: "Audit Logs are restricted",
      switchRole: "Switch to the Auditor role for this project to view audit logs.",
      missingPermission: "Your Auditor role does not have permission to view audit logs for this project.",
    },
    exportCsv: "Export CSV",
    preparingCsv: "Preparing CSV",
    openSandboxAudit: "Audit",
  },
  "zh-CN": {
    title: "审计日志",
    views: "审计日志视图",
    controlPlane: "控制平面",
    sandboxRuntime: "沙箱运行时",
    restricted: {
      title: "审计日志访问受限",
      switchRole: "切换到此项目的审计员角色以查看审计日志。",
      missingPermission: "你的审计员角色没有查看此项目审计日志的权限。",
    },
    exportCsv: "导出 CSV",
    preparingCsv: "正在生成 CSV",
    openSandboxAudit: "审计",
  },
  "zh-TW": {
    title: "稽核日誌",
    views: "稽核日誌檢視",
    controlPlane: "控制平面",
    sandboxRuntime: "沙箱執行階段",
    restricted: {
      title: "稽核日誌存取受限",
      switchRole: "切換到此專案的稽核員角色以檢視稽核日誌。",
      missingPermission: "你的稽核員角色沒有檢視此專案稽核日誌的權限。",
    },
    exportCsv: "匯出 CSV",
    preparingCsv: "正在產生 CSV",
    openSandboxAudit: "稽核",
  },
} as const;

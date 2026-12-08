import {
  Building2,
  ClipboardCheck,
  Code2,
  FileSearch,
  FolderCog,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { BuiltinRoleId } from "@tali/contracts";

export const rolePresentationMap = {
  ROLE_PLATFORM_ADMIN: {
    description: "roles.platformAdministrator.description",
    icon: ShieldCheck,
    iconClass: "text-link",
    label: "roles.platformAdministrator.label",
  },
  ROLE_DEPARTMENT_ADMIN: {
    description: "roles.departmentAdministrator.description",
    icon: Building2,
    iconClass: "text-link",
    label: "roles.departmentAdministrator.label",
  },
  ROLE_PROJECT_ADMIN: {
    description: "roles.projectAdministrator.description",
    icon: FolderCog,
    iconClass: "text-link",
    label: "roles.projectAdministrator.label",
  },
  ROLE_AGENT_DEVELOPER: {
    description: "roles.agentDeveloper.description",
    icon: Code2,
    iconClass: "text-emerald-600 dark:text-emerald-400",
    label: "roles.agentDeveloper.label",
  },
  ROLE_USER: {
    description: "roles.user.description",
    icon: UserRound,
    iconClass: "text-slate-600 dark:text-slate-300",
    label: "roles.user.label",
  },
  ROLE_AUDITOR: {
    description: "roles.auditor.description",
    icon: FileSearch,
    iconClass: "text-amber-600 dark:text-amber-400",
    label: "roles.auditor.label",
  },
  ROLE_REVIEWER: {
    description: "roles.reviewer.description",
    icon: ClipboardCheck,
    iconClass: "text-sky-600 dark:text-sky-400",
    label: "roles.reviewer.label",
  },
} as const satisfies Record<BuiltinRoleId, {
  description: `roles.${string}.description`;
  icon: LucideIcon;
  iconClass: string;
  label: `roles.${string}.label`;
}>;

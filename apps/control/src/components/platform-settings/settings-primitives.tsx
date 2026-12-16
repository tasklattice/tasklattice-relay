import {
  type PlatformSettingsView,
  type UpdatePlatformSettingsInput,
} from "@tali/contracts";
import { Save, type Shield } from "lucide-react";
import { StatusBadge } from "@/components/shared/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";

export type SettingsEditorProps = {
  onSave: (input: UpdatePlatformSettingsInput) => void;
  saving: boolean;
  settings: PlatformSettingsView;
};

export function settingsInput(
  settings: PlatformSettingsView,
  patch: Partial<UpdatePlatformSettingsInput>,
): UpdatePlatformSettingsInput {
  return {
    runtimeImages: patch.runtimeImages ?? settings.runtimeImages,
    sandbox: patch.sandbox ?? settings.sandbox,
    runtimePolicy: patch.runtimePolicy ?? settings.runtimePolicy,
    enabledProviderKinds:
      patch.enabledProviderKinds ?? settings.enabledProviderKinds,
  };
}

export function SecurityStatusRow({
  description,
  enabled,
  icon: Icon,
  title,
}: {
  description: string;
  enabled: boolean;
  icon: typeof Shield;
  title: string;
}) {
  return (
    <div className="flex min-h-20 items-center gap-3 py-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted/55 text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block text-sm">{title}</strong>
        <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>
      </span>
      <StatusBadge label={enabled ? "Enabled" : "Disabled"} tone={enabled ? "info" : "neutral"} />
    </div>
  );
}

export function ReadOnlySetting({
  id,
  label,
  placeholder,
  value,
}: {
  id: string;
  label: string;
  placeholder?: string;
  value: string;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} readOnly className="h-11 font-mono text-xs" value={value} placeholder={placeholder} />
    </div>
  );
}

export function SaveButton({
  dirty,
  onClick,
  saving,
}: {
  dirty: boolean;
  onClick: () => void;
  saving: boolean;
}) {
  return (
    <Button variant="edit" className="h-11" disabled={!dirty || saving} onClick={onClick}>
      {saving ? <Spinner /> : <Save />}
      Save changes
    </Button>
  );
}

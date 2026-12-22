export const INSTANCE_COLUMNS_STORAGE_KEY = "tali.instances.hidden-columns.v3";

export const instanceListColumns = [
  { id: "instanceId", label: "Agent ID", track: "minmax(9.5rem,.85fr)" },
  { id: "status", label: "State", track: "8rem" },
  { id: "type", label: "Harness", track: "minmax(9rem,.85fr)" },
  { id: "createdAt", label: "Launch time", track: "minmax(10.5rem,.9fr)" },
  { id: "updatedAt", label: "Last modified", track: "minmax(10.5rem,.9fr)" },
  { id: "ownedBy", label: "Owner", track: "minmax(8rem,.75fr)" },
  { id: "source", label: "Source", track: "minmax(7.5rem,.7fr)" },
  { id: "runtime", label: "Runtime", track: "minmax(9rem,.9fr)" },
  { id: "version", label: "Version", track: "minmax(6rem,.55fr)" },
  { id: "createdBy", label: "Created by", track: "minmax(8rem,.75fr)" },
  { id: "access", label: "Connect", track: "4.5rem" },
] as const;

export type InstanceListColumnId = (typeof instanceListColumns)[number]["id"];

export const defaultHiddenInstanceColumns: InstanceListColumnId[] = [
  "source",
  "runtime",
  "version",
  "createdBy",
];

const instanceListColumnIds = new Set<InstanceListColumnId>(
  instanceListColumns.map((column) => column.id),
);

export function parseHiddenInstanceColumns(value: string | null): InstanceListColumnId[] {
  if (!value) return [...defaultHiddenInstanceColumns];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [...defaultHiddenInstanceColumns];
    const requested = new Set(
      parsed.filter(
        (column): column is InstanceListColumnId =>
          typeof column === "string" &&
          instanceListColumnIds.has(column as InstanceListColumnId),
      ),
    );
    return instanceListColumns
      .map((column) => column.id)
      .filter((column) => requested.has(column));
  } catch {
    return [...defaultHiddenInstanceColumns];
  }
}

export function toggleHiddenInstanceColumn(
  hiddenColumns: readonly InstanceListColumnId[],
  column: InstanceListColumnId,
): InstanceListColumnId[] {
  const next = new Set(hiddenColumns);
  if (next.has(column)) next.delete(column);
  else next.add(column);
  return instanceListColumns
    .map((item) => item.id)
    .filter((item) => next.has(item));
}

export function instanceListGridTemplate(
  hiddenColumns: readonly InstanceListColumnId[],
): string {
  const hidden = new Set(hiddenColumns);
  return [
    "minmax(13rem,1.3fr)",
    ...instanceListColumns
      .filter((column) => !hidden.has(column.id))
      .map((column) => column.track),
    "3rem",
  ].join(" ");
}

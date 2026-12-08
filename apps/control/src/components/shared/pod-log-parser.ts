export interface PodLogLine {
  index: number;
  raw: string;
  timestamp: string | null;
  text: string;
}

const ANSI_PATTERN = /\u001b\[[0-?]*[ -/]*[@-~]/g;
const K8S_TIMESTAMP_PREFIX =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})) /;

export function stripAnsi(input: string): string {
  return input.replace(ANSI_PATTERN, "");
}

export function splitPodLogLine(rawLine: string, index: number): PodLogLine {
  const clean = stripAnsi(rawLine);
  const match = clean.match(K8S_TIMESTAMP_PREFIX);
  if (match?.[1]) {
    return {
      index,
      raw: clean,
      timestamp: match[1],
      text: clean.slice(match[0].length),
    };
  }
  return {
    index,
    raw: clean,
    timestamp: null,
    text: clean,
  };
}

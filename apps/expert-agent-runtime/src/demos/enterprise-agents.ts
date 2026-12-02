import type { GitAgentRunResult, GitAgentTraceEvent } from "./git-agents.js";

export type EnterpriseAgentRunResult = GitAgentRunResult;

function trace(
  step: string,
  summary: string,
  attributes: Record<string, boolean | number | string | null> = {},
  status: "COMPLETED" | "FAILED" = "COMPLETED",
): GitAgentTraceEvent {
  return {
    step,
    status,
    summary,
    occurredAt: new Date().toISOString(),
    attributes,
  };
}

// ---------------------------------------------------------------------------
// Shared Pure-Internal Parsing Helpers (CSV, JSON, Numbers, SemVer, Entropy)
// ---------------------------------------------------------------------------

function parseCsvLine(line: string, delimiter = ","): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseTabularRecords(raw: string): { headers: string[]; rows: Record<string, string>[] } {
  const trimmed = raw.trim();
  // Try JSON array first
  const jsonMatch = trimmed.match(/\[[\s\S]*\]/);
  if (jsonMatch) {
    try {
      const parsed: unknown = JSON.parse(jsonMatch[0]);
      if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === "object" && parsed[0] !== null) {
        const headerSet = new Set<string>();
        const rows: Record<string, string>[] = [];
        for (const item of parsed) {
          if (typeof item !== "object" || item === null) continue;
          const row: Record<string, string> = {};
          for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
            headerSet.add(k);
            row[k] = v === null || v === undefined ? "" : String(v);
          }
          rows.push(row);
        }
        return { headers: [...headerSet], rows };
      }
    } catch {
      // fall through to CSV / Markdown table parsing
    }
  }

  const rawLines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^```/.test(l));

  // Markdown pipe table support
  const pipeLines = rawLines.filter((l) => l.includes("|"));
  if (pipeLines.length >= 2) {
    const cleaned = pipeLines
      .filter((l) => !/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(l))
      .map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
    if (cleaned.length >= 2 && cleaned[0]!.length >= 2) {
      const headers = cleaned[0]!;
      const rows = cleaned.slice(1).map((cols) => {
        const row: Record<string, string> = {};
        headers.forEach((h, idx) => { row[h] = cols[idx] ?? ""; });
        return row;
      });
      return { headers, rows };
    }
  }

  // CSV / TSV table support — pick contiguous block of lines with >= 1 delimiter
  const candidateLines = rawLines.filter((l) => l.includes(",") || l.includes("\t"));
  if (candidateLines.length < 2) return { headers: [], rows: [] };
  const first = candidateLines[0]!;
  const delimiter = first.split("\t").length > first.split(",").length ? "\t" : ",";
  const headers = parseCsvLine(first, delimiter);
  const rows: Record<string, string>[] = [];
  for (const line of candidateLines.slice(1)) {
    const values = parseCsvLine(line, delimiter);
    if (values.length < 2) continue;
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => { row[h] = values[idx] ?? ""; });
    rows.push(row);
  }
  return { headers, rows };
}

function toNumber(value: string | undefined): number | null {
  if (!value) return null;
  const cleaned = value.replace(/[$,€£¥%\s,]/g, "").trim();
  if (!cleaned || cleaned === "-" || cleaned === "null" || cleaned === "NA" || cleaned === "N/A") {
    return null;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function shannonEntropy(str: string): number {
  if (!str.length) return 0;
  const freq = new Map<string, number>();
  for (const ch of str) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let entropy = 0;
  for (const count of freq.values()) {
    const p = count / str.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function luhnValid(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

function cnIdChecksumValid(id: string): boolean {
  if (!/^\d{17}[\dXx]$/.test(id)) return false;
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const checkChars = ["1", "0", "X", "9", "8", "7", "6", "5", "4", "3", "2"];
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    sum += Number(id[i]) * weights[i]!;
  }
  return checkChars[sum % 11] === id[17]!.toUpperCase();
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^[^0-9]*/, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^[^0-9]*/, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function maskSecret(raw: string): string {
  if (raw.length <= 8) return "****";
  return `${raw.slice(0, 4)}****${raw.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// 1. Financial Risk & Compliance Screener (Pure Internal AML/KYC Rules)
// ---------------------------------------------------------------------------

const HIGH_RISK_JURISDICTIONS = new Set([
  "KP", "IR", "MM", "SY", "YE", "AF", "BY", "CU", "VE", "RU",
  "NORTH KOREA", "IRAN", "MYANMAR", "SYRIA", "AFGHANISTAN", "CAYMAN", "BVI", "PANAMA",
]);

export async function runFinancialComplianceScreener(
  prompt: string,
): Promise<EnterpriseAgentRunResult> {
  const events: GitAgentTraceEvent[] = [];
  const thresholdMatch = prompt.match(/threshold\s*[:=]\s*\$?(\d+(?:\.\d+)?)/i);
  const threshold = thresholdMatch?.[1] ? Number(thresholdMatch[1]) : 10_000;

  const { rows } = parseTabularRecords(prompt);
  events.push(trace("Parse transactions", `Parsed ${rows.length} transaction record(s) (threshold: $${threshold.toLocaleString()}).`, { rows: rows.length, threshold }));

  if (!rows.length) {
    return {
      text: [
        "Financial Risk & Compliance Screener requires CSV, Markdown, or JSON transaction records.",
        "",
        "Example input:",
        "tx_id,account,counterparty,amount,country,timestamp",
        "TX01,ACC-102,VEND-9,9850,US,2026-12-01T09:10:00Z",
        "TX02,ACC-102,VEND-9,9700,US,2026-12-01T09:42:00Z",
        "TX03,ACC-888,OFFSHORE-2,14500,IR,2026-12-01T10:05:00Z",
      ].join("\n"),
      traceEvents: events,
      data: { needsInput: true },
    };
  }

  interface Tx {
    id: string;
    account: string;
    counterparty: string;
    amount: number;
    country: string;
    timestamp: string;
  }

  const pick = (row: Record<string, string>, keys: string[]): string => {
    for (const [k, v] of Object.entries(row)) {
      if (keys.includes(k.toLowerCase().replace(/[^a-z0-9]/g, ""))) return v;
    }
    return "";
  };

  const txs: Tx[] = rows.map((row, idx) => ({
    id: pick(row, ["txid", "id", "txn", "reference", "ref"]) || `ROW-${idx + 1}`,
    account: pick(row, ["account", "sender", "from", "src", "client", "accountid"]) || "UNKNOWN",
    counterparty: pick(row, ["counterparty", "recipient", "to", "dst", "beneficiary", "merchant"]) || "UNKNOWN",
    amount: Math.abs(toNumber(pick(row, ["amount", "amt", "value", "usd", "total"])) ?? 0),
    country: pick(row, ["country", "jurisdiction", "region", "destcountry", "geo"]).toUpperCase(),
    timestamp: pick(row, ["timestamp", "time", "date", "createdat"]),
  }));

  const findings: Array<{ severity: "HIGH" | "MEDIUM" | "LOW"; rule: string; detail: string; evidence: string[] }> = [];
  let score = 0;

  // Rule 1: High-risk jurisdictions
  const geoHits = txs.filter((t) => t.country && HIGH_RISK_JURISDICTIONS.has(t.country));
  if (geoHits.length) {
    score += 45;
    findings.push({
      severity: "HIGH",
      rule: "FATF / High-Risk Jurisdiction",
      detail: `${geoHits.length} transaction(s) involve high-risk or sanctioned jurisdictions.`,
      evidence: geoHits.map((t) => `${t.id} (${t.account} → ${t.counterparty}, $${t.amount.toLocaleString()}, ${t.country})`),
    });
  }

  // Rule 2: Structuring / Smurfing (2+ txns between 75% and 99.9% of reporting threshold)
  const byAccount = new Map<string, Tx[]>();
  for (const t of txs) {
    const list = byAccount.get(t.account) ?? [];
    list.push(t);
    byAccount.set(t.account, list);
  }
  for (const [account, list] of byAccount.entries()) {
    const nearThreshold = list.filter((t) => t.amount >= threshold * 0.75 && t.amount < threshold);
    if (nearThreshold.length >= 2) {
      const sum = nearThreshold.reduce((acc, t) => acc + t.amount, 0);
      score += 40;
      findings.push({
        severity: "HIGH",
        rule: "Potential Structuring (Smurfing)",
        detail: `Account ${account} executed ${nearThreshold.length} near-threshold transfers totaling $${sum.toLocaleString()} (threshold $${threshold.toLocaleString()}).`,
        evidence: nearThreshold.map((t) => `${t.id}: $${t.amount.toLocaleString()} → ${t.counterparty}`),
      });
    }
    if (list.length >= 4) {
      score += 15;
      findings.push({
        severity: "MEDIUM",
        rule: "Account Velocity Spike",
        detail: `Account ${account} has ${list.length} transactions in the batch.`,
        evidence: list.slice(0, 5).map((t) => `${t.id}: $${t.amount.toLocaleString()}`),
      });
    }
  }

  // Rule 3: Round-tripping (A -> B and B -> A within 10% amount)
  const roundTrips: string[] = [];
  for (let i = 0; i < txs.length; i++) {
    for (let j = i + 1; j < txs.length; j++) {
      const a = txs[i]!;
      const b = txs[j]!;
      if (a.account !== "UNKNOWN" && a.account === b.counterparty && a.counterparty === b.account) {
        const diffRatio = Math.abs(a.amount - b.amount) / Math.max(a.amount, b.amount, 1);
        if (diffRatio <= 0.15) {
          roundTrips.push(`${a.id} ($${a.amount.toLocaleString()}) ⇄ ${b.id} ($${b.amount.toLocaleString()}) between ${a.account} & ${a.counterparty}`);
        }
      }
    }
  }
  if (roundTrips.length) {
    score += 35;
    findings.push({
      severity: "HIGH",
      rule: "Round-Tripping Transfer Pattern",
      detail: `${roundTrips.length} reciprocal transfer pair(s) detected.`,
      evidence: roundTrips,
    });
  }

  // Rule 4: Single threshold breaches
  const largeHits = txs.filter((t) => t.amount >= threshold);
  if (largeHits.length) {
    score += 15;
    findings.push({
      severity: "MEDIUM",
      rule: "CTR / Reporting Threshold Breach",
      detail: `${largeHits.length} transaction(s) meet or exceed $${threshold.toLocaleString()}.`,
      evidence: largeHits.map((t) => `${t.id}: ${t.account} → ${t.counterparty} ($${t.amount.toLocaleString()})`),
    });
  }

  const capped = Math.min(score, 100);
  const level = capped >= 50 ? "HIGH" : capped >= 20 ? "MEDIUM" : "LOW";
  const totalVolume = txs.reduce((acc, t) => acc + t.amount, 0);

  events.push(trace("Evaluate AML/KYC rules", `Scored ${level} (${capped}/100) with ${findings.length} rule hit(s).`, { risk: level, score: capped, findings: findings.length }));
  events.push(trace("Compile compliance report", "Prepared evidence chain and escalation gates.", { totalVolume }));

  const gates = level === "HIGH"
    ? ["Place temporary hold on flagged outbound transfers pending AML analyst sign-off", "Evaluate Suspicious Activity Report (SAR) filing obligation", "Verify beneficial ownership and source-of-funds documentation"]
    : level === "MEDIUM"
      ? ["Route CTR/velocity hits to Tier-2 compliance review queue", "Confirm counterparty KYC status is current"]
      : ["No automated AML blocks triggered; proceed under standard monitoring"];

  const text = [
    "Financial Risk & Compliance Screening Report (Offline Engine)",
    "",
    `Risk: ${level} (${capped}/100) | Transactions: ${txs.length} | Total Volume: $${totalVolume.toLocaleString()} | Threshold: $${threshold.toLocaleString()}`,
    "",
    "Rule Findings",
    ...(findings.length
      ? findings.flatMap((f) => [
          `• [${f.severity}] ${f.rule}: ${f.detail}`,
          ...f.evidence.slice(0, 4).map((e) => `    - ${e}`),
        ])
      : ["• No AML, structuring, round-tripping, or high-risk jurisdiction anomalies detected."]),
    "",
    "Recommended Compliance Gates",
    ...gates.map((g) => `• ${g}`),
  ].join("\n");

  return {
    text,
    traceEvents: events,
    data: { risk: level, score: capped, transactionCount: txs.length, totalVolume, findingCount: findings.length },
  };
}

// ---------------------------------------------------------------------------
// 2. Financial Statement & Reconciliation Analyst
// ---------------------------------------------------------------------------

export async function runFinancialReconciliationAnalyst(
  prompt: string,
): Promise<EnterpriseAgentRunResult> {
  const events: GitAgentTraceEvent[] = [];

  // Check if two tables are provided (split by --- or blank line + header)
  const sections = prompt
    .split(/\n\s*---+\s*\n|\n\s*(?:bank|statement_b|right|target)\s*:\s*\n/i)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sections.length >= 2) {
    const left = parseTabularRecords(sections[0]!);
    const right = parseTabularRecords(sections[1]!);
    if (left.rows.length > 0 && right.rows.length > 0) {
      events.push(trace("Parse dual ledgers", `Parsed Ledger A (${left.rows.length} rows) and Ledger B (${right.rows.length} rows).`, { mode: "reconciliation", leftRows: left.rows.length, rightRows: right.rows.length }));

      const extractEntry = (row: Record<string, string>, idx: number) => {
        const entries = Object.entries(row);
        const refEntry = entries.find(([k]) => /id|ref|tx|invoice|doc|code/i.test(k));
        const amtEntry = entries.find(([k]) => /amount|amt|value|total|balance|net|debit|credit/i.test(k));
        return {
          ref: (refEntry?.[1] ?? entries[0]?.[1] ?? `ROW-${idx + 1}`).trim(),
          amount: toNumber(amtEntry?.[1] ?? entries[1]?.[1]) ?? 0,
        };
      };

      const leftItems = left.rows.map(extractEntry);
      const rightItems = right.rows.map(extractEntry);

      const leftMap = new Map<string, number[]>();
      const rightMap = new Map<string, number[]>();
      for (const item of leftItems) leftMap.set(item.ref, [...(leftMap.get(item.ref) ?? []), item.amount]);
      for (const item of rightItems) rightMap.set(item.ref, [...(rightMap.get(item.ref) ?? []), item.amount]);

      const duplicates: string[] = [];
      for (const [ref, vals] of leftMap.entries()) if (vals.length > 1) duplicates.push(`Ledger A duplicate ${ref} (${vals.length}x)`);
      for (const [ref, vals] of rightMap.entries()) if (vals.length > 1) duplicates.push(`Ledger B duplicate ${ref} (${vals.length}x)`);

      const matched: string[] = [];
      const amountMismatches: string[] = [];
      const onlyLeft: string[] = [];
      const onlyRight: string[] = [];
      let totalVariance = 0;

      for (const [ref, lVals] of leftMap.entries()) {
        const lSum = lVals.reduce((a, b) => a + b, 0);
        const rVals = rightMap.get(ref);
        if (!rVals) {
          onlyLeft.push(`${ref}: $${lSum.toLocaleString()}`);
          totalVariance += lSum;
        } else {
          const rSum = rVals.reduce((a, b) => a + b, 0);
          const diff = Number((lSum - rSum).toFixed(2));
          if (Math.abs(diff) < 0.01) {
            matched.push(ref);
          } else {
            amountMismatches.push(`${ref}: Ledger A $${lSum.toLocaleString()} vs Ledger B $${rSum.toLocaleString()} (Δ ${diff >= 0 ? "+" : ""}${diff.toLocaleString()})`);
            totalVariance += Math.abs(diff);
          }
        }
      }
      for (const [ref, rVals] of rightMap.entries()) {
        if (!leftMap.has(ref)) {
          const rSum = rVals.reduce((a, b) => a + b, 0);
          onlyRight.push(`${ref}: $${rSum.toLocaleString()}`);
          totalVariance += rSum;
        }
      }

      const status = amountMismatches.length === 0 && onlyLeft.length === 0 && onlyRight.length === 0 && duplicates.length === 0
        ? "RECONCILED"
        : "EXCEPTIONS_FOUND";

      events.push(trace("Reconcile entries", `${matched.length} matched, ${amountMismatches.length} mismatches, ${onlyLeft.length + onlyRight.length} unmatched.`, { status, matched: matched.length, mismatches: amountMismatches.length }));
      events.push(trace("Compose audit summary", `Total variance: $${totalVariance.toLocaleString()}.`, { totalVariance }));

      const text = [
        "Financial Reconciliation Report (Offline Engine)",
        "",
        `Status: ${status} | Matched: ${matched.length} | Mismatches: ${amountMismatches.length} | Unmatched: ${onlyLeft.length + onlyRight.length} | Total Variance: $${totalVariance.toLocaleString()}`,
        "",
        "Amount Mismatches",
        ...(amountMismatches.length ? amountMismatches.map((m) => `• ${m}`) : ["• None"]),
        "",
        "Missing in Ledger B (Unmatched in A)",
        ...(onlyLeft.length ? onlyLeft.map((m) => `• ${m}`) : ["• None"]),
        "",
        "Missing in Ledger A (Unmatched in B)",
        ...(onlyRight.length ? onlyRight.map((m) => `• ${m}`) : ["• None"]),
        ...(duplicates.length ? ["", "Duplicate Reference Alerts", ...duplicates.map((d) => `• ${d}`)] : []),
      ].join("\n");

      return {
        text,
        traceEvents: events,
        data: { mode: "reconciliation", status, matchedCount: matched.length, mismatchCount: amountMismatches.length, unmatchedCount: onlyLeft.length + onlyRight.length, totalVariance },
      };
    }
  }

  // Statement analysis mode (single table or key: value lines)
  const { headers, rows } = parseTabularRecords(prompt);
  if (rows.length > 0 && headers.length >= 2) {
    events.push(trace("Parse financial statement", `Parsed ${rows.length} line items across ${headers.length} columns.`, { mode: "statement", rows: rows.length }));
    const metricCol = headers[0]!;
    const currentCol = headers[headers.length - 1]!;
    const priorCol = headers.length >= 3 ? headers[headers.length - 2] : undefined;

    const metrics = new Map<string, { current: number; prior?: number }>();
    const deltas: string[] = [];

    for (const row of rows) {
      const label = (row[metricCol] ?? "").trim();
      const cur = toNumber(row[currentCol]);
      if (!label || cur === null) continue;
      const prev = priorCol ? toNumber(row[priorCol]) : null;
      metrics.set(label.toLowerCase(), prev !== null ? { current: cur, prior: prev } : { current: cur });
      if (prev !== null && prev !== 0) {
        const pct = ((cur - prev) / Math.abs(prev)) * 100;
        const flag = Math.abs(pct) >= 20 ? " [SIGNIFICANT]" : "";
        deltas.push(`• ${label}: ${prev.toLocaleString()} → ${cur.toLocaleString()} (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%)${flag}`);
      }
    }

    const findMetric = (pattern: RegExp): number | undefined => {
      for (const [k, v] of metrics.entries()) {
        if (pattern.test(k)) return v.current;
      }
      return undefined;
    };

    const revenue = findMetric(/revenue|sales|income_total|turnover/);
    const cogs = findMetric(/cogs|cost of goods|cost of sales/);
    const grossProfit = findMetric(/gross profit/) ?? (revenue !== undefined && cogs !== undefined ? revenue - cogs : undefined);
    const netIncome = findMetric(/net income|net profit|earnings/);
    const assets = findMetric(/total assets|assets/);
    const liabilities = findMetric(/total liabilities|liabilities|total debt/);

    const ratios: string[] = [];
    if (revenue && grossProfit !== undefined) ratios.push(`• Gross Margin: ${((grossProfit / revenue) * 100).toFixed(1)}%`);
    if (revenue && netIncome !== undefined) ratios.push(`• Net Profit Margin: ${((netIncome / revenue) * 100).toFixed(1)}%`);
    if (assets && liabilities !== undefined) ratios.push(`• Debt-to-Asset Ratio: ${((liabilities / assets) * 100).toFixed(1)}%`);

    events.push(trace("Compute financial ratios", `Computed ${ratios.length} ratio(s) and ${deltas.length} period delta(s).`, { ratios: ratios.length, deltas: deltas.length }));
    events.push(trace("Compose financial brief", "Generated financial statement analysis.", { mode: "statement" }));

    return {
      text: [
        "Financial Statement Analysis (Offline Engine)",
        "",
        `Line items analyzed: ${metrics.size} | Period column: ${currentCol}${priorCol ? ` (vs ${priorCol})` : ""}`,
        "",
        "Key Ratios",
        ...(ratios.length ? ratios : ["• Provide Revenue, Gross Profit/COGS, Net Income, Assets, and Liabilities rows to compute standard ratios."]),
        "",
        "Period-over-Period Changes",
        ...(deltas.length ? deltas : ["• Add a prior period column to compute YoY/QoQ variance."]),
      ].join("\n"),
      traceEvents: events,
      data: { mode: "statement", lineItemCount: metrics.size, ratioCount: ratios.length },
    };
  }

  events.push(trace("Parse input", "No structured financial table or dual ledger found.", { needsInput: true }));
  return {
    text: [
      "Financial Statement & Reconciliation Analyst accepts either:",
      "1. Two CSV/JSON ledgers separated by `---` for automated reconciliation (ref,amount).",
      "2. A financial statement CSV/Markdown table (metric,prior_period,current_period) for ratio & variance analysis.",
    ].join("\n"),
    traceEvents: events,
    data: { needsInput: true },
  };
}

// ---------------------------------------------------------------------------
// 3. PII & Financial Data Redactor (JR/T 0197 + Luhn + CN-ID Checksum)
// ---------------------------------------------------------------------------

export async function runPiiFinancialRedactor(
  prompt: string,
): Promise<EnterpriseAgentRunResult> {
  const events: GitAgentTraceEvent[] = [];
  events.push(trace("Scan payload", `Inspecting ${prompt.length} characters for PII & financial data.`, { length: prompt.length }));

  let redacted = prompt;
  const counts: Record<string, number> = {};
  let maxLevel: "L1" | "L2" | "L3" | "L4" = "L1";
  const bump = (lvl: "L2" | "L3" | "L4") => {
    const order = { L1: 1, L2: 2, L3: 3, L4: 4 };
    if (order[lvl] > order[maxLevel]) maxLevel = lvl;
  };
  const record = (label: string, lvl: "L2" | "L3" | "L4") => {
    counts[label] = (counts[label] ?? 0) + 1;
    bump(lvl);
  };

  // Bank cards (13-19 digits, optional spaces/hyphens, verified with Luhn!)
  redacted = redacted.replace(/\b(?:\d[ -]?){13,19}\b/g, (match) => {
    const digits = match.replace(/[ -]/g, "");
    if (luhnValid(digits)) {
      record("Bank Card (Luhn-verified, L4)", "L4");
      return `[REDACTED_CARD_${digits.slice(-4)}]`;
    }
    return match;
  });

  // Chinese 18-digit Resident ID (verified with ISO 7064 Mod 11-2 checksum!)
  redacted = redacted.replace(/\b[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/g, (match) => {
    if (cnIdChecksumValid(match)) {
      record("CN National ID (L4)", "L4");
      return `[REDACTED_CN_ID_${match.slice(-4)}]`;
    }
    return match;
  });

  // US SSN
  redacted = redacted.replace(/\b\d{3}-\d{2}-\d{4}\b/g, () => {
    record("US SSN (L4)", "L4");
    return "[REDACTED_SSN]";
  });

  // IBAN
  redacted = redacted.replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, () => {
    record("IBAN Account (L3)", "L3");
    return "[REDACTED_IBAN]";
  });

  // Email
  redacted = redacted.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, () => {
    record("Email Address (L2)", "L2");
    return "[REDACTED_EMAIL]";
  });

  // Phone numbers (CN 11-digit mobile & US/Intl)
  redacted = redacted.replace(/(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)/g, () => {
    record("Mobile Phone (L3)", "L3");
    return "[REDACTED_PHONE]";
  });
  redacted = redacted.replace(/(?<!\d)\+?1[-. ]?\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}(?!\d)/g, () => {
    record("Phone Number (L3)", "L3");
    return "[REDACTED_PHONE]";
  });

  // IPv4 addresses
  redacted = redacted.replace(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, () => {
    record("IPv4 Address (L2)", "L2");
    return "[REDACTED_IP]";
  });

  const totalHits = Object.values(counts).reduce((a, b) => a + b, 0);
  const levelName: Record<"L1" | "L2" | "L3" | "L4", string> = {
    L1: "L1 Public (No PII detected)",
    L2: "L2 Internal (Low sensitivity)",
    L3: "L3 Confidential (Personal / Account PII)",
    L4: "L4 Critical (Payment Card / National ID)",
  };

  events.push(trace("Classify sensitivity", `Classification: ${maxLevel} (${totalHits} sensitive item(s) detected).`, { level: maxLevel, hits: totalHits }));
  events.push(trace("Apply redaction", "Produced masked output safe for downstream logs or models.", { redactedCount: totalHits }));

  const text = [
    "PII & Financial Data Classification & Redaction Report",
    "",
    `Data Classification: ${levelName[maxLevel]} | Sensitive items found: ${totalHits}`,
    "",
    "Detected Fields",
    ...(totalHits > 0
      ? Object.entries(counts).map(([k, v]) => `• ${k}: ${v}`)
      : ["• No bank cards, national IDs, IBANs, phone numbers, emails, or IPs detected."]),
    "",
    "Redacted Output",
    redacted,
  ].join("\n");

  return {
    text,
    traceEvents: events,
    data: { classification: maxLevel, totalHits, counts, redacted },
  };
}

// ---------------------------------------------------------------------------
// 4. Secret & Credential Leak Scanner (Rules + Shannon Entropy)
// ---------------------------------------------------------------------------

const SECRET_RULES: Array<{ name: string; severity: "CRITICAL" | "HIGH"; regex: RegExp }> = [
  { name: "Private Key PEM Block", severity: "CRITICAL", regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g },
  { name: "AWS Access Key ID", severity: "CRITICAL", regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: "GitHub Personal Access Token", severity: "CRITICAL", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { name: "GitLab Personal Access Token", severity: "CRITICAL", regex: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  { name: "Slack Token", severity: "HIGH", regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
  { name: "OpenAI / Stripe Secret Key", severity: "CRITICAL", regex: /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}\b|\bsk-[A-Za-z0-9]{20,}\b/g },
  { name: "Database URL with Embedded Password", severity: "CRITICAL", regex: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s/]+:[^@\s/]+@[^\s"'`]+/gi },
  { name: "JWT Token Literal", severity: "HIGH", regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
];

export async function runSecretLeakScanner(
  prompt: string,
): Promise<EnterpriseAgentRunResult> {
  const events: GitAgentTraceEvent[] = [];
  const lines = prompt.split(/\r?\n/);
  events.push(trace("Tokenize input", `Scanning ${lines.length} line(s) for secrets and high-entropy credentials.`, { lines: lines.length }));

  const findings: Array<{ line: number; severity: "CRITICAL" | "HIGH" | "MEDIUM"; type: string; masked: string }> = [];

  lines.forEach((lineText, idx) => {
    const lineNo = idx + 1;
    for (const rule of SECRET_RULES) {
      rule.regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = rule.regex.exec(lineText)) !== null) {
        findings.push({ line: lineNo, severity: rule.severity, type: rule.name, masked: maskSecret(m[0]) });
      }
    }

    // High-entropy assignment check (e.g., API_SECRET="...")
    const assignMatch = lineText.match(/(?:secret|token|password|passwd|api[_-]?key|private[_-]?key|client[_-]?secret)\s*[:=]\s*["']?([A-Za-z0-9/+_=.-]{18,})["']?/i);
    if (assignMatch?.[1]) {
      const candidate = assignMatch[1];
      const entropy = shannonEntropy(candidate);
      const alreadyMatched = findings.some((f) => f.line === lineNo);
      if (!alreadyMatched && entropy >= 3.7 && !/^(?:example|placeholder|changeme|your[_-])/i.test(candidate)) {
        findings.push({
          line: lineNo,
          severity: entropy >= 4.2 ? "HIGH" : "MEDIUM",
          type: `High-Entropy Hardcoded Secret (H=${entropy.toFixed(2)})`,
          masked: maskSecret(candidate),
        });
      }
    }
  });

  const criticalCount = findings.filter((f) => f.severity === "CRITICAL").length;
  const risk = criticalCount > 0 ? "CRITICAL" : findings.length > 0 ? "HIGH" : "CLEAN";
  events.push(trace("Run pattern & entropy detectors", `Detected ${findings.length} potential credential leak(s).`, { risk, findings: findings.length }));
  events.push(trace("Generate remediation", "Masked evidence and prepared rotation checklist.", { criticalCount }));

  const text = [
    "Secret & Credential Leak Scan Report (Offline Engine)",
    "",
    `Verdict: ${risk} | Lines Scanned: ${lines.length} | Findings: ${findings.length} (${criticalCount} critical)`,
    "",
    "Detected Secrets (Masked)",
    ...(findings.length
      ? findings.map((f) => `• [${f.severity}] Line ${f.line} — ${f.type} (${f.masked})`)
      : ["• No hardcoded credentials, private keys, or high-entropy secrets detected."]),
    "",
    "Remediation Actions",
    ...(findings.length
      ? [
          "• Immediately revoke and rotate every exposed credential — removing it from git HEAD alone does not neutralize leaked keys.",
          "• Move secrets into Kubernetes Secrets / Vault / Relay Secret Store and inject at runtime.",
          "• Add pre-commit secret scanning to block re-introduction.",
        ]
      : ["• No secret rotation required."]),
  ].join("\n");

  return {
    text,
    traceEvents: events,
    data: { verdict: risk, linesScanned: lines.length, findingCount: findings.length, criticalCount },
  };
}

// ---------------------------------------------------------------------------
// 5. K8s & IaC Security Auditor (Kubernetes YAML / Dockerfile / Terraform)
// ---------------------------------------------------------------------------

export async function runK8sIacSecurityAuditor(
  prompt: string,
): Promise<EnterpriseAgentRunResult> {
  const events: GitAgentTraceEvent[] = [];
  const detectedFormats: string[] = [];
  if (/(?:^|\n)\s*(?:apiVersion|kind)\s*:/m.test(prompt)) detectedFormats.push("Kubernetes YAML");
  if (/(?:^|\n)\s*FROM\s+\S+/im.test(prompt)) detectedFormats.push("Dockerfile");
  if (/(?:^|\n)\s*(?:resource|provider|module)\s+"[^"]+"/m.test(prompt)) detectedFormats.push("Terraform HCL");

  events.push(trace("Detect IaC formats", `Detected: ${detectedFormats.join(", ") || "Generic manifest"}.`, { formats: detectedFormats.join(",") || "generic" }));

  const checks: Array<{ id: string; severity: "CRITICAL" | "HIGH" | "MEDIUM"; title: string; fix: string; triggered: boolean }> = [
    // Kubernetes
    { id: "K8S-001", severity: "CRITICAL", title: "Privileged container enabled (`privileged: true`)", fix: "Set `securityContext.privileged: false`.", triggered: /\bprivileged\s*:\s*true\b/i.test(prompt) },
    { id: "K8S-002", severity: "HIGH", title: "Host namespace sharing (`hostNetwork`/`hostPID`/`hostIPC`)", fix: "Disable host namespace flags unless running a cluster DaemonSet.", triggered: /\b(?:hostNetwork|hostPID|hostIPC)\s*:\s*true\b/i.test(prompt) },
    { id: "K8S-003", severity: "HIGH", title: "Host filesystem mounted via `hostPath`", fix: "Use PVCs, emptyDir, or projected volumes instead of `hostPath`.", triggered: /\bhostPath\s*:/m.test(prompt) },
    { id: "K8S-004", severity: "CRITICAL", title: "Wildcard RBAC or cluster-admin binding", fix: "Scope RBAC to least-privilege verbs and explicit resource names.", triggered: /cluster-admin|(?:verbs|resources)\s*:\s*\[[^\]]*["']\*["'][^\]]*\]/i.test(prompt) },
    { id: "K8S-005", severity: "HIGH", title: "Container explicitly runs as root (`runAsUser: 0`)", fix: "Set `runAsNonRoot: true` and a non-zero `runAsUser` (e.g. 10001).", triggered: /\brunAsUser\s*:\s*0\b/.test(prompt) },
    { id: "K8S-006", severity: "MEDIUM", title: "Kubernetes workload missing `resources.limits`", fix: "Define CPU and memory `requests` and `limits` to prevent noisy-neighbor OOMs.", triggered: detectedFormats.includes("Kubernetes YAML") && /\bcontainers\s*:/m.test(prompt) && !/\blimits\s*:/m.test(prompt) },
    { id: "K8S-007", severity: "MEDIUM", title: "Mutable `:latest` container image tag", fix: "Pin images to immutable version tags or `@sha256:` digests.", triggered: /\bimage\s*:\s*[^\s]+:latest\b/i.test(prompt) },
    // Dockerfile
    { id: "DOC-001", severity: "HIGH", title: "Dockerfile runs as `root` or omits `USER` instruction", fix: "Create and switch to a non-root `USER` before `CMD`/`ENTRYPOINT`.", triggered: detectedFormats.includes("Dockerfile") && (!/^\s*USER\s+(?!root\b|0\b)\S+/im.test(prompt)) },
    { id: "DOC-002", severity: "MEDIUM", title: "Dockerfile base image pinned to `:latest`", fix: "Pin `FROM` to a specific minor tag or digest.", triggered: /^\s*FROM\s+[^\s]+:latest\b/im.test(prompt) },
    { id: "DOC-003", severity: "HIGH", title: "Unverified remote pipe execution (`curl | sh`)", fix: "Download artifacts with SHA-256 checksum verification before execution.", triggered: /(?:curl|wget)[^\n]*\|\s*(?:ba)?sh\b/i.test(prompt) },
    // Terraform
    { id: "TF-001", severity: "CRITICAL", title: "Unrestricted ingress `0.0.0.0/0` in security group / firewall", fix: "Restrict `cidr_blocks` to corporate VPN/VPC ranges.", triggered: /0\.0\.0\.0\/0/.test(prompt) && /ingress|cidr_blocks|source_ranges/i.test(prompt) },
    { id: "TF-002", severity: "HIGH", title: "Storage or database encryption explicitly disabled", fix: "Set `encrypted = true` / `storage_encrypted = true`.", triggered: /\b(?:storage_)?encrypted\s*=\s*false\b/i.test(prompt) },
    { id: "TF-003", severity: "CRITICAL", title: "Publicly accessible database or public bucket ACL", fix: "Set `publicly_accessible = false` and enforce private bucket ACLs.", triggered: /\bpublicly_accessible\s*=\s*true\b|\bacl\s*=\s*"public-read/i.test(prompt) },
  ];

  const hits = checks.filter((c) => c.triggered);
  const penalty = hits.reduce((sum, h) => sum + (h.severity === "CRITICAL" ? 30 : h.severity === "HIGH" ? 20 : 10), 0);
  const complianceScore = Math.max(0, 100 - penalty);
  const verdict = complianceScore < 50 ? "FAIL" : complianceScore < 85 ? "WARN" : "PASS";

  events.push(trace("Evaluate security baseline", `Evaluated ${checks.length} rules: ${hits.length} violation(s) found.`, { score: complianceScore, violations: hits.length }));
  events.push(trace("Prepare hardening plan", `Compliance verdict: ${verdict} (${complianceScore}/100).`, { verdict }));

  const text = [
    "K8s & IaC Security Audit Report (Offline Engine)",
    "",
    `Verdict: ${verdict} (${complianceScore}/100) | Formats: ${detectedFormats.join(", ") || "Manifest"} | Findings: ${hits.length}`,
    "",
    "Findings",
    ...(hits.length
      ? hits.map((h) => `• [${h.severity}] ${h.id} — ${h.title}\n    Fix: ${h.fix}`)
      : ["• No baseline Kubernetes, Dockerfile, or Terraform security violations detected."]),
  ].join("\n");

  return {
    text,
    traceEvents: events,
    data: { verdict, complianceScore, formats: detectedFormats, findingCount: hits.length, findings: hits.map((h) => ({ id: h.id, severity: h.severity, title: h.title })) },
  };
}

// ---------------------------------------------------------------------------
// 6. API Contract & OpenAPI Linter
// ---------------------------------------------------------------------------

export async function runOpenApiContractLinter(
  prompt: string,
): Promise<EnterpriseAgentRunResult> {
  const events: GitAgentTraceEvent[] = [];
  let spec: Record<string, unknown> | undefined;

  const jsonMatch = prompt.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed: unknown = JSON.parse(jsonMatch[0]);
      if (typeof parsed === "object" && parsed !== null) spec = parsed as Record<string, unknown>;
    } catch {
      // fall back to YAML regex inspection
    }
  }

  const isYamlSpec = !spec && /(?:^|\n)\s*(?:openapi|swagger)\s*:/m.test(prompt);
  if (!spec && !isYamlSpec) {
    events.push(trace("Parse OpenAPI document", "No OpenAPI/Swagger JSON or YAML spec detected.", { needsInput: true }));
    return {
      text: "API Contract & OpenAPI Linter requires an OpenAPI 3.x or Swagger 2.0 JSON/YAML specification pasted into the task.",
      traceEvents: events,
      data: { needsInput: true },
    };
  }

  const findings: Array<{ severity: "HIGH" | "MEDIUM" | "LOW"; rule: string; detail: string }> = [];
  let operationCount = 0;

  if (spec) {
    const version = String(spec.openapi ?? spec.swagger ?? "unknown");
    const servers = Array.isArray(spec.servers) ? spec.servers : [];
    const components = (spec.components ?? {}) as Record<string, unknown>;
    const hasSecuritySchemes = Boolean(components.securitySchemes || spec.securityDefinitions);
    const hasGlobalSecurity = Array.isArray(spec.security) && spec.security.length > 0;

    if (!hasSecuritySchemes) {
      findings.push({ severity: "HIGH", rule: "API-SEC-01", detail: "No `securitySchemes` defined — endpoints lack a declared authentication mechanism." });
    }
    for (const s of servers) {
      const url = typeof s === "object" && s && "url" in s ? String((s as { url: unknown }).url) : "";
      if (url.startsWith("http://") && !/localhost|127\.0\.0\.1/.test(url)) {
        findings.push({ severity: "HIGH", rule: "API-SEC-02", detail: `Insecure cleartext server URL: ${url}` });
      }
    }

    const paths = (spec.paths ?? {}) as Record<string, Record<string, unknown>>;
    const httpMethods = new Set(["get", "post", "put", "patch", "delete"]);
    for (const [pathKey, methods] of Object.entries(paths)) {
      if (/(?:get|create|update|delete|fetch)[A-Z]/.test(pathKey)) {
        findings.push({ severity: "LOW", rule: "API-REST-01", detail: `RPC-style verb in REST path \`${pathKey}\` — prefer noun resources.` });
      }
      if (!methods || typeof methods !== "object") continue;
      for (const [method, opRaw] of Object.entries(methods)) {
        if (!httpMethods.has(method.toLowerCase()) || !opRaw || typeof opRaw !== "object") continue;
        operationCount += 1;
        const op = opRaw as Record<string, unknown>;
        const opLabel = `${method.toUpperCase()} ${pathKey}`;
        if (!op.operationId) {
          findings.push({ severity: "LOW", rule: "API-DOC-01", detail: `${opLabel} is missing \`operationId\`.` });
        }
        if (!hasGlobalSecurity && !op.security) {
          findings.push({ severity: "MEDIUM", rule: "API-SEC-03", detail: `${opLabel} does not declare operation or global \`security\`.` });
        }
        const responses = (op.responses ?? {}) as Record<string, unknown>;
        const codes = Object.keys(responses);
        if (!codes.some((c) => /^4\d\d$/.test(c) || c === "default")) {
          findings.push({ severity: "MEDIUM", rule: "API-ERR-01", detail: `${opLabel} omits 4xx client error responses.` });
        }
        if (method.toLowerCase() === "get" && !pathKey.includes("{")) {
          const params = Array.isArray(op.parameters) ? op.parameters : [];
          const names = params.map((p) => (typeof p === "object" && p && "name" in p ? String((p as { name: unknown }).name) : ""));
          if (!names.some((n) => /limit|cursor|page|offset|per_page/i.test(n))) {
            findings.push({ severity: "MEDIUM", rule: "API-PERF-01", detail: `Collection endpoint ${opLabel} has no pagination parameter (limit/cursor/page).` });
          }
        }
      }
    }
    events.push(trace("Parse OpenAPI document", `Parsed OpenAPI ${version} with ${operationCount} operation(s).`, { version, operationCount }));
  } else {
    // Lightweight YAML structural linter
    const pathMatches = prompt.match(/^\s{2}\/[^\s:]+:/gm) ?? [];
    operationCount = (prompt.match(/^\s{4}(?:get|post|put|patch|delete):/gim) ?? []).length;
    if (!/securitySchemes|securityDefinitions/m.test(prompt)) {
      findings.push({ severity: "HIGH", rule: "API-SEC-01", detail: "No `securitySchemes` declared in OpenAPI YAML." });
    }
    if (/url:\s*["']?http:\/\/(?!localhost|127\.0\.0\.1)/i.test(prompt)) {
      findings.push({ severity: "HIGH", rule: "API-SEC-02", detail: "Cleartext `http://` server URL detected." });
    }
    if (!/["']?4\d\d["']?\s*:/m.test(prompt)) {
      findings.push({ severity: "MEDIUM", rule: "API-ERR-01", detail: "No 4xx error responses documented across paths." });
    }
    if (!/operationId\s*:/m.test(prompt)) {
      findings.push({ severity: "LOW", rule: "API-DOC-01", detail: "Operations are missing `operationId`." });
    }
    events.push(trace("Parse OpenAPI document", `Inspected OpenAPI YAML (${pathMatches.length} paths, ${operationCount} operations).`, { operationCount }));
  }

  const penalty = findings.reduce((s, f) => s + (f.severity === "HIGH" ? 25 : f.severity === "MEDIUM" ? 12 : 5), 0);
  const score = Math.max(0, 100 - penalty);
  const grade = score >= 85 ? "A" : score >= 70 ? "B" : score >= 50 ? "C" : "D";

  events.push(trace("Lint API governance rules", `Grade ${grade} (${score}/100) with ${findings.length} finding(s).`, { score, grade }));
  events.push(trace("Compose contract report", "Generated OpenAPI contract review.", { findingCount: findings.length }));

  const text = [
    "API Contract & OpenAPI Governance Report (Offline Engine)",
    "",
    `Score: ${score}/100 (Grade ${grade}) | Operations: ${operationCount} | Findings: ${findings.length}`,
    "",
    "Findings",
    ...(findings.length
      ? findings.slice(0, 20).map((f) => `• [${f.severity}] ${f.rule}: ${f.detail}`)
      : ["• All baseline security, error-contract, pagination, and REST naming checks passed."]),
  ].join("\n");

  return {
    text,
    traceEvents: events,
    data: { score, grade, operationCount, findingCount: findings.length },
  };
}

// ---------------------------------------------------------------------------
// 7. Dependency & License Compliance Auditor (Offline Supply-Chain Rules)
// ---------------------------------------------------------------------------

const OFFLINE_ADVISORIES: Record<string, { fixedBelow: string; cve: string; severity: "CRITICAL" | "HIGH"; note: string }> = {
  lodash: { fixedBelow: "4.17.21", cve: "CVE-2021-23337", severity: "HIGH", note: "Command injection / prototype pollution" },
  minimist: { fixedBelow: "1.2.6", cve: "CVE-2021-44906", severity: "CRITICAL", note: "Prototype pollution" },
  jsonwebtoken: { fixedBelow: "9.0.0", cve: "CVE-2022-23529", severity: "HIGH", note: "Insecure secretOrPublicKey handling" },
  axios: { fixedBelow: "1.6.0", cve: "CVE-2023-45857", severity: "HIGH", note: "XSRF token exposure" },
  express: { fixedBelow: "4.19.2", cve: "CVE-2024-29041", severity: "HIGH", note: "Open redirect vulnerability" },
  tar: { fixedBelow: "6.2.1", cve: "CVE-2024-28863", severity: "HIGH", note: "Unbounded memory DoS" },
  pyyaml: { fixedBelow: "5.4.0", cve: "CVE-2020-14343", severity: "CRITICAL", note: "Arbitrary code execution in full_load" },
  urllib3: { fixedBelow: "2.0.7", cve: "CVE-2023-45803", severity: "HIGH", note: "Request body leak on redirect" },
  "log4j-core": { fixedBelow: "2.17.1", cve: "CVE-2021-44228", severity: "CRITICAL", note: "Log4Shell RCE" },
};

const COPYLEFT_LICENSES = /\b(?:AGPL|GPL|LGPL|SSPL|BSL|BUSL|CPAL|EUPL)\b/i;

export async function runDependencyLicenseAuditor(
  prompt: string,
): Promise<EnterpriseAgentRunResult> {
  const events: GitAgentTraceEvent[] = [];
  const deps: Array<{ name: string; version: string; license?: string }> = [];
  let ecosystem = "unknown";

  const jsonMatch = prompt.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      // CycloneDX SBOM
      if (Array.isArray(parsed.components)) {
        ecosystem = "CycloneDX SBOM";
        for (const comp of parsed.components as Array<Record<string, unknown>>) {
          const licArr = Array.isArray(comp.licenses) ? comp.licenses : [];
          const firstLic = licArr[0] as { license?: { id?: string; name?: string } } | undefined;
          const lic = firstLic?.license?.id ?? firstLic?.license?.name;
          deps.push({
            name: String(comp.name ?? ""),
            version: String(comp.version ?? ""),
            ...(lic ? { license: lic } : {}),
          });
        }
      } else if (parsed.dependencies || parsed.devDependencies) {
        ecosystem = "npm (package.json)";
        const all = {
          ...(typeof parsed.dependencies === "object" && parsed.dependencies ? parsed.dependencies as Record<string, unknown> : {}),
          ...(typeof parsed.devDependencies === "object" && parsed.devDependencies ? parsed.devDependencies as Record<string, unknown> : {}),
        };
        const rootLic = typeof parsed.license === "string" ? parsed.license : undefined;
        for (const [name, ver] of Object.entries(all)) {
          deps.push({ name, version: String(ver), ...(rootLic ? { license: rootLic } : {}) });
        }
      }
    } catch {
      // fall through to requirements.txt / go.mod
    }
  }

  if (deps.length === 0) {
    // requirements.txt or go.mod
    for (const rawLine of prompt.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#") || line.startsWith("//")) continue;
      const pyMatch = line.match(/^([A-Za-z0-9._-]+)\s*(==|>=|<=|~=|!=)?\s*([0-9][A-Za-z0-9._-]*)?/);
      const goMatch = line.match(/^([a-z0-9.-]+\/[A-Za-z0-9._/-]+)\s+v([0-9][A-Za-z0-9._-]*)/);
      if (goMatch?.[1] && goMatch[2]) {
        ecosystem = "Go (go.mod)";
        deps.push({ name: goMatch[1], version: goMatch[2] });
      } else if (pyMatch?.[1] && (line.includes("==") || line.includes(">=") || !line.includes(" "))) {
        if (ecosystem === "unknown") ecosystem = "Python (requirements.txt)";
        deps.push({ name: pyMatch[1], version: pyMatch[3] ? `${pyMatch[2] ?? ""}${pyMatch[3]}` : "*" });
      }
    }
  }

  events.push(trace("Parse manifest", `Parsed ${deps.length} dependencies (${ecosystem}).`, { ecosystem, count: deps.length }));

  if (deps.length === 0) {
    return {
      text: "Dependency & License Compliance Auditor accepts `package.json`, CycloneDX SBOM JSON, `requirements.txt`, or `go.mod` pasted directly.",
      traceEvents: events,
      data: { needsInput: true },
    };
  }

  const cveHits: string[] = [];
  const unpinned: string[] = [];
  const licenseAlerts: string[] = [];

  for (const dep of deps) {
    const key = dep.name.toLowerCase();
    if (dep.version === "*" || dep.version === "latest" || dep.version.startsWith(">=")) {
      unpinned.push(`${dep.name}@${dep.version}`);
    }
    const adv = OFFLINE_ADVISORIES[key];
    if (adv && /[0-9]+\.[0-9]+/.test(dep.version) && compareSemver(dep.version, adv.fixedBelow) < 0) {
      cveHits.push(`[${adv.severity}] ${dep.name}@${dep.version} → ${adv.cve} (${adv.note}; upgrade to >= ${adv.fixedBelow})`);
    }
    if (dep.license && COPYLEFT_LICENSES.test(dep.license)) {
      licenseAlerts.push(`[LEGAL REVIEW] ${dep.name}@${dep.version} uses copyleft license "${dep.license}"`);
    }
  }

  const verdict = cveHits.length > 0 ? "BLOCK" : licenseAlerts.length > 0 || unpinned.length > 0 ? "REVIEW" : "PASS";
  events.push(trace("Check offline advisories & licenses", `Found ${cveHits.length} CVE(s), ${licenseAlerts.length} license alert(s), ${unpinned.length} unpinned.`, { verdict, cves: cveHits.length, licenses: licenseAlerts.length }));
  events.push(trace("Compose compliance report", `Supply-chain gate: ${verdict}.`, { verdict }));

  const text = [
    "Dependency & License Compliance Report (Offline Engine)",
    "",
    `Gate: ${verdict} | Ecosystem: ${ecosystem} | Dependencies: ${deps.length}`,
    "",
    "Offline Advisory Hits",
    ...(cveHits.length ? cveHits.map((c) => `• ${c}`) : ["• No known high-risk CVEs matched in the offline advisory baseline."]),
    "",
    "License Policy Alerts",
    ...(licenseAlerts.length ? licenseAlerts.map((l) => `• ${l}`) : ["• No copyleft (GPL/AGPL/SSPL) license conflicts detected."]),
    "",
    "Version Pinning Hygiene",
    ...(unpinned.length ? unpinned.slice(0, 10).map((u) => `• Unpinned dependency: ${u}`) : ["• All analyzed dependencies specify bounded versions."]),
  ].join("\n");

  return {
    text,
    traceEvents: events,
    data: { gate: verdict, ecosystem, dependencyCount: deps.length, cveCount: cveHits.length, licenseAlertCount: licenseAlerts.length, unpinnedCount: unpinned.length },
  };
}

// ---------------------------------------------------------------------------
// 8. Dataset Profiler & Anomaly Analyst (Stats + IQR/Z-Score + Correlation)
// ---------------------------------------------------------------------------

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1];
  return next !== undefined ? sorted[base]! + rest * (next - sorted[base]!) : sorted[base]!;
}

export async function runDatasetProfiler(
  prompt: string,
): Promise<EnterpriseAgentRunResult> {
  const events: GitAgentTraceEvent[] = [];
  const { headers, rows } = parseTabularRecords(prompt);
  events.push(trace("Load dataset", `Loaded ${rows.length} rows × ${headers.length} columns.`, { rows: rows.length, cols: headers.length }));

  if (!rows.length || !headers.length) {
    return {
      text: "Dataset Profiler & Anomaly Analyst requires a CSV, TSV, Markdown table, or JSON array pasted directly.",
      traceEvents: events,
      data: { needsInput: true },
    };
  }

  const colProfiles: string[] = [];
  const outliers: string[] = [];
  const numericSeries = new Map<string, Array<{ rowIdx: number; value: number }>>();

  for (const col of headers) {
    const rawVals = rows.map((r) => (r[col] ?? "").trim());
    const nonEmpty = rawVals.filter((v) => v !== "" && v.toLowerCase() !== "null" && v.toLowerCase() !== "na");
    const nullRate = ((rows.length - nonEmpty.length) / rows.length) * 100;
    const uniqueCount = new Set(nonEmpty).size;

    const nums: Array<{ rowIdx: number; value: number }> = [];
    rawVals.forEach((v, idx) => {
      const n = toNumber(v);
      if (n !== null) nums.push({ rowIdx: idx + 1, value: n });
    });

    if (nonEmpty.length > 0 && nums.length / nonEmpty.length >= 0.85) {
      numericSeries.set(col, nums);
      const sorted = nums.map((x) => x.value).sort((a, b) => a - b);
      const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
      const variance = sorted.reduce((a, b) => a + (b - mean) ** 2, 0) / sorted.length;
      const std = Math.sqrt(variance);
      const q1 = quantile(sorted, 0.25);
      const med = quantile(sorted, 0.5);
      const q3 = quantile(sorted, 0.75);
      const p95 = quantile(sorted, 0.95);
      const iqr = q3 - q1;
      const lower = q1 - 1.5 * iqr;
      const upper = q3 + 1.5 * iqr;

      for (const point of nums) {
        const z = std > 0 ? Math.abs((point.value - mean) / std) : 0;
        if ((iqr > 0 && (point.value < lower || point.value > upper)) || z >= 2.2) {
          outliers.push(`• Row ${point.rowIdx} \`${col}\` = ${point.value} (median ${med.toFixed(2)}, z=${z.toFixed(2)})`);
        }
      }
      colProfiles.push(`• ${col} [number]: nulls ${nullRate.toFixed(1)}% | min ${sorted[0]} | med ${med.toFixed(2)} | p95 ${p95.toFixed(2)} | max ${sorted.at(-1)} | mean ${mean.toFixed(2)} ± ${std.toFixed(2)}`);
    } else {
      colProfiles.push(`• ${col} [categorical]: nulls ${nullRate.toFixed(1)}% | unique ${uniqueCount}/${nonEmpty.length}`);
    }
  }

  // Pearson correlation among numeric columns
  const correlations: string[] = [];
  const numCols = [...numericSeries.keys()];
  for (let i = 0; i < numCols.length; i++) {
    for (let j = i + 1; j < numCols.length; j++) {
      const aCol = numCols[i]!;
      const bCol = numCols[j]!;
      const aMap = new Map(numericSeries.get(aCol)!.map((p) => [p.rowIdx, p.value]));
      const pairs: Array<[number, number]> = [];
      for (const p of numericSeries.get(bCol)!) {
        const av = aMap.get(p.rowIdx);
        if (av !== undefined) pairs.push([av, p.value]);
      }
      if (pairs.length >= 4) {
        const meanA = pairs.reduce((s, [a]) => s + a, 0) / pairs.length;
        const meanB = pairs.reduce((s, [, b]) => s + b, 0) / pairs.length;
        let num = 0;
        let denA = 0;
        let denB = 0;
        for (const [a, b] of pairs) {
          num += (a - meanA) * (b - meanB);
          denA += (a - meanA) ** 2;
          denB += (b - meanB) ** 2;
        }
        const denom = Math.sqrt(denA * denB);
        if (denom > 0) {
          const r = num / denom;
          if (Math.abs(r) >= 0.7) {
            correlations.push(`• ${aCol} ↔ ${bCol}: r = ${r.toFixed(2)} (${r > 0 ? "strong positive" : "strong negative"})`);
          }
        }
      }
    }
  }

  events.push(trace("Profile columns", `Profiled ${headers.length} columns (${numCols.length} numeric).`, { numericCols: numCols.length }));
  events.push(trace("Detect anomalies", `Detected ${outliers.length} outlier cell(s) and ${correlations.length} strong correlation(s).`, { outliers: outliers.length, correlations: correlations.length }));

  const text = [
    "Dataset Profile & Anomaly Report (Offline Engine)",
    "",
    `Shape: ${rows.length} rows × ${headers.length} columns | Numeric columns: ${numCols.length} | Anomalies: ${outliers.length}`,
    "",
    "Column Profiles",
    ...colProfiles,
    "",
    "Detected Outliers (IQR / Z-Score)",
    ...(outliers.length ? outliers.slice(0, 15) : ["• No statistical outliers detected."]),
    ...(correlations.length ? ["", "Strong Correlations (|r| >= 0.70)", ...correlations] : []),
  ].join("\n");

  return {
    text,
    traceEvents: events,
    data: { rowCount: rows.length, columnCount: headers.length, numericColumnCount: numCols.length, outlierCount: outliers.length, correlationCount: correlations.length },
  };
}

// ---------------------------------------------------------------------------
// 9. SQL Query & Schema Analyzer (Performance + Zero-Downtime DDL Checks)
// ---------------------------------------------------------------------------

export async function runSqlSchemaAnalyzer(
  prompt: string,
): Promise<EnterpriseAgentRunResult> {
  const events: GitAgentTraceEvent[] = [];
  events.push(trace("Parse SQL / EXPLAIN", `Analyzing ${prompt.length} characters of SQL or query plan.`, { length: prompt.length }));

  const rules: Array<{ id: string; severity: "CRITICAL" | "HIGH" | "MEDIUM"; title: string; advice: string; hit: boolean }> = [
    { id: "DDL-001", severity: "CRITICAL", title: "Destructive `DROP TABLE` / `TRUNCATE` statement", advice: "Require explicit backup verification and staged deprecation before destructive drops.", hit: /\b(?:DROP\s+TABLE|TRUNCATE\s+TABLE)\b/i.test(prompt) },
    { id: "DDL-002", severity: "HIGH", title: "Blocking `CREATE INDEX` without `CONCURRENTLY`", advice: "Use `CREATE INDEX CONCURRENTLY` on PostgreSQL to avoid blocking writes during index builds.", hit: /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b(?![\s\S]{0,30}\bCONCURRENTLY\b)/i.test(prompt) },
    { id: "DDL-003", severity: "HIGH", title: "`ADD COLUMN ... NOT NULL` without `DEFAULT`", advice: "Add nullable column first, backfill in batches, then add a `NOT VALID` check constraint.", hit: /\bADD\s+COLUMN\b[^;]*\bNOT\s+NULL\b(?![^;]*\bDEFAULT\b)/i.test(prompt) },
    { id: "DDL-004", severity: "HIGH", title: "`ALTER COLUMN ... TYPE` table rewrite lock hazard", advice: "Use expand-and-contract (new column + dual write + swap) for large tables.", hit: /\bALTER\s+COLUMN\b[^;]*\bTYPE\b/i.test(prompt) },
    { id: "SQL-001", severity: "CRITICAL", title: "`DELETE` or `UPDATE` missing a `WHERE` clause", advice: "Add a bounded `WHERE` predicate to avoid full-table mutation.", hit: /\b(?:DELETE\s+FROM|UPDATE\s+\S+\s+SET)\b[^;]*(?:;|$)/i.test(prompt) && !/\bWHERE\b/i.test(prompt) },
    { id: "SQL-002", severity: "MEDIUM", title: "Unbounded `SELECT *` query", advice: "Project explicit columns and add `LIMIT` for interactive/API queries.", hit: /\bSELECT\s+\*\s+FROM\b/i.test(prompt) },
    { id: "SQL-003", severity: "HIGH", title: "Leading wildcard `LIKE '%...'` disables B-Tree indexes", advice: "Use trigram (`pg_trgm`) GIN index or prefix search instead of leading `%`.", hit: /\bI?LIKE\s+['"]%/i.test(prompt) },
    { id: "SQL-004", severity: "MEDIUM", title: "Function wrapping column in `WHERE` predicate (non-sargable)", advice: "Rewrite predicate as a range or add a matching functional index.", hit: /\bWHERE\b[^;]*\b(?:LOWER|UPPER|DATE_TRUNC|COALESCE|CAST)\s*\(/i.test(prompt) },
    { id: "PLAN-001", severity: "HIGH", title: "`EXPLAIN` shows full `Seq Scan` on large row estimate", advice: "Add a selective composite index covering the filter and sort columns.", hit: /Seq Scan on\s+\S+[\s\S]*rows=(\d+)/i.test(prompt) && Number(prompt.match(/Seq Scan on\s+\S+[\s\S]*rows=(\d+)/i)?.[1] ?? 0) >= 1000 },
    { id: "PLAN-002", severity: "MEDIUM", title: "`EXPLAIN` shows external disk spill (`Sort Method: external`)", advice: "Add an index matching `ORDER BY` or tune `work_mem` for analytical sessions.", hit: /external\s+(?:merge|sort)\s+Disk/i.test(prompt) },
  ];

  const hits = rules.filter((r) => r.hit);
  const risk = hits.some((h) => h.severity === "CRITICAL")
    ? "HIGH"
    : hits.some((h) => h.severity === "HIGH")
      ? "MEDIUM"
      : "LOW";

  events.push(trace("Inspect query & lock hazards", `Risk: ${risk} with ${hits.length} finding(s).`, { risk, findings: hits.length }));
  events.push(trace("Compose optimization guide", "Prepared zero-downtime and query rewrite guidance.", { risk }));

  const text = [
    "SQL Performance & Zero-Downtime Migration Report (Offline Engine)",
    "",
    `Risk: ${risk} | Findings: ${hits.length}`,
    "",
    "Findings & Recommendations",
    ...(hits.length
      ? hits.map((h) => `• [${h.severity}] ${h.id} — ${h.title}\n    Recommendation: ${h.advice}`)
      : ["• No high-risk SQL anti-patterns, Seq Scan bottlenecks, or blocking DDL lock hazards detected."]),
  ].join("\n");

  return {
    text,
    traceEvents: events,
    data: { risk, findingCount: hits.length, findings: hits.map((h) => ({ id: h.id, severity: h.severity, title: h.title })) },
  };
}

// ---------------------------------------------------------------------------
// 10. Production Log & Stacktrace RCA Analyzer (Clustering + Auto-Redaction)
// ---------------------------------------------------------------------------

function normalizeLogSignature(line: string): string {
  return line
    .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g, "<TS>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<UUID>")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "<IP>")
    .replace(/\b\d{4,}\b/g, "<NUM>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

export async function runLogRcaAnalyzer(
  prompt: string,
): Promise<EnterpriseAgentRunResult> {
  const events: GitAgentTraceEvent[] = [];
  const lines = prompt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  events.push(trace("Ingest production logs", `Parsed ${lines.length} log line(s).`, { lines: lines.length }));

  if (lines.length === 0) {
    return {
      text: "Production Log & Stacktrace RCA Analyzer requires raw application, Kubernetes, or HTTP access logs pasted directly.",
      traceEvents: events,
      data: { needsInput: true },
    };
  }

  let errorLines = 0;
  let warnLines = 0;
  let http5xx = 0;
  let firstErrorTs: string | null = null;
  const clusters = new Map<string, { count: number; sample: string }>();
  const exceptions = new Map<string, number>();

  for (const line of lines) {
    const tsMatch = line.match(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/);
    const isErr = /\b(?:ERROR|FATAL|CRITICAL|PANIC|Exception|Error:|Traceback)\b|status[=:\s]+5\d\d|\s5\d\d\s/.test(line);
    const isWarn = !isErr && /\b(?:WARN|WARNING)\b/.test(line);

    if (/\b5\d\d\b/.test(line) && /status|HTTP|GET|POST|PUT|DELETE/i.test(line)) http5xx += 1;
    if (isWarn) warnLines += 1;
    if (isErr) {
      errorLines += 1;
      if (!firstErrorTs && tsMatch?.[0]) firstErrorTs = tsMatch[0];
      const sig = normalizeLogSignature(line);
      const entry = clusters.get(sig) ?? { count: 0, sample: line };
      entry.count += 1;
      clusters.set(sig, entry);

      const excMatch = line.match(/\b([A-Z][A-Za-z0-9]*(?:Exception|Error))\b/);
      if (excMatch?.[1]) {
        exceptions.set(excMatch[1], (exceptions.get(excMatch[1]) ?? 0) + 1);
      }
    }
  }

  const rankedClusters = [...clusters.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 6);
  const topExceptions = [...exceptions.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  const severity = errorLines >= 5 || http5xx >= 3 ? "HIGH" : errorLines > 0 ? "MEDIUM" : "LOW";
  events.push(trace("Cluster errors & exceptions", `Grouped ${errorLines} error line(s) into ${clusters.size} unique signature(s).`, { errorLines, clusterCount: clusters.size, http5xx }));
  events.push(trace("Draft redacted RCA brief", `Severity: ${severity}.`, { severity }));

  const text = [
    "Production Log & Stacktrace RCA Report (Offline Engine)",
    "",
    `Severity: ${severity} | Lines: ${lines.length} | Errors: ${errorLines} | Warnings: ${warnLines} | HTTP 5xx: ${http5xx}${firstErrorTs ? ` | First Error: ${firstErrorTs}` : ""}`,
    ...(topExceptions.length ? ["", "Top Exception Classes", ...topExceptions.map(([name, count]) => `• ${name}: ${count} occurrence(s)`)] : []),
    "",
    "Error Clusters (Deduplicated & Token-Normalized)",
    ...(rankedClusters.length
      ? rankedClusters.map(([sig, info]) => `• [${info.count}x] ${sig}`)
      : ["• No ERROR/FATAL/Exception signatures detected in the provided logs."]),
    "",
    "Next Diagnostic Steps",
    ...(errorLines > 0
      ? [
          "• Correlate the first-seen error timestamp with recent deployments, config changes, or upstream dependency latency.",
          "• Inspect the highest-frequency cluster first to eliminate cascading retries.",
        ]
      : ["• Logs appear healthy; expand time window if investigating intermittent latency."]),
  ].join("\n");

  return {
    text,
    traceEvents: events,
    data: { severity, lineCount: lines.length, errorLines, warnLines, http5xx, clusterCount: clusters.size, firstErrorTs },
  };
}

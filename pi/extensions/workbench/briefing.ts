/**
 * The briefing: a short orientation block the workbench extension adds to the
 * system prompt before each run in the briefing directories. The running
 * Emacs supplies the date and the open, dated Org items (see
 * `my/pi-agenda-brief' in ~/.emacs.d/pi-workbench.el). Without Emacs, only the
 * date is given.
 */

export interface BriefEntry {
	kind: string; // "SCHEDULED" | "DEADLINE" | "EVENT"
	date: string; // YYYY-MM-DD
	time: string; // HH:MM or ""
	todo: string;
	heading: string;
	file: string;
}

export interface Brief {
	today: string; // YYYY-MM-DD
	date: string; // "Sunday 2026-12-14"
	now?: string;
	unsaved?: string[];
	entries?: BriefEntry[];
	more?: number;
}

/** Local calendar date as YYYY-MM-DD. */
export function localDate(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayName(date: Date): string {
	return new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(date);
}

function parseDate(ymd: string): Date {
	const [y, m, d] = ymd.split("-").map(Number);
	return new Date(Date.UTC(y, m - 1, d));
}

function addDays(ymd: string, days: number): string {
	const date = parseDate(ymd);
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
}

/** "overdue 4d", "today", "tomorrow", or "" for later dates. */
function relation(today: string, date: string): string {
	const diff = Math.round((parseDate(date).getTime() - parseDate(today).getTime()) / 86400000);
	if (diff < 0) return `overdue ${-diff}d`;
	if (diff === 0) return "today";
	if (diff === 1) return "tomorrow";
	return "";
}

/**
 * Decode what `emacsclient -e` printed for `my/pi-agenda-brief': the JSON text
 * as a printed Lisp string, which escapes quotes and backslashes as JSON does.
 */
export function parseBriefOutput(stdout: string): Brief | undefined {
	try {
		const text: unknown = JSON.parse(stdout.trim());
		if (typeof text !== "string") return undefined;
		const brief = JSON.parse(text) as Brief;
		return typeof brief.today === "string" && typeof brief.date === "string" ? brief : undefined;
	} catch {
		return undefined;
	}
}

export async function fetchBriefing(
	exec: (command: string, args: string[], options?: { timeout?: number; signal?: AbortSignal }) => Promise<{ stdout: string; stderr: string; code: number }>,
	client: string,
	timeoutMs: number,
	signal?: AbortSignal,
): Promise<Brief | undefined> {
	// -a false: never start an Emacs when the server is down.
	const form = "(if (fboundp 'my/pi-agenda-brief) (my/pi-agenda-brief) (user-error \"workbench helpers are not loaded\"))";
	const result = await exec(client, ["-a", "false", "-e", form], { timeout: timeoutMs, signal });
	if (result.code !== 0) return undefined;
	return parseBriefOutput(result.stdout);
}

/** The briefing section text. BRIEF is what Emacs returned, or undefined when it could not be reached. */
export function formatBriefing(brief: Brief | undefined, days: number, maxItems: number): string {
	const lines: string[] = [];
	if (!brief) {
		lines.push(`Today is ${dayName(new Date())} ${localDate(new Date())}.`);
		lines.push("Emacs is not reachable, so the Org agenda is unknown here. Read the saved Org files or use /today instead of guessing.");
		return lines.join("\n");
	}

	// The minute is left out: the section is patched into the prompt only when it changes.
	lines.push(`Today is ${brief.date}.`);
	const entries = brief.entries ?? [];
	if (entries.length === 0) {
		lines.push(`No open Org item is dated on or before ${addDays(brief.today, days)}.`);
	} else {
		lines.push(`Open Org items dated on or before ${addDays(brief.today, days)}, soonest first (overdue items included):`);
		for (const entry of entries.slice(0, maxItems)) {
			const when = [entry.date, entry.time].filter(Boolean).join(" ");
			const state = [entry.kind, entry.todo].filter(Boolean).join(" ");
			const marker = relation(brief.today, entry.date);
			lines.push(`- ${entry.kind} ${when}${entry.todo ? ` ${entry.todo}` : ""}: ${entry.heading} (${entry.file})${marker ? ` [${marker}]` : ""}`);
		}
		const more = brief.more ?? Math.max(0, entries.length - maxItems);
		if (more > 0) lines.push(`- and ${more} more; /today lists them.`);
	}
	if (brief.unsaved && brief.unsaved.length > 0) {
		lines.push(
			`Unsaved Org buffers in Emacs: ${brief.unsaved.join(", ")}. The list above may include their unsaved edits; ask the user to save or revert before any capture, reminder or edit that touches them.`,
		);
	}
	lines.push("This block is orientation for this run. Confirm details in the files before acting, and do not repeat it to the user unprompted.");
	return lines.join("\n");
}

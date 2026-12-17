/**
 * Workbench extension: the standing rules from ~/.pi/agent/AGENTS.md as code.
 *
 *  1. Protected paths. read, edit, write, grep, find and ls on a protected path,
 *     bash commands that name one, and commands that read or copy a whole
 *     directory containing one need the user's approval for that call. Without
 *     a UI (pi --print, --mode json) they are blocked. Output of searches over
 *     such a directory loses the lines that came from protected paths.
 *     See config.ts for the list.
 *  2. Checkpoints. Before the first write, edit or file-changing command of a
 *     run in a Git repository with a commit (the session's project trusted),
 *     checkpoint.sh records the pre-edit state under refs/pi/checkpoints/. A
 *     failing checkpoint blocks the edit. Nothing is ever restored.
 *  3. Briefing. Runs in the briefing directories get the date and the open,
 *     dated Org items from the running Emacs in a system prompt section.
 *
 * Foreground subagents (async: false) do not load ambient extensions, so these
 * rules do not reach them. The bash checks read command text; they guard
 * against accidents, not against intent.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { dirname, sep } from "node:path";
import { fetchBriefing, formatBriefing } from "./briefing.ts";
import { CheckpointTracker, looksMutating, type Exec, type ExecResult } from "./checkpoint.ts";
import { briefing, checkpointScript, confirmTimeoutMs, protectedPaths } from "./config.ts";
import { filterCommandOutput, filterCommandOutputFile, filterSearchOutput } from "./filter.ts";
import { expandHome, findProtected, loadProtectedEntries, protectedMentions, sweepMentions, toAbsolute } from "./paths.ts";

const CHECKPOINT_CUSTOM_TYPE = "workbench-checkpoint";

function insideBriefingDirs(cwd: string): boolean {
	return briefing.dirs.some((dir) => {
		const base = expandHome(dir);
		return cwd === base || cwd.startsWith(base + sep);
	});
}

export default function workbench(pi: ExtensionAPI) {
	const entries = loadProtectedEntries(protectedPaths);
	const checkpoints = new CheckpointTracker();

	const exec: Exec = async (command, args, options) => {
		const result = await pi.exec(command, args, { cwd: options?.cwd, timeout: options?.timeout, signal: options?.signal });
		const out: ExecResult = { stdout: result.stdout, stderr: result.stderr, code: result.code };
		return out;
	};

	/** Ask the user to allow one access; declined when there is no UI or no answer. */
	const approve = async (ctx: ExtensionContext, action: string, what: string): Promise<boolean> => {
		if (!ctx.hasUI) return false;
		try {
			return await ctx.ui.confirm("Protected path", `Allow ${action} ${what} once? It touches the workbench protected list.`, {
				timeout: confirmTimeoutMs,
			});
		} catch {
			return false;
		}
	};

	/** WHAT describes the blocked action; without a UI the reason also tells the model what to do instead. */
	const blocked = (hasUI: boolean, what: string) => ({
		block: true,
		reason: hasUI
			? `Blocked by the user: ${what}.`
			: `Blocked by the workbench guard: ${what}, so it needs the user's approval and there is no dialog here. Do not retry through another tool, command or indirection. If it is needed, ask the user to do it or to approve it in an interactive session.`,
	});

	const PROTECTED = " (protected)";
	const CONTAINS = " (contains protected paths)";

	/** Take the checkpoint for the repository holding DIR; a reason means the edit must not run. */
	const checkpointFor = async (dir: string, ctx: ExtensionContext): Promise<{ reason: string } | undefined> => {
		if (!ctx.isProjectTrusted()) return undefined;
		const root = await checkpoints.repoWithHead(dir, exec);
		if (!root) return undefined;
		const result = await checkpoints.ensure(root, expandHome(checkpointScript), exec);
		if (result.error) {
			return { reason: `Checkpoint failed for ${root}: ${result.error}. Stop, leave the files unchanged and report this to the user.` };
		}
		if (result.status === "created") {
			// Kept with the session for later lookup, and told to the model so it reports the ref.
			pi.appendEntry(CHECKPOINT_CUSTOM_TYPE, { root, ref: result.ref, oid: result.oid });
			pi.sendMessage({
				customType: CHECKPOINT_CUSTOM_TYPE,
				content: `Checkpoint ${result.ref} (${result.oid}) now holds the tracked files of ${root} as they were before this edit. Mention the ref when you report the change. Never restore it yourself.`,
				display: true,
			});
		} else if (result.status === "reused") {
			pi.sendMessage({
				customType: CHECKPOINT_CUSTOM_TYPE,
				content: `No new checkpoint for ${root}: it is unchanged since checkpoint ${result.ref}. Cite that ref when you report the change.`,
				display: false,
			});
		}
		return undefined;
	};

	const editGate = async (dir: string, ctx: ExtensionContext) => {
		const failure = await checkpointFor(dir, ctx);
		// Not terminating: the model gets the reason as the tool result and reports it.
		return failure ? { block: true, reason: failure.reason } : undefined;
	};

	pi.on("before_agent_start", async (event, ctx) => {
		checkpoints.beginRun();
		if (!insideBriefingDirs(ctx.cwd)) return;
		let brief;
		try {
			brief = await fetchBriefing(exec, briefing.emacsclient, briefing.timeoutMs, ctx.signal);
		} catch {
			brief = undefined;
		}
		event.systemPromptOptions.sections[briefing.section] = formatBriefing(brief, briefing.days, briefing.maxItems);
	});

	pi.on("tool_call", async (event, ctx) => {
		const input = (event.input ?? {}) as Record<string, unknown>;
		const path = typeof input.path === "string" ? input.path : "";

		if (event.toolName === "read" || event.toolName === "edit" || event.toolName === "write") {
			if (findProtected(path, ctx.cwd, entries) && !(await approve(ctx, event.toolName, path))) {
				return blocked(ctx.hasUI, `"${event.toolName}" of ${path}${PROTECTED}`);
			}
			return event.toolName === "read" ? undefined : editGate(dirname(toAbsolute(path, ctx.cwd)), ctx);
		}

		if (event.toolName === "grep" || event.toolName === "find" || event.toolName === "ls") {
			// These search or list a directory: block when it is itself protected. Results
			// from below it are filtered in tool_result.
			const target = path || ".";
			if (findProtected(target, ctx.cwd, entries) && !(await approve(ctx, `${event.toolName} in`, target))) {
				return blocked(ctx.hasUI, `"${event.toolName}" in ${target}${PROTECTED}`);
			}
			return undefined;
		}

		if (event.toolName === "bash") {
			const command = typeof input.command === "string" ? input.command : "";
			const forms = protectedMentions(command, ctx.cwd, entries).map((hit) => hit.form);
			if (forms.length > 0 && !(await approve(ctx, "a command naming", forms.join(", ")))) {
				return blocked(ctx.hasUI, `a command naming ${forms.join(", ")}${PROTECTED}`);
			}
			const sweeps = sweepMentions(command, ctx.cwd, entries);
			if (sweeps.length > 0 && !(await approve(ctx, "a command reading or copying everything under", sweeps.join(", ")))) {
				return blocked(ctx.hasUI, `a command reading or copying everything under ${sweeps.join(", ")}${CONTAINS}`);
			}
			return looksMutating(command) ? editGate(ctx.cwd, ctx) : undefined;
		}
		return undefined;
	});

	pi.on("tool_result", async (event, ctx) => {
		const input = (event.input ?? {}) as Record<string, unknown>;
		if (!event.content.some((block) => block.type === "text")) return undefined;
		const text = event.content.map((block) => (block.type === "text" ? block.text : "")).join("\n");

		if (event.toolName === "bash") {
			const command = typeof input.command === "string" ? input.command : "";
			const filtered = filterCommandOutput(command, text, ctx.cwd, entries);
			if (filtered === undefined) return undefined;
			// The untruncated copy pi keeps for large outputs gets the same filter.
			const details = (event.details ?? {}) as Record<string, unknown>;
			filterCommandOutputFile(command, typeof details.fullOutputPath === "string" ? details.fullOutputPath : undefined, ctx.cwd, entries);
			return { content: [{ type: "text", text: filtered }] };
		}
		if (event.toolName === "grep" || event.toolName === "find") {
			const filtered = filterSearchOutput(event.toolName, text, typeof input.path === "string" ? input.path : undefined, ctx.cwd, entries);
			return filtered === undefined ? undefined : { content: [{ type: "text", text: filtered }] };
		}
		return undefined;
	});

	pi.registerCommand("workbench", {
		description: "Show the paths the workbench guard protects",
		handler: async (_args, ctx) => {
			if (!ctx.hasUI) return;
			await ctx.ui.select("Protected paths (Esc to close)", entries.map((entry) => entry.label));
		},
	});
}

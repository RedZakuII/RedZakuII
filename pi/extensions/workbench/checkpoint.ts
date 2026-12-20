/**
 * Checkpoints for the workbench extension: the rule from ~/.pi/agent/AGENTS.md
 * ("before substantial agent edits in a trusted Git repo with HEAD, run
 * checkpoint.sh once per task; stop and report errors; never restore") as code.
 *
 * A run (one prompt and the turns it starts) gets at most one new checkpoint
 * per repository, taken before its first write, edit or file-changing command.
 * When nothing tracked has changed since the previous checkpoint of the
 * session, that ref is reused instead of adding another. Nothing here restores.
 */

import { basename } from "node:path";

export interface ExecResult {
	stdout: string;
	stderr: string;
	code: number;
}

export interface ExecOptions {
	cwd?: string;
	timeout?: number;
	signal?: AbortSignal;
}

export type Exec = (command: string, args: string[], options?: ExecOptions) => Promise<ExecResult>;

/** A here-document, often feeding a script or a file. Checked on the raw command: its body is not quoted. */
const HEREDOC = /<<-?\s*['"]?[A-Za-z_]/;

/** Patterns that apply to the whole command, quotes already removed. */
const MUTATING: RegExp[] = [
	/(?:^|[^0-9&])>{1,2}\s*(?!\/dev\/null|[(\]]|&)(?=\S)/, // > and >> to a target other than /dev/null
	/&>>?\s*(?!\/dev\/null)(?=\S)/,
	/\b(?:sed|perl|gawk)\b[^|;&]*\s-[a-zA-Z]*i[a-zA-Z]*\b/, // in-place editing
	/\b(?:git|hg|svn)\s+(?:-C\s+\S+\s+)?(?:apply|am|checkout|switch|restore|stash|merge|rebase|reset|pull|commit|add|rm|mv|revert|cherry-pick|clean|init|clone)\b/,
	/\b(?:npm|pnpm|yarn|pip|pip3|uv|cargo|go)\s+(?:install|add|i|update|up|upgrade|remove|rm|uninstall|init|link|dedupe|get)\b/,
	/\b(?:python[0-9.]*|node|ruby|perl|php)\b.*(?:\S+\.(?:py|js|mjs|cjs|rb|pl|php)\b|-c\b|--eval\b|-e\b)/,
];

/** Programs that change the files they are given. Only the program word of a command counts. */
const FILE_OPS = new Set([
	"tee", "sponge", "patch", "rm", "mv", "cp", "ln", "touch", "mkdir", "rmdir", "install",
	"truncate", "fallocate", "chmod", "chown", "dd", "shred", "gunzip",
	"emacs", "emacsclient", // can save or append through the running instance
]);

/** What may stand in front of a program: sudo, env, loop keywords, variable assignments. */
const LEADS = /^(?:(?:sudo|do|then|else|time|exec|nohup|command|builtin|nice|if|while|until|env|[A-Za-z_][A-Za-z0-9_]*=\S*)\s+)*/;

/** The program that find runs for each file: find . -name x -exec rm {} + */
const FIND_RUNS = /-(?:exec|execdir|ok|okdir)\s+(\S+)/;

interface SimpleCommand {
	program: string;
	args: string;
}

/** The program word and arguments of each simple command in TEXT, quotes already removed. */
function simpleCommands(text: string): SimpleCommand[] {
	const commands: SimpleCommand[] = [];
	for (const part of text.split(/&&|\|\||;|\n|\||[(){}]/)) {
		const match = /^(\S+)\s*(.*)$/.exec(part.trim().replace(LEADS, "").trim());
		if (match) commands.push({ program: basename(match[1]), args: match[2] });
	}
	return commands;
}

/**
 * The option words at the start of ARGS. With DASHLESS-FIRST, the first word
 * may be a tar option group written without its dash (czf, tvf). Short
 * options come back joined ("tvf"), long ones as written ("--list").
 */
function leadingOptions(words: string[], dashlessFirst: boolean): { short: string; long: string[] } {
	const short: string[] = [];
	const long: string[] = [];
	for (let index = 0; index < words.length; index++) {
		const word = words[index];
		if (word.startsWith("--")) long.push(word);
		else if (word.startsWith("-") && word.length > 1) short.push(word.slice(1).split("=")[0]);
		else if (index === 0 && dashlessFirst && /^[A-Za-z]{1,6}$/.test(word)) short.push(word);
		else break;
	}
	return { short: short.join(""), long };
}

/**
 * tar, unzip and 7z change files only with a write mode (create, append,
 * update, extract, add, delete). Listing, testing or printing is read-only:
 * tar -tvf, unzip -l, 7z l. Anything else counts as a write.
 */
function archiveWrites(tool: string, args: string): boolean {
	if (tool !== "tar" && tool !== "unzip" && tool !== "7z") return false;
	const words = args.trim().split(/\s+/).filter(Boolean);
	const { short, long } = leadingOptions(words, tool === "tar");
	if (long.includes("--version") || long.includes("--help")) return false;
	if (tool === "tar") {
		const writes = /[cruxA]/.test(short) || long.some((option) => /create|append|update|extract|delete|diff/.test(option));
		const lists = short.includes("t") || long.includes("--list");
		return writes || !lists;
	}
	if (tool === "unzip") {
		return /[xd]/.test(short) || !/[lptv]/.test(short);
	}
	const subcommand = words[0] ?? "";
	return subcommand !== "" && !/^[lti]$/.test(subcommand);
}

/**
 * True when a shell command looks like it changes files, so a checkpoint
 * should precede it. Only a command's program word makes it a file operation:
 * `git diff -- emacs` is not Emacs, `grep install` is not an install.
 */
export function looksMutating(command: string): boolean {
	// Discard the common noise forms first so they cannot match the redirect rule.
	const text = command.replace(/\d?>>?\s*\/dev\/null/g, "");
	// Quoted strings are data, not commands: echo "rm -rf", git commit -m "add > remove",
	// echo "cli.md: install". A redirect inside "$(...)" is missed; accepted.
	const bare = text.replace(/'[^'\n]*'|"(?:[^"\\\n]|\\.)*"/g, '""');
	if (HEREDOC.test(text) || MUTATING.some((pattern) => pattern.test(bare))) return true;
	for (const { program, args } of simpleCommands(bare)) {
		// xargs and find -exec run a second program; that one decides as well.
		const runs = program === "xargs" ? args.split(/\s+/).find((word) => word && !word.startsWith("-")) : FIND_RUNS.exec(args)?.[1];
		if (FILE_OPS.has(program) || (runs !== undefined && FILE_OPS.has(basename(runs))) || archiveWrites(program, args)) return true;
	}
	return false;
}

export type EnsureStatus = "created" | "reused" | "skipped";

export interface EnsureResult {
	status: EnsureStatus;
	ref?: string;
	oid?: string;
	/** Set when the checkpoint was required but failed; the caller stops and reports it. */
	error?: string;
}

export class CheckpointTracker {
	private doneThisRun = new Set<string>();
	private last = new Map<string, { state: string; ref: string; oid: string }>();

	/** Call when a new run starts: the next write in each repository gets its own checkpoint. */
	beginRun(): void {
		this.doneThisRun.clear();
	}

	/** The top-level directory of the Git repository holding DIR, when it has a commit; else undefined. */
	async repoWithHead(dir: string, exec: Exec): Promise<string | undefined> {
		const top = await exec("git", ["-C", dir, "rev-parse", "--show-toplevel"], { timeout: 5000 });
		const root = top.stdout.trim();
		if (top.code !== 0 || !root) return undefined;
		const head = await exec("git", ["-C", root, "rev-parse", "--verify", "--quiet", "HEAD"], { timeout: 5000 });
		return head.code === 0 && head.stdout.trim() ? root : undefined;
	}

	/**
	 * Make sure ROOT has a checkpoint from before this run's edits, through
	 * SCRIPT (checkpoint.sh, run with ROOT as its working directory). A failed
	 * attempt stays pending, so every later edit in the run retries it and is
	 * blocked again while it keeps failing.
	 */
	async ensure(root: string, script: string, exec: Exec): Promise<EnsureResult> {
		if (this.doneThisRun.has(root)) return { status: "skipped" };

		// --no-optional-locks: do not take the index lock just to refresh stat info.
		const git = (args: string[]) => ["--no-optional-locks", "-C", root, ...args];
		const [head, status] = await Promise.all([
			exec("git", git(["rev-parse", "HEAD"]), { timeout: 5000 }),
			exec("git", git(["status", "--porcelain=v1"]), { timeout: 15000 }),
		]);
		if (head.code !== 0 || status.code !== 0) {
			return { status: "skipped", error: head.stderr.trim() || status.stderr.trim() || "git did not report the repository state" };
		}
		const state = `${head.stdout}\n${status.stdout}`;
		const previous = this.last.get(root);
		if (previous && previous.state === state) {
			this.doneThisRun.add(root);
			return { status: "reused", ref: previous.ref, oid: previous.oid };
		}

		const run = await exec("bash", [script], { cwd: root, timeout: 30000 });
		if (run.code !== 0) {
			return { status: "skipped", error: run.stderr.trim() || run.stdout.trim() || `exit status ${run.code}` };
		}
		const [ref, oid] = run.stdout.trim().split(/\s+/);
		if (!ref?.startsWith("refs/pi/checkpoints/") || !oid) {
			return { status: "skipped", error: `unexpected output from ${script}: ${run.stdout.trim()}` };
		}
		this.doneThisRun.add(root);
		this.last.set(root, { state, ref, oid });
		return { status: "created", ref, oid };
	}
}

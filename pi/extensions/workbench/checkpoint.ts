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

/** A word in command position: at the start or right after a separator, then a blank. */
const COMMAND = "(?:^|[\\s;&|])";

/** A here-document, often feeding a script or a file. Checked on the raw command: its body is not quoted. */
const HEREDOC = /<<-?\s*['"]?[A-Za-z_]/;

const MUTATING: RegExp[] = [
	/(?:^|[^0-9&])>{1,2}\s*(?!\/dev\/null|[(\]]|&)(?=\S)/, // > and >> to a target other than /dev/null
	/&>>?\s*(?!\/dev\/null)(?=\S)/,
	new RegExp(`${COMMAND}(?:tee|sponge|patch|rm|mv|cp|ln|touch|mkdir|rmdir|install|truncate|fallocate|chmod|chown|dd|shred)\\s`),
	/\b(?:sed|perl|gawk)\b[^|;&]*\s-[a-zA-Z]*i[a-zA-Z]*\b/, // in-place editing
	/\b(?:git|hg|svn)\s+(?:-C\s+\S+\s+)?(?:apply|am|checkout|switch|restore|stash|merge|rebase|reset|pull|commit|add|rm|mv|revert|cherry-pick|clean|init|clone)\b/,
	/\b(?:npm|pnpm|yarn|pip|pip3|uv|cargo|go)\s+(?:install|add|i|update|up|upgrade|remove|rm|uninstall|init|link|dedupe|get)\b/,
	new RegExp(`${COMMAND}(?:tar|unzip|7z|gunzip)\\s`),
	new RegExp(`${COMMAND}emacs(?:client)?\\s`), // can save or append through the running instance
	/\b(?:python[0-9.]*|node|ruby|perl|php)\b.*(?:\S+\.(?:py|js|mjs|cjs|rb|pl|php)\b|-c\b|--eval\b|-e\b)/,
];

/** True when a shell command looks like it changes files, so a checkpoint should precede it. */
export function looksMutating(command: string): boolean {
	// Discard the common noise forms first so they cannot match the redirect rule.
	const text = command.replace(/\d?>>?\s*\/dev\/null/g, "");
	// Quoted strings are data, not commands: echo "rm -rf", git commit -m "add > remove",
	// echo "cli.md: install". A redirect inside "$(...)" is missed; accepted.
	const bare = text.replace(/'[^'\n]*'|"(?:[^"\\\n]|\\.)*"/g, '""');
	return HEREDOC.test(text) || MUTATING.some((pattern) => pattern.test(bare));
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

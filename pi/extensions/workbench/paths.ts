/**
 * Path rules for the workbench extension.
 *
 * `findProtected` answers for one path (read, edit, write, grep, find, ls).
 * `protectedMentions` reads a shell command as text and reports the protected
 * paths it names. `sweepMentions` reports commands that read or copy a whole
 * directory that contains a protected path (find -exec, xargs, tar, rsync).
 * All of them follow `cd` and the common direct forms only. They guard against
 * accidents, not against intent: they do not see through variables, symlinks
 * created on the fly, or scripts that open a file themselves.
 */

import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

export interface ProtectedEntry {
	/** Absolute path with symlinks in its existing part resolved; no trailing slash. */
	path: string;
	/** The path as configured, for messages. */
	label: string;
	/** True for a directory: everything below it is protected as well. */
	directory: boolean;
}

export interface MentionHit {
	entry: ProtectedEntry;
	form: string;
}

export function expandHome(path: string): string {
	if (path === "~") return homedir();
	if (path.startsWith("~/")) return join(homedir(), path.slice(2));
	return path;
}

/** Resolve PATH as a shell would from CWD: ~, $HOME, a leading @, relative segments. */
export function toAbsolute(path: string, cwd: string): string {
	let p = path.trim();
	if (p.startsWith("@")) p = p.slice(1);
	p = p.replace(/^\$\{HOME\}(?=\/|$)/, homedir()).replace(/^\$HOME(?=\/|$)/, homedir());
	p = expandHome(p);
	return isAbsolute(p) ? resolve(p) : resolve(cwd || ".", p);
}

/** Follow symlinks in the part of PATH that exists and keep the rest, so aliases compare equal. */
export function canonicalize(path: string): string {
	const tail: string[] = [];
	let current = path;
	for (;;) {
		try {
			const real = realpathSync(current);
			return tail.length ? join(real, ...tail) : real;
		} catch {
			const parent = dirname(current);
			if (parent === current) return path;
			tail.unshift(basename(current));
			current = parent;
		}
	}
}

export function loadProtectedEntries(paths: string[]): ProtectedEntry[] {
	return paths.map((label) => {
		const expanded = expandHome(label);
		const directory = label.endsWith("/");
		const path = canonicalize(directory ? expanded.replace(/\/+$/, "") : expanded);
		return { path, label, directory };
	});
}

/** True when ABSOLUTE is ENTRY itself or, for a directory entry, lies below it. */
function coveredBy(absolute: string, entry: ProtectedEntry): boolean {
	return absolute === entry.path || (entry.directory && absolute.startsWith(entry.path + sep));
}

/** True when ABSOLUTE-DIR is ENTRY itself or a directory above it. */
function covers(dir: string, entry: ProtectedEntry): boolean {
	return entry.path === dir || entry.path.startsWith(dir + sep);
}

/** The entry PATH is equal to or lies below, after resolving it from CWD; undefined when none. */
export function findProtected(path: string, cwd: string, entries: ProtectedEntry[]): ProtectedEntry | undefined {
	const absolute = canonicalize(toAbsolute(path, cwd));
	return entries.find((entry) => coveredBy(absolute, entry));
}

/** True when PATH is a directory at or above a protected path, so a recursive search could reach it. */
export function containsProtected(path: string, cwd: string, entries: ProtectedEntry[]): boolean {
	const absolute = canonicalize(toAbsolute(path, cwd));
	return entries.some((entry) => covers(absolute, entry));
}

/** Turn a file-name glob such as `*authinfo*` or `id_???` into an anchored RegExp. */
function globToRegExp(glob: string): RegExp | undefined {
	let pattern = "";
	for (const ch of glob) {
		if (ch === "*" || ch === "?" || ch === "[" || ch === "]") pattern += ch === "*" ? ".*" : ch === "?" ? "." : ch;
		else pattern += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	}
	try {
		return new RegExp(`^${pattern}$`);
	} catch {
		return undefined;
	}
}

/** The command with $HOME written out, so ~ and $HOME compare equal. */
export function shellText(command: string): string {
	const home = homedir();
	return command.replace(/\$\{HOME\}/g, home).replace(/\$HOME(?=\/|\s|$)/g, home);
}

/** Shell word split: blanks and quoting; `=` separates --option=value. */
const TOKEN_SPLIT = /[\s'"`=]+/;
const SEGMENT_SPLIT = /&&|\|\||;|\n|\|/;
const CD = /^cd(?:\s+(.+))?$/;

/** The command with $HOME written out, split where the shell starts a new command. */
function shellSegments(command: string): string[] {
	return shellText(command).split(SEGMENT_SPLIT);
}

/** Where `cd` in SEGMENT leaves the shell, given it started in DIR; undefined for any other command. */
function cdTarget(segment: string, dir: string): string | undefined {
	const cd = CD.exec(segment.trim());
	if (!cd) return undefined;
	const target = cd[1]?.trim().replace(/^["']|["']$/g, "");
	// `cd -` and a bare `cd` go back or home; assume home, the likelier risk.
	return target && target !== "-" ? toAbsolute(target, dir) : homedir();
}

/** Directories a command runs in, in order: CWD and every directory a `cd` in it moves to. */
export function commandDirectories(command: string, cwd: string): string[] {
	const dirs = [cwd];
	let dir = cwd;
	for (const segment of shellSegments(command)) {
		const next = cdTarget(segment, dir);
		if (next) {
			dirs.push(next);
			dir = next;
		}
	}
	return [...new Set(dirs)];
}

/** An argument attached to a short option is its own form: git -C~/.ssh, tar -f~/.authinfo.gpg. */
function candidateForms(token: string): string[] {
	return /^-[A-Za-z].+/.test(token) ? [token, token.slice(2)] : [token];
}

/**
 * The protected paths a shell command names, each with the form it was written
 * in. CWD is where the command starts; `cd` inside the command is followed.
 */
export function protectedMentions(command: string, cwd: string, entries: ProtectedEntry[]): MentionHit[] {
	const hits = new Map<string, MentionHit>();
	const hit = (entry: ProtectedEntry, form: string) => {
		if (!hits.has(entry.path)) hits.set(entry.path, { entry, form });
	};

	let dir = cwd;
	for (const rawSegment of shellSegments(command)) {
		const segment = rawSegment.trim();
		const next = cdTarget(segment, dir);
		if (next) {
			dir = next;
			continue;
		}
		for (const token of segment.split(TOKEN_SPLIT)) {
			for (const form of candidateForms(token)) {
				const candidate = form.replace(/[),]+$/, "");
				if (candidate.length < 2) continue;

				const glob = candidate.search(/[*?[]/);
				if (glob > 0) {
					// A pattern with a directory part reaches everything under its literal
					// prefix (~/.authinfo*), or lies itself inside a protected directory (~/.ssh/id_???).
					const prefix = toAbsolute(candidate.slice(0, glob), dir);
					const inside = findProtected(prefix, dir, entries);
					for (const entry of entries) {
						if (entry.path.startsWith(prefix) || entry === inside) hit(entry, candidate);
					}
				}
				if (glob >= 0) {
					// Without a slash the pattern is a file name to match anywhere: find -name '*authinfo*', cat auth*
					if (!/[\\/]/.test(candidate) && candidate.replace(/[*?[\]]/g, "").length >= 4) {
						const pattern = globToRegExp(candidate);
						if (pattern) {
							for (const entry of entries) {
								if (!entry.directory && pattern.test(basename(entry.path))) hit(entry, candidate);
							}
						}
					}
					continue;
				}

				const direct = findProtected(candidate, dir, entries);
				if (direct) {
					hit(direct, candidate);
					continue;
				}
				// git <revision>:<path> names a file relative to the repository root, which
				// is usually CWD: git show HEAD:private.org
				const revisionPath = /^[A-Za-z0-9_~^./-]+:(.+)$/.exec(candidate);
				if (revisionPath && !revisionPath[1].startsWith("/")) {
					const viaRevision = findProtected(revisionPath[1], dir, entries);
					if (viaRevision) {
						hit(viaRevision, candidate);
						continue;
					}
				}
				// A bare file name that is a protected file's name: find ~ -name authinfo.gpg -exec cat {} +
				if (!/[\\/]/.test(candidate)) {
					for (const entry of entries) {
						if (!entry.directory && basename(entry.path) === candidate) hit(entry, candidate);
					}
				}
			}
		}
	}
	return [...hits.values()];
}

/** find options that act on each file found, so its contents leave the file. */
const FIND_ACTS = /\s-(?:exec|ok|execok|delete|fprint\d?|fls)\b/;

/** Operands of SEGMENT (words that are not options) that lie above a protected path. */
function sweptOperands(args: string[], dir: string, entries: ProtectedEntry[]): string[] {
	return args
		.filter((arg) => !/^[-(!]/.test(arg))
		.filter((operand) => containsProtected(operand, dir, entries));
}

/**
 * Directory arguments of commands that read or copy every file below a
 * directory holding a protected path: find with -exec or -delete, xargs fed by
 * such a find in the same pipeline, and recursive copies (tar, rsync, cp -r,
 * scp -r). A plain recursive content search is not listed; its output is
 * filtered instead (see filter.ts).
 */
export function sweepMentions(command: string, cwd: string, entries: ProtectedEntry[]): string[] {
	const forms: string[] = [];
	let dir = cwd;
	let findOutput: string | undefined; // directory a find without -exec is listing, for a later xargs in the same pipeline

	const parts = shellText(command).split(/(&&|\|\||;|\n|\|)/);
	for (let index = 0; index < parts.length; index += 2) {
		const separator = index > 0 ? parts[index - 1] : undefined;
		if (separator && separator !== "|") findOutput = undefined;
		const segment = parts[index].trim();
		if (!segment) continue;
		const next = cdTarget(segment, dir);
		if (next) {
			dir = next;
			continue;
		}
		const [program, ...args] = segment.split(TOKEN_SPLIT).filter(Boolean);
		if (!program) continue;
		const name = basename(program);
		const swept = sweptOperands(args, dir, entries);

		if (name === "find") {
			if (FIND_ACTS.test(segment)) forms.push(...swept);
			else findOutput = swept[0];
		} else if (name === "xargs" && findOutput) {
			forms.push(`xargs after find over ${findOutput}`);
			findOutput = undefined;
		} else if (name === "rsync" || name === "tar" || ((name === "scp" || name === "cp") && /\s-[a-zA-Z]*[rRa]\b/.test(segment))) {
			forms.push(...swept);
		}
	}
	return [...new Set(forms)];
}

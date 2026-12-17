/**
 * Output filters for the workbench extension. Searches over a directory that
 * contains a protected path would otherwise quote the protected files' lines
 * (grep -rn, rg, git grep), although the command never named them. Each line
 * of such output starts with the file it came from; lines from protected paths
 * are dropped and the removal is announced.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { commandDirectories, containsProtected, findProtected, type ProtectedEntry } from "./paths.ts";

/** Search programs whose output lines begin with a file path. */
const SEARCH_COMMAND = /\b(?:grep|egrep|fgrep|rg|ag|ack)\b/;

/** The file a search output line came from, or undefined for any other line. */
function outputPath(line: string): string | undefined {
	let match = /^(.+?):\d+(?::|-)/.exec(line); // grep -n, rg: path:12:text, path:12- context
	if (match) return match[1];
	match = /^(.+?)-\d+-(?:\s|$)/.exec(line); // grep -n -C: path-12- context
	if (match) return match[1];
	match = /^Binary file (.+?) matches$/.exec(line);
	if (match) return match[1];
	match = /^(\S+?):\S/.exec(line); // grep without -n: path:text
	if (match) return match[1];
	return undefined;
}

function fromProtectedFile(path: string, bases: string[], entries: ProtectedEntry[]): boolean {
	for (const base of bases) {
		if (findProtected(path, base, entries)) return true;
	}
	// A bare file name is relative to a search directory we may not know, so it
	// counts only when that name is protected below one of the command's directories.
	if (!/[\\/]/.test(path)) {
		const name = basename(path);
		return entries.some(
			(entry) =>
				!entry.directory &&
				basename(entry.path) === name &&
				bases.some((base) => entry.path === base || entry.path.startsWith(base + "/")),
		);
	}
	return false;
}

function dropProtectedLines(text: string, bases: string[], entries: ProtectedEntry[], linePath: (line: string) => string | undefined): string | undefined {
	const lines = text.split("\n");
	const trailingNewline = lines.length > 1 && lines[lines.length - 1] === "";
	if (trailingNewline) lines.pop();
	let removed = 0;
	const kept = lines.filter((line) => {
		const path = linePath(line);
		if (path === undefined) return true;
		if (fromProtectedFile(path, bases, entries)) {
			removed += 1;
			return false;
		}
		return true;
	});
	if (removed === 0) return undefined;
	kept.push(`[${removed} line(s) from protected paths removed by the workbench guard]`);
	return kept.join("\n");
}

/**
 * Filter the result of the grep or find tool. SEARCHPATH is the tool's `path`
 * argument (undefined for the default, the working directory). Returns the new
 * text, or undefined when nothing needed removing.
 */
export function filterSearchOutput(
	tool: "grep" | "find",
	text: string,
	searchPath: string | undefined,
	cwd: string,
	entries: ProtectedEntry[],
): string | undefined {
	const base = resolve(cwd, searchPath ?? ".");
	if (!containsProtected(base, cwd, entries)) return undefined;
	const bases = [base];
	return tool === "grep"
		? dropProtectedLines(text, bases, entries, outputPath)
		: dropProtectedLines(text, bases, entries, (line) => (line === "" || line.startsWith("[") ? undefined : line));
}

/**
 * Filter the output of a bash search command (grep, rg, ...) that ran from CWD.
 * Relative paths in the output resolve against every directory the command
 * runs in. Returns the new text, or undefined when nothing needed removing.
 */
export function filterCommandOutput(command: string, text: string, cwd: string, entries: ProtectedEntry[]): string | undefined {
	if (!SEARCH_COMMAND.test(command)) return undefined;
	const bases = commandDirectories(command, cwd).filter((dir) => containsProtected(dir, cwd, entries));
	if (bases.length === 0) return undefined;
	return dropProtectedLines(text, bases, entries, outputPath);
}

/** Apply the same filter to a file holding the untruncated output, when there is one. */
export function filterCommandOutputFile(command: string, file: string | undefined, cwd: string, entries: ProtectedEntry[]): void {
	if (!file) return;
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return;
	}
	const filtered = filterCommandOutput(command, text, cwd, entries);
	if (filtered !== undefined) {
		try {
			writeFileSync(file, filtered);
		} catch {
			// The model still only sees the filtered content.
		}
	}
}

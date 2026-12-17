// Run: node --test ~/projects/RedZakuII/pi/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { filterCommandOutput, filterCommandOutputFile, filterSearchOutput } from "../extensions/workbench/filter.ts";
import { protectedPaths } from "../extensions/workbench/config.ts";
import { loadProtectedEntries } from "../extensions/workbench/paths.ts";

function fixture() {
	const root = mkdtempSync(join(tmpdir(), "workbench-test-"));
	const home = join(root, "home");
	const org = join(home, "org");
	const agent = join(home, ".pi", "agent");
	mkdirSync(org, { recursive: true });
	mkdirSync(agent, { recursive: true });
	const priv = join(org, "private.org");
	writeFileSync(priv, "x");
	writeFileSync(join(org, "tasks.org"), "x");
	mkdirSync(join(org, "sub"));
	const auth = join(agent, "auth.json");
	writeFileSync(auth, "x");
	writeFileSync(join(root, "auth.json"), "x");
	const entries = loadProtectedEntries([priv, auth]);
	return { root, home, org, agent, priv, entries, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test("filterSearchOutput drops protected lines from grep and find tool results", () => {
	const f = fixture();
	try {
		const grep = ["tasks.org:12: secret word", "private.org:1: DECOY LINE", "private.org-2- DECOY CONTEXT", "", "[limit reached]"].join("\n");
		assert.equal(
			filterSearchOutput("grep", grep, f.org, f.home, f.entries),
			["tasks.org:12: secret word", "", "[limit reached]", "[2 line(s) from protected paths removed by the workbench guard]"].join("\n"),
		);
		// Relative result paths resolve against the search directory, not the cwd.
		assert.match(filterSearchOutput("grep", "private.org:1: DECOY", undefined, f.org, f.entries) ?? "", /removed/);
		const find = ["tasks.org", "private.org", "sub/x.org"].join("\n");
		assert.equal(
			filterSearchOutput("find", find, f.org, f.home, f.entries),
			["tasks.org", "sub/x.org", "[1 line(s) from protected paths removed by the workbench guard]"].join("\n"),
		);
		assert.match(filterSearchOutput("find", `${f.priv}\n${join(f.org, "tasks.org")}`, f.root, f.root, f.entries) ?? "", /removed/);
		// A search that cannot reach a protected path is left alone.
		const other = join(f.root, "elsewhere");
		mkdirSync(other);
		assert.equal(filterSearchOutput("grep", "a:1: b", other, f.root, f.entries), undefined);
	} finally {
		f.cleanup();
	}
});

test("filterCommandOutput strips protected lines from bash searches, wherever they ran", () => {
	const f = fixture();
	try {
		// Absolute result paths from a search of ~/org, run from anywhere.
		assert.equal(
			filterCommandOutput(`grep -rn "DECOY-LINE" ${f.org}`, `${f.priv}:2:DECOY-LINE-ONE\n${f.org}/tasks.org:3:todo\n`, f.root, f.entries),
			`${f.org}/tasks.org:3:todo\n[1 line(s) from protected paths removed by the workbench guard]`,
		);
		// Relative result paths after a cd, with and without line numbers, and context lines.
		const relative = ["private.org:2:DECOY", "tasks.org:todo", "private.org-3- context", "Binary file private.org matches", "plain: text"];
		assert.equal(
			filterCommandOutput("rg -n -C 1 DECOY .", relative.join("\n"), f.org, f.entries),
			["tasks.org:todo", "plain: text", "[3 line(s) from protected paths removed by the workbench guard]"].join("\n"),
		);
		// A bare protected file name counts only below a directory the command runs in.
		assert.equal(filterCommandOutput("rg key .", "auth.json:1:x\nsrc/auth.json:2:y\n", f.agent, f.entries), "src/auth.json:2:y\n[1 line(s) from protected paths removed by the workbench guard]");
		const elsewhere = join(f.root, "elsewhere");
		mkdirSync(elsewhere);
		writeFileSync(join(elsewhere, "auth.json"), "x");
		assert.equal(filterCommandOutput("rg key .", "auth.json:1:x\n", elsewhere, f.entries), undefined);
	} finally {
		f.cleanup();
	}
});

test("filterCommandOutput leaves non-search commands and untouched directories alone", () => {
	const f = fixture();
	try {
		assert.equal(filterCommandOutput("cat notes.txt", `${f.priv}:2:looks like a search line`, f.org, f.entries), undefined);
		assert.equal(filterCommandOutput("grep -rn x .", "tasks.org:1:nothing protected here\n", f.org, f.entries), undefined);
		assert.equal(filterCommandOutput("grep -rn x .", "tasks.org:1:x\n", f.root, f.entries), undefined);
	} finally {
		f.cleanup();
	}
});

test("filterCommandOutputFile rewrites the saved full output the same way", () => {
	const f = fixture();
	try {
		const file = join(f.root, "full-output.txt");
		writeFileSync(file, `${f.priv}:2:DECOY\n${f.org}/tasks.org:3:todo\n`);
		filterCommandOutputFile(`rg DECOY ${f.org}`, file, f.root, f.entries);
		assert.equal(readFileSync(file, "utf8"), `${f.org}/tasks.org:3:todo\n[1 line(s) from protected paths removed by the workbench guard]`);
		filterCommandOutputFile("cat x", undefined, f.root, f.entries);
		filterCommandOutputFile("cat x", join(f.root, "missing"), f.root, f.entries);
	} finally {
		f.cleanup();
	}
});

test("the default protected list loads to real home paths", () => {
	const entries = loadProtectedEntries(protectedPaths);
	assert.equal(new Set(entries.map((entry) => entry.path)).size, entries.length);
	assert.equal(entries.find((entry) => entry.label === "~/.ssh/")?.directory, true);
	assert.equal(entries.find((entry) => entry.label === "~/.authinfo.gpg")?.directory, false);
	for (const entry of entries) assert.ok(entry.path.startsWith(homedir()), entry.label);
});

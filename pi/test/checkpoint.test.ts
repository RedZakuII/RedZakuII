// Run: node --test ~/projects/RedZakuII/pi/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { CheckpointTracker, looksMutating, type Exec } from "../extensions/workbench/checkpoint.ts";

test("looksMutating flags file-changing commands", () => {
	for (const command of [
		"echo x > out.txt",
		"echo x 2>/dev/null > out.txt",
		"echo x >> out.txt",
		"make build &> build.log",
		"cat <<'EOF' > notes.md\nhello\nEOF",
		"python3 - <<'EOF'\nprint(1)\nEOF",
		"sed -i 's/a/b/' file",
		"perl -pi -e s/a/b/ file",
		"rm -rf build",
		"git commit -am 'x'",
		"git -C ~/org add -A",
		"python3 ~/.pi/agent/workbench/emacs.py capture",
		"node -e \"require('fs').writeFileSync('x', '')\"",
		"tee /etc/hosts",
		"emacsclient -e '(my/pi-buffers)'",
		"touch a && mv a b",
		"pnpm add -g foo",
		"unzip -q x.zip",
		"echo \"$(date)\" > log.txt",
		"printf 'x\n' | tee \"my file.txt\"",
		"tar czf x.tgz ~/org",
		"tar xf x.tar -C /tmp",
		"tar --create --file=x.tgz .",
		"unzip x.zip",
		"unzip -d out x.zip",
		"7z x x.7z",
		"7z a x.7z dir",
		"gunzip x.gz",
		"sudo rm -rf build",
		"FOO=1 rm x",
		"for f in *.tmp; do rm \"$f\"; done",
		"find . -name x -exec rm {} +",
		"find . -name '*.tmp' -print0 | xargs -0 rm",
		"/usr/bin/install -m 644 a b",
		"time cp a b",
	]) {
		assert.equal(looksMutating(command), true, command);
	}
});

test("looksMutating passes read-only commands", () => {
	for (const command of [
		"ls -la",
		"git status --short",
		"git log --oneline",
		"cat ~/.emacs.d/init.el",
		"echo x 2>/dev/null",
		"make --version",
		"python3 --version",
		"node --version",
		"date '+%Y-%m-%d %H:%M %A %Z'",
		"rg -n 'checkpoint' ~/org",
		// Quoted words are data, not commands.
		"echo \"=== cli.md: install ===\"",
		"git log --oneline --grep=\"rm -rf everything > /dev/null\" | cat",
		"echo 'a > b' && echo \"touch x\"",
		"echo \"cp: skipped\" | grep -c skipped",
		// Listing or testing an archive reads it.
		"tar tzf ~/.pi/agent/archive/before-pi-package.tar.gz",
		"tar -tvf x.tar | head",
		"tar --version",
		"unzip -l x.zip",
		"unzip -t x.zip",
		"unzip -p x.zip notes.txt",
		"7z l x.7z",
		"7z t x.7z",
		// Only a command's program word counts; a path or argument named like a tool is data.
		"git diff -- emacs | sed -n '1,120p'",
		"grep -rn install .",
		"ls -la ~/org/install",
		"cat notes.txt | grep -c rm",
		"man rm",
		"echo done && ls",
		"find . -name '*.org' -exec cat {} +",
		"time ls -la",
	]) {
		assert.equal(looksMutating(command), false, command);
	}
});

/** An exec that answers for one repository, running SCRIPT when asked. */
function fakeRepo(root: string, scriptOutcome: { code: number; stdout: string; stderr: string }) {
	let status = " M tasks.org";
	const exec: Exec = async (command, args) => {
		if (command === "git" && args.includes("--show-toplevel")) return { stdout: `${root}\n`, stderr: "", code: 0 };
		if (command === "git" && args.includes("--verify")) return { stdout: "head-oid\n", stderr: "", code: 0 };
		if (command === "git" && args.includes("status")) return { stdout: status, stderr: "", code: 0 };
		if (command === "git" && args.includes("HEAD")) return { stdout: "head-oid\n", stderr: "", code: 0 };
		if (command === "bash") return scriptOutcome;
		return { stdout: "", stderr: `unexpected ${command}`, code: 127 };
	};
	return { exec, setStatus: (s: string) => (status = s) };
}

test("tracker checkpoints once per run and reuses an unchanged ref", async () => {
	const script = { code: 0, stdout: "refs/pi/checkpoints/20260101T000000Z-1 0123456789abcdef0123456789abcdef01234567 (tracked files only)\n", stderr: "" };
	const repo = fakeRepo("/repo", script);
	const tracker = new CheckpointTracker();

	const first = await tracker.ensure("/repo", "~/x/checkpoint.sh", repo.exec);
	assert.equal(first.status, "created");
	assert.equal(first.ref, "refs/pi/checkpoints/20260101T000000Z-1");

	assert.equal((await tracker.ensure("/repo", "~/x/checkpoint.sh", repo.exec)).status, "skipped");

	tracker.beginRun();
	assert.equal((await tracker.ensure("/repo", "~/x/checkpoint.sh", repo.exec)).status, "reused");

	tracker.beginRun();
	repo.setStatus(" M tasks.org\n?? new.org");
	const second = await tracker.ensure("/repo", "~/x/checkpoint.sh", repo.exec);
	assert.equal(second.status, "created");
});

test("a failed checkpoint stays pending and is reported each time", async () => {
	const repo = fakeRepo("/repo", { code: 1, stdout: "", stderr: "fatal: not a git repository" });
	const tracker = new CheckpointTracker();
	for (let attempt = 0; attempt < 2; attempt++) {
		const result = await tracker.ensure("/repo", "~/x/checkpoint.sh", repo.exec);
		assert.equal(result.status, "skipped");
		assert.match(result.error ?? "", /fatal: not a git repository/);
	}
	assert.equal((await tracker.repoWithHead("/repo", repo.exec)), "/repo");
});

test("unexpected script output is an error, never a silent pass", async () => {
	const repo = fakeRepo("/repo", { code: 0, stdout: "something else\n", stderr: "" });
	const result = await new CheckpointTracker().ensure("/repo", "~/x/checkpoint.sh", repo.exec);
	assert.match(result.error ?? "", /unexpected output/);
});

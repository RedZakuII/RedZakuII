// Run: node --test ~/projects/RedZakuII/pi/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { homedir } from "node:os";
import { canonicalize, commandDirectories, containsProtected, findProtected, loadProtectedEntries, protectedMentions, sweepMentions, toAbsolute } from "../extensions/workbench/paths.ts";

function fixture() {
	const root = mkdtempSync(join(tmpdir(), "workbench-test-"));
	const home = join(root, "home");
	const org = join(home, "org");
	mkdirSync(org, { recursive: true });
	const secret = join(home, ".authinfo.gpg");
	writeFileSync(secret, "x");
	const ssh = join(home, ".ssh");
	mkdirSync(ssh);
	writeFileSync(join(ssh, "id_ed25519"), "x");
	const priv = join(org, "private.org");
	writeFileSync(priv, "x");
	const alias = join(root, "alias");
	symlinkSync(home, alias);
	const entries = loadProtectedEntries([priv, secret, join(home, ".mbsyncrc"), `${ssh}/`]);
	return { root, home, org, secret, ssh, priv, alias, entries, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test("toAbsolute follows ~, $HOME, @ and relative forms", () => {
	const f = fixture();
	try {
	// ~ and $HOME follow the real home directory, wherever the test files live.
		assert.equal(toAbsolute("~/org/x.org", "/elsewhere"), join(homedir(), "org", "x.org"));
		assert.equal(toAbsolute("$HOME/org/x.org", "/elsewhere"), join(homedir(), "org", "x.org"));
		assert.equal(toAbsolute("${HOME}/org/x.org", "/elsewhere"), join(homedir(), "org", "x.org"));
		assert.equal(toAbsolute("@tasks.org", f.org), join(f.org, "tasks.org"));
		assert.equal(toAbsolute("../.authinfo.gpg", f.org), f.secret);
	} finally {
		f.cleanup();
	}
});

test("findProtected matches the file, anything below a directory, and symlink aliases only", () => {
	const f = fixture();
	try {
		assert.equal(findProtected(f.secret, "/", f.entries)?.label, f.secret);
		assert.equal(findProtected(".authinfo.gpg", f.home, f.entries)?.path, f.secret);
		assert.equal(findProtected("id_ed25519", `${f.home}/.ssh`, f.entries)?.path, f.ssh);
		assert.equal(findProtected(join(f.alias, ".authinfo.gpg"), "/", f.entries)?.path, f.secret);
		assert.equal(canonicalize(join(f.alias, "missing", "x")), join(f.home, "missing", "x"));
		assert.equal(findProtected(`${f.secret}.bak`, "/", f.entries), undefined);
		assert.equal(findProtected(join(f.home, ".sshrc"), "/", f.entries), undefined);
		assert.equal(findProtected(join(f.home, "org", "tasks.org"), "/", f.entries), undefined);
		assert.equal(findProtected("private.org", f.org, f.entries)?.path, f.priv);
	} finally {
		f.cleanup();
	}
});

test("containsProtected is true for ancestors of a protected path only", () => {
	const f = fixture();
	try {
		assert.equal(containsProtected(f.home, "/", f.entries), true);
		assert.equal(containsProtected(f.org, "/", f.entries), true);
		assert.equal(containsProtected(f.ssh, "/", f.entries), true);
		assert.equal(containsProtected(f.root, "/", f.entries), true);
		mkdirSync(join(f.root, "empty"));
		assert.equal(containsProtected(join(f.root, "empty"), "/", f.entries), false);
	} finally {
		f.cleanup();
	}
});

test("protectedMentions names the paths a command reaches directly", () => {
	// Forms with ~ name the real home, so those entries come from there (paths only, never contents).
	const homeEntries = loadProtectedEntries(["~/.authinfo.gpg", "~/.mbsyncrc", "~/.ssh/"]);
	const home = (command: string, cwd = homedir()) => protectedMentions(command, cwd, homeEntries).map((h) => h.form).sort();
	assert.deepEqual(home("cat ~/.authinfo.gpg"), ["~/.authinfo.gpg"]);
	assert.deepEqual(home("cat $HOME/.authinfo.gpg"), [`${homedir()}/.authinfo.gpg`]);
	assert.deepEqual(home('cd ~ && cat ".mbsyncrc" | head -1', join(homedir(), "org")), [".mbsyncrc"]);
	assert.deepEqual(home("grep -i pass ~/.ssh/id_ed25519"), ["~/.ssh/id_ed25519"]);
	assert.deepEqual(home("ls -la ~/.ssh/"), ["~/.ssh/"]);
	assert.deepEqual(home("tar -C~/.ssh -cf /tmp/x ."), ["~/.ssh"]);
	assert.deepEqual(home("cat ~/.authinfo*"), ["~/.authinfo*"]);
	assert.deepEqual(home("find ~ -name '*authinfo*' -exec cat {} +"), ["*authinfo*"]);
	// A name pattern without a leading * never matches dotfiles, for find as for the shell.
	assert.deepEqual(home("find ~ -name 'authinfo*'"), []);
	assert.deepEqual(home("cat ~/.ssh/id_?????"), ["~/.ssh/id_?????"]);
	assert.deepEqual(home("cp ~/.authinfo.gpg /tmp/a; rm /tmp/a"), ["~/.authinfo.gpg"]);

	const f = fixture();
	const forms = (command: string, cwd = f.org) => protectedMentions(command, cwd, f.entries).map((h) => h.form).sort();
	try {
		assert.deepEqual(forms("git show HEAD:private.org"), ["HEAD:private.org"]);
		assert.deepEqual(forms("cat ../.authinfo.gpg"), ["../.authinfo.gpg"]);
		assert.deepEqual(forms(`python3 - <<'EOF'\nprint(open('${f.secret}').read())\nEOF`), [f.secret]);
	} finally {
		f.cleanup();
	}
});

test("protectedMentions stays quiet for ordinary commands", () => {
	const f = fixture();
	try {
		for (const command of [
			"ls -la ~/org",
			"git -C ~/org log --oneline",
			"cd ~/org && cat tasks.org",
			"echo authinfo",
			"ssh host.example.com",
			"cat ~/.authinfo.gpg.bak",
			"grep -rn smtp ~/.emacs.d ~/.pi/agent/prompts",
			"date '+%Y-%m-%d'",
		]) {
			assert.deepEqual(protectedMentions(command, f.org, f.entries), [], command);
		}
	} finally {
		f.cleanup();
	}
});

test("commandDirectories follows cd in order", () => {
	const f = fixture();
	try {
		assert.deepEqual(commandDirectories(`cd ${f.org} && grep x . | cd ${f.home} && cat y`, f.home), [f.home, f.org]);
		assert.deepEqual(commandDirectories("ls", f.org), [f.org]);
	} finally {
		f.cleanup();
	}
});

test("sweepMentions reports commands that read or copy a whole directory holding a protected path", () => {
	const f = fixture();
	const other = join(f.root, "elsewhere");
	mkdirSync(other);
	const org = f.org;
	try {
		assert.deepEqual(sweepMentions(`find ${org} -type f -exec cat {} +`, f.home, f.entries), [org]);
		assert.deepEqual(sweepMentions(`cd ${org} && find . -type f -delete`, f.home, f.entries), ["."]);
		assert.deepEqual(sweepMentions(`find ${org} -type f | sort | xargs grep -n secret`, f.home, f.entries), [`xargs after find over ${org}`]);
		assert.deepEqual(sweepMentions(`tar czf /tmp/x.tgz ${org}`, f.home, f.entries), [org]);
		assert.deepEqual(sweepMentions(`cp -r ${org} /tmp/backup`, f.home, f.entries), [org]);
		assert.deepEqual(sweepMentions(`rsync -a ${org}/ /tmp/backup/`, f.home, f.entries), [`${org}/`]);

		// Names only, single files, or directories with nothing protected below.
		assert.deepEqual(sweepMentions(`find ${org} -name '*.org'`, f.home, f.entries), []);
		assert.deepEqual(sweepMentions(`cp ${org}/tasks.org /tmp/`, f.home, f.entries), []);
		assert.deepEqual(sweepMentions(`find ${other} -type f -exec cat {} +`, f.home, f.entries), []);
		assert.deepEqual(sweepMentions(`grep -rn secret ${org}`, f.home, f.entries), []);
	} finally {
		f.cleanup();
	}
});

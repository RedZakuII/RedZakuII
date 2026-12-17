// Run: node --test ~/projects/RedZakuII/pi/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatBriefing, parseBriefOutput, type Brief } from "../extensions/workbench/briefing.ts";

const sample: Brief = {
	today: "2026-12-14",
	date: "Monday 2026-12-14",
	now: "19:01",
	unsaved: ["inbox.org"],
	entries: [
		{ kind: "SCHEDULED", date: "2026-12-10", time: "09:00", todo: "TODO", heading: "Renew the domain name", file: "tasks.org" },
		{ kind: "EVENT", date: "2026-12-14", time: "", todo: "", heading: "Holiday concert", file: "calendar.org" },
		{ kind: "DEADLINE", date: "2026-12-15", time: "", todo: "NEXT", heading: "Send the quote", file: "inbox.org" },
		{ kind: "EVENT", date: "2026-12-20", time: "10:00", todo: "", heading: "Standup", file: "calendar.org" },
	],
	more: 2,
};

// What emacsclient -e prints for a string: a quoted Lisp string, escaped like JSON.
const printed = JSON.stringify(JSON.stringify(sample));

test("parseBriefOutput decodes the printed Lisp string and rejects anything else", () => {
	assert.deepEqual(parseBriefOutput(`${printed}\n`), sample);
	assert.equal(parseBriefOutput("nil"), undefined);
	assert.equal(parseBriefOutput('{"k":'), undefined);
});

test("formatBriefing lists soonest items with overdue, today and tomorrow markers", () => {
	const text = formatBriefing(sample, 7, 25);
	assert.match(text, /Today is Monday 2026-12-14\./);
	assert.match(text, /on or before 2026-12-21/);
	assert.match(text, /- SCHEDULED 2026-12-10 09:00 TODO: Renew the domain name \(tasks\.org\) \[overdue 4d\]/);
	assert.match(text, /- EVENT 2026-12-14: Holiday concert \(calendar\.org\) \[today\]/);
	assert.match(text, /- DEADLINE 2026-12-15 NEXT: Send the quote \(inbox\.org\) \[tomorrow\]/);
	assert.match(text, /- EVENT 2026-12-20 10:00: Standup \(calendar\.org\)$/m);
	assert.match(text, /and 2 more; \/today lists them\./);
	assert.match(text, /Unsaved Org buffers in Emacs: inbox\.org\./);
});

test("formatBriefing counts hidden items and copes without Emacs", () => {
	const short = formatBriefing({ ...sample, entries: sample.entries!.slice(0, 1), more: undefined }, 7, 0);
	assert.match(short, /and 1 more/);
	const none = formatBriefing({ today: "2026-12-14", date: "Monday 2026-12-14" }, 7, 25);
	assert.match(none, /No open Org item is dated on or before 2026-12-21\./);
	const offline = formatBriefing(undefined, 7, 25);
	assert.match(offline, /Today is .* 20\d\d-\d\d-\d\d\./);
	assert.match(offline, /Emacs is not reachable/);
});

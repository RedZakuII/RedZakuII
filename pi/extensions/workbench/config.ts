/**
 * Settings for the workbench extension. Paths may start with ~/.
 */

/**
 * Files and directories the agent may not read, search or change without the
 * user approving that one call. A directory entry (trailing slash) protects
 * everything below it. Without a UI (pi --print, --mode json) the call is blocked.
 */
export const protectedPaths: string[] = [
	// Private notes
	"~/org/private.org",
	// Mail, calendar and Git credentials
	"~/.authinfo.gpg",
	"~/.authinfo",
	"~/.netrc",
	"~/.mbsyncrc",
	"~/.git-credentials",
	"~/.ssh/",
	"~/.gnupg/",
	// Pi's own credentials
	"~/.pi/agent/auth.json",
	"~/.pi/agent/models.json",
	"~/.pi/agent/mcp.json",
	"~/.pi/agent/mcp-auth.json",
	"~/.pi/agent/web-search.json",
];

/** How long a confirmation dialog waits before it counts as declined. */
export const confirmTimeoutMs = 600000;

/** Script that records the pre-edit state of a repository (refs/pi/checkpoints/). */
export const checkpointScript = "~/.pi/agent/workbench/checkpoint.sh";

/** Orientation block added to the system prompt before each run. */
export const briefing = {
	/** Only sessions at or below one of these directories get the briefing. */
	dirs: ["~/org"],
	/** Open Org items dated within this many days are listed; overdue ones always are. */
	days: 7,
	/** Most items listed; the rest are counted. */
	maxItems: 25,
	/** Section tag in the system prompt (lowercase letters, digits, _ and -). */
	section: "workbench_briefing",
	/** The running Emacs answers through this client. */
	emacsclient: "emacsclient",
	/** Give up on Emacs after this long and fall back to the date alone. */
	timeoutMs: 4000,
};

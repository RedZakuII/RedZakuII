---
description: Create a scheduled Org reminder, optionally private
argument-hint: "<title> @ <when>[ private]"
---
First run `date '+%Y-%m-%d %H:%M %A %Z'` and normalize the requested time to exactly "YYYY-MM-DD HH:MM". If no time is given or it is ambiguous or in the past, ask before continuing.

Pass the title unchanged as line 1 and the normalized date as line 2 ("YYYY-MM-DD HH:MM", or with ' private' appended to put it in calendar.org with a :private: tag so the calendar server marks it private (still visible to your local agenda and reminder timers)) via a unique quoted literal heredoc to `python3 ~/.pi/agent/workbench/emacs.py remind` exactly once. Report the returned file and timestamp, or the error. No retries or fallback writes.

$@

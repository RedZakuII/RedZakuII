---
description: Turn this session into a paste-ready Org note
argument-hint: "[focus]"
---
Return only a short Org-mode subtree for pasting into my notes, no Markdown fences. Start with a single * heading naming the goal. Include decisions, saved changes with [[file:path][label]] links, checks run and open questions. Finish with ** TODO followed by the next concrete action and enough context to resume in a fresh Pi session. Omit empty sections and secrets. Use only the conversation; don't run tools or change files.
Focus: ${@:-current work}

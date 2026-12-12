---
name: web-design-guidelines
description: Review UI code for Web Interface Guidelines compliance. Use when asked to "review my UI", "check accessibility", "audit design", "review UX", or "check my site against best practices".
metadata:
  author: vercel
  version: "1.0.0"
  argument-hint: <file-or-pattern>
---

<!-- ELIMAZ copy. Source: github.com/vercel-labs/agent-skills skills/web-design-guidelines @ 1a2c79d (2026-10-27),
     rules from github.com/vercel-labs/web-interface-guidelines command.md @ 434b7f9 (2026-10-05). MIT, see LICENSE.
     Changed for ELIMAZ (05/11/2026): rules are read from the pinned local copy instead of fetched on every run, and
     the ELIMAZ overrides below were added. Update by re-copying a reviewed version, never by fetching at run time. -->

# Web Interface Guidelines

Review files for compliance with Web Interface Guidelines.

## How It Works

1. Read the rules in `references/guidelines-2026-10-05.md` (a reviewed, pinned copy — do not fetch rules from the web)
2. Read the specified files (or prompt user for files/pattern)
3. Check against all rules, applying the ELIMAZ overrides below
4. Output findings in the terse `file:line` format

## ELIMAZ overrides

- `DESIGN.md` and recorded owner decisions win over these rules. Report a conflict as "owner decision", not a defect.
- Shopper copy is Vietnamese: ignore "Title Case (Chicago)", curly-quote and English voice rules for Vietnamese text;
  use sentence case. Prices are written with "₫"/"đ" as the site already does — do not flag them as hardcoded formats
  unless the same page mixes both.
- The home banner auto-plays every 3.5s and pauses only while pressed/focused — an owner decision (no hover pause).
- Findings are a list to show the owner. Do not fix anything that changes how a page looks or behaves without the
  owner's OK (`DESIGN.md` §0, §5); pure accessibility fixes with no visible change may be proposed as one batch.

## Usage

When a user provides a file or pattern argument:
1. Read the pinned rules above
2. Read the specified files
3. Apply all rules plus the ELIMAZ overrides
4. Output findings using the format specified in the rules file

If no files specified, ask the user which files to review.

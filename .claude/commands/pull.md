---
description: Bring in changes from git, deal with Dependabot's pull requests, and say what's new in the packages
argument-hint: [anything to look out for]
---
Bring this project up to date, make the changes that needs, and say what was found. $ARGUMENTS

1. **This project, from git.** `git fetch`, then say what GitHub has that this copy doesn't (`git log --stat HEAD..@{u}`), and `git pull --ff-only`, whatever is uncommitted. Say what was uncommitted, so it can be told apart from what came in.
   - Anything that stops it - a change here to a file that is coming in, or the branch gone its own way from GitHub's - stop and ask rather than stash, merge or rebase.
   - **Other branches.** Flag any branch on GitHub with commits that this copy or `main` doesn't have (`git fetch --prune`, then `git log main..<branch>` for each of `git branch -r`): say which, and what is on it, so work done elsewhere isn't missed. It only says; bringing one in is asked for.
2. **Open pull requests.** `gh pr list --json number,title,author,isDraft,mergeable,mergeStateStatus,statusCheckRollup`.
   - **From anyone else**: flag it - who it's from, what it changes and how its checks went - and leave it alone: no merging, closing, commenting or running its code unless asked.
   - **Dependabot's** (the author is `app/dependabot`, and so is every commit on it) are resolved. Minor and patch updates to the packages merge themselves (`dependabot-auto-merge.yml`), so one still open is stuck: find out why. A check that never ran, or failed for a reason that isn't the update's, is run again (`gh run rerun <id> --failed`); a conflict gets a `@dependabot rebase` comment. The actions' updates and major ones wait to be looked at: read the release notes against how it's used here, and `gh pr merge <number> --squash --match-head-commit <sha>` once the checks pass and nothing in it affects us.
   - Flag rather than merge one of Dependabot's that needs a change here first, that fails because of the update, or that needs a newer Node than `engines` in `package.json` promises. Passing checks don't settle it: the tests don't reach everything.
   - If any merged, `git pull --ff-only` again before going on.
3. **The packages.** `npm audit --omit=dev`, and `npm audit`: flag anything new, and what it would take to fix it.
4. **FFmpeg.** The ffprobe packages are ours, built from the FFmpeg `VERSION` in `scripts/ffprobe-packages.mjs`, so npm never says when there's a newer one: compare it with the newest at https://ffmpeg.org/releases/ (`ffmpeg-<version>.tar.xz`). If there is one, flag it, and what updating would take (the builds `scripts/ffprobe-packages.mjs` takes them from, the packages' workflow, and a packaged build tried on each computer); it only says.
5. **Check it**: `npm install` if anything changed the packages, then `npm run verify`, all of it.
6. **Say what was found**: what came in from git, the pull requests merged and those left open, anything from the audit, a newer FFmpeg, and anything that needs a decision. Don't commit; `/commit` does that.

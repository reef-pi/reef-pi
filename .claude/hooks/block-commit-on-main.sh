#!/usr/bin/env bash
# Blocks git commit when on main/master branch.
# Reads Claude Code PreToolUse JSON from stdin.
set -euo pipefail

INPUT=$(cat)
COMMAND=$(printf '%s' "$INPUT" | python3 -c "
import sys, json
try:
    d = json.load(sys.stdin)
    print(d.get('tool_input', {}).get('command', ''))
except Exception:
    print('')
" 2>/dev/null || true)

# Only act on commands where git commit is actually invoked.
# Match lines where git commit appears as the command (possibly after && / ; / newline),
# but not merely mentioned inside a string (e.g. in an echo or a comment).
# Global options before the subcommand are allowed (git -C <dir> commit,
# git -c user.name=x commit); a -C directory is checked instead of the cwd.
GIT_COMMIT_RE='(?:^|&&|\|\||\||;|\n)\s*git((?:\s+(?:-C\s+\S+|-c\s+\S+|--no-pager|--git-dir=\S+|--work-tree=\S+))*)\s+commit\b'
MATCHES=$(printf '%s' "$COMMAND" | grep -oP "$GIT_COMMIT_RE" || true)
if [ -z "$MATCHES" ]; then
    exit 0
fi

while IFS= read -r match; do
    DIR=$(printf '%s' "$match" | grep -oP '(?<=-C\s)\S+' | tail -n 1 || true)
    DIR=${DIR:-.}
    DIR=${DIR%\"}; DIR=${DIR#\"}; DIR=${DIR%\'}; DIR=${DIR#\'}
    BRANCH=$(git -C "$DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || echo "unknown")
    if [ "$BRANCH" = "main" ] || [ "$BRANCH" = "master" ]; then
        echo "BLOCKED: direct commit to '$BRANCH' is not allowed." >&2
        echo "Create a feature branch first:  git checkout -b <your-feature-name>" >&2
        exit 2
    fi
done <<< "$MATCHES"

exit 0

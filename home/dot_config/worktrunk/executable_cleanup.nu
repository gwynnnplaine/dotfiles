#!/opt/homebrew/bin/nu

const roots = ["~/Indie" "~/Code" "~/repos"]

# Runs one cleanup step and reports its failure without stopping the run:
# nu aborts the whole script on a failing external inside a closure, and
# `complete` only catches the outermost one.
def step [name: string, action: closure] {
  print $"== (date now | format date '%Y-%m-%d %H:%M') ($name)"
  try {
    let result = (do $action | complete)
    print ($result.stdout | str trim)
    print ($result.stderr | str trim)
    if $result.exit_code != 0 {
      print $"!! ($name) failed \(exit ($result.exit_code)\)"
    }
  } catch {|err|
    print $"!! ($name) failed: ($err.msg)"
  }
}

def find-repos [] {
  $roots
  | each {|root| $root | path expand }
  | where {|root| $root | path exists }
  | each {|root| glob $"($root)/{*,*/*}/.git" --no-file --exclude ["**/node_modules/**"] }
  | flatten
  | each {|git_dir| $git_dir | path dirname }
}

def delete-finished-pr-branches [repo: string] {
  cd $repo
  let finished = (^gh pr list --state all --limit 1000 --json headRefName,state,closedAt,updatedAt
    | from json
    | sort-by updatedAt --reverse
    | uniq-by headRefName
    | where state in [MERGED CLOSED])
  let in_worktree = (^git worktree list --porcelain | lines | where ($it | str starts-with "branch refs/heads/") | each {|l| $l | str replace "branch refs/heads/" "" })
  let default_branch = (^git symbolic-ref --short refs/remotes/origin/HEAD | str trim | str replace "origin/" "")
  let stale = (^git for-each-ref --format="%(refname:short)\t%(committerdate:iso-strict)" refs/heads
    | lines
    | each {|l| let p = ($l | split row "\t"); {branch: $p.0, tip: ($p.1 | into datetime)} }
    | where {|b| $b.branch != $default_branch and $b.branch not-in $in_worktree }
    | each {|b|
        let pr = ($finished | where headRefName == $b.branch | get 0?)
        if $pr != null and $b.tip < ($pr.closedAt | into datetime) { $b.branch }
      }
    | compact)
  if ($stale | is-empty) { ^echo "nothing to delete" } else { ^git branch -D ...$stale }
}

for repo in (find-repos) {
  print $"\n##### ($repo)"
  let on_github = ((do { ^git -C $repo remote get-url origin } | complete).stdout | str contains "github.com")
  step "git fetch" { ^git -C $repo fetch origin --prune --quiet }
  step "wt step prune" { ^wt -C $repo step prune --yes --foreground }
  step "git worktree prune" { ^git -C $repo worktree prune }
  if $on_github {
    step "delete branches of finished PRs" { delete-finished-pr-branches $repo }
  }
}

print "\n##### global"
step "pnpm store prune" { ^pnpm store prune }

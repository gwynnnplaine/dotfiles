#!/opt/homebrew/bin/nu

# Daily `brew update; brew upgrade; pi update --all`, run by the
# dev.daily-update LaunchAgent. Nobody is at the keyboard, so nothing may ask
# for a password: HOMEBREW_NO_SUDO makes brew reject the casks whose upgrade
# needs sudo (pkg installers) instead of hanging on the prompt. Those, and any
# other failure, raise one notification; upgrade them by hand.

# Runs one step, prints its output, and returns whether it failed. A failing
# external aborts nu unless it is caught, so every step runs regardless.
def step [name: string, action: closure]: nothing -> bool {
  print $"== (date now | format date '%Y-%m-%d %H:%M') ($name)"
  try {
    let result = (do $action | complete)
    print ($result.stdout | str trim)
    print ($result.stderr | str trim)
    if $result.exit_code != 0 {
      print $"!! ($name) failed \(exit ($result.exit_code)\)"
    }
    $result.exit_code != 0
  } catch {|err|
    print $"!! ($name) failed: ($err.msg)"
    true
  }
}

$env.HOMEBREW_NO_SUDO = "1"
$env.HOMEBREW_NO_ENV_HINTS = "1"

let steps = [
  {name: "brew update", action: { ^brew update }}
  {name: "brew upgrade", action: { ^brew upgrade }}
  {name: "pi update --all", action: { ^pi update --all }}
]
let failed = ($steps | where {|s| step $s.name $s.action } | get name)

if ($failed | is-not-empty) {
  let message = $"($failed | str join ', ') failed; see ~/Library/Logs/daily-update.log"
  ^osascript -e $"display notification \"($message)\" with title \"Daily update\""
}

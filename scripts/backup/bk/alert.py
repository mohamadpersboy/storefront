"""Alerts through the existing hook (deploy/alert-hook.example.sh contract: hook <kind> <name> [message]).

The hook logs to the journal by default; SMS stays off unless the owner enables it inside the hook's own alert.env.
This module never sends SMS itself and never enables anything that costs money.
"""
import os
import stat

from .util import log, parse_iso, read_json, run, sanitize, utc_now, utc_now_iso, write_json_atomic

KINDS = ("backup-failed", "backup-upload-failed", "backup-partial", "backup-missing", "backup-queue",
         "backup-disk", "backup-images", "backup-config", "backup-restore-failed", "backup-retention")


def _hook_ok(path):
    try:
        st = os.stat(path)
    except OSError:
        return False
    return stat.S_ISREG(st.st_mode) and st.st_uid in (0, os.getuid()) and not (st.st_mode & 0o022) and os.access(path, os.X_OK)


def send(cfg, paths, kind, topic, message):
    """Send one alert unless the same (kind, topic) was already sent within the cooldown. Returns True if sent/logged."""
    assert kind in KINDS, kind
    key = "%s:%s" % (kind, topic)
    state = read_json(paths.alert_file, {}) or {}
    now = utc_now()
    cooldown = int(cfg["BACKUP_ALERT_COOLDOWN_MINUTES"]) * 60
    last = state.get(key)
    if last and (now - parse_iso(last)).total_seconds() < cooldown:
        log("debug", "alert suppressed by cooldown: %s" % key)
        return False
    text = sanitize("%s %s" % (topic, message), 120)
    log("warn", "ALERT %s: %s" % (kind, text))
    hook = cfg["BACKUP_ALERT_HOOK"]
    if hook and os.path.exists(hook):
        if not _hook_ok(hook):
            log("error", "alert hook is not trusted (owner/permissions/executable); alert only logged")
        else:
            try:
                rc, _, _ = run([hook, kind, cfg["BACKUP_ENVIRONMENT"], text], 60)
                if rc != 0:
                    log("error", "alert hook exited with %d" % rc)
            except Exception as exc:  # an alert failure must never hide the original failure
                log("error", "alert hook failed: %s" % sanitize(exc))
    state[key] = utc_now_iso()
    write_json_atomic(paths.alert_file, state)
    return True


def clear(paths, kind, topic):
    state = read_json(paths.alert_file, {}) or {}
    if state.pop("%s:%s" % (kind, topic), None) is not None:
        write_json_atomic(paths.alert_file, state)

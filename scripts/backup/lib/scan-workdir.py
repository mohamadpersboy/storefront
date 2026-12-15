#!/usr/bin/env python3
"""Phase 10.1.4 — prove (or fail to prove) that no process uses a backup work directory.

Exit code: 0 UNUSED | 10 IN_USE | 11 INCONCLUSIVE.  Anything unexpected is INCONCLUSIVE.

Method (no process-age rule): every process in /proc is examined.
  * zombie / already gone      -> cannot hold files (documented policy)
  * readable                   -> cwd, every fd and every mapping are checked against the directory
                                  (deleted files count; matching by resolved path prefix)
  * NOT readable (EACCES/EPERM)-> decided by the access-control boundary, from /proc/<pid>/status (world-readable):
        - runs with the backup user's uid (real/effective/saved/fs) -> could be a writer  -> INCONCLUSIVE
        - any other uid                                              -> cannot enter the 0700 directory tree
          (the base and work directories are validated as owned by the backup user with no group/other access)
          -> excluded. Root / CAP_DAC_* processes are TRUSTED and outside the threat model.
        - status unreadable/unparseable                              -> INCONCLUSIVE
The scanner refuses to run as root (the boundary analysis does not hold) and requires the directory to be
owned by the caller with no group/other access.
"""
import os
import sys

IN_USE, INCONCLUSIVE = 10, 11
GONE = (FileNotFoundError, ProcessLookupError)


def read_status(base):
    out = {}
    with open(base + "/status") as f:
        for line in f:
            k, _, v = line.partition(":")
            out[k] = v.strip()
    uids = [int(x) for x in out["Uid"].split()]
    if len(uids) != 4:
        raise ValueError("bad Uid line")
    return out["State"][:1], uids


def inspect(base, target):
    """True if the process uses `target`. Raises PermissionError when it cannot be inspected."""
    def hit(dest):
        if dest.endswith(" (deleted)"):
            dest = dest[:-10]
        return dest == target or dest.startswith(target + "/")
    if hit(os.readlink(base + "/cwd")):
        return True
    for name in os.listdir(base + "/fd"):
        try:
            if hit(os.readlink(base + "/fd/" + name)):
                return True
        except GONE:
            continue
    with open(base + "/maps") as f:
        for line in f:
            parts = line.split(None, 5)
            if len(parts) == 6 and hit(parts[5].strip()):
                return True
    return False


def main():
    if len(sys.argv) != 2:
        print("usage: scan-workdir.py <dir>", file=sys.stderr)
        return INCONCLUSIVE
    uid = os.getuid()
    if uid == 0 or os.geteuid() == 0:
        print("INCONCLUSIVE: the scan boundary analysis requires a dedicated non-root user", file=sys.stderr)
        return INCONCLUSIVE
    target = os.path.realpath(sys.argv[1])
    st = os.stat(target)
    if st.st_uid != uid or (st.st_mode & 0o077):
        print("INCONCLUSIVE: work directory is not private to the backup user", file=sys.stderr)
        return INCONCLUSIVE
    if not os.path.isdir("/proc/self"):
        print("INCONCLUSIVE: /proc is not available", file=sys.stderr)
        return INCONCLUSIVE
    me = os.getpid()
    busy, unknown = [], []
    counts = dict(inspected=0, foreign=0, zombie=0, gone=0)
    for name in os.listdir("/proc"):
        if not name.isdigit() or int(name) == me:
            continue
        base = "/proc/" + name
        try:
            state, uids = read_status(base)
        except GONE:
            counts["gone"] += 1
            continue
        except (OSError, KeyError, ValueError) as e:
            unknown.append((name, "status unreadable: %s" % type(e).__name__))
            continue
        if state in ("Z", "X"):
            counts["zombie"] += 1
            continue
        try:
            used = inspect(base, target)
        except GONE:
            counts["gone"] += 1
            continue
        except PermissionError:
            if uid in uids:
                unknown.append((name, "same-user process is not inspectable (e.g. non-dumpable)"))
            else:
                counts["foreign"] += 1  # other uid or privileged: outside the boundary
            continue
        except OSError as e:
            unknown.append((name, "inspection failed: %s" % type(e).__name__))
            continue
        counts["inspected"] += 1
        if used:
            busy.append(name)
    print("scan: inspected=%(inspected)d excluded_foreign=%(foreign)d zombies=%(zombie)d gone=%(gone)d" % counts, file=sys.stderr)
    if busy:
        print("IN_USE: open by pid(s) " + ",".join(busy), file=sys.stderr)
        return IN_USE
    if unknown:
        for pid, why in unknown[:10]:
            print("INCONCLUSIVE: pid %s: %s" % (pid, why), file=sys.stderr)
        return INCONCLUSIVE
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except BaseException as e:  # noqa: BLE001 - fail closed on anything unexpected
        print("INCONCLUSIVE: scanner error: %s" % type(e).__name__, file=sys.stderr)
        sys.exit(INCONCLUSIVE)

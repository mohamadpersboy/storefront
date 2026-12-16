# Phase 10.1 — Local MongoDB Backup (script `backup-mongo.sh` v10.1.5)

**Status:** implemented and tested with synthetic data only (fake Docker + ephemeral GPG keys).
**Not deployed. Never run on the VPS, Staging or Production.** Every VPS step needs separate approval.

## What it does
1. Validates configuration, the secrets file, the container name, the GPG key and free disk space.
2. Takes a per-environment lock (`flock`). A second run for the same environment is refused.
3. Lists databases (connection, authentication and replica-set check).
4. Streams `mongodump --archive --gzip --oplog` (full replica set, no `--db`/`--collection`) straight into GPG. **Plaintext never touches disk.**
5. Checks the archive has exactly one recipient: the verified key.
6. Writes `manifest.json`, `status.json`, `databases.json`, `SHA256SUMS`, re-verifies the checksums, then publishes the directory with one atomic rename.

## What it does NOT do
Upload (ParsPack S3 / Google Drive), upload verification, retry queue, remote retention, scheduling (no cron/timer), alerting, restore, config backup, image backup. Content validity of the dump is **not** proven until a restore rehearsal passes.

## GPG recipient: trust anchor from `BACKUP_GPG_FINGERPRINT` (no fallback)
- **Source.** The full fingerprint of the backup public key is read from one environment variable, `BACKUP_GPG_FINGERPRINT`, and from nowhere else. No fingerprint is written in the script, the tests (as an anchor), or any helper file. There is no default and no fallback key.
- **This variable is not a secret, but it is a security control.** Whoever can set it (together with the public keyring) decides which key the backups are encrypted to. Define it **only** in a trusted `EnvironmentFile` of the backup service: owned by `root`, not writable by the backup user, never taken from user input, a request, a job parameter, a CLI argument or an untrusted shell environment. The script cannot prove where the value came from; this is an operational control (see `docs/PHASE10-ENCRYPTION-GPG.md`).
- **Format.** Exactly 40 hexadecimal digits. Lower case is accepted and normalised to upper case. Empty, missing, 39/41+ characters, 8/16-digit key IDs, UIDs, e-mail addresses, spaces, `0x` prefixes, quotes and trailing newlines are rejected. The value of a **subkey** fingerprint is rejected too: only the **primary** key fingerprint is accepted.
- **Order.** All of this is checked before any `docker` call, so an invalid anchor never reaches the database (tested: the fake `docker` log stays empty).
- **Key checks (real gpg, public keyring).** The key must exist, the fingerprint must be the primary key's, the key must not be revoked, expired, disabled or invalid, and it must have a usable encryption key (the primary key or an unexpired, unrevoked subkey). No fallback to another key.
- **Removed.** The in-script constant `APPROVED_GPG_FINGERPRINT` and the variable `GPG_RECIPIENT` no longer exist. If `GPG_RECIPIENT` is still set, the script **fails** (it is never read), so a stale configuration cannot look as if it still worked. `GPG_EXPECTED_FINGERPRINT` and any test/CI/mode variable have no effect.
- **No command-line arguments.** Any argument makes the script exit 1 before anything else. Nothing can be passed on the command line.
- gpg runs with `--no-options` (no `encrypt-to`/default recipient from config), no key lookup, no autostart.
- After encryption the packets are checked: exactly one recipient, matching the verified key.
- `--trust-model always` is kept **only because** identity is fixed by the full fingerprint above; revoked, expired and disabled keys are still refused. The alternative would be editing ownertrust in the host keyring (a host change that needs separate approval).
- Tool names (`docker`, `gpg`, `python3`) and the lock directory are fixed; run with a trusted `PATH`.
- **Changing the key = changing the environment and the keyring, not the code:** update `BACKUP_GPG_FINGERPRINT` in the trusted EnvironmentFile and import the matching **public** key (separate approval). Changing the code in the repository changes neither the VPS keyring nor the VPS configuration.

### How the tests use it
The tests run the **real, unmodified** script. The fingerprint is passed through the environment, as the service would do. The old method (rewriting a constant in a copy of the script) was removed. Every GnuPG home is a fresh `mktemp` directory (ephemeral keys A, B, C and fixtures for expired, revoked, disabled, no-encryption-key and expired-subkey keys); the keyring of the user running the suite is never touched and no private key is stored in the repository. The only remaining script copies are byte-identical (checked with `cmp`) and exist solely to replace the **helper library** with a stub in fault-injection tests.

## Private-key protection (fail closed, no override)
The run stops unless the absence of private keys is **proven** for the keyring it uses (`GNUPGHOME`, default `~/.gnupg`):
1. the GnuPG home exists, is a real directory (not a symlink), is owned by the running user and has no group/other access;
2. `private-keys-v1.d` is absent, or a readable plain directory with **no entries**; no legacy `secring.gpg`;
3. `gpg --list-secret-keys` succeeds and lists no `sec`/`ssb` record — **for any key**, not only the recipient.

A missing, unreadable, corrupt or inconclusive keyring is a failure, not a pass. No environment variable disables it.
**Proves:** the keyring used for this run held no private key at check time. **Does not prove:** that no private key exists in other keyrings, hosts, backups or media, that the key was never exposed, or anything after the check. Keep the private key and passphrase off the VPS.

## Runtime configuration
| Variable | Meaning |
|---|---|
| `ENVIRONMENT` | `production` or `staging` (anything else: exit 2) |
| `MONGO_CONTAINER` | `storefront-mongo` (production) / `staging-mongo` (staging). Production refuses a name containing `staging`; staging requires it. |
| `BACKUP_SECRETS_FILE` | regular file, owned by the running user, no group/other permissions, with `MONGO_BACKUP_USER` and `MONGO_BACKUP_PASSWORD`. It is **parsed, not executed**. |
| `BACKUP_GPG_FINGERPRINT` | **required.** Full 40-hex fingerprint of the backup public key (trust anchor). Trusted EnvironmentFile only. `GPG_RECIPIENT` is removed and is refused if set. |
| `GNUPGHOME` | keyring directory holding the **public** key only (see private-key protection) |
| `BACKUP_BASE_DIR` | absolute path, default `/opt/storefront/backups`; owned by the backup user with mode `0700` (validated, never chmod-ed; group/other bits — including ACL masks — are rejected); locks live in `<base>/.locks` (fixed) |
| `MIN_FREE_KB` | positive integer, default 1 GiB |
| `MONGO_HOSTS` / `MONGO_RS` | default `127.0.0.1:27017` / `rs0`; validated. Commands run **inside** the Mongo container through `docker exec`. |

Example (do not run on the VPS until approved):

```bash
ENVIRONMENT=staging MONGO_CONTAINER=staging-mongo \
BACKUP_SECRETS_FILE=/opt/storefront-staging/secrets/mongo.secrets.env \
  bash scripts/backup/backup-mongo.sh
# BACKUP_GPG_FINGERPRINT is NOT typed here: the service's trusted EnvironmentFile provides it
# (public key fingerprint 8132B5D30CB1C4703B347E74EC64C9C8AE2A65EA, see docs/PHASE10-ENCRYPTION-GPG.md).
```

The Mongo password never appears in argv, logs or output. Diagnostics from failed steps are masked before they are printed or stored.

## Output layout
```text
<BACKUP_BASE_DIR>/<environment>/<yyyy>/<mm>/<dd>/<backup-id>/
    mongo.archive.gz.gpg  databases.json  manifest.json  status.json  SHA256SUMS
<BACKUP_BASE_DIR>/failed/<environment>/<backup-id>/            (status.json, databases.json, diagnostics.log; never an archive)
<BACKUP_BASE_DIR>/failed/<environment>/<backup-id>-interrupted/ (recovered after a killed run)
<BACKUP_BASE_DIR>/.work-<environment>-<backup-id>/             (only while running)
```

## `status.json` (schema 2)
| Field | Values | Meaning |
|---|---|---|
| `status` | `PENDING`, `PARTIAL`, `SUCCESS`, `FAILED` | **Overall** backup. This script writes only `PENDING` or `FAILED`. `SUCCESS` needs both remote destinations verified (future component). |
| `result` | `IN_PROGRESS`, `LOCAL_COMPLETE`, `LOCAL_FAILED` | Local outcome; `LOCAL_COMPLETE` is also printed to stdout. |
| `local.status` | `PENDING` (running), `SUCCESS`, `FAILED` | Local dump + encryption state, with a message and completion time. |
| `destinations.*` | `PENDING` | ParsPack and Google Drive. Always `PENDING` here. |

A good local run ends with `status=PENDING`, `local.status=SUCCESS`, `result=LOCAL_COMPLETE`. Updates are atomic (write temp file, fsync, rename). **`LOCAL_COMPLETE` is not a complete backup.**

## Supported deployment and trust boundary
- The backup runs as a **dedicated non-root service account** (root is refused with exit 1). That account must be a member of the `docker` group (root-equivalent; already a trusted privilege) and must own `BACKUP_BASE_DIR` with mode `0700`; this is validated at start.
- Consequence for access control: the base and work directories are private to that user, so only (a) processes running with that uid and (b) root / `CAP_DAC_*` processes could ever open files in a work directory. Root and privileged processes are **trusted and outside the threat model**; other users' processes are conclusively excluded.
- Limitations of the analysis: it does not cover other mount namespaces that show different paths, file descriptors passed to other users via sockets, or a clock/PID-namespace trick; `/proc` visibility is exactly what the kernel grants the service account.
- **Operational note:** a same-user process that is *not inspectable* (non-dumpable processes such as a long-running `gpg-agent`) makes recovery INCONCLUSIVE. Do not run such daemons under the service account (the backup itself uses `gpg --no-autostart`, so it never starts one).

## Process lifecycle, locking and recovery (Phase 10.1.4)
**Lock ownership.** A kernel `flock` on fd 9 (`.locks/<environment>.lock`), no PID file, no staleness heuristic, lock file never deleted. fd 9 is **not close-on-exec**; every child inherits it, so the lock stays held until the parent **and all inheriting descendants** have exited, even if the parent is SIGKILLed. Verified against the real chain: shell step, (fake) docker client, `sleep` child and the **real gpg** all show fd 9 = the lock file without `O_CLOEXEC`. The pipeline's bash wrapper subshells inherit it too. Failure to create/open/take the lock stops the run (tested: unwritable lock dir, lock path is a file). Production and staging use separate locks.

**Defence in depth for lock loss.** The lock alone is not trusted. If every writer closed fd 9 and the parent died, the lock is free but recovery still needs the independent `/proc` scan below, which sees the writers' open files (they hold the work directory's diagnostics file). Tested with writers that deliberately close fd 9.

**Process group.** Each step runs in its **own process group** (`set -m`). The step does **not start** until the parent has verified through `/proc` that the job leader leads its own group that is different from ours (a pipe gate; `$!` is never trusted blindly; a failed check kills the idle leader and fails the run). The leader stays unreaped until the group is confirmed DEAD, so its PID/PGID cannot be reused while we signal the group.

**Group state is three-valued** (`lib/process-safety.sh`, `group_state`):
| State | Meaning | Cleanup allowed? |
|---|---|---|
| `ALIVE` | a non-zombie member was positively seen | no |
| `DEAD` | `ps` succeeded, output was complete and parseable (it must contain this shell's own PID), and no live member exists | **yes — the only state that authorises cleanup** |
| `UNKNOWN` | invalid pgid, `ps` missing/failing/denied, empty, malformed or incomplete output | no |
Zombies count as not alive (they have released every descriptor). A failed `ps` is never read as "dead".

**Signals.** SIGINT/SIGTERM/SIGHUP (exit 130/143/129): SIGTERM to the group, SIGKILL after 5 s, then `DEAD` must be confirmed before any file is touched. If it is `ALIVE` or `UNKNOWN` after the grace periods the run **exits 4**: nothing is deleted, moved or published, `status.json` and all partial artifacts stay untouched, the lock is held only by any surviving descendants (the script cannot hold it after exiting), and `<base>/.unresolved-<env>-<id>.txt` records the state without secrets. A later run recovers the directory only if the scan proves it unused; the record then moves into the recovered directory as `unresolved.txt`. Signals arriving during a short foreground step (manifest, checksums) are handled when it ends.

**SIGKILL.** Kills only the target; descendants may keep running and keep the lock. A new run refuses ("already running") and touches nothing; after they stop, recovery is possible and idempotent.

**Recovery protocol** (never age-based, never PID-based), under the environment lock, for each `.work-<environment>-*`:
1. plain directory (no symlink), owned by the backup user;
2. `lib/scan-workdir.py` must answer **UNUSED**;
3. only then known artifacts are removed, `status.json` becomes `FAILED`, the directory moves to `failed/<environment>/<id>-interrupted[-N]`.

**Scan result meanings** (`scan_workdir`):
| Result | Meaning | Effect |
|---|---|---|
| `UNUSED` | every process was either a zombie/gone, fully inspected (cwd, every fd incl. deleted files, every mapping) with no hit, or uninspectable but excluded by the access-control boundary (other uid / privileged) | recovery proceeds |
| `IN_USE` | some process holds the directory or a file below it (deleted-but-open counts) | exit 3, directory preserved |
| `INCONCLUSIVE` | `/proc` unusable; a same-user process cannot be inspected; status unreadable; scanner crashed/killed/unexpected exit code; running as root | exit 3, directory preserved |
**Process age is not used as evidence** (a process older than the directory can open files in it later; tested). An exit 3 happens before anything is changed and before a new backup starts; the directory stays byte-identical (content and metadata). Healthy backups are never touched.

**Exit codes:** `1` failure (includes root refusal, any command-line argument, bad or missing `BACKUP_GPG_FINGERPRINT`, removed `GPG_RECIPIENT`, bad config, missing/unsafe helper files); `2` invalid `ENVIRONMENT`; `3` automatic recovery refused; `4` process state unconfirmed (nothing cleaned up); `130`/`143`/`129` interrupted. Failures before the work directory exists leave no record.
**Remaining limits:** a process that opens a file after the scan but before the move (TOCTOU) is only excluded by the lock (descendants hold it) and by the fact that no non-descendant has a reason to use the directory; the check does not see other mount namespaces; a clock step or PID-namespace tricks are out of scope.

## Verification and tests
```bash
bash scripts/backup/test-backup-mongo.sh           # synthetic; includes ShellCheck when installed
bash scripts/backup/verify-local-backup.sh <dir>   # offline consistency check (EXPECTED_GPG_FINGERPRINT optional)
```
The tests never contact MongoDB or use real secrets or a real keyring; the suite refuses to run the backup as root (it proves that refusal, then re-runs itself as an unprivileged user via `setpriv`).

| Kind | What |
|---|---|
| **REAL processes / kernel** | group ALIVE/DEAD/zombie; leader verification; fd 9 inheritance through docker-client/sleep/real gpg; SIGTERM/SIGINT/SIGHUP child cleanup; SIGKILL with live descendants; a process **older than the work dir** opening a file later (also deleted-but-open); a **real non-dumpable same-user process** → INCONCLUSIVE (real kernel permission failure); unrelated same-user process not misclassified; foreign-uid processes excluded; lock loss (writers closed fd 9) caught by the scan; unwritable lock dir/over-permissive base dir |
| **SIMULATED (injection at the boundary)** | `ps` failing / denied / missing / empty / garbage / missing own PID → UNKNOWN (shimmed `ps` on `PATH`); "ps claims a live member" → ALIVE; end-to-end SIGTERM with those `ps` shims (children really die, the table is what is faked); stub scanners returning INCONCLUSIVE/IN_USE/unexpected code/crash/SIGKILL/garbage behind the **unchanged** production decision code |
| **REAL gpg, isolated keyrings** | fingerprint format/normalisation, unknown key, subkey fingerprint, primary+encryption-subkey layout, A-vs-B recipient selection (each archive opens only with its own private key), expired primary key, revoked key (real revocation certificate), disabled key, key without encryption capability, expired encryption subkey; the public-only host keyring cannot decrypt its own output |
| NOT VERIFIED | a real kernel denying `/proc/<pid>/fd` of a *relevant* process other than the non-dumpable case; behaviour with a real Docker client binary and real MongoDB; Ubuntu 22.04 VPS |

## Limits
- One physical disk: local files are not an independent copy (R-07).
- Losing the private key makes every backup unrecoverable (R-09).
- Upload, scheduling, retention, restore, config/image backup need separate implementation and approval.

# Primary Runtime file activation

Main serializes installation and verifies the ZIP against the signed selection.
It preflights space before downloading and before streaming extraction, using
the bytes still to be written plus the applicable reserve. A complete cached ZIP
is rehashed and reused. An interrupted download or extraction leaves the current
selection intact.

A candidate is finalized in an immutable version directory and fully diagnosed
once. Main writes and syncs a temporary pointer, then atomically replaces
`active.json` with the candidate and the prior committed pointer. Other readers
continue to use that prior pointer during readback. Main checks the resolved
directory and manifest hash, then commits the candidate by removing the
recovery data in a second atomic write. The committed pointer includes the
directory, version, archive and manifest SHA-256, generation, and any verified
previous selection.

On failure or startup after an interrupted readback, Main restores the previous
pointer or removes the first-install pointer. Startup also discards interrupted
temporary writes. If the committed selection fails diagnostics, it tries the
previous selection recorded alongside it. Startup cleanup protects the selected and previous directories. The process
retains other immutable directories already returned to its running tasks until
the next start.

After readback, Main uses the existing catalog coordinator to reconcile the
marketplace, synchronize the owned Skill, and refresh `skills/list` once. The
coordinator binds Skill readiness to the verified package and app-server
instance. On failure the active package remains usable and the Skill appears as
pending repair. Startup, reconnect, or repair can reconcile the current package
without redownloading it.

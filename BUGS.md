# Bugs

| # | What happened | Cause | Fix | Checked |
|---|---|---|---|---|
| B-1 | Our first build stayed on the loading screen | Skipping saved updates also ended the start script | Only that one function returns early | Patched copy starts; clean build to check |
| B-2 | "Cannot assign to read only property 'open'" at start | The vault froze XMLHttpRequest.open, which the single file replaces | Not frozen; the native one stays out of reach | Same |
| B-3 | "Done" covers "Players & Bans" in some window sizes | Its place didn't count the third row | Placed under the last row | Clean build to check |

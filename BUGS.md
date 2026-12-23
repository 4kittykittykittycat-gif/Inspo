# Bugs

| # | What happened | Cause | Fix | Checked |
|---|---|---|---|---|
| B-1 | Our first build stayed on the loading screen | Skipping saved updates also ended the start script | Only that one function returns early | Build 2 |
| B-2 | "Cannot assign to read only property 'open'" at start | The vault froze XMLHttpRequest.open, which the single file replaces | Not frozen; the native one stays out of reach | Build 2 |
| B-3 | "Done" covers "Players & Bans" in some window sizes | Its place didn't count the third row | Placed under the last row | Build 2 |
| B-4 | Edit Profile showed the profile's name while a Java account was in use, and Done switched back to it, so joining online-mode servers would fail | The profile screen put its own name back | The account's name is shown and stays in use | Build 10 |
| B-5 | Mods that failed couldn't be remembered, and the console filled up with vault messages | Our own vault kept `eaglercraftonline.mods` from the mod list | Only that key is readable for the page; mods still can't | Build 7 |
| B-6 | A dropped mod file stayed although the mod it needs can't run | Only a message was shown | The file is taken out again and the message says why | Build 10 |
| B-7 | After adding a realm's mods the join didn't go on by itself | The note for it was kept from our own page too | Kept with our own keys | Build 8 |
| B-8 | A mod that breaks the main menu left it without buttons, on every start | Nothing noticed | The game starts again without that mod and marks it | Build 7 |
| B-9 | A mod that breaks drawing left a black picture, on every start | The frame loop stopped | The same restart | Build 7 |
| B-10 | The tag's logo never showed in chat, in the tab list or over a head | The code was there, nothing called it | Hooks in chat, tab list and name | Build 7 |
| B-11 | The same world could be open in two tabs, which can ruin it | No lock | One world, one tab, and a changed world is read again first | Build 8 |
| B-12 | "Any version can join" on a realm with mods | Fixed text | Says how many mods guests need | Build 8 |
| B-13 | A dark mod's picture was only half dark; the list started on an empty "Works" | Drawing order; no tested mods yet | Whole picture; starts on All until mods are tested | Build 10 |
| B-14 | The game froze for good in a boat, after 6 to 14 minutes of play (4 times in 6 long runs) | The old head angle becomes NaN. Java leaves `while (angle >= 180)` then; compiled for the browser the test is turned round and never ends | The angles are checked right before, without a comparison that can meet NaN; the cause is B-17 | Build 11 |
| B-15 | After an unban the host read "isn't banned" | Wrong text | "can join again" | Build 11 |
| B-16 | Done in Edit Profile threw away the Java account's skin | The profile's own (default) skin was saved over it | Nothing is saved there while an account is in use | Build 10 |
| B-17 | A boat that leaves the ground breaks: the player and the boat drift apart, it can't be steered, and sometimes B-14 follows. No mods needed | The TeaVM compiler didn't tell Java's two float comparisons apart, so with NaN `if (x > 0)` counted as true (29 of 92 lines wrong in `test/NanCompare.java`) | Fixed in the compiler (`compiler-nan.patch`): 92 of 92 lines as in Java | Build 11 |

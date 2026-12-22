# WorkPulse — privacy policy

**Last updated:** 22 December 2026 · Applies to the WorkPulse Chrome extension, v1.7.1, and to its optional `wp-brain` command-line tool

## The short version

WorkPulse stores everything on your own computer and sends nothing to us. There is no WorkPulse
account, no WorkPulse server, and no analytics. The only network requests it makes are to **your
own Zoho People site**, from the tab you are already signed in to, and, **only if you set them up**,
to **a GitHub repository you own**, with a token you create (see "Your GitHub repository" below), and to
**an AI provider you pick**, with your own key, when you ask it to tidy your descriptions (see "AI, with your own key").

## What is stored, and where

Everything below lives in your browser's extension storage (`chrome.storage.local`), on this
computer and this Chrome profile only:

| Data | Why |
|---|---|
| Your shift, work days, prompt interval, minimum hours | To know when to remind you |
| What you wrote in each hourly entry, with its times and job | To build your timesheet |
| Your check-in and check-out times | To know whether reminders are owed |
| Tasks, reminders, and links you saved | To bring them back when you asked |
| The Zoho requests you captured or pasted | To read your attendance and send your time logs |
| Your Zoho email and data centre | To address those requests to the right person |
| Page notes: the page's address and title, and a screenshot of the visible tab taken when you make the note | So the note shows what you were looking at |
| Screen clips you record for a note (only when you press Record) | The same, as a short video |
| A list of what left WorkPulse (copied, exported, sent, shared, disconnected), with the time and the amount, never what you wrote | So you can check it later; the last 1,000 lines. Not part of the GitHub backup |
| Your GitHub token and AI key, if you enter them | To reach the services you chose; never exported or written into a backup |

It is never uploaded to us. Clearing the extension's data, or removing the extension, deletes all of it.
**Settings → Advanced → Save a backup** writes it to a file you control.

A CSV you import from Toggl Track or Clockify is read in the page and goes nowhere else. A problem report is shown to
you first and only copied to your clipboard; WorkPulse never sends one.

## Your GitHub repository (optional, off until you set it up)

In **Settings → Backup** you can connect a GitHub repository you own, with a fine-grained token you
create (Contents: Read and write, on that one repository). When you do:

- A **daily backup** of your learnings, tickets, notes and time logs is committed to that repository,
  under a folder you choose (`workpulse/` by default).
- The **Brain** reads and writes a `bridge/` folder in the same repository: entries you add, entries the
  optional `wp-brain` command-line tool writes, and requests you send it. It checks for changes every
  15 minutes, and every minute while the Brain page is open.
- Pressing **Save to Brain** (in the toolbar popup, or on the Library page) sends that page's address
  and title to your repository's inbox, and nothing else from the page. It happens only on that click.
  A login in the address and query values named like secrets (`token`, `key`, `code`, `password`, ...)
  are removed first.
- Requests go only to `api.github.com`. The token is stored in this browser's extension storage, is never
  exported or written into a backup, and is sent only to GitHub.
- Anything that looks like a credential (API keys, tokens, private keys) is refused before it is written.
- **Note screenshots are included in the backup by default** (Settings → Backup → "Include the screenshots from your
  page notes"; untick it to keep them only in this browser). Screen recordings go only if you tick "Include the
  recordings", which is off by default.
- The `wp-brain` tool can also keep the text of your learning notes and your `~/.claude` rules and skills in that repository, under `bridge/library/` and `bridge/config/`. This is off unless you turn it on (`"library": true`), takes text only, and is refused for a public repository.

Nothing reaches GitHub unless you connect a repository. Disconnecting stops it; deleting the repository on
GitHub deletes what was written there.

## AI, with your own key (optional, off until you add a key)

**Tidy the descriptions** on the Review page rewrites that day's work-log descriptions with a model you choose. If you pick a
hosted provider (OpenRouter, Anthropic, OpenAI, Together or Groq), the text of that day's entries is sent to that provider,
with the key you entered, only when you press the button, and nothing is saved until you copy the result. Their own privacy
terms apply to what they receive. A local model (Ollama, LM Studio, at `127.0.0.1` / `localhost`) keeps the text on this
computer. Nothing is sent to us.

## Your vault repository (optional, off until you run `wp-brain vault init`)

The `wp-brain` command-line tool can keep **videos you choose** and **encrypted copies of databases you choose**
in a second GitHub repository that you own, `<your-login>/workpulse-vault`. This is off by default: nothing is created,
read or uploaded unless you run `wp-brain vault init --yes` and then list files in the `"vault"` section of your
`brain.json`. The browser extension does not use it and needs no access to it.

- **What goes:** only the files you list there. A folder you list is searched for video and audio files only (frames, images
  and links are left out), but a single file you list under `videos` goes up whatever its type, unencrypted, except that a SQLite database is refused there and you are told to list it under `databases`. A small list of names, sizes, checksums and dates
  (the manifest) is committed to the repository, and the files themselves are uploaded as release assets.
- **Where:** your own private repository, which the tool creates private and re-checks before every backup, restore and prune. If it is ever
  public, or its visibility cannot be told, the tool stops before reading or uploading anything.
- **Databases are encrypted on your Mac** with the open-source `age` tool before they leave it. **Videos are not encrypted**
  (they are large and hold no session text), so they are protected only by the repository being private.
- **The key** is made on your Mac and kept in the macOS Keychain. It is never written to a repository, a file, the config,
  a log or a Brain entry, and it is passed to `age` on stdin and, for an instant when it is first saved, to the macOS `security` command on its command line (visible to other processes of your own user in that moment), and it never leaves the Keychain otherwise except as the copy you choose to make yourself, by running
  `wp-brain vault key export` in your own terminal and storing the result off this Mac. Encrypted backups are refused until you
  record that copy. If you lose the key and the copy, the encrypted backups cannot be opened by anyone.
- **Temporary copies:** while a database is being packed or restored, a temporary plain copy exists in a folder only you can
  read (`~/.workpulse/vault-tmp`). The tool deletes it as soon as the encrypted copy or the restored file is checked, and clears
  any left by an interrupted run at the start of the next one. A restore to a disk that can't make hard links, killed hard during its last copy, can leave a `.partial-` copy in the folder you chose; that one is yours to delete.
- Nothing is sent to WorkPulse or to us. The only service involved is GitHub, through the `gh` command you are logged in to.
- A file name or database path containing a key-shaped string (an API key or token pattern) stops the run before anything is uploaded. A folder name containing one is masked in messages and is not uploaded. File contents are not scanned.
- Deleting the repository on GitHub deletes the backups. `wp-brain vault prune --yes` deletes old snapshots.

The promises above and below, that your data is never uploaded to us and that nothing reaches GitHub unless you set it up, stay
true by default: without `vault init` the vault does nothing.

## What is never collected

- Your browsing history. WorkPulse does not record the pages you visit. A page's address and title are kept only when you
  save that page as a note or to the Brain. With the optional `history` permission, titles from one hour are read on this
  computer to suggest what you worked on, and are not saved unless you accept one.
- Passwords or session cookies. The reader runs on your Zoho tab, so your Zoho session stays in
  the browser and never passes through WorkPulse. Cookies in a pasted cURL command are discarded
  by the parser before anything is stored.
- Keystrokes. Screenshots and screen recordings other than the ones you take for a page note.
- Location, except when you press "Check in now" in Full mode, where the browser's current location is attached
  to that one Zoho punch, exactly as Zoho's own page does — and omitted entirely if you decline.
- Whether you are at the computer is noticed (Chrome's idle state) and used on this computer only, so time away is
  not logged as work.
- Anything about your colleagues.

## Permissions, and why each exists

| Permission | What it is for |
|---|---|
| `storage`, `unlimitedStorage` | Keeping your settings and entries on this computer |
| `alarms`, `idle` | Running the once-a-minute scheduler, and noticing when you are away so a break is not logged as work |
| `notifications` | Telling you about a check-in, a reminder or a day that needs regularising |
| `offscreen` | Playing the reminder chime, which a Chrome service worker cannot do |
| `tabs` | Finding your Zoho tab, and prefilling a saved link with the page you are on |
| `scripting` + access to all sites | Showing the reminder card on whatever page you are reading, and running the reader on your Zoho tab. The card is drawn on the page; the page's content is not read, except the address, title and screenshot of a page you take a note on. The same access lets it reach the AI provider you picked |
| `contextMenus` | The right-click items "note this page…" and "“selected time” in my time" (time-zone conversion) |
| `webRequest` *(optional)* | Only while you run the automatic setup: it watches which addresses Zoho's own pages ask for, so WorkPulse can use the same ones. It is requested when you press that button, never at install, it observes only `*.zoho.*` addresses, blocks nothing, and stops by itself after ten minutes |
| `tabGroups` *(optional)* | Reopening a saved ticket's links as one named Chrome tab group, when you ask |
| `history` *(optional)* | Suggesting what you worked on in an hour you cannot remember, from the pages open in that hour only; read on this computer, shown as suggestions, never saved unless you accept one, never sent |
| `desktopCapture` *(optional)* | Recording a short screen clip for a page note, only when you press record |
| Access to `127.0.0.1` / `localhost` | Talking to the optional WorkPulse desktop app, and to a local AI model (Ollama, LM Studio) if you choose one |

## Zoho

WorkPulse acts as you, in your browser, against your own Zoho People account — the same requests
Zoho's own pages make when you click. It reads your attendance and your projects; it writes only
when you click **Check in**, **Check out** or **Push**, and it never punches or submits on a timer.

## Changes

Material changes will be noted here with a new date, and in the extension's release notes.

## Contact

Questions or a data request: open an issue at https://github.com/myind-ai/workpulse-extension/issues.

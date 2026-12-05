---
title: Daily Use
sidebar_position: 5
---

# Daily Use

This is the everyday flow: you drop a document into Drive, AutoNyan classifies
and files it, and you read the notification email. There is nothing to install
and nothing to click — once a document is in the watched folder, the rest is
automatic.

## Putting documents in

Add documents to the **watched Drive folder** that was shared with you — the
same folder you used for your first document in
[Getting Started](./getting-started.md). Drag a file in, or upload it the way
you normally would in Google Drive.

A few things to expect:

- **Processing is not instant.** AutoNyan scans the watched folder on a
  schedule — about **once an hour** by default — rather than the moment you drop
  a file. If a document is still sitting in the watched folder a few minutes
  after you added it, that is normal; it simply has not been scanned yet.
- **Add as many documents as you like.** Each one is processed on its own, so
  you can drop a whole batch in at once.
- **Stick to supported formats.** AutoNyan reads PDF and plain-text files end to
  end. Other types may be noticed but not read, so they will not be classified
  or filed. See [Supported File Types](./supported-files.md) for the details —
  when in doubt, save the document as a PDF first.

## Classification and filing

When a scan picks up your document, AutoNyan reads the text inside it and
decides where it belongs:

1. **It reads your categories.** Your categories are simply the folders you
   created in the category area of Drive (for example `Invoices`, `Receipts`,
   `Contracts`). AutoNyan looks at the current list every time, so any folder
   you add or rename is taken into account on the next document.
2. **It picks the best fit.** The document's text is matched against your
   category names — and against each folder's **description**, when you have
   written one — and AutoNyan chooses the single category that fits best. It
   also produces a short summary of the document and a confidence figure for how
   sure it is about the category.
3. **It files the document.** The file is **moved** out of the watched folder
   and into the matching category folder, and **renamed** to a short name that
   describes its contents, following the naming style of the files already in
   that folder. If nothing fits well, it goes to the **Uncategorized** folder
   instead — keeping its original name — so a document is never lost, even when
   AutoNyan is unsure.

A few things worth knowing:

- **"Uncategorized" means "no good match," not "failed."** The document was read
  and filed; AutoNyan just did not find a category confident enough to use. If
  you expected it to land somewhere specific, create that category folder — see
  below.
- **Adding a category folder works backwards, too.** Whenever the set of
  category folders changes, AutoNyan re-examines the documents sitting in
  *Uncategorized* and files the ones that now match, about once an hour. You do
  not have to move anything by hand, and documents that still match nothing stay
  where they are without sending another email.
- **Files are moved, not copied.** After filing, the document is no longer in the
  watched folder — look for it in its category folder (or Uncategorized).
- **Renaming is careful, not forced.** The new name always keeps the original
  file extension, and when AutoNyan is not confident enough about a better name,
  the file simply keeps its original one. Documents filed under Uncategorized
  are never renamed — if one is later re-filed into a category folder, it is
  renamed at that point, and the email tells you the name it had before.
- **You stay in control of categories.** To create a new category, add a folder;
  to retire one, remove it. AutoNyan never invents categories on its own.

### Splitting a category with subfolders

When a category collects documents from many sources, you can split it by
creating **subfolders** inside it — for example `Invoices/Acme` and
`Invoices/Globex`. AutoNyan then treats each subfolder as a destination of its
own and files a document straight into the one that fits.

- **The category itself stays a destination.** A document that belongs to the
  category but fits none of its subfolders is filed in the category folder, as
  before.
- **Subfolders can go three levels deep**, counting the category as the first:
  `Invoices`, `Invoices/Acme`, and `Invoices/Acme/2026` are all used. Folders
  below that are ignored.
- **A folder whose name starts with `_` is skipped**, together with everything
  inside it. Use this for folders you keep for yourself — `_archive`, `_old` —
  that AutoNyan should never file into. This applies to top-level folders in the
  category area too.
- **Adding a subfolder re-examines *Uncategorized*, once**, exactly like adding
  a category does. It also re-examines the documents that are already in the
  parent folder and moves the ones that fit the new subfolder — see
  [Re-organizing documents that are already filed](#re-organizing).
- **The category is still the top-level folder.** The email subject and
  [calendar registration](#calendar-registration) go by the top-level category
  name, wherever below it the document landed. The email body shows the full
  path, such as `Invoices/Acme`.
- **AutoNyan never creates subfolders.** Like categories, they are yours to add
  and remove.

### Setting the naming rule for a folder

By default AutoNyan infers a folder's naming style from the files already in
it. Once a folder holds documents named in several different ways, the names
it generates can drift between those styles. To state the rule yourself, write
it in the folder's **description** in Drive: open the category folder's
details pane (select the folder and press **i**, or choose *File information*
→ *Details*) and type the rule into the **Description** field — for example:

> `YYYY-MM_issuer`. Use the issue date, in English.

The description is plain text that AutoNyan reads; there is no special syntax
to learn. When a folder has one, it takes **precedence** over the style of the
existing files, which are then used only as examples. A folder with an empty
description behaves exactly as before. The same text is also shown to AutoNyan
while it classifies, as a hint about what the folder is for, so a short
sentence about what belongs there helps classification too.

A **subfolder** can have a rule of its own. One without a description follows
the rule of the nearest folder above it that has one, so a rule written on a
category covers all of its subfolders until you give one of them a different
rule. The example names AutoNyan looks at always come from the folder the
document is actually filed into.

Two things to know:

- The rule is read **each time a document is filed**, so editing it needs no
  restart and applies to the next document. The documents AutoNyan already
  filed in the folder are renamed to match within about an hour — see
  [Re-organizing documents that are already filed](#re-organizing).
- Very long descriptions are **cut off** before AutoNyan reads them; keep the
  rule to a few lines.

### Re-organizing documents that are already filed {#re-organizing}

A document is named and placed when it is filed, but that is not final. When
you **change a folder's naming rule** or **add or remove a subfolder** directly
inside it, AutoNyan goes back over the documents it filed in that folder and
brings them in line. This runs about once an hour, together with the
re-examination of *Uncategorized*.

- **A changed naming rule renames.** Editing a folder's description gives the
  documents in it new names under the new rule. This reaches the subfolders
  that follow the same rule, and stops at any subfolder with a rule of its own.
  The same care applies as on first filing: the extension is kept, and a
  document keeps its current name when AutoNyan is not confident about a better
  one.
- **A new subfolder moves.** Adding a subfolder re-examines the documents in
  its parent folder, and the ones that fit are moved into it. A document keeps
  its name when it moves, unless the subfolder has a naming rule of its own.
- **It happens once per change.** While a folder's description and subfolders
  stay as they are, nothing in it is looked at again.
- **Changes are applied directly.** There is no preview step: an edited
  description takes effect on the next hourly run, so read it over before you
  leave it.
- **A document never changes category this way.** Only its current folder and
  the folders below it are considered. It is never moved up, into another
  category, or back to *Uncategorized*.
- **A large folder takes several runs.** Up to 50 documents are re-examined per
  run, counting the ones from *Uncategorized*; the rest follow in the next
  runs.

**Which files it leaves alone:**

- **Files you renamed or moved yourself.** If a file's name or folder is no
  longer the one AutoNyan gave it, the file is treated as yours and is not
  touched.
- **Files AutoNyan did not file.** A file you put into a category folder
  directly was never read, so there is nothing to re-organize it by.
- **Names that were already in place when this feature arrived.** A document
  filed before it existed keeps its name until the *next* change to its
  folder's naming rule. A rule you had set up earlier does not rename anything
  by itself; edit the description to have it applied. Subfolders are different:
  such a document is checked once against the subfolders its folder already
  has, and moved into the one that fits without being renamed.

**What you are told.** A re-organization sends no email per document. You get
**one summary email per folder** for each run, listing every file that was
renamed (old name → new name) or moved (and where to), and nothing at all when
no file changed. It goes to the people the folder you changed is shared with.

**Calendar events are not registered again**, and there is no command to undo a
re-organization. The summary email is your record of the old names; the
previous name and folder of every file are also kept on AutoNyan's side, so
whoever operates your instance can look them up.

## Calendar registration

Some **categories** have a **calendar** attached to them. For a document that
AutoNyan files into one of those, it also reads the dates out of the text and
registers them as events — useful when one document carries a month of them, like
a school newsletter.

This happens **after classification**: the category AutoNyan decided on is what
picks the calendar. You do not need a separate folder for it — drop the document
in the same watched folder as everything else.

### Which categories register events

Not all of them. Whoever runs your AutoNyan instance decides which categories
register events and which calendar each one writes to. The **category name** —
the name of the category folder — is what appears in the subject line of the
email. A document in a category with no calendar attached is classified and filed
exactly as before, and nothing about it changes.

If you are not sure whether your category registers events, ask them; there is
nothing in Drive that shows it.

**Two cases register nothing**, even when the document is full of dates:

- **AutoNyan filed it as *Uncategorized*.** With no category there is no
  calendar to write to.
- **AutoNyan was not confident about the category.** Because an event it creates
  is never moved or removed afterwards, a doubtful guess would leave you deleting
  events by hand from the wrong calendar. It registers nothing instead.

In both cases you still get the ordinary classification email, and it tells you
the category AutoNyan chose.

### What lands on the calendar

Only entries whose date AutoNyan can actually pin down become events. For each
one:

- **A date with a time** becomes a timed event. If the document gives no end
  time, the event is **one hour** long by default.
- **A date with no time** becomes an **all-day** event.
- **A year that the document leaves out** — as most newsletters do, writing just
  `15日（水）` — is resolved against the date the document itself was last
  modified in Drive, rolling into the next year when the month has already
  passed. A January entry in a March newsletter is therefore *next* January.
- **The location and any note** in the document are carried onto the event.
- **Reminders follow your own calendar settings.** AutoNyan does not choose a
  reminder for you.

AutoNyan **cannot invite anyone** to the events it creates. They appear on the
calendar for everyone who already has access to that calendar, but nobody is
sent an invitation.

### One document, one email

However many events a document produced — one or thirty — you get **a single
email**, not one per event. It tells you:

- the **calendar** the events went to and the **file** they came from,
- the list of **events that were registered**, with their dates and times,
- the list of **events that were not registered** because AutoNyan was not
  confident enough about them, each with its confidence figure — these are
  reported rather than dropped silently, so you can add them by hand if they are
  real, and
- a warning **if the document was too long to read all of it**, which means some
  events may be missing entirely.

**Who receives it.** Like the classification email, it goes to the people the
**destination category folder** is shared with.

### Adding the same document again

**Re-adding or re-scanning a document creates no duplicates and sends no second
email.** Each event is identified by the document it came from together with its
date and title, so registering it a second time does nothing. Since no new event
was registered, no email is sent either — silence after a re-add is the expected
result, not a failure. This holds however the document reaches the calendar the
second time, including when a re-classification sweep files a document out of
*Uncategorized* into a category that has one: its events are registered then,
for the first time.

One consequence is worth knowing: if a **corrected** version of a document moves
an event to a different date, that counts as a *new* event. The event on the old
date stays on the calendar, and you should delete it yourself. AutoNyan never
moves or removes an event it has already created.

## Notification emails

After AutoNyan finishes with a document, it sends a **notification email** so
you know what happened without having to go and look. You get one email per
document. This section describes the email about
**classification and filing**; the separate email about calendar events is
described in [Calendar registration](#calendar-registration) above, and the
summary email sent after a naming rule or subfolder change in
[Re-organizing documents that are already filed](#re-organizing).

:::note

Notification emails are currently sent in **Japanese**, regardless of the
language you are reading these docs in.

:::

**Who receives them.** Success notifications go to the people the **destination
category folder** is shared with — so whoever can see a category folder is told
when a new document lands in it. For a subfolder, that is everyone who can see
the subfolder, which includes the people its parent category is shared with.
Failure notifications go to the **owner** of the
relevant folder.

**When a document is processed successfully**, the email tells you:

- the **file name** the document now has in Drive — and, when it was renamed,
  its **original name** as well, so you can tell which document it was,
- the **category** it was filed under (or *Uncategorized* if nothing fit) — as
  a path such as `Invoices/Acme` when it went into a subfolder,
- a **confidence** figure for that category,
- the **reasoning** behind the choice, and
- a short **summary** of the document's contents.

This is usually all you need to confirm a document was filed where you expected.

**When something goes wrong**, AutoNyan sends a failure notification instead. It
names the stage where processing stopped and includes the error, together with an
**event ID** and a **"ログを開く" link** that opens the matching log entries for
whoever operates your AutoNyan instance. If you receive one of these, or a
document never seems to get processed, see
[Troubleshooting & FAQ](./troubleshooting.md).

## Next steps

- **[How AutoNyan Works](./overview.md)** — the concepts behind the flow.
- **[Supported File Types](./supported-files.md)** — what AutoNyan can read.
- **[Troubleshooting & FAQ](./troubleshooting.md)** — when something does not
  look right.

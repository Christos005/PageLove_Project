# Support Desk Demo on Pagelove

A small support desk built on [Pagelove](https://pagelove.com): a ticket board and a help centre. Visitors can raise tickets, move them between columns, delete them and vote on help articles. Everything else is locked down by Pagelove's own permission rules and validation.

**Live demo**
- Ticket board: https://kept-vase-4778.onpagelove.com/index.html
- Help centre: https://kept-vase-4778.onpagelove.com/help.html

I built this with Claude (Anthropic's AI assistant). Claude wrote the code. I set the requirements, deployed it, tested it on the live site and worked through the problems that came up. The issues we hit are written up as support tickets below.

---

## What it does

### Ticket board (`index.html`)
- Four columns: **New**, **In progress**, **Waiting on customer** and **Solved**, each with a ticket count.
- A form to add a ticket with a title, customer name, priority (Low / Normal / High) and a short description.
- Drag and drop between columns, plus a **Move to** menu on each ticket for phones and keyboard users.
- Delete, with an inline confirmation.
- Live updates: if someone else changes the board, open copies refresh themselves.

### Help centre (`help.html`)
- Knowledge-base articles with a title, category and body, starting with three guides for first-time Pagelove builders.
- A search box and category filters.
- A **Was this helpful? Yes / No** counter on each article, one vote per browser.

Both pages link to each other, work on mobile and support dark mode.

---

## How it works on Pagelove

There's no separate backend. On Pagelove, the HTML page *is* the app and its data. The browser changes parts of the page directly with HTTP requests that target an element by CSS selector:

| Action | Request |
| --- | --- |
| Add a ticket | `POST /index.html` with `Range: selector=#lane-new` |
| Move a ticket | `MOVE /index.html` with `Range: selector=#t-…` and `Destination-Range: selector=#lane-solved; placement=append` |
| Delete a ticket | `DELETE /index.html` with `Range: selector=#t-…` |
| Vote | `PUT /help.html` on one counter, with `If-Match` so simultaneous votes don't overwrite each other |

### Who can change what (`authz.html`)
Permissions are Pagelove `AuthorizationRule` items:
- Visitors may **add tickets** to a column, **move** tickets and **delete** tickets, and nothing else on the board.
- Visitors may **only update the vote counters** on the help page. They can't edit articles.
- The site owner, matched by Pagelove account ID, has full control of both pages.
- The rule and schema files themselves can't be read by visitors.

### What can be saved (`schema.html`)
- **Closed shape constraints** list the exact elements and attributes allowed in a ticket, an article and a vote counter. Anything else, such as an injected `<script>`, is rejected.
- **Schemas** require a ticket's title, customer, priority and created date. Priority must be Low, Normal or High, and vote counts must be whole numbers.

---

## Tested on the live site

| Check | Result |
| --- | --- |
| Add, move and delete a ticket as a visitor | ✅ allowed |
| Ticket with priority "Urgent" | ❌ rejected (422) |
| Ticket with no title | ❌ rejected (422) |
| `<script>` posted into a column | ❌ rejected (422) |
| Visitor edits a page heading or an article | ❌ refused (401) |
| Visitor reads the permission rules | ❌ refused (401) |
| Valid vote | ✅ saved |
| Two votes at the same moment | ✅ second one refused (412) and retried |
| Negative or non-number vote count | ❌ rejected (422) |

**Not yet tested:** editing articles through the live site as the owner. This host has no sign-in page, so for now the owner edits articles by uploading files.

---

## Issues found while building

Written the way I'd log them as support tickets.

**1. Page loaded with no styling, and the column counts stayed at 0**
- *What happened:* The pages referenced `/assets/app.css` and `/assets/board.js`. Both returned 404.
- *Cause:* Dragging files into the Pagelove console uploads them all to the site root and drops the folders, so the files ended up at `/app.css` and `/board.js`.
- *Fix:* Point the pages at root-level paths.
- *Suggestion:* Warn in the console, or the docs, that drag-and-drop flattens folders.

**2. One file silently didn't update**
- *What happened:* Three files were re-uploaded together. Two updated, but `index.html` stayed on the old version. Fetching it fresh with no cache confirmed it wasn't a caching problem.
- *Fix:* Re-uploading `index.html` on its own worked.
- *Suggestion:* The console should confirm, file by file, what was replaced.

**3. Every vote was rejected (422), even valid ones**
- *Cause:* In a closed shape, the container element's own attributes must also be permitted. The help page's `aria-label` and the vote box's `itemscope`/`itemtype` weren't, so any change on the page failed validation.
- *How it was found:* Reading the 422 response body, which named the exact attribute.
- *Fix:* Include those attributes in the shape's `selector`.
- *Suggestion:* The docs do cover this, but it's easy to miss. A worked example of a closed shape on a real container would help.

**4. "Only I can edit articles" can't be done in the browser yet**
- *Cause:* The host has no sign-in page. Passkey sign-in has to be turned on by the operator.
- *Workaround:* The owner edits by uploading files.
- *Suggestion:* Explain to new users early on how sign-in works on a new host.

---

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Ticket board |
| `help.html` | Help centre with three starter articles |
| `board.js` | Board behaviour: add, move, delete, counts, live updates |
| `help.js` | Search, filters and voting |
| `app.css` | Shared styles, mobile layout and dark mode |
| `authz.html` | Permission rules |
| `schema.html` | Schemas and shape constraints |

## Deploying your own copy

1. Create a Pagelove host in the console.
2. In `authz.html`, replace `YOUR_ACCOUNT_ID` with your own Pagelove account ID.
3. Upload all the files to the **root** of the host. Upload `authz.html`, `schema.html`, `app.css`, `board.js` and `help.js` first, and the two pages last.
4. Open `/index.html` and `/help.html` on your host.

Never put your Pagelove API key in these files or commit it to the repo.

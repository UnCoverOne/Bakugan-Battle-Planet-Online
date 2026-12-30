# Administrator Patch Notes Editor

## Access

Sign in as an Administrator and open **Administrator → Patch Notes** at `/admin?tab=patches`.

The Patch Notes API (`/api/admin/patch-notes`) requires the existing Administrator role for reading and writing. Public pages never fetch draft records.

## Creating a patch

1. Select **New Patch**.
2. On **Overview**, enter a semantic version, title, and summary.
3. Add or rename sections using **Outline**.
4. Use **Add change** to create Card, Bakugan, BakuCore, Mechanic, Bug Fix, or General entries.
5. For catalogue-related changes, search and select the referenced element. Enter before/after values and an explanation.
6. Use **Preview** to review the content before publishing.
7. Save a draft or select **Publish**. Publishing requires confirmation and at least one described change.

Saved drafts autosave after the editor has been idle for 2.5 seconds. Unsaved new patches must be saved explicitly once a version and title have been set. Changes to an already-published patch are only saved when an Administrator explicitly selects Save Changes/Publish. Leaving with unsaved edits prompts confirmation.

Section and change order can be adjusted with the adjacent Up/Down controls on desktop and mobile. Change entries can be duplicated or deleted.

## Publishing and URLs

- `/updates`: Published patch history, newest version first.
- `/updates/<article-id>`: Permanent article-detail URL. Existing version-based URLs remain valid even after an article is reassigned.
- Homepage: Shows deployed application version from `lib/content/versions.ts` and dynamically links to the latest *published* patch.
- Drafts and archived patches are not visible to visitors.
- The bundled v0.4.0 development update remains available until overridden by a saved administrator record.

Administrators can change a saved or published article's type, version, or Hotfix parent in Overview. Saving the reassignment as a draft leaves the current public article unchanged; publishing updates the displayed metadata but preserves the permanent URL, original publication date (unless explicitly edited), content, related references, and revision history. A type/version pair must be unique across drafts and live articles. Reassign dependent Hotfixes before changing their parent Patch's type or version.

Publishing notes **does not deploy code or modify card/gameplay data**. Catalogue references only document affected elements.

## Technical notes

Records are stored as structured JSON in the existing D1 `admin_resources` table, under resource type `website-patch`. Saves use revision checks so concurrent administrators cannot silently overwrite existing records. The public list falls back to the bundled development note if the database is unavailable.

This initial release includes structured entries, catalogue search, comparisons, section navigation, responsive editing, drafts, preview, archive, and publishing. Planned advanced editorial features (scheduled publication, revision restoration, rich media uploads, multi-admin approvals, and bulk spreadsheet-style changes) are not implemented yet.


## Hotfix articles

Choose **+ Hotfix** from Website Updates. Every Hotfix requires an existing parent Patch, selected in the editor. Its version is a four-part identifier such as `1.2.0.1`, derived from the first three components of its parent Patch; the editor suggests the next available suffix. The server validates the association and requires the parent to be published before its Hotfix can be published. Hotfix articles start with an editable **Bug Fixes** section and offer the full structured article editor, draft, preview, publication and archiving tools. Their public URL is `/updates/hotfix-1.2.0.1`. Published Hotfixes appear individually in Update History and link to their parent Patch, but never replace the homepage's featured Release/Patch or change the deployed application version. Delete associated Hotfixes before deleting a parent Patch.

## Redesigned editor (format 2)

The five insertion types are Rich text, Media, Comparison, Catalogue references and Catalogue change. Use the section selector or searchable outline to switch sections; Organize provides reordering, renaming and duplication. Existing articles are upgraded in memory when opened for editing; their live record remains unchanged until publication. Rich text is stored as a constrained node tree rather than arbitrary HTML. Catalogue references store only the public catalogue identifier, and comparison values are immutable article snapshots. Galleries accept up to 24 uploads with a responsive maximum column count. Use Article settings for related articles and the article actions menu for revision history and archiving. Cover artwork can be displayed above the title, behind it, or only on article cards.

Comparison text can use optional rich formatting or automatic differences (plain ability text); saved card revisions can populate either side. Use the organizer's selection actions to move several sections to the top or bottom, or remove them together.

### Section organization and rich authoring
Organize shows the actual section order in one vertical list. Select sections directly using their checkboxes; bulk actions are available when any are selected. Searching filters the list without changing article order. Clear search before reordering. The section title opens its content; its action menu renames, duplicates or deletes the section. Done closes the organizer; the regular article draft/publication controls remain authoritative.

Rich text blocks activate the local Tiptap editor on demand. The desktop toolbar and mobile Text, Paragraph and Insert menus provide typography, alignment, spacing, lists, links, tables, notices and catalogue references. Right-click text and structured elements for contextual commands; touch selection retains native browser handles and clipboard actions. The structured article JSON remains the storage format, with bounded formatting attributes validated server-side; public rendering has no dependency on Tiptap. Existing articles are converted only when edited, not republished automatically.

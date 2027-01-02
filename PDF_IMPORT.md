# Original PDF lesson pages

In either lesson editor, drag a PDF onto the lesson body or choose **Insert → Import PDF**. PDF imports are separate blocks between editable paragraphs. The editor switches to continuous preview when a week contains a PDF, because different original page sizes must not be cropped into the editor's fixed A4 columns.

- Imported files are stored in the existing week content as base64 of the untouched PDF; the original bytes are not recompressed. The page list is separate, so editing order and deleting selected pages do not change the source.
- Use Open original for native PDF viewing/zoom. Download pages exports the current selection; a complete unchanged selection is the original file byte for byte.
- Download PDF for a PDF-only week returns the source directly when the page order and selection are unchanged. Other PDF exports copy the original PDF page objects into the assembled document, retaining the page boxes, rotation, fonts, vectors and original image streams. School headers and footers are not painted over imported pages.
- Word export is necessarily a different format: it inserts 300-DPI PNG page images without JPEG compression. Word cannot preserve the native PDF vectors, page geometry or interactive features perfectly. For accurate printing, the app's Print action downloads the original-page PDF if the chosen lesson includes imported PDF pages.
- Limits: one PDF per drop, 8 MiB and 80 pages per PDF, and a 12 MiB per-week HTML import budget. Existing workspace/server save limits still apply. Oversized, corrupt and password-protected files fail without mutating the lesson.
- PDF page copying is intended for static lesson notes; interactive forms, signatures, attachments and document-level navigation may not survive merging or page selection. The original source remains available unchanged.
- Imports never perform OCR or extract editable content. Original PDF bytes remain in lesson saves and backups; previews are generated locally, not saved as images.

## Verification

```sh
npm ci
npm run build
node --experimental-strip-types --test tools/*.test.mjs
node --test --test-name-pattern='original PDF drop|PDF import alongside|admin PDF file picker|file drop inserts an image' tools/studio.browser.mjs
```

The feature branch is based on the remote `fix/studio-save-navigation` commit `00938eb`. Before deploying to an updated server checkout, integrate the feature commit onto the actual production branch without resetting its server-only commits, then rebuild and rerun the tests.

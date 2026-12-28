# WAEC question bank pilot
Open /questions from the landing page or use the link in the lesson editor. The editor opens the bank with the current week's title as a search term.

Import an authorised JSON, CSV or TSV export. JSON accepts an array or an object with a questions array. Example using an original practice question:

```json
[{"subject":"Biology","year":2020,"number":1,"text":"Which structure controls the cell?","options":["Nucleus","Cell wall","Vacuole","Cytoplasm"],"sourceUrl":"https://example.org/biology","topic":"Cells"}]
```

CSV/TSV columns are subject, year, number, text, A, B, C, D, E, sourceUrl, topic, imageUrl. A through E are option columns, with at least two required. Quote fields containing commas or line breaks. Optional imageUrl and topic fields can be omitted. Use a source URL for each record. Answers and explanations are ignored.

Preview the import, resolve issues, then save valid records as drafts. Repeated question text and options for the same subject and image are skipped. Review and approve each draft. The source image is opened through its URL, so continued availability depends on the source.

This pilot uses browser IndexedDB on the current device. Export a backup before clearing browser data. The pilot does not fetch source pages, synchronise across devices, provide access control, or run a timed CBT. A licensed export or documented API is needed to verify a real source import. Central storage, authentication and CBT delivery remain future work.


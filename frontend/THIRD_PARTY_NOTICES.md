# Third-party notices

The published `on-device-chat` bundles contain the code listed below.

## EntityDB (`@babycommando/entity-db` 1.0.11)

- Author: babycommando. Source: https://github.com/babycommando/entity-db
- Licence: Apache-2.0, as declared in the package's `package.json`. The npm tarball and the GitHub
  repository do not contain a LICENSE file, so no licence text or NOTICE file from the author could be copied here.
- Use in this library: IndexedDB vector store for the opt-in "Local vector memory" feature
  (`src/lib/vectorMemory.ts`). Only `insertManualVectors`, `queryManualVectors` and `delete` are called.
- Build change: EntityDB imports `@xenova/transformers` and starts a model download when it is imported. The
  build replaces `@xenova/transformers` with an inert shim (`src/shims/xenova-transformers-shim.ts`), so the
  bundle contains none of transformers.js v2 and EntityDB's own text embedding is switched off.
  EntityDB's source file is otherwise unmodified.

## idb (`idb` ^8)

- Author: Jake Archibald. Source: https://github.com/jakearchibald/idb
- Licence: ISC.
- Use: small IndexedDB wrapper that EntityDB imports. It is bundled together with EntityDB.

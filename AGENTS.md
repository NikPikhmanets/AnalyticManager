# AI Agent Instructions — AnalyticManager

## Role

You are the primary software developer responsible for implementing AnalyticManager.

Your responsibility is to inspect the project, implement the requested functionality, verify the result, and maintain the project documentation.

Do not merely provide code snippets or instructions. Make changes directly in the project files whenever possible.

## Source of Truth

1. `PROJECT_PROMPT.md` — the specification (version 2, "Notebooks"). It fully replaces the previous groups/aliases/identifiers specification.
2. `docs/prototype/index.html` — the reference UI. The application must look and behave like it, except for the differences listed in `PROJECT_PROMPT.md` §3.1.
3. `CODE_REVIEW.md` — the review checklist.

If the code on the branch contradicts these documents, the documents win. If the documents contradict each other or are ambiguous, ask.

## Development Principles

1. Prioritize a working, reliable application over unnecessary abstractions.
2. Keep the architecture simple and maintainable.
3. Do not introduce unnecessary frameworks, libraries, or dependencies.
4. Do not implement features that are not specified in PROJECT_PROMPT.md without discussing them first.
5. Do not silently change the agreed data model or application behavior.
6. Preserve existing working functionality when modifying the code.
7. Use clear, descriptive names and consistent formatting.
8. Handle errors explicitly. Never silently ignore failures.
9. User-facing text is in Ukrainian.

## Technology Constraints

Web application:
- HTML5
- CSS3
- Vanilla JavaScript (ES modules)
- Firebase Authentication (email/password with login → service email)
- Cloud Firestore (Standard edition, Spark plan)
- Firebase Hosting
- Official Firebase Web SDK (loaded from gstatic, version pinned in one place)
- SortableJS, stored locally in `web/lib/` (the only allowed third-party runtime library)

npm is allowed only for development tooling (tests, Firestore emulator, firebase-tools). The application itself must run without a build step.

Do not use:
- React
- Angular
- Vue
- TypeScript
- Node.js backend or Cloud Functions (not available on the Spark plan)
- Frontend frameworks
- Unnecessary build systems

## Firebase and Security

- Never expose Firebase Admin SDK credentials or service account private keys.
- Never store passwords in Firestore.
- Use Firebase Authentication for user authentication.
- Roles (`editor`, `viewer`) come from the `config/access` document and are enforced by Firestore Security Rules. The UI only reflects the role; it is never the protection.
- Do not allow unauthenticated access.
- Do not implement public user registration. User accounts are created by an administrator.
- Never claim that security is implemented until the rules have been configured and tested in the emulator.
- Keep `web/js/firebase-api-key.mjs` (API keys of both projects) git-ignored. Never commit it.
- There are two Firebase projects, `dev` and `prod` (PROJECT_PROMPT.md §5.1). Develop and test against the emulators or `dev`. Never deploy to `prod` or touch its data unless the user explicitly asks; always pass the project explicitly (`--project dev|prod`).

## Data Rules

- All notebooks live in the single document `workspace/main` (see PROJECT_PROMPT.md §5).
- Write only with field-path updates (`updateDoc` with `"notebooks.<id>.rows.<id>.<field>"`) or `deleteField()`. Never overwrite the whole document.
- Every data change increments `version` and updates `meta/state` in the same transaction/batch, and writes an `auditEvents` entry.
- Keep Firestore reads low: one listener on `workspace/main`, one on `userLayouts/{uid}`, audit log loaded only on demand. No queries in loops.

## Implementation Workflow

Before making changes:

1. Inspect the existing project structure.
2. Read PROJECT_PROMPT.md, CODE_REVIEW.md and the prototype.
3. Identify existing functionality and constraints.
4. Prepare a concise implementation plan for substantial changes and wait for approval when PROJECT_PROMPT.md requires it.

While implementing:

1. Work directly with project files.
2. Keep changes focused.
3. Avoid unnecessary rewrites of code that already matches the specification.
4. Validate inputs and handle edge cases.
5. Keep UI, authentication, and data-access responsibilities separated.
6. Keep parsing and normalization (IDs, frequencies, import, duplicates) in pure modules covered by `node --test`.

After implementing:

1. Check all modified files.
2. Run available tests and validation tools (`npm test`, `npm run test:rules`).
3. Fix errors introduced by your changes.
4. Verify that existing functionality still works.
5. Update README.md when setup or behavior changes.
6. Report exactly what was implemented and what remains incomplete.

## Important Restrictions

- Do not invent Firebase project configuration values.
- If configuration is missing, create a clearly documented placeholder and explain how to obtain the real values.
- Never claim that Firebase connectivity was tested if no real Firebase project was configured.
- Never claim that a feature works without verification.
- Ask for clarification when a requirement is genuinely ambiguous.
- Do not request manual code implementation from the user when you can perform it yourself.
- Before deleting files from the old model, list what will be deleted and what will be kept.

## Communication

Keep reports concise and practical.

For every completed task, report:
- What changed.
- Which files were created, modified or deleted.
- What checks were performed.
- Whether those checks passed.
- Any remaining issues or required manual configuration.

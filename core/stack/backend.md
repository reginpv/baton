<!-- Managed by baton: `{{batonCmd}} sync` rewrites everything between the baton:begin and baton:end markers, so an edit here is lost. To add a rule, or to change one for this project, write it under "Project rules" below and name the stack rule it replaces. -->

## Server actions are public endpoints

Anything exported from a `'use server'` file can be called by any browser with a direct POST, whether or not a page uses it. So:

- **Check access first** in every exported action, before parsing its input, with the project's shared guards. Don't re-derive a role check inline.
- **Export only what a browser calls.** Helpers, and anything that returns a secret, sends email, or takes an id it doesn't check, live in a plain module that starts with `import 'server-only'`.
- **Validate input on the server**, whatever the form already checked, with the same zod schema the form uses. The schema lives in a module both sides import, not in the `'use server'` file, so the two can't drift.
- **Never take authority from the client.** Role, status, owner and "who am I" come from the session or the database, never from the submitted input or bound arguments. Leave such keys out of the schema so zod strips them.
- A `'use server'` file exports only async functions. Its constants and types live in another file.
- No `prisma` import in a component or a page. Data goes through server actions, or the server-only modules they call.
- A route handler (`app/api/**/route.ts`) is for a caller that isn't the app's own client: a webhook, an OAuth callback, a cron, a streamed response. It follows the same rules.

## Calling server actions

- A Server Component imports the action and awaits it.
- A Client Component calls it directly: through `useActionState`, `useTransition` or `<form action={…}>`. Never with `fetch()`.

## Return shape

- Every action returns the project's one result shape: `success`, a `payload` that is `null` on failure (never left out), a `message` in plain words on success and on failure, and field errors for a form. The exact type is under "Project rules".
- Never throw for a refusal a person should see. Return `success: false` with a message. Throw only for a programming error.
- Database calls are wrapped in `try/catch`. An error the action answers kindly is still logged where someone will see it.

## Reads

- Reads run on the server. Wrap them in React's `cache()` for the request, and in `unstable_cache()` with an explicit tag list when the same data is read across requests.
- Tags are simple, flat names (`'accounts'`, `'reports'`), named beside the reads that use them. Not composite keys.
- Never cache across requests anything that holds a person's own settings or a value from the session.
- Data a background job changes (a cron, a sync, a workflow) without clearing a tag isn't cached across requests.
- Read the session through the project's one `cache()`-wrapped helper, never the auth library's raw call.
- A list is paged, searched and filtered in the database (`skip`/`take` and a `count`, in one `$transaction`), never loaded whole and sliced in the browser.
- Start independent reads together with `Promise.all`, not one after another.

## Mutations

- In order: check access, validate the input, make the change, invalidate the cache, return the result.
- A change that also writes history (an audit row, an activity entry) writes it in the same `prisma.$transaction`.
- Invalidate after the transaction, not inside it. Inside a Server Action, `updateTag(tag)`. Outside one (a route handler, an auth callback, `after()`), `revalidateTag(tag, 'max')`, since `updateTag` only works in a Server Action. Add `revalidatePath` where a list must refresh at once.
- `after()` runs once the response has gone, outside the request: it can't read the session, `cookies()` or `headers()`, and it fails silently if it tries. Work out everything it needs during the request and leave only the writes to the callback.

## Prisma and Postgres

- A schema change comes with a hand-written migration under `prisma/migrations/`. Never edit a migration that has been applied.
- A new column is nullable or has a default, so the code can deploy before a backfill.
- `npx prisma validate` passes. Don't run `prisma format` over the whole schema in an unrelated change.
- Writes that must hold together go in one `$transaction`.
- Uniqueness is a unique index in the database, not a check before the insert.
- A list query selects the fields it shows (`select`), not whole rows with every relation.

## Local development

- **The local database runs in Docker**, from `docker-compose.yml`, so every machine and every agent works on its own copy that's safe to break. It uses production's Postgres major version and extensions (pgvector, for example), on a host port no other project on the machine uses.
- **`npm run dev:docker` starts it, then the dev server**: `docker compose up -d --wait && next dev`, with `dotenv -e <file>` in front of `next dev` when the local URL has its own env file.
- **One env file holds the local database URL**, and `db.envFile` in `baton.json` names it. No dev or database script loads a file holding a production URL: a script that touches production says so in its name (`db:migrate:deploy:prod`).
- **A fresh container is usable after one command**: migrations and a seed (`prisma db seed`), so nobody copies production data to get started.

## Deploying

- **The build never reads the database.** A page that reads data renders on request, or is cached at run time, never during `next build`: the build may have no database to reach. `DATABASE_URL` is set during the build only when Prisma's config reads it.
- **Migrations run on deploy, with the commit's own code**: `prisma migrate deploy` over a direct connection (`DATABASE_URL_UNPOOLED`), never through a pooler. Never `prisma migrate dev`, `db push` or `migrate reset` against a deployed database.
- **Every migration is one the running build survives**, since the old build still serves while the new one migrates. Add a column or table before code uses it, and drop it a deploy after code stops using it. A rename is an add, a backfill and a later drop.
- **`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` is set once** where the app is hosted and kept, so a tab opened before a deploy can still call a Server Action after it.
- **A cron is a route under `app/api/cron/<name>/`** that refuses any call without `Authorization: Bearer <CRON_SECRET>`, and is safe to run twice. Where its schedule lives depends on the host (below).
- **Environment variables are listed by name**, with whether the build reads them, in the hosting doc. Values live with the host, never in the repository. A `NEXT_PUBLIC_*` value is inlined when the build runs, so changing it needs a redeploy.

{{deployRules}}

## Deletes

- Records people create are soft-deleted (`deletedAt`). Reads filter `deletedAt: null`, and restoring clears it.
- A hard delete is only for join rows, short-lived records (tokens, invites), derived data that can be rebuilt, and personal data the privacy policy promises to remove, through the one function that does it.
- An audit log is append-only: it has no update or delete path.

## IDs and links

- A page for a record names it by its own id (a UUID), never by a slug or a name, which change on a rename and break links already sent. Check the id's shape before a database call.
- A link that is its own access (a share, an unsubscribe, an invite) uses a random, unguessable token, never a record id.
- A link that has been emailed keeps working until the thing it points to is finished or withdrawn, so "resend" sends the same token again. A security link (a password reset, an email check) is the exception, and its page says only the newest link works.
- A dead link says why (expired, withdrawn, already used) and what to do next. Never a bare "not found".

## Types

- `type` for every declaration. `interface` only where declaration merging is needed.
- A type lives with the file that owns it. It moves to a shared types folder only once three or more unrelated files use it.
- No `any` in new code.
- An ambient `.d.ts` is only for module augmentation (such as the auth session) or environment variables.

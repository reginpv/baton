# Backend rules

How to write server code in this repository: server actions, data access with Prisma on Postgres, and caching. The reviewer checks changes against this page ([REVIEW.md]({{docsToRoot}}REVIEW.md), "House rules"), so each rule is something a reviewer can check.

The stack's rules come first. baton keeps them, and `{{batonCmd}} sync` updates the text between the markers, so don't edit it there. This project's own rules go under "Project rules" below, and they win where the two differ.

{{stackBlock}}

## Project rules

_To fill in (`/setup` drafts this from the code): where server actions live, the access guards, the exact result type, the shared schema module and field helpers, the session helper, the error logger, the audit log, which models soft-delete, and the public-ID scheme. Where the project deliberately differs from a stack rule, say which one it replaces._

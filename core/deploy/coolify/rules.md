### On Coolify

The app is hosted on Coolify, built from the `Dockerfile`: `{{docs.dir}}/architecture-hosting.md` has the environments, variables and scheduled tasks.

- **Migrations run as the container starts**, through `scripts/migrate-on-start.mjs`, before `next start`. Never in the build, and never in Coolify's pre-deployment command, which runs in the container already serving.
- **A new cron route needs a Scheduled Task in Coolify**, which only the human can add. Add its row to the hosting doc's table in the same change, and say in the report that the task needs adding.
- **A new `NEXT_PUBLIC_*` variable gets an `ARG`** in the Dockerfile's build stage, and the human marks it "Available at Buildtime" in Coolify. A secret is never a build argument.
- **A native dependency's system package** (a font, a library a binary loads) goes in the Dockerfile's `apt-get install`, so the image matches what ran locally.
- **One container serves.** The in-memory cache is empty after every deploy, and a second replica needs a shared cache handler first.

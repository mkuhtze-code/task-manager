# Manual Vercel release path

## Policy

Dokkit's Vercel projects are configured to ignore Git-triggered builds. Pushing a commit, opening or updating a pull request, and merging to `main` must not deploy the app automatically. GitHub Actions remains the place for push/PR validation.

Projects covered by this policy:

- `task-manager` — primary Next.js application
- `task-manager-capacitor-test` — Capacitor test project

The existing production deployments and assigned domains are left in place. Changing this policy does not roll back, delete, or replace a deployment.

## Release procedure

Only release a commit after the relevant GitHub Actions checks have passed and the change has been reviewed/approved.

1. Select the exact reviewed commit to release. Do not deploy an unreviewed working tree.
2. In a trusted checkout of the repository, authenticate with the authorised Vercel account and link the checkout to the intended project if it is not already linked:
   ```sh
   vercel login
   vercel link
   ```
3. For a non-production preview, deploy manually from the project root:
   ```sh
   vercel deploy
   ```
   Inspect and test the resulting URL before promoting anything.
4. For an approved production release, deploy explicitly to production:
   ```sh
   vercel deploy --prod
   ```
5. Confirm the resulting deployment is `READY`, verify the expected commit/project, and smoke-test the production URL and key sign-in/application flows.
6. Record the released commit SHA and deployment URL in the release/issue notes.

For a separate Capacitor test deployment, link the checkout to `task-manager-capacitor-test` and follow the same checks; do not accidentally deploy the test project as the primary app or vice versa.

## Guardrails

- Do not use a Git push or merge as a release mechanism; it does not deploy under this policy.
- Do not run `vercel deploy --prod` until checks pass and production release is explicitly intended.
- Never paste Vercel tokens or environment secrets into Git, issues, or logs.
- Manual deployment still runs a Vercel build and may incur build usage. This setting prevents automatic Git-triggered builds; it does not make a manual deployment free.
- Existing production deployments continue serving traffic until an authorised manual production deployment replaces them.

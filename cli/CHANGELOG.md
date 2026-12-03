# Changelog

Changes to the `postflare` CLI ([npm](https://www.npmjs.com/package/postflare)). It is released separately from the
server, with tags `cli-v<version>`; the server's changes are in the [root changelog](../CHANGELOG.md). From 0.1.0 on this
file is maintained by release-please from Conventional Commits touching `cli/`.

## Unreleased

### Features

* HTTP 429: wait for `Retry-After` (10 s without one, plus jitter) and retry, up to 4 times (`POSTFLARE_MAX_RETRIES`).
* The server version check is cached for 24 h (`server-version.json` next to the config), halving the requests of
  command loops; `postflare version` always asks the server.

* `postflare playbooks [query]`, `playbooks search`, `playbooks show <id> [--prompt]` and `playbooks stats`;
  `post --playbook <id>@<version> --variant A`, `posts edit --playbook/--no-playbook/--variant`, `posts --playbook`.
  The bundled skill tells agents to look up a playbook before writing and to attribute posts.

## [0.4.0](https://github.com/FerdiKT/postflare/compare/cli-v0.3.0...cli-v0.4.0) (2026-12-03)


### Features

* **cli:** account groups (groups, accounts group, --group, group:&lt;name&gt; selector) ([df6b0bb](https://github.com/FerdiKT/postflare/commit/df6b0bb932f9546217328c9a902a564b8b4bf660))
* **cli:** apps, links, --app and installs/revenue in analytics ([e4148ad](https://github.com/FerdiKT/postflare/commit/e4148adc1bace2249111697abf8dfc10c903294a))
* **cli:** print where to manage the plan on 402 plan_limit errors ([f4e2c3f](https://github.com/FerdiKT/postflare/commit/f4e2c3fea99f6833654e1ce6d546176fd8624a8d))
* **media:** delete files N days after every post using them is published; media gc and media status ([386e41c](https://github.com/FerdiKT/postflare/commit/386e41cd1572a48883567fca4fdabd5c4cb77c6d))
* serve media from an R2 custom domain (MEDIA_PUBLIC_URL) and add image thumbnails ([3e31e2b](https://github.com/FerdiKT/postflare/commit/3e31e2b199a1e3474005dd8fb204a8c4b2fc5f02))


### Bug Fixes

* **accounts:** record reconnects and keep working analytics on reconnect ([d0aec23](https://github.com/FerdiKT/postflare/commit/d0aec23adda45e507014a6658861b6366041ec89))
* **cli:** retry HTTP 429 with Retry-After; cache the server version check for 24 h ([d2fba95](https://github.com/FerdiKT/postflare/commit/d2fba95c787bd8c7af2180a12c2c23eadaddee65))
* **youtube:** replies to a comment go under it (comments.insert with parentId) ([4614d37](https://github.com/FerdiKT/postflare/commit/4614d371b8108e19cdbe2a0e8bd389a178771ac9))
* **youtube:** scheduled uploads count as published from publishAt; channel-level YouTube Analytics totals in account metrics ([70c7d8f](https://github.com/FerdiKT/postflare/commit/70c7d8fccd7151ff5f9c1f4fab9ee7e3e4eb1464))


### Documentation

* account groups (API, permissions, README, CLI, skill) ([13a4e4c](https://github.com/FerdiKT/postflare/commit/13a4e4ccaa15066188f1ce47cccac7bdeecf581c))

## [0.3.0](https://github.com/FerdiKT/postflare/compare/cli-v0.2.0...cli-v0.3.0) (2026-10-17)


### Features

* **youtube:** captions, language fields, playlist creation, localizations, watch time and retention analytics ([5f5c791](https://github.com/FerdiKT/postflare/commit/5f5c791186d652aa11daacdebd5cdb61eb82d6d8))

## [0.2.0](https://github.com/FerdiKT/postflare/compare/cli-v0.1.0...cli-v0.2.0) (2026-10-16)


### Features

* answer a reply under a published post (replyTo / pf posts comment --reply-to) ([51a8882](https://github.com/FerdiKT/postflare/commit/51a8882e3054c16822c09eb7ae891e22fdcd9823))
* **cli:** postflare version command and server compatibility warning ([e10340b](https://github.com/FerdiKT/postflare/commit/e10340ba4ca196440412521b94cbb551fce777ef))
* **cli:** skill install command and platform status in platforms output ([fb8f380](https://github.com/FerdiKT/postflare/commit/fb8f380a422cd76af6e60b1c0186688a52439ac3))
* comment under a published post (POST /api/posts/:id/comments, pf posts comment) ([03290a8](https://github.com/FerdiKT/postflare/commit/03290a83c3abad81b19d92585637dc2f8d300685))
* playbooks — recipe library for agent-written posts, with attribution and ranking ([f2cef8e](https://github.com/FerdiKT/postflare/commit/f2cef8e1434c3e688f4ab8f8c205ac76e2e70298))
* version info, daily update check and release automation ([fdf0f1d](https://github.com/FerdiKT/postflare/commit/fdf0f1dd5dccc6b02d646da7aacbcd5988da888a))


### Bug Fixes

* no double posts (commit semantics + needs_check), token refresh storm, D1 per-invocation budget, media lifecycle ([87d7892](https://github.com/FerdiKT/postflare/commit/87d7892e7a9a8f11d09fa4af27262aef0cd0c266))

## 0.1.0 (2026-10-13)

First release.

### Features

* `login` / `logout` / `whoami` / `workspaces` with named profiles (`~/.config/postflare/config.json`, mode 0600) or
  `POSTFLARE_URL` + `POSTFLARE_API_KEY`.
* `accounts`, `accounts options`, `platforms`: connected accounts, platform limits and per-post settings.
* `media upload` (streamed, multipart above 90MB up to 5GB, progress bar), `media list|import|rm`, `upload-link`.
* `post`: natural dates (`--at "tomorrow 9:00"`), several accounts, local files uploaded on the fly, per-platform
  settings (`--set tiktok.privacy_level=...`), threads, drafts, dry runs; `posts show|edit|cancel|retry|rm`.
* `analytics`, `analytics top`, `analytics refresh`.
* `--json` on every command, stable exit codes (0 ok, 1 error, 2 usage). Node.js 20+, no dependencies.

# @morning-start/dsh-plugin-myteam

Teams of expert agents inside DeepSeek Harness: a captain decides what gets done, members do it,
and every change lands as an event you can audit afterwards.

> **Status: not usable yet.** The plugin row loads, but it registers no tool and no panel —
> installing it today gives you nothing you can click. This page will say so plainly when that
> changes; until then treat it as a preview of the shape, not a feature.

## What it adds

One Host plugin row, `myteam`. The row is active but inert today.

What it is being built for, in two parts:

- **角色管理** — role definitions you write once and reuse across projects. A role says what an agent
  is for, which tools it may use, and which parts of the repository it may write.
- **任务管理** — tasks with dependencies, assigned by the captain to the member whose role covers the
  area the task touches. Two members can never hold the same files.

If you want to read what it is supposed to do before it does it, the scenario and function-path
document is [docs/02-场景与功能路径.md](docs/02-场景与功能路径.md).

## Install

**This bundle is under development, so it goes into a sandbox first.** Installing a
local bundle into the environment you actually work in risks a host that boots with a
broken composition; a sandbox makes that cost nothing.

With `@morning-start/dsh-plugin-creator` installed, ask the agent in Creator mode to:

```
dsh_sandbox { action: 'create', name: 'dev', plugin: '<this directory>' }
dsh_sandbox { action: 'start', name: 'dev' }
```

Then add a model once in the page (Settings → Models); the sandbox keeps it, so later
runs are just `start dev`.

Installing into the current environment is a deliberate step, not the default:

- publish it and install by registry spec, or
- the user explicitly decides to link it here, and sets `DSH_ALLOW_LOCAL_PLUGIN_INSTALL=1`
  for the host before restarting (the install guard in `@morning-start/dsh-plugin-creator` refuses a
  local bundle install otherwise).

A local directory install links this checkout, so later edits are picked up without
reinstalling — but a changed module needs a restart to load a fresh module generation.

## Verify

1. `dsh --profile <profile> --dump-config` shows the `myteam` row.
2. The row is active and the plugin loads without a diagnostic.
   Nothing is user-visible yet — that is the expected result right now, not a failure.

## Developing this plugin

Everything about building it — how to run the tests, where source and documents belong, the
invariants that must not break, and how to add a new capability — is in [AGENTS.md](AGENTS.md).
Publishing is covered there too; nothing is published from your machine.
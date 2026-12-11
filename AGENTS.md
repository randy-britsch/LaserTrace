<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Ubuntu workstation resource limits

- Assume this workstation has limited memory and CPU headroom. Run at most one memory- or CPU-intensive command at a time; never launch test shards or builds in parallel locally.
- Before a broad test, lint, TypeScript, or build command, check available memory with `free -h`. Prefer a focused check first.
- Cap local Node.js commands at `--max-old-space-size=1536` and run Jest with `--runInBand`. If a full suite or production build needs more, use GitHub Actions instead of raising the local heap limit.
- Do not run a local production build when less than 4 GiB is available, or alongside other known heavy work such as VS Code opening large embroidery files or Inkscape opening large PES/DST files.
- Set a reasonable timeout, monitor long commands, and stop a command that is stalled or consuming excessive resources. Do not leave heavy commands running in the background.
- For PES/DST inspection, prefer metadata and audit scripts over opening the file in VS Code or another editor.

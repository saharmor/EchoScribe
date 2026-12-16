import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { File } from "node:buffer"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { createServer } from "vite"

// Load the same TS modules, aliases and mode flag as the GitHub Pages build.
const vite = await createServer({
  define: { "import.meta.env.VITE_WEB_MODE": JSON.stringify("true") },
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
const { createTranscription, MAX_AUDIO_BYTES } = await vite.ssrLoadModule("/src/lib/transcription-api.ts")
Object.assign(globalThis, { File, window: {}, localStorage: { getItem: () => "test-key" } })

test("small recordings go directly to OpenAI, unchanged", async (t) => {
  const file = new File(["sample"], "recording.mp3")
  const fetch = t.mock.method(globalThis, "fetch", async (_url, { body }) => {
    assert.equal(body.get("file").name, file.name)
    assert.equal(await body.get("file").text(), "sample")
    assert.equal(body.has("prompt"), false)
    return Response.json({ text: "short" })
  })
  const run = createTranscription(file, "whisper", " ")
  assert.deepEqual(await run(() => {}), { text: "short", segments: [] })
  assert.equal(fetch.mock.callCount(), 1)
})

test("a 64 MB M4A preserves every AAC packet, prompt and part order across retry", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "echoscribe-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const source = join(dir, "recording.m4a")
  const tone = join(dir, "tone.m4a")
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=duration=10",
    "-ac", "2", "-c:a", "aac", "-b:a", "160k", tone])
  execFileSync("ffmpeg", ["-v", "error", "-stream_loop", "-1", "-i", tone,
    "-c", "copy", "-fs", "66000000", source])
  const file = new File([readFileSync(source)], "recording.m4a", { type: "audio/mp4" })
  const attempts = []
  const paths = []
  t.mock.method(globalThis, "fetch", async (url, { body, headers }) => {
    assert.equal(url, "https://api.openai.com/v1/audio/transcriptions")
    assert.equal(headers.Authorization, "Bearer test-key")
    assert.equal(body.get("model"), "whisper-1")
    assert.equal(body.get("prompt"), "Test names")
    const part = body.get("file")
    assert.ok(part.size > 0 && part.size <= MAX_AUDIO_BYTES)
    attempts.push(part.name)
    if (attempts.length === 2) return Response.json({ error: { message: "Busy" } }, { status: 429 })
    const path = join(dir, part.name)
    writeFileSync(path, new Uint8Array(await part.arrayBuffer()))
    paths.push(path)
    return Response.json({ text: ` segment ${paths.length} ` })
  })

  const run = createTranscription(file, "whisper", " Test names ")
  const progress = []
  const report = (message) => progress.push(message)
  await assert.rejects(run(report), /part 2 of 3.*Busy/)
  assert.equal((await run(report)).text, "segment 1 segment 2 segment 3")
  assert.deepEqual(attempts, ["part-1.m4a", "part-2.m4a", "part-2.m4a", "part-3.m4a"])
  assert.match(progress.at(-1), /part 3 of 3/)

  // Compare encoded audio bytes without container headers or timing metadata.
  const packets = (path) => execFileSync("ffmpeg", ["-v", "error", "-i", path, "-map", "0:a",
    "-c", "copy", "-f", "data", "-"], { maxBuffer: 80_000_000 })
  assert.ok(packets(source).equals(Buffer.concat(paths.map(packets))))
})

test("an unreadable large file never reaches OpenAI", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected request") })
  const file = new File([new Uint8Array(MAX_AUDIO_BYTES + 1)], "corrupt.m4a")
  const run = createTranscription(file, "whisper", "")
  await assert.rejects(run(() => {}))
  assert.equal(fetch.mock.callCount(), 0)
})

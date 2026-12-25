// Trae's agent task ends an overlapping turn on one conversation_id
// unfinished and with nothing said, which the plugin reports as a 502. A
// conversation's tasks therefore run one after another, while different
// conversations still run in parallel.
import "./nonet.mjs"
import { afterEach, expect, test } from "bun:test"
import { TraeCNAuthPlugin } from "./index.mjs"
import { fakeTrae, sse, signedIn } from "./fake.mjs"
import { unseal, V3_PATH } from "./agentv3.mjs"

let f
afterEach(() => f?.close())

const CHAT = "POST /api/agent/v3/llm_utils_chat"
const TASK = "POST " + V3_PATH
const enc = new TextEncoder()
const events = (list) => enc.encode(list.map(([e, d]) => `event: ${e}\ndata: ${typeof d === "string" ? d : JSON.stringify(d)}\n\n`).join(""))

async function send(hooks, { session = "", stream = false, signal } = {}) {
  const out = { headers: {} }
  if (session) await hooks["chat.headers"]({ sessionID: session, model: { providerID: "trae-cn", id: "glm-5" }, provider: { info: { id: "trae-cn" } } }, out)
  const opts = await hooks.auth.loader(async () => signedIn())
  return opts.fetch(opts.baseURL + "/chat/completions", {
    method: "POST",
    headers: new Headers(out.headers),
    signal,
    body: JSON.stringify({ model: "glm-5", stream, messages: [{ role: "user", content: "hi" }] }),
  })
}

test("agent tasks on one conversation run one after another", async () => {
  f = fakeTrae()
  f.route(CHAT, () => sse([["error", { code: 4011, message: "limited" }]]))
  let active = 0
  let most = 0
  const convs = []
  f.route(TASK, (r) => {
    const body = JSON.parse(unseal(r.text, r.headers.get("x-request-pin"), r.headers.get("x-requested-at")))
    convs.push(body.conversation_id)
    active++
    most = Math.max(most, active)
    const stream = new ReadableStream({
      async start(ctl) {
        await new Promise((r) => setTimeout(r, 60))
        ctl.enqueue(events([["thought", { thought: "ok" }], ["turn_completion", { task_completion: true }]]))
        ctl.close()
        active--
      },
    })
    return new Response(stream, { headers: { "content-type": "text/event-stream" } })
  })
  const hooks = await TraeCNAuthPlugin({ client: {} })
  const [a, b] = await Promise.all([send(hooks, { session: "ses_same", stream: true }), send(hooks, { session: "ses_same", stream: true })])
  expect(a.status).toBe(200)
  expect(b.status).toBe(200)
  expect(await a.text()).toContain("ok")
  expect(await b.text()).toContain("ok")
  expect(convs).toHaveLength(2)
  expect(convs[0]).toBe(convs[1])
  expect(most).toBe(1)
})

test("agent tasks of different conversations still run at the same time", async () => {
  f = fakeTrae()
  f.route(CHAT, () => sse([["error", { code: 4011, message: "limited" }]]))
  let active = 0
  let most = 0
  const convs = []
  f.route(TASK, (r) => {
    const body = JSON.parse(unseal(r.text, r.headers.get("x-request-pin"), r.headers.get("x-requested-at")))
    convs.push(body.conversation_id)
    active++
    most = Math.max(most, active)
    const stream = new ReadableStream({
      async start(ctl) {
        await new Promise((r) => setTimeout(r, 150))
        ctl.enqueue(events([["thought", { thought: "ok" }], ["turn_completion", { task_completion: true }]]))
        ctl.close()
        active--
      },
    })
    return new Response(stream, { headers: { "content-type": "text/event-stream" } })
  })
  const hooks = await TraeCNAuthPlugin({ client: {} })
  const [a, b] = await Promise.all([send(hooks, { session: "ses_a" }), send(hooks, { session: "ses_b" })])
  expect(a.status).toBe(200)
  expect(b.status).toBe(200)
  expect(await a.text()).toContain("ok")
  expect(await b.text()).toContain("ok")
  expect(convs).toHaveLength(2)
  expect(convs[0]).not.toBe(convs[1])
  expect(most).toBe(2)
})

test("a task cancelled while queued doesn't hold up the conversation", async () => {
  f = fakeTrae()
  let chats = 0
  f.route(CHAT, () => {
    chats++
    return sse([["error", { code: 4011, message: "limited" }]])
  })
  let release
  const gate = new Promise((r) => { release = r })
  let tasks = 0
  f.route(TASK, () => {
    tasks++
    const stream = new ReadableStream({
      async start(ctl) {
        ctl.enqueue(events([["thought", { thought: "ok" }]]))
        await gate
        ctl.enqueue(events([["turn_completion", { task_completion: true }]]))
        ctl.close()
      },
    })
    return new Response(stream, { headers: { "content-type": "text/event-stream" } })
  })
  const hooks = await TraeCNAuthPlugin({ client: {} })
  const first = send(hooks, { session: "ses_queue" })
  try {
    while (tasks === 0) await new Promise((r) => setTimeout(r, 5))
    const ctl = new AbortController()
    const second = send(hooks, { session: "ses_queue", signal: ctl.signal }).then(() => "answered", (e) => e)
    // wait until the second request has reached the queue
    while (chats < 2) await new Promise((r) => setTimeout(r, 5))
    await new Promise((r) => setTimeout(r, 20))
    ctl.abort()
    const out = await second
    expect(out).toBeInstanceOf(Error)
    expect(tasks).toBe(1)
    const third = send(hooks, { session: "ses_queue" })
    await new Promise((r) => setTimeout(r, 30))
    expect(tasks).toBe(1)
    release()
    const [a, b] = await Promise.all([first, third])
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    expect(await a.text()).toContain("ok")
    expect(await b.text()).toContain("ok")
    expect(tasks).toBe(2)
  } finally {
    release()
  }
})

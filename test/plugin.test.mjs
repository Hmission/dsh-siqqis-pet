import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { apply, inject, name, resolvePetRoot, writeActivity } from '../index.js'

function makeRoot() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'siqqis-root-'))
  mkdirSync(path.join(root, 'apps', 'pet'), { recursive: true })
  mkdirSync(path.join(root, 'config'), { recursive: true })
  writeFileSync(
    path.join(root, 'config', 'status_contract.json'),
    JSON.stringify({
      hook_event_state: {
        SessionStart: 'working',
        UserPromptSubmit: 'working',
        PostToolUse: 'working',
        Stop: 'done',
        SessionEnd: 'idle',
        PostToolUseFailure: 'error',
        PermissionRequest: 'waiting',
      },
      events_rotate_lines: 400,
    }),
    'utf8',
  )
  return root
}

function makeCtx() {
  const tools = []
  const events = []
  return {
    tools,
    events,
    ctx: {
      tools: { register: (tool) => tools.push(tool) },
      on: (event, handler) => events.push({ event, handler }),
    },
  }
}

test('exports DSH plugin contract', () => {
  assert.equal(name, 'dsh-siqqis-pet')
  assert.deepEqual(inject, ['tools'])
  assert.equal(typeof apply, 'function')
})

test('writeActivity writes hook-compatible activity + events', () => {
  const root = makeRoot()
  const payload = writeActivity(root, { state: 'working', label: 'PostToolUse' })
  assert.equal(payload.platform, 'deepseek')
  assert.equal(payload.state, 'working')
  assert.equal(payload.label, 'PostToolUse')
  const state = JSON.parse(readFileSync(path.join(root, 'data', 'runtime', 'pet_activity.json'), 'utf8'))
  assert.deepEqual(state, payload)
  const eventLine = readFileSync(path.join(root, 'data', 'runtime', 'pet_activity_events.jsonl'), 'utf8').trim()
  assert.deepEqual(JSON.parse(eventLine), payload)
  rmSync(root, { recursive: true, force: true })
})

test('apply registers tools, lifecycle listeners, and persists status after connect', async () => {
  const root = makeRoot()
  const tmpHome = mkdtempSync(path.join(os.tmpdir(), 'siqqis-home-'))
  const savedConfig = path.join(tmpHome, 'plugin.json')
  const previousConfig = process.env.SIQQIS_PET_CONFIG
  const previousHome = process.env.SIQQIS_PET_HOME
  process.env.SIQQIS_PET_CONFIG = savedConfig
  delete process.env.SIQQIS_PET_HOME
  try {
    const { ctx, tools, events } = makeCtx()
    apply(ctx)
    assert.deepEqual(
      tools.map((t) => t.name).sort(),
      ['siqqis_pet_connect', 'siqqis_pet_report', 'siqqis_pet_status'],
    )
    assert.equal(events.length, 7)
    assert.ok(events.some((e) => e.event === 'agent/turn-stopping'))

    const connect = tools.find((t) => t.name === 'siqqis_pet_connect')
    const connected = await connect.execute({ root })
    assert.equal(connected.ok, true)
    assert.equal(connected.root, root)
    assert.equal(JSON.parse(readFileSync(savedConfig, 'utf8')).root, root)
    assert.equal(existsSync(path.join(root, 'data', 'runtime', 'pet_activity.json')), false)

    const report = tools.find((t) => t.name === 'siqqis_pet_report')
    const reported = await report.execute({ state: 'waiting' })
    assert.equal(reported.ok, true)
    const activity = JSON.parse(readFileSync(path.join(root, 'data', 'runtime', 'pet_activity.json'), 'utf8'))
    assert.equal(activity.state, 'waiting')
    assert.equal(activity.label, 'PermissionRequest')

    const status = tools.find((t) => t.name === 'siqqis_pet_status')
    const statusResult = await status.execute({})
    assert.equal(statusResult.ok, true)
    assert.equal(statusResult.state, 'waiting')

    // lifecycle listener writes when saved config is present
    const stop = events.find((e) => e.event === 'agent/turn-stopping')
    stop.handler()
    const afterStop = JSON.parse(readFileSync(path.join(root, 'data', 'runtime', 'pet_activity.json'), 'utf8'))
    assert.equal(afterStop.state, 'done')
    assert.equal(afterStop.label, 'Stop')

    // passthrough waterfall listener calls next() and writes working
    const preStep = events.find((e) => e.event === 'agent/pre-step')
    let calledNext = false
    const result = await preStep.handler({}, async () => {
      calledNext = true
      return 'next-result'
    })
    assert.equal(calledNext, true)
    assert.equal(result, 'next-result')
    const afterPreStep = JSON.parse(readFileSync(path.join(root, 'data', 'runtime', 'pet_activity.json'), 'utf8'))
    assert.equal(afterPreStep.state, 'working')
    assert.equal(afterPreStep.label, 'UserPromptSubmit')
  } finally {
    if (previousConfig === undefined) delete process.env.SIQQIS_PET_CONFIG
    else process.env.SIQQIS_PET_CONFIG = previousConfig
    if (previousHome === undefined) delete process.env.SIQQIS_PET_HOME
    else process.env.SIQQIS_PET_HOME = previousHome
    rmSync(root, { recursive: true, force: true })
    rmSync(tmpHome, { recursive: true, force: true })
  }
})

test('resolvePetRoot respects explicit path and env', () => {
  const root = makeRoot()
  const tmpHome = mkdtempSync(path.join(os.tmpdir(), 'siqqis-home-'))
  try {
    assert.equal(resolvePetRoot({ explicit: root, savedFile: path.join(tmpHome, 'none.json') }), root)
    assert.equal(
      resolvePetRoot({ env: { PATH: '', SIQQIS_PET_HOME: root }, savedFile: path.join(tmpHome, 'none.json') }),
      root,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(tmpHome, { recursive: true, force: true })
  }
})

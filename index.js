import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const name = 'dsh-siqqis-pet'
export const inject = ['tools']

export const PLATFORM = 'deepseek'
export const ALLOWED_STATES = ['working', 'thinking', 'waiting', 'done', 'error', 'idle']

const DEFAULT_EVENT_STATE = {
  SessionStart: 'working',
  UserPromptSubmit: 'working',
  PostToolUse: 'working',
  Stop: 'done',
  SessionEnd: 'idle',
  PostToolUseFailure: 'error',
  PermissionRequest: 'waiting',
}

const DEFAULT_STATE_EVENT = {
  working: 'UserPromptSubmit',
  thinking: 'UserPromptSubmit',
  waiting: 'PermissionRequest',
  done: 'Stop',
  error: 'PostToolUseFailure',
  idle: 'SessionEnd',
}

function configFile(env = process.env) {
  return env.SIQQIS_PET_CONFIG || path.join(os.homedir(), '.siqqis-pet', 'plugin.json')
}

export function isPetRoot(dir) {
  try {
    return (
      existsSync(path.join(dir, 'apps', 'pet')) ||
      existsSync(path.join(dir, 'scripts', 'hooks', 'pet_activity_hook.py')) ||
      existsSync(path.join(dir, '硅炁桌宠.exe'))
    )
  } catch {
    return false
  }
}

export function readSavedConfig(file = configFile()) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  } catch {
    return {}
  }
}

export function writeSavedConfig(root, file = configFile()) {
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify({ root }, null, 2)}\n`, 'utf8')
  renameSync(tmp, file)
  return file
}

export function resolvePetRoot({
  explicit = '',
  config = {},
  env = process.env,
  cwd = process.cwd(),
  savedFile = configFile(env),
} = {}) {
  const saved = readSavedConfig(savedFile)
  const candidates = [
    explicit,
    config && config.petRoot,
    config && config.root,
    env.SIQQIS_PET_HOME,
    env.PET_ACTIVITY_ROOT,
    saved.root,
    cwd,
    path.join(cwd, 'SiqqisPet'),
    path.join(os.homedir(), 'SiqqisPet'),
    path.join(os.homedir(), 'siqqis-pet'),
  ]
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue
    const abs = path.resolve(candidate.trim())
    if (isPetRoot(abs)) return abs
  }
  return ''
}

function loadContract(root) {
  try {
    return JSON.parse(readFileSync(path.join(root, 'config', 'status_contract.json'), 'utf8'))
  } catch {
    return {}
  }
}

export function eventStateFor(root, event) {
  const contract = loadContract(root)
  return (contract.hook_event_state && contract.hook_event_state[event]) || DEFAULT_EVENT_STATE[event] || 'working'
}

function appendEvent(file, payload, rotateLines) {
  const maxBytes = 256 * 1024
  try {
    if (existsSync(file) && statSync(file).size > maxBytes) {
      const keep = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).slice(-rotateLines)
      writeFileSync(file, `${keep.join('\n')}${keep.length ? '\n' : ''}`, 'utf8')
    }
  } catch {
    // rotation is best-effort; the append below still carries the latest event
  }
  appendFileSync(file, `${JSON.stringify(payload)}\n`, 'utf8')
}

export function writeActivity(root, { state, label, platform = PLATFORM, now = new Date() } = {}) {
  if (!ALLOWED_STATES.includes(state)) {
    throw new Error(`invalid state: ${state}`)
  }
  const event = String(label || DEFAULT_STATE_EVENT[state] || 'PostToolUse').trim()
  const payload = {
    platform,
    state,
    label: event,
    ts: now.toISOString(),
  }
  const runtimeDir = path.join(root, 'data', 'runtime')
  mkdirSync(runtimeDir, { recursive: true })
  const activityFile = path.join(runtimeDir, 'pet_activity.json')
  const tmp = `${activityFile}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(tmp, JSON.stringify(payload), 'utf8')
  renameSync(tmp, activityFile)
  const contract = loadContract(root)
  appendEvent(
    path.join(runtimeDir, 'pet_activity_events.jsonl'),
    payload,
    Number.isInteger(contract.events_rotate_lines) && contract.events_rotate_lines > 0
      ? contract.events_rotate_lines
      : 400,
  )
  return payload
}

function render(run) {
  return {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' },
        ready: { type: 'boolean' },
        configured: { type: 'boolean' },
        root: { type: 'string' },
        state: { type: 'string' },
        ts: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['ok', 'text'],
    },
    render: (_args, value) => [{ type: 'text', text: value.text }],
  }
}

function makeTools(config) {
  const connectTool = {
    name: 'siqqis_pet_connect',
    description:
      '连接本机硅炁桌宠（Siqqis Pet）数据根并保存配置。传入桌宠主程序解压目录（含 apps/pet 或 scripts/hooks/pet_activity_hook.py）；省略则自动探测 SIQQIS_PET_HOME、PET_ACTIVITY_ROOT、当前目录与常见目录。只写本机配置，不联网。',
    parameters: {
      type: 'object',
      properties: {
        root: {
          type: 'string',
          description: '硅炁桌宠主程序根目录（绝对路径或相对当前目录）',
        },
      },
      additionalProperties: false,
    },
    output: render(),
    async execute(args = {}) {
      const root = resolvePetRoot({ explicit: args.root || '', config })
      if (!root) {
        return {
          ok: false,
          ready: false,
          root: '',
          text:
            '未找到硅炁桌宠主程序目录。请先按 https://github.com/Hmission/siqqis-pet/releases/tag/v0.1.0 解压发布包，再调用 siqqis_pet_connect 并传入桌宠目录。',
        }
      }
      try {
        mkdirSync(path.join(root, 'data', 'runtime'), { recursive: true })
        const probe = path.join(root, 'data', 'runtime', `.siqqis-probe-${process.pid}.tmp`)
        writeFileSync(probe, 'ok', 'utf8')
        unlinkSync(probe)
        writeSavedConfig(root)
        return {
          ok: true,
          ready: true,
          configured: true,
          root,
          text: `已连接硅炁桌宠：${root}（后续状态会写入 data/runtime/pet_activity.json，platform=deepseek）。`,
        }
      } catch (error) {
        return {
          ok: false,
          ready: false,
          configured: false,
          root,
          text: `连接失败：${String((error && error.message) || error)}`,
        }
      }
    },
  }

  const reportTool = {
    name: 'siqqis_pet_report',
    description:
      '把当前 DSH 任务状态写到本机硅炁桌宠活动根：working / thinking / waiting / done / error / idle。仅本地原子写，平台固定为 deepseek。',
    parameters: {
      type: 'object',
      properties: {
        state: {
          type: 'string',
          enum: ALLOWED_STATES,
          description: '桌宠状态：working 执行中 / thinking 思考 / waiting 等确认 / done 干完了 / error 出错 / idle 下线',
        },
        label: {
          type: 'string',
          description: '可选事件标签（默认按 state 映射为 UserPromptSubmit / PermissionRequest / Stop 等）',
        },
      },
      required: ['state'],
      additionalProperties: false,
    },
    output: render(),
    async execute(args = {}) {
      const state = String(args.state || '')
      if (!ALLOWED_STATES.includes(state)) {
        return { ok: false, state, ts: '', root: '', text: `不支持的状态：${state}` }
      }
      const root = resolvePetRoot({ config })
      if (!root) {
        return {
          ok: false,
          configured: false,
          state,
          ts: '',
          root: '',
          text: '尚未连接硅炁桌宠：请先调用 siqqis_pet_connect（或设置环境变量 SIQQIS_PET_HOME）。',
        }
      }
      const label = args.label && String(args.label).trim() ? String(args.label).trim() : DEFAULT_STATE_EVENT[state]
      const payload = writeActivity(root, { state, label })
      return {
        ok: true,
        configured: true,
        state: payload.state,
        ts: payload.ts,
        root,
        text: `已写入桌宠状态：state=${payload.state} label=${payload.label}（${root}）。`,
      }
    },
  }

  const statusTool = {
    name: 'siqqis_pet_status',
    description: '查看硅炁桌宠连接状态、已解析的数据根与当前最新活动状态（只读）。',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: render(),
    async execute() {
      const root = resolvePetRoot({ config })
      if (!root) {
        return {
          ok: true,
          configured: false,
          root: '',
          state: '',
          ts: '',
          text: '尚未连接硅炁桌宠。请调用 siqqis_pet_connect 或设置 SIQQIS_PET_HOME。',
        }
      }
      try {
        const file = path.join(root, 'data', 'runtime', 'pet_activity.json')
        if (!existsSync(file)) {
          return {
            ok: true,
            configured: true,
            root,
            state: '',
            ts: '',
            text: `已连接：${root}；尚无活动状态文件（桌宠启动后，DSH 事件会自动写入）。`,
          }
        }
        const doc = JSON.parse(readFileSync(file, 'utf8'))
        const state = String(doc.state || '')
        const ts = String(doc.ts || '')
        return {
          ok: true,
          configured: true,
          root,
          state,
          ts,
          text: `已连接：${root}；当前最新状态 state=${state || '(none)'} label=${doc.label || ''} ts=${ts || '(none)'} platform=${doc.platform || ''}。`,
        }
      } catch (error) {
        return {
          ok: false,
          configured: true,
          root,
          state: '',
          ts: '',
          text: `读取状态失败：${String((error && error.message) || error)}`,
        }
      }
    },
  }

  return [connectTool, reportTool, statusTool]
}

export function apply(ctx, config = {}) {
  if (!ctx || !ctx.tools || typeof ctx.tools.register !== 'function') {
    throw new Error('dsh-siqqis-pet requires ctx.tools.register')
  }
  for (const tool of makeTools(config || {})) {
    ctx.tools.register(tool)
  }
  if (typeof ctx.on !== 'function') return

  const reportQuietly = (event) => {
    try {
      const root = resolvePetRoot({ config: config || {} })
      if (!root) return
      writeActivity(root, { state: eventStateFor(root, event), label: event })
    } catch {
      // observing pet state must never break DSH execution
    }
  }
  const passthrough = (event) => async (...args) => {
    reportQuietly(event)
    const next = args[args.length - 1]
    return typeof next === 'function' ? await next() : undefined
  }

  ctx.on('agent/created', () => reportQuietly('SessionStart'))
  ctx.on('agent/pre-step', passthrough('UserPromptSubmit'))
  ctx.on('approval/request', passthrough('PermissionRequest'))
  ctx.on('agent/turn-stopping', () => reportQuietly('Stop'))
  ctx.on('tools/result', () => reportQuietly('PostToolUse'))
  ctx.on('agent/error', () => reportQuietly('PostToolUseFailure'))
  ctx.on('agent/disposed', () => reportQuietly('SessionEnd'))
}

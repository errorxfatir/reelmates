import type { Env, RealtimeNamespace } from './env'

function hub(env: Env) {
  const ns = env.REALTIME as RealtimeNamespace | undefined
  if (!ns) throw new Error('Realtime is not configured for this environment.')
  return ns.get(ns.idFromName('hub'))
}

async function call(env: Env, path: string, body: unknown) {
  const response = await hub(env).fetch(
    new Request('https://realtime' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
  if (!response.ok) throw new Error('Realtime request failed (' + response.status + ').')
  return response
}

export async function createRealtimeTicket(
  env: Env,
  options: { room: string; userId: string; origin: string; publish?: boolean; presence?: boolean },
) {
  return (await call(env, '/ticket', options)).json() as Promise<{
    ticket: string
    expiresAt: number
    websocketUrl: string
  }>
}

export async function publishRealtime(env: Env, room: string, event: string, data: unknown) {
  await call(env, '/publish', { room, event, data })
}

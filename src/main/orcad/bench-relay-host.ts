// LAB ONLY: this server behind a synthetic relay cell, over the shipped relay transport.
import WebSocket from 'ws'
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { CloudRelayTransport } from '../runtime/rpc/transports/relay-transport'
import { deriveRelayHostId } from '../runtime/mobile-cloud-relay/director/relay-http-client'

const FAR_FUTURE = 4_102_444_800_000

export function startBenchRelayHost(server: OrcaRuntimeRpcServer, cellUrl: string): void {
  const offer = server.createPairingOffer({ address: '127.0.0.1', scope: 'runtime', name: 'Bench' })
  if (!offer.available) {
    throw new Error('bench relay: no pairing')
  }
  const relayHostId = deriveRelayHostId(server.getE2EEKeypair()!.publicKey)
  const relay = {
    v: 1 as const,
    directorUrl: 'https://relay.test',
    cellUrl,
    assignmentEpoch: 1,
    relayHostId,
    e2eeFraming: 2 as const
  }
  server.getDeviceRegistry()!.setRelayBinding(offer.deviceId, {
    relayHostId,
    relayDeviceId: offer.deviceId,
    ownerIdentityKey: 'bench-owner'
  })
  const installs = new Map<string, never>()
  const control = new WebSocket(`${cellUrl.replace('https:', 'wss:')}/ctl`)
  server.setMobileRelayPairingProvider({
    createPairingRelay: () => Promise.reject(new Error('not in this bench')),
    onDeviceRevokeQueued: () => {},
    provisionRelay: async (_context, params) => {
      const installed = {
        v: 1 as const,
        reqId: params.reqId,
        authorizationMode: 'relay-basis' as const,
        currentVersion: 1,
        resumeExpiresAt: FAR_FUTURE
      }
      installs.set(params.reqId, installed as never)
      return installed
    },
    getEndpoints: async (_context, params) => ({
      v: 1,
      relay,
      ...(params.installReqId
        ? {
            installStatus: {
              v: 1,
              reqId: params.installReqId,
              state: 'committed',
              result: installs.get(params.installReqId)!
            }
          }
        : {})
    })
  })
  const transport = new CloudRelayTransport({ cellUrl, relayHostId, generation: 1 })
  server
    .getMobileSocketWiring()!
    .attachTransport(transport, (socket) => transport.metadataFor(socket))
  void transport.start()
  control.on('open', () =>
    control.send(JSON.stringify({ relay, pairingUrl: offer.pairingUrl, deviceId: offer.deviceId }))
  )
  control.on('error', (error) => console.error('[bench relay]', error.message))
  control.on('message', (raw) => {
    void transport
      .openConnection({
        connId: raw.toString(),
        connTicket: 'A'.repeat(43),
        kind: 'invite',
        relayDeviceId: offer.deviceId,
        attachDeadlineMs: 5_000
      })
      .catch((error: Error) => console.error('[bench relay]', error.message))
  })
}

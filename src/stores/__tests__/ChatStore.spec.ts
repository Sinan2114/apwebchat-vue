import { createPinia, setActivePinia } from 'pinia'
import { Client, TextualMessageNode } from 'archipelago.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatClientStatus } from '@/enums/chat'
import { useChatStore } from '../ChatStore'

const client = vi.hoisted(() => ({
  messages: { on: vi.fn(), say: vi.fn() },
  socket: { disconnect: vi.fn() },
  login: vi.fn(),
}))

vi.mock('archipelago.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('archipelago.js')>()),
  Client: class {
    messages = client.messages
    socket = client.socket
    login = client.login
  },
}))

const textNode = (text: string) => new TextualMessageNode(new Client(), { type: 'text', text })

describe('ChatStore', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
  })

  it('registers one listener even when initialized twice', () => {
    const store = useChatStore()
    store.initialize()
    store.initialize()
    expect(client.messages.on).toHaveBeenCalledExactlyOnceWith('message', store.receiveMessage)
    expect(store.status).toBe(ChatClientStatus.NOT_CONNECTED)
  })

  it('keeps the newest 1000 messages in order', () => {
    const store = useChatStore()
    for (let i = 0; i <= 1000; i++) {
      store.receiveMessage('', [textNode(String(i))])
    }
    expect(store.chatLog).toHaveLength(1000)
    expect(store.chatLog[0]?.parts[0]?.text).toBe('1')
    expect(store.chatLog[999]?.parts[0]?.text).toBe('1000')
  })

  it('tracks a connection and forwards the outgoing message', async () => {
    const store = useChatStore()
    const pending = store.connect('example.invalid', 'player', undefined)
    expect(store.status).toBe(ChatClientStatus.CONNECTING)
    await pending
    expect(store.status).toBe(ChatClientStatus.CONNECTED)
    expect(client.login).toHaveBeenCalledWith('example.invalid', 'player', '', { password: '' })
    await store.sendMessage('Hello')
    expect(client.messages.say).toHaveBeenCalledExactlyOnceWith('Hello')
  })

  it('reports login errors and clears the log and error on reset', async () => {
    const store = useChatStore()
    client.login.mockRejectedValueOnce(new Error('Offline'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await store.connect('example.invalid', 'player', undefined)
    } finally {
      log.mockRestore()
    }
    expect(store.status).toBe(ChatClientStatus.ERRORED)
    expect(store.errorMessage).toBe('Offline')
    store.receiveMessage('', [textNode('Test')])
    await store.resetConnection()
    expect(client.socket.disconnect).toHaveBeenCalledOnce()
    expect(store.status).toBe(ChatClientStatus.NOT_CONNECTED)
    expect(store.chatLog).toEqual([])
    expect(store.errorMessage).toBe('')
  })
})

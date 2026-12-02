import { useEffect, useMemo, useRef, useState } from 'react'
import { useCinema } from '../lib/cinema-context'
import { useApp } from '../lib/app-context'
import type { CinemaMessage } from '../lib/types'
import { Icon } from './Icons'

const QUICK = ['😂', '❤️', '😭', '😱', '🔥', '👀', '🍿', '👏']
const MESSAGE_REACTIONS = ['😂', '❤️', '🔥', '🍿']

function clock(iso: string) {
  const date = new Date(iso)
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

export function CinemaChat({ collapsed, onToggle }: { collapsed?: boolean; onToggle?: () => void }) {
  const { messages, viewers, sendMessage, reactToMessage, removeMessage, quickReact, setTyping, session, connected } = useCinema()
  const { me, route } = useApp()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [newCount, setNewCount] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef(true)
  const inputRef = useRef<HTMLInputElement>(null)
  const meId = me.id

  const typingNames = useMemo(
    () =>
      viewers
        .filter((viewer) => viewer.userId !== meId && viewer.data.typing)
        .map((viewer) => viewer.data.name?.split(' ')[0] ?? 'Someone'),
    [viewers, meId],
  )

  const previousCount = useRef(messages.length)
  useEffect(() => {
    const added = messages.length - previousCount.current
    previousCount.current = messages.length
    if (bottomRef.current) {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
      setNewCount(0)
    } else if (added > 0) {
      setNewCount((count) => count + added)
    }
  }, [messages.length])

  useEffect(() => {
    if (!route.messageId) return
    const list = listRef.current
    const node = document.getElementById(`cinema-message-${route.messageId}`)
    if (list && node && list.contains(node)) {
      list.scrollTop = Math.max(0, node.offsetTop - list.clientHeight / 2 + node.offsetHeight / 2)
    }
  }, [route.messageId, messages.length])

  function onScroll() {
    const node = listRef.current
    if (!node) return
    bottomRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 70
    if (bottomRef.current) setNewCount(0)
  }

  async function submit(event?: React.FormEvent) {
    event?.preventDefault()
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    setText('')
    setTyping(false)
    try {
      await sendMessage(body)
      bottomRef.current = true
    } catch {
      setText(body)
    } finally {
      setSending(false)
      inputRef.current?.focus()
    }
  }

  function jumpToBottom() {
    bottomRef.current = true
    setNewCount(0)
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }

  if (collapsed) return null

  return (
    <aside className="cinema-chat" aria-label="Cinema chat">
      <header className="cinema-chat-head">
        <div>
          <p className="eyebrow">Tonight’s conversation</p>
          <h2>Cinema chat</h2>
        </div>
        <div className="cinema-chat-people" title={`${viewers.length} in the room`}>
          <span className={`cinema-chat-dot ${connected ? 'is-live' : ''}`} />
          {viewers.length || 1}
        </div>
        {onToggle && (
          <button type="button" className="cinema-chat-close" onClick={onToggle} aria-label="Hide chat">
            <Icon name="x" size={15} />
          </button>
        )}
      </header>

      <div className="cinema-chat-list" ref={listRef} onScroll={onScroll}>
        {messages.length === 0 && (
          <div className="cinema-chat-empty">
            <span>🍿</span>
            <p>The lights are low. Say something.</p>
          </div>
        )}
        {messages.map((message, index) => (
          <ChatMessage
            key={message.id}
            message={message}
            previous={messages[index - 1]}
            canModerate={Boolean(session?.is_host)}
            meId={meId}
            highlighted={message.id === route.messageId}
            onReact={reactToMessage}
            onDelete={removeMessage}
          />
        ))}
        {newCount > 0 && (
          <button type="button" className="cinema-new-messages" onClick={jumpToBottom}>
            {newCount} new message{newCount === 1 ? '' : 's'} ↓
          </button>
        )}
      </div>

      <div className="cinema-typing">
        {typingNames.length > 0 ? `${typingNames.slice(0, 2).join(', ')} ${typingNames.length === 1 ? 'is' : 'are'} typing…` : '\u00a0'}
      </div>

      <div className="cinema-quick-reactions" aria-label="Quick reactions">
        {QUICK.map((emoji) => (
          <button key={emoji} type="button" onClick={() => void quickReact(emoji)} aria-label={`React ${emoji}`}>
            {emoji}
          </button>
        ))}
      </div>

      <form className="cinema-chat-form" onSubmit={(event) => void submit(event)}>
        <input
          ref={inputRef}
          className="input"
          value={text}
          maxLength={500}
          onChange={(event) => {
            setText(event.target.value)
            setTyping(Boolean(event.target.value.trim()))
          }}
          onBlur={() => setTyping(false)}
          placeholder={session?.status === 'ended' ? 'The screening has ended' : 'Say something to the room…'}
          disabled={session?.status === 'ended'}
          aria-label="Message the cinema"
        />
        <button type="submit" className="cinema-send" disabled={!text.trim() || sending} aria-label="Send message">
          <Icon name="arrow" size={16} />
        </button>
      </form>
    </aside>
  )
}

function ChatMessage({
  message,
  previous,
  canModerate,
  meId,
  highlighted,
  onReact,
  onDelete,
}: {
  message: CinemaMessage
  previous?: CinemaMessage
  canModerate: boolean
  meId: string
  highlighted?: boolean
  onReact: (id: string, emoji: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const grouped =
    previous &&
    previous.user.id === message.user.id &&
    new Date(message.created_at).getTime() - new Date(previous.created_at).getTime() < 5 * 60 * 1000
  const mine = message.user.id === meId
  const [picker, setPicker] = useState(false)

  return (
    <div
      className={`cinema-message ${grouped ? 'is-grouped' : ''} ${mine ? 'is-mine' : ''} ${highlighted ? 'is-deep-linked' : ''}`}
      data-message-id={message.id}
      id={`cinema-message-${message.id}`}
    >
      {!grouped && (
        <div className="cinema-message-avatar" style={{ borderColor: `${message.user.accent}66`, background: `${message.user.accent}1f` }}>
          <span>{message.user.avatar}</span>
        </div>
      )}
      <div className="cinema-message-body">
        {!grouped && (
          <div className="cinema-message-head">
            <strong>{message.user.name}</strong>
            <time>{clock(message.created_at)}</time>
          </div>
        )}
        <p>{message.body}</p>
        {Object.keys(message.reactions).length > 0 && (
          <div className="cinema-message-reactions">
            {Object.entries(message.reactions).map(([emoji, users]) => (
              <button
                key={emoji}
                type="button"
                className={`cinema-pill-reaction ${users.includes(meId) ? 'is-mine' : ''}`}
                onClick={() => void onReact(message.id, emoji)}
                title={`${users.length} reaction${users.length === 1 ? '' : 's'}`}
              >
                {emoji} {users.length}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="cinema-message-tools">
        <button type="button" onClick={() => setPicker((value) => !value)} aria-label="React to message">
          ☺
        </button>
        {canModerate && (
          <button type="button" onClick={() => void onDelete(message.id)} aria-label="Remove message">
            <Icon name="trash" size={12} />
          </button>
        )}
        {picker && (
          <div className="cinema-message-picker">
            {MESSAGE_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  void onReact(message.id, emoji)
                  setPicker(false)
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

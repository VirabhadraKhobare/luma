import { useEffect, useMemo, useRef, useState } from 'react'
import { LogOut, Settings as SettingsIcon } from 'lucide-react'
import { Conversation, SessionUser } from '../types'
import { Icon } from './Icon'
import { Logo } from './Logo'

type Props = {
  conversations: Conversation[]
  activeId: string
  user: SessionUser | null
  onSelect: (id: string) => void
  onNew: () => void
  onRename: (id: string) => void
  onDelete: (id: string) => void
  onSettings: () => void
  onSignOut: () => void
  onClose?: () => void
}

export function Sidebar({ conversations, activeId, user, onSelect, onNew, onRename, onDelete, onSettings, onSignOut, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [profileOpen, setProfileOpen] = useState(false)
  const profileRef = useRef<HTMLDivElement>(null)

  // Close the drop-up when clicking anywhere else or pressing Escape.
  useEffect(() => {
    if (!profileOpen) return
    const onClick = (event: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) setProfileOpen(false)
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setProfileOpen(false) }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey) }
  }, [profileOpen])
  const filtered = useMemo(() => conversations.filter((item) => item.title.toLowerCase().includes(query.toLowerCase())), [conversations, query])
  const groups = ['Today', 'Yesterday', 'Earlier'] as const

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <Logo />
        <button className="icon-button sidebar-close" aria-label="Close sidebar" onClick={onClose}><Icon name="x" /></button>
      </div>
      <button className="new-chat-button" onClick={onNew}><Icon name="plus" size={17} /> New conversation <span className="shortcut">⌘ K</span></button>
      <label className="search-field">
        <Icon name="search" size={16} />
        <input placeholder="Search conversations" value={query} onChange={(event) => setQuery(event.target.value)} />
        {query && <button className="field-clear" onClick={() => setQuery('')} aria-label="Clear search"><Icon name="x" size={14} /></button>}
      </label>
      <div className="conversation-list" aria-label="Conversation history">
        {groups.map((group) => {
          const items = filtered.filter((item) => item.group === group)
          if (!items.length) return null
          return (
            <div className="conversation-group" key={group}>
              <div className="group-label">{group}</div>
              {items.map((item) => (
                <div className={`conversation-item ${activeId === item.id ? 'active' : ''}`} key={item.id}>
                  <button className="conversation-main" onClick={() => onSelect(item.id)}>
                    <Icon name="message" size={16} />
                    <span>{item.title}</span>
                  </button>
                  <div className="conversation-actions">
                    <button aria-label={`Rename ${item.title}`} onClick={() => onRename(item.id)}><Icon name="edit" size={14} /></button>
                    <button aria-label={`Delete ${item.title}`} onClick={() => onDelete(item.id)}><Icon name="trash" size={14} /></button>
                  </div>
                </div>
              ))}
            </div>
          )
        })}
        {!filtered.length && <div className="empty-search"><Icon name="search" size={22} /><span>No conversations found</span></div>}
      </div>
      <div className="sidebar-bottom">
        <div className="usage-card">
          <div className="usage-title"><span className="usage-dot" /> Personal plan <span>70%</span></div>
          <div className="usage-bar"><span /></div>
          <p>2,840 of 4,000 credits used</p>
          <button onClick={() => window.alert('Plan upgrades will be available soon.')}>Manage plan <Icon name="arrow-right" size={14} /></button>
        </div>
        <button className="sidebar-link" onClick={onSettings}><Icon name="settings" size={17} /> Settings</button>
        <button className="sidebar-link" onClick={() => window.alert('Help center opened in a new tab.') }><Icon name="help" size={17} /> Help center <span className="external-arrow">↗</span></button>
        <div className="profile-row" ref={profileRef}>
          <button
            className={`profile-trigger ${profileOpen ? 'open' : ''}`}
            aria-haspopup="menu"
            aria-expanded={profileOpen}
            aria-label="Account menu"
            onClick={() => setProfileOpen(!profileOpen)}
          >
            <span className="avatar">{(user?.username || user?.displayName || '?').slice(0, 2).toUpperCase()}</span>
            <span className="profile-meta"><strong>{user?.username || user?.displayName || 'Guest'}</strong><small>{user?.email || ''}</small></span>
            <span className="profile-chevron"><Icon name="chevron-down" size={14} /></span>
          </button>
          {profileOpen && (
            <div className="profile-menu" role="menu" aria-label="Account options">
              <div className="profile-menu-header">
                <span className="avatar">{(user?.username || user?.displayName || '?').slice(0, 2).toUpperCase()}</span>
                <div><strong>{user?.username || user?.displayName || 'Guest'}</strong><small>{user?.email || ''}</small></div>
              </div>
              <div className="profile-menu-divider" role="separator" />
              <button role="menuitem" className="profile-menu-item" onClick={() => { setProfileOpen(false); onSettings() }}>
                <SettingsIcon size={15} /> <span>Settings</span>
              </button>
              <div className="profile-menu-divider" role="separator" />
              <button role="menuitem" className="profile-menu-item profile-menu-signout" onClick={() => { setProfileOpen(false); onSignOut() }}>
                <LogOut size={15} /> <span>Log out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  )
}

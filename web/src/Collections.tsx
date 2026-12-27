import { useState } from 'react'
import { FolderClosed, Star, Trash2 } from 'lucide-react'
import { useApp } from './app'
import { canReadDoc } from './model'
import type { Data, FileRef } from './model'
import { FileIcon, IconButton, Toggle } from './ui'
import { fileAt } from './policy'

export function personalGroups(f: FileRef, who: string) {
  return f.collections?.[who] ?? ((f.owner ?? 'owner') === who && f.group ? [f.group] : [])
}
export const groupList = (d: Data, who: string) =>
  [...new Set(d.docs.filter((f) => canReadDoc(d, f, who)).flatMap((f) => personalGroups(f, who)))].sort(
    (a, b) => a.localeCompare(b),
  )
const pin = (who: string, id: string, v: number) => who + '/version/' + id + '/' + v
export function fixedFiles(d: Data, who: string) {
  return d.docs.flatMap((f) =>
    [f, ...(f.versions ?? [])].flatMap(({ v }) => {
      const key = pin(who, f.id, v)
      if (!d.pins[key] || !canReadDoc(d, f, who, v)) return []
      return [{ file: fileAt(f, v)!, latest: f.v, key }]
    }),
  )
}
export function PinnedFile({ file: f }: { file: FileRef }) {
  const { t, db, who, update } = useApp()
  const key = pin(who, f.id, f.v)
  const active = db.pins[key]
  return (
    <button
      className="link"
      aria-pressed={!!active}
      onClick={() =>
        update((d) => {
          if (!d.docs.some((x) => x.id === f.id && canReadDoc(d, x, who, f.v))) return false
          if (active) delete d.pins[key]
          else d.pins[key] = true
        })
      }
    >
      <Star size={14} fill={active ? 'currentColor' : 'none'} />
      {active ? t('取消固定此版', 'Unpin this version') : t('固定此版到收藏', 'Pin this version')} · v{f.v}
    </button>
  )
}
export function PinnedRow({ file: f, latest }: { file: FileRef; latest: number }) {
  const { t, show } = useApp()
  return (
    <div className="run-row-item">
      <button className="run-group" onClick={() => show({ type: 'file', id: f.id, v: f.v })}>
        <FileIcon kind={f.type} />
        <span className="work-label">
          <b className="cut">
            {f.name} · v{f.v}
          </b>
          <small>
            {latest !== f.v
              ? t('有更新', 'Newer version available') + ' · v' + latest
              : t('固定版本', 'Pinned version')}
          </small>
        </span>
      </button>
      <PinnedFile file={f} />
    </div>
  )
}
export function Organize({ file }: { file: FileRef }) {
  const { t, db, who, update } = useApp()
  const [name, set] = useState(''),
    [confirm, ask] = useState('')
  const names = groupList(db, who)
  const groups = personalGroups(file, who)
  const normalized = name.trim()
  const exists = names.some((x) => normalized.toLocaleLowerCase() === x.toLocaleLowerCase())
  const save = (groups: string[]) =>
    update((d) => {
      const f = d.docs.find((x) => x.id === file.id && canReadDoc(d, x, who, file.v))
      if (!f) return false
      ;(f.collections ??= {})[who] = [...new Set(groups)]
    })
  const release = (group: string) => {
    if (
      update((d) => {
        for (const f of d.docs)
          if (personalGroups(f, who).includes(group)) {
            ;(f.collections ??= {})[who] = personalGroups(f, who).filter((g) => g !== group)
          }
      })
    )
      ask('')
  }
  return (
    <div className="section">
      <h3 className="flex">
        <FolderClosed size={16} />
        {t('我的分组', 'My groups')}
      </h3>
      <p className="hint">
        {t(
          '可加入多个分组。只整理本人看到的引用。',
          'Add to multiple groups. Only your own references change.',
        )}
      </p>
      {names.map((g) => (
        <div key={g} className="line-between wrap">
          <Toggle
            value={groups.includes(g)}
            onClick={() => save(groups.includes(g) ? groups.filter((x) => x !== g) : [...groups, g])}
          >
            {g}
          </Toggle>
          <div className="flex">
            {!(groups.length === 1 && groups[0] === g) && (
              <button className="link" onClick={() => save([g])}>
                {t('仅移到此组', 'Move here')}
              </button>
            )}
            <IconButton label={t('删除分组', 'Delete group') + ' ' + g} onClick={() => ask(g)}>
              <Trash2 size={14} />
            </IconButton>
          </div>
        </div>
      ))}
      {confirm && (
        <div className="notice warn">
          <span>
            {confirm} ·{' '}
            {db.docs.filter((f) => canReadDoc(db, f, who) && personalGroups(f, who).includes(confirm)).length}
            {t(' 份引用，删除分组会保留原资料。', ' references. Deleting the group keeps the files.')}
          </span>
          <button className="link" onClick={() => ask('')}>
            {t('取消', 'Cancel')}
          </button>
          <button className="link" onClick={() => release(confirm)}>
            {t('确认删除', 'Delete group')}
          </button>
        </div>
      )}
      <div className="inline-field">
        <input
          maxLength={28}
          value={name}
          placeholder={t('新分组', 'New group')}
          onChange={(e) => set(e.target.value)}
        />
        <button
          className="link"
          disabled={!normalized || exists}
          onClick={() => {
            if (save([...groups, normalized])) set('')
          }}
        >
          {t('创建并添加', 'Create and add')}
        </button>
      </div>
      {exists && (
        <p className="hint">{t('已有同名分组，可以直接勾选。', 'Group already exists. Select it above.')}</p>
      )}
    </div>
  )
}

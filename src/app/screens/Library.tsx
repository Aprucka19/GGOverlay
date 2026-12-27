import { useEffect, useState } from 'preact/hooks'
import { integration } from '../../core/integrations'
import { slug } from '../../core/rulesets'
import { encodeRuleset } from '../../core/share'
import type { Ruleset } from '../../core/types'
import { REPO, webBase } from '../links'
import { builtIn, communityIndex, importText, listSource, rawUrl, type Listing } from '../sources'
import { loadLibrary, loadSettings, removeFromLibrary, saveSettings, saveToLibrary } from '../store'
import { CopyButton, Qr, Sheet } from '../ui'
import { AI_PROMPT } from '../aiPrompt'
import { emptyRuleset, type Draft } from './Editor'

export function download(r: Ruleset) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }))
  a.download = `${slug(r.name)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function Library({ edit, back }: { edit: (d: Draft) => void; back: () => void }) {
  const [tab, setTab] = useState<'mine' | 'get' | 'ai'>('mine')
  const [, refresh] = useState(0)
  const [sharing, setSharing] = useState<Ruleset | null>(null)
  const [message, setMessage] = useState('')
  const [dragging, setDragging] = useState(false)
  const mine = loadLibrary()

  const add = async (input: string) => {
    try {
      const r = await importText(input)
      saveToLibrary(r)
      setMessage(`Added “${r.name}” to your library.`)
      setTab('mine')
      refresh((n) => n + 1)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  const addFiles = async (files: FileList | null | undefined) => {
    for (const f of files ?? []) await add(f.size < 200_000 ? await f.text() : '')
  }

  return (
    <div
      class={`page narrow ${dragging ? 'dropping' : ''}`}
      onDragOver={(e) => (e.preventDefault(), setDragging(true))}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        void addFiles(e.dataTransfer?.files)
      }}
    >
      <header class="bar">
        <button onClick={back}>← Back</button>
        <h1 class="grow">Rulesets</h1>
        <button class="primary" onClick={() => edit({ ruleset: emptyRuleset() })}>New</button>
      </header>
      <nav class="tabs">
        <button class={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>My library</button>
        <button class={tab === 'get' ? 'on' : ''} onClick={() => setTab('get')}>Get rulesets</button>
        <button class={tab === 'ai' ? 'on' : ''} onClick={() => setTab('ai')}>Make with AI</button>
      </nav>
      {message && <p class="notice" role="status">{message}</p>}

      {tab === 'mine' ? (
        <>
          {!mine.length && <p class="muted">Nothing saved yet. Make one, grab one from “Get rulesets”, or drop a .json file here.</p>}
          {mine.map(({ id, ruleset: r }) => (
            <section class="card" key={id}>
              <h2>{r.name}</h2>
              <p class="muted">{r.rules.length} rules{r.author && ` · ${r.author}`}</p>
              <Kind game={r.game} />
              <div class="row">
                <button onClick={() => edit({ ruleset: r, id })}>Edit</button>
                <button onClick={() => setSharing(r)}>Share / publish</button>
                <button class="danger" onClick={() => confirm(`Delete “${r.name}”?`) && (removeFromLibrary(id), refresh((n) => n + 1))}>Delete</button>
              </div>
            </section>
          ))}
          <h3>Built in</h3>
          {builtIn.map((r) => (
            <section class="card" key={r.name}>
              <h2>{r.name}</h2>
              <p class="muted">{r.description}</p>
              <Kind game={r.game} />
              <div class="row">
                <button onClick={() => edit({ ruleset: { ...r, name: `${r.name} (mine)` } })}>Copy and edit</button>
                <button onClick={() => setSharing(r)}>Share</button>
              </div>
            </section>
          ))}
        </>
      ) : tab === 'ai' ? (
        <WithAi add={add} addFiles={addFiles} />
      ) : (
        <Get add={add} addFiles={addFiles} />
      )}
      {sharing && <Share ruleset={sharing} close={() => setSharing(null)} />}
    </div>
  )
}

/** Automatic rulesets are marked; manual ones need no label. */
function Kind({ game }: { game?: string }) {
  if (!game) return null
  return <p class="kind">⚡ Automatic · {integration(game)?.name ?? 'needs a newer GGOverlay'}</p>
}

function WithAi({ add, addFiles }: { add: (s: string) => Promise<void>; addFiles: (f: FileList | null) => Promise<void> }) {
  const [reply, setReply] = useState('')
  return (
    <>
      <section class="card">
        <h2>1. Design it with a chatbot</h2>
        <p class="muted">Copy this prompt into ChatGPT, Claude or any other. Work out the rules together, then tell it you are happy.</p>
        <CopyButton text={AI_PROMPT} label="Copy prompt" />
        <details>
          <summary>See the prompt</summary>
          <pre>{AI_PROMPT}</pre>
        </details>
      </section>
      <section class="card">
        <h2>2. Paste its final answer</h2>
        <textarea rows={8} value={reply} aria-label="Chatbot answer" placeholder='The whole reply is fine; the { "format": "ggoverlay/ruleset" … } block is picked out.' onInput={(e) => setReply(e.currentTarget.value)} />
        <button class="primary" disabled={!reply.trim()} onClick={() => void add(reply)}>Add to my library</button>
        <label>
          …or, if you saved it as a .json file
          <input type="file" accept=".json,.txt,application/json" onChange={(e) => void addFiles(e.currentTarget.files)} />
        </label>
      </section>
    </>
  )
}

function Get({ add, addFiles }: { add: (s: string) => Promise<void>; addFiles: (f: FileList | null) => Promise<void> }) {
  const [text, setText] = useState('')
  const [sources, setSources] = useState(() => loadSettings().sources)
  const [source, setSource] = useState('')
  const [problem, setProblem] = useState('')
  const saveSources = (next: string[]) => {
    saveSettings({ ...loadSettings(), sources: next })
    setSources(next)
  }

  return (
    <>
      <section class="card">
        <h2>Import</h2>
        <form class="row" onSubmit={(e) => (e.preventDefault(), void add(text).then(() => setText('')))}>
          <input value={text} placeholder="Share link, GitHub link, or JSON" aria-label="Link or JSON" onInput={(e) => setText(e.currentTarget.value)} />
          <button class="primary" disabled={!text.trim()}>Add</button>
        </form>
        <label>
          …or choose files (1.x rulesets work too)
          <input type="file" accept=".json,application/json" multiple onChange={(e) => void addFiles(e.currentTarget.files)} />
        </label>
      </section>

      <Source title="Community library" url={communityIndex} add={add} />
      {sources.map((url) => (
        <Source key={url} title={url.replace('https://raw.githubusercontent.com/', '')} url={url} add={add} remove={() => saveSources(sources.filter((s) => s !== url))} />
      ))}

      <section class="card">
        <h3>Follow another library</h3>
        <form
          class="row"
          onSubmit={(e) => {
            e.preventDefault()
            try {
              saveSources([...new Set([...sources, rawUrl(source)])])
              setSource('')
              setProblem('')
            } catch {
              setProblem('Enter an https:// link to a GitHub repo or an index.json.')
            }
          }}
        >
          <input value={source} placeholder="https://github.com/friend/rules" aria-label="Library address" onInput={(e) => setSource(e.currentTarget.value)} />
          <button disabled={!source.trim()}>Follow</button>
        </form>
        {problem && <p class="notice">{problem}</p>}
      </section>
    </>
  )
}

function Source(props: { title: string; url: string; add: (s: string) => Promise<void>; remove?: () => void }) {
  const [items, setItems] = useState<Listing[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => void listSource(props.url).then(setItems, () => setError('Could not reach this library right now.')), [props.url])
  return (
    <section class="card">
      <div class="row">
        <h2 class="grow">{props.title}</h2>
        {props.remove && <button class="ghost" onClick={props.remove}>Unfollow</button>}
      </div>
      {error ? <p class="muted">{error}</p> : !items ? <div class="spinner" /> : null}
      {items?.map((i) => (
        <div class="row listing">
          <div class="grow">
            <b>{i.name}</b>
            <Kind game={i.game} />
            <p class="muted">{i.rules} rules{i.author && ` · ${i.author}`} — {i.description}</p>
          </div>
          <button onClick={() => void i.load().then((r) => props.add(JSON.stringify(r)), (e) => setError(e.message))}>Get</button>
        </div>
      ))}
    </section>
  )
}

function Share({ ruleset, close }: { ruleset: Ruleset; close: () => void }) {
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => void encodeRuleset(ruleset).then((h) => setLink(`${webBase()}#r=${h}`)), [ruleset])

  // Publishing opens a pre-filled GitHub issue; a workflow checks it and the maintainer approves it.
  const publish = async () => {
    const json = JSON.stringify(ruleset, null, 2)
    const base = `https://github.com/${REPO}/issues/new?template=ruleset.yml&title=${encodeURIComponent(`Ruleset: ${ruleset.name}`)}`
    let url = `${base}&ruleset=${encodeURIComponent(json)}`
    if (url.length > 7000) {
      await navigator.clipboard.writeText(json)
      setCopied(true)
      url = base
    }
    window.open(url, '_blank', 'noopener')
  }

  return (
    <Sheet title={`Share “${ruleset.name}”`} onClose={close}>
      {link && link.length < 1800 && <Qr text={link} />}
      <div class="row">
        <CopyButton text={link} label="Copy share link" />
        <button onClick={() => download(ruleset)}>Download file</button>
      </div>
      <p class="muted">The link contains the whole ruleset, so it keeps working forever.</p>
      <button class="primary" onClick={() => void publish()}>Publish to community library</button>
      <p class="muted">{copied ? 'Too long to pre-fill: it is on your clipboard, paste it into the form.' : 'Needs a GitHub account.'}</p>
    </Sheet>
  )
}

'use client'

import { useState } from 'react'
import { Copy, Plug } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** The "Connect" dialog: what to paste into an app to reach this project. */
export function ProjectConnect({ apiUrl, anonKey }: { apiUrl: string | null; anonKey: string | null }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'next' | 'vite' | 'js'>('next')
  const [copied, setCopied] = useState(false)

  const url = apiUrl ?? '<your API URL>'
  const key = anonKey ?? '<your anon key>'
  const snippets = {
    next: `# .env.local\nNEXT_PUBLIC_SUPABASE_URL=${url}\nNEXT_PUBLIC_SUPABASE_ANON_KEY=${key}`,
    vite: `# .env\nVITE_SUPABASE_URL=${url}\nVITE_SUPABASE_ANON_KEY=${key}`,
    js: `import { createClient } from '@supabase/supabase-js'\n\nexport const supabase = createClient(\n  '${url}',\n  '${key}'\n)`,
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
      >
        <Plug className="h-4 w-4" /> Connect
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Connect to your project</DialogTitle>
            <DialogDescription>
              Works with the standard supabase-js client. A direct Postgres connection from outside the
              server is not available yet.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-1 border-b border-border">
            {(
              [
                ['next', 'Next.js'],
                ['vite', 'Vite'],
                ['js', 'supabase-js'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => {
                  setTab(id)
                  setCopied(false)
                }}
                className={`border-b-2 px-3 py-2 text-sm ${
                  tab === id ? 'border-brand text-foreground' : 'border-transparent text-muted-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <pre className="max-w-full overflow-x-auto rounded-md border border-border bg-background p-3 text-xs">
            {snippets[tab]}
          </pre>
          <button
            onClick={() => {
              void navigator.clipboard.writeText(snippets[tab])
              setCopied(true)
            }}
            className="flex w-fit items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent"
          >
            <Copy className="h-4 w-4" /> {copied ? 'Copied' : 'Copy'}
          </button>
        </DialogContent>
      </Dialog>
    </>
  )
}
